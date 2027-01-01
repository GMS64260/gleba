import { randomUUID } from "node:crypto"
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest"

const auth = vi.hoisted(() => ({ id: "" }))
vi.mock("@/lib/auth-utils", () => ({
  requireAuthApi: async () => ({ error: null, session: { user: { id: auth.id, acteurId: auth.id, peutEcrireExploitation: true, estProprietaireExploitation: true } } }),
}))

import { NextRequest } from "next/server"
import prisma from "@/lib/prisma"
import { GET as LISTER, POST as TRANSFORMER } from "@/app/api/arbres/transformations/route"
import { PUT as CORRIGER } from "@/app/api/arbres/recoltes/[id]/route"
import { chargerCatalogueStock } from "@/lib/commercial/catalogue-stock"

const url = process.env.DATABASE_URL
const active = !!url && url === process.env.TEST_DATABASE_URL && new URL(url).pathname === "/gleba_tests"
const comptes: string[] = []
let arbreId: number, autreArbreId: number
const JOUR = 86_400_000
const jour = (n: number) => new Date(Date.UTC(2026, 9, 10) + n * JOUR)
const iso = (d: Date) => d.toISOString().slice(0, 10)
const requete = (chemin: string, method: string, corps?: object) => new NextRequest(`http://localhost${chemin}`, {
  method, ...(corps ? { headers: { "content-type": "application/json" }, body: JSON.stringify(corps) } : {}),
})
const fruit = (plus: object = {}) => prisma.recolteArbre.create({ data: { userId: auth.id, arbreId, date: jour(0), quantite: 10, numLot: `LOT-${randomUUID().slice(0, 8)}`, ...plus } })
const transformer = async (ids: number[], plus: object = {}) => {
  const res = await TRANSFORMER(requete("/api/arbres/transformations", "POST", {
    sources: ids.map((fruitId) => ({ fruitId, quantite: 2 })), produit: "Jus fictif", quantite: 6, unite: "bouteille", date: iso(jour(2)), tauxTVA: 5.5, cleIdempotence: randomUUID(), ...plus,
  }))
  return { status: res.status, corps: await res.json() }
}
const traiter = (arbre: number, dar: number, date = jour(-2)) => prisma.intervention.create({ data: { userId: auth.id, type: "traitement_phyto", date, fait: true, arbreId: arbre,
  produitPhyto: "Produit fictif", numAMM: "9999999", doseAppliquee: 1, uniteDose: "L/ha", dar } })
const corriger = async (id: number, corps: object) => {
  const res = await CORRIGER(requete(`/api/arbres/recoltes/${id}`, "PUT", corps), { params: Promise.resolve({ id: String(id) }) })
  return { status: res.status, corps: await res.json() }
}
const statutDe = async (id: number) => (await prisma.lotTransforme.findUniqueOrThrow({ where: { id } })).statutBioSnapshot

// Fiches du 2026-12-27 : délai avant récolte, statut bio et péremption se perdaient à la transformation.
describe.skipIf(!active)("Un produit transformé suit ses fruits, sur PostgreSQL", () => {
  beforeEach(async () => {
    const compte = await prisma.user.create({ data: { email: `${randomUUID()}@example.invalid` } })
    comptes.push(compte.id)
    auth.id = compte.id
    const planter = (nom: string) => prisma.arbre.create({ data: { userId: auth.id, nom, type: "fruitier", espece: "Pommier", posX: 0, posY: 0 } })
    arbreId = (await planter("Pommier fictif")).id
    autreArbreId = (await planter("Poirier fictif")).id
  })
  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: comptes } } })
    await prisma.$disconnect()
  })

  it("mélange de deux lots : le seul lot traité est nommé, à la création, dans la liste et au catalogue", async () => {
    const traite = await fruit(), sain = await fruit({ arbreId: autreArbreId })
    await traiter(arbreId, 21)
    const { status, corps } = await transformer([traite.id, sain.id])
    expect(status).toBe(201)
    expect(corps.warnings).toHaveLength(1)
    expect(corps.warnings[0]).toContain(traite.numLot)
    const [ligne] = await (await LISTER()).json()
    expect(ligne).toMatchObject({ warnings: corps.warnings, bloque: true })
    const article = (await chargerCatalogueStock(auth.id, prisma, jour(3))).find((a) => a.type === "transforme")
    expect(article?.avertissements).toEqual(corps.warnings)
  })

  it("un traitement noté après la fabrication compte aussi ; sans traitement, aucun message", async () => {
    const f = await fruit()
    expect((await transformer([f.id])).corps.warnings).toBeUndefined()
    await traiter(arbreId, 21)
    expect((await (await LISTER()).json())[0].warnings[0]).toContain(f.numLot)
  })

  it("statut bio corrigé : rien n'est écrit sans accord, puis fruits et produits changent ensemble", async () => {
    const a = await fruit({ statutBioSnapshot: "AB" }), b = await fruit({ statutBioSnapshot: "AB", arbreId: autreArbreId })
    const melange = (await transformer([a.id, b.id])).corps, seul = (await transformer([b.id])).corps
    expect([melange.statutBioSnapshot, seul.statutBioSnapshot]).toEqual(["AB", "AB"])
    const refus = await corriger(a.id, { statutBioSnapshot: "Conventionnel", notes: "correction" })
    expect(refus).toMatchObject({ status: 409, corps: { code: "TRANSFORMES_A_RECLASSER", produits: [{ id: melange.id }] } })
    expect(refus.corps.produits[0].description).toContain("AB devient Conventionnel")
    expect(await prisma.recolteArbre.findUniqueOrThrow({ where: { id: a.id } })).toMatchObject({ statutBioSnapshot: "AB", notes: null })
    expect(await statutDe(melange.id)).toBe("AB")
    expect((await corriger(a.id, { statutBioSnapshot: "Conventionnel", notes: "correction", reclasserTransformes: true })).status).toBe(200)
    expect(await statutDe(melange.id)).toBe("Conventionnel")
    expect(await statutDe(seul.id)).toBe("AB")
  })

  it("changer la parcelle de la récolte change son statut : le produit fini est demandé aussi", async () => {
    const parcelle = (nom: string, statutBio: string) => prisma.parcelleGeo.create({ data: { userId: auth.id, nom, statutBio, geometry: JSON.stringify({ type: "Polygon", coordinates: [[[0, 0], [0, 1], [1, 1], [0, 0]]] }) } })
    const bio = await parcelle("Verger bio fictif", "AB"), classique = await parcelle("Verger classique fictif", "Conventionnel")
    const f = await fruit({ statutBioSnapshot: "AB", parcelleId: bio.id }), lot = (await transformer([f.id])).corps
    expect(await corriger(f.id, { parcelleId: classique.id })).toMatchObject({ status: 409, corps: { code: "TRANSFORMES_A_RECLASSER" } })
    expect((await prisma.recolteArbre.findUniqueOrThrow({ where: { id: f.id } })).parcelleId).toBe(bio.id)
    expect((await corriger(f.id, { parcelleId: classique.id, reclasserTransformes: true })).status).toBe(200)
    expect(await statutDe(lot.id)).toBe("Conventionnel")
  })

  it("un lot déjà tiré vers le bas par une autre source ne demande rien", async () => {
    const a = await fruit({ statutBioSnapshot: "AB" }), b = await fruit({ statutBioSnapshot: "Conventionnel", arbreId: autreArbreId })
    const lot = (await transformer([a.id, b.id])).corps
    expect((await corriger(a.id, { statutBioSnapshot: "C2" })).status).toBe(200)
    expect(await statutDe(lot.id)).toBe("Conventionnel")
  })

  it("fruits périmés : jour limite accepté, lendemain refusé, et un mélange n'écrit rien", async () => {
    const limite = await fruit({ datePeremption: jour(2) }), sain = await fruit()
    expect((await transformer([limite.id], { date: iso(jour(2)) })).status).toBe(201)
    const refus = await transformer([sain.id, limite.id], { date: iso(jour(3)) })
    expect(refus).toMatchObject({ status: 409, corps: { champ: "sources" } })
    expect(refus.corps.error).toContain(limite.numLot)
    expect((await prisma.recolteArbre.findUniqueOrThrow({ where: { id: sain.id } })).stockDisponibleCommercial).toBeNull()
    expect(await prisma.lotTransforme.count({ where: { userId: auth.id } })).toBe(1)
  })

  // Revue du 2026-12-31.
  it("un numéro saisi à la main sur un produit avance le compteur : le suivant n'est pas bloqué (SÉRIE)", async () => {
    const a = await fruit()
    const premier = (await transformer([a.id])).corps
    expect(premier.numLot).toMatch(/-01$/)
    const saisi = premier.numLot.replace(/01$/, "02")
    expect((await transformer([a.id], { numLot: saisi })).status).toBe(201)
    const troisieme = await transformer([a.id])
    expect(troisieme.status).toBe(201)
    expect(troisieme.corps.numLot).toBe(premier.numLot.replace(/01$/, "03"))
  })

  it("la date limite des fruits ne recule pas avant une fabrication déjà faite (JUS)", async () => {
    const a = await fruit({ datePeremption: jour(20) })
    const lot = (await transformer([a.id])).corps
    const refus = await corriger(a.id, { datePeremption: iso(jour(1)) })
    expect(refus).toMatchObject({ status: 409, corps: { champ: "datePeremption" } })
    expect(refus.corps.error).toContain(lot.numLot)
    expect((await prisma.recolteArbre.findUniqueOrThrow({ where: { id: a.id } })).datePeremption).toEqual(jour(20))
    // Le jour de la fabrication reste accepté.
    expect((await corriger(a.id, { datePeremption: iso(jour(2)) })).status).toBe(200)
  })

  it("un envoi rejoué avec une saisie corrigée est refusé en nommant le premier ; identique, il rend le même lot (REJEU)", async () => {
    const a = await fruit()
    const cleIdempotence = randomUUID()
    const premier = await transformer([a.id], { cleIdempotence })
    expect(premier.status).toBe(201)
    const corrige = await transformer([a.id], { cleIdempotence, quantite: 7 })
    expect(corrige).toMatchObject({ status: 409, corps: { code: "DEJA_ENREGISTRE", premier: { id: premier.corps.id, numLot: premier.corps.numLot } } })
    const autreSource = await TRANSFORMER(requete("/api/arbres/transformations", "POST", {
      sources: [{ fruitId: a.id, quantite: 3 }], produit: "Jus fictif", quantite: 6, unite: "bouteille", date: iso(jour(2)), tauxTVA: 5.5, cleIdempotence,
    }))
    expect(autreSource.status).toBe(409)
    const rejoue = await transformer([a.id], { cleIdempotence })
    expect(rejoue.status).toBe(201)
    expect(rejoue.corps.id).toBe(premier.corps.id)
    expect(await prisma.lotTransforme.count({ where: { userId: auth.id } })).toBe(1)
  })
})
