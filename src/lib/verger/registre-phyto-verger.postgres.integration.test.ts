import { randomUUID } from "node:crypto"
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest"

const auth = vi.hoisted(() => ({ id: "" }))
vi.mock("@/lib/auth-utils", () => ({
  requireAuthApi: async () => ({ error: null, session: { user: { id: auth.id } } }),
}))

import { NextRequest } from "next/server"
import prisma from "@/lib/prisma"
import { GET } from "@/app/api/verger/registre-phyto/route"
import { GET as LISTE_INTERVENTIONS } from "@/app/api/interventions/route"
import { noteArbreSupprime } from "./preserver-traces-phyto"
import { lignesRegistreVerger } from "./registre-phyto-verger"

const url = process.env.DATABASE_URL
const active = !!url && url === process.env.TEST_DATABASE_URL && new URL(url).pathname === "/gleba_tests"
const comptes: string[] = []
let arbreId: number

const lire = async (page = 1) => (await GET(new NextRequest(`http://localhost/api/verger/registre-phyto?page=${page}`))).json()
const jour = (n: number) => new Date(Date.UTC(2024, 0, 1 + n))
const intervention = (n: number, plus: object = {}) => ({
  userId: auth.id, type: "traitement_phyto", date: jour(n), fait: true, arbreId, produitPhyto: "Produit fictif",
  numAMM: "9999999", doseAppliquee: 1, uniteDose: "L/ha", surfaceTraitee: 100, dar: 0, ...plus,
})

// Fiches du 2026-12-27 : registre du verger faux au-delà de 500 interventions.
describe.skipIf(!active)("Registre phyto du verger sur PostgreSQL", () => {
  beforeEach(async () => {
    const compte = await prisma.user.create({ data: { email: `${randomUUID()}@example.invalid` } })
    comptes.push(compte.id)
    auth.id = compte.id
    arbreId = (await prisma.arbre.create({ data: { userId: auth.id, nom: "Pommier fictif", type: "fruitier", posX: 0, posY: 0 } })).id
  })
  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: comptes } } })
    await prisma.$disconnect()
  })

  it.each([499, 500, 501])("%i interventions hors verger plus récentes ne cachent pas un traitement d'arbre", async (nombre) => {
    await prisma.intervention.create({ data: intervention(0) })
    await prisma.intervention.createMany({
      data: Array.from({ length: nombre }, (_, i) => ({ userId: auth.id, type: "desherbage", date: jour(10 + i), fait: true })),
    })
    const { lignes, stats } = await lire()
    expect(lignes).toMatchObject([{ source: "intervention", arbre: "Pommier fictif", dar: 0, manques: [] }])
    expect(stats).toMatchObject({ total: 1, aCompleter: 0 })
  })

  it("520 traitements : totaux exacts, pages sans doublon ni oubli", async () => {
    // Quatre lignes par jour : le tri doit rester total à date égale.
    await prisma.intervention.createMany({ data: Array.from({ length: 520 }, (_, i) => intervention(Math.floor(i / 4))) })
    const premiere = await lire()
    expect(premiere).toMatchObject({ page: 1, pages: 11, nombre: 520, stats: { total: 520, aCompleter: 0 } })
    const pages = await Promise.all(Array.from({ length: 11 }, (_, i) => lire(i + 1)))
    const ids = pages.flatMap((p) => p.lignes.map((l: { sourceId: number }) => l.sourceId))
    expect(ids).toHaveLength(520)
    expect(new Set(ids).size).toBe(520)
    expect((await lire(99)).page).toBe(11)
  })

  it("la liste des interventions compte tout et annonce ce qu'elle n'affiche pas", async () => {
    await prisma.intervention.createMany({ data: Array.from({ length: 501 }, (_, i) => intervention(i, { coutTotal: 1 })) })
    const { data, total, stats } = await (await LISTE_INTERVENTIONS(new NextRequest("http://localhost/api/interventions?annee=all"))).json()
    expect(data).toHaveLength(500)
    expect(total).toBe(501)
    expect(stats.total).toBe(501)
  })

  it("seuls les traitements réalisés comptent, arbre supprimé compris, et rien d'un autre compte", async () => {
    await prisma.intervention.createMany({ data: [
      intervention(1),
      intervention(2, { fait: false }),
      intervention(3, { arbreId: null, notes: noteArbreSupprime({ nom: "Poirier parti", espece: "Poirier" } as never) }),
      intervention(4, { arbreId: null }), // hors verger
    ] })
    await prisma.operationArbre.createMany({ data: [
      { userId: auth.id, arbreId, type: "traitement", date: jour(5), fait: true, produit: "Algues", natureProduit: "biostimulant", quantite: 2, unite: "L" },
      { userId: auth.id, arbreId, type: "traitement", date: jour(6), fait: false, produit: "Prévu" },
      { userId: auth.id, arbreId, type: "taille", date: jour(7), fait: true, description: "Taille" },
    ] })
    const ligne = { userId: auth.id, arbreId, date: jour(8) }
    await prisma.observationSante.createMany({ data: [
      { ...ligne, type: "maladie", methodeTraitement: "chimique_conventionnel", produit: "Fongicide fictif", numAMM: "9999999", doseAppliquee: 5, dar: 0, surfaceTraiteeHa: 0.1 },
      { ...ligne, type: "maladie", diagnostic: "Tavelure" }, // diagnostic seul
    ] })
    const autre = await prisma.user.create({ data: { email: `${randomUUID()}@example.invalid` } })
    comptes.push(autre.id)
    await prisma.intervention.create({ data: { ...intervention(9), userId: autre.id } })

    const { lignes, stats } = await lire()
    expect(lignes.map((l: { source: string; arbre: string }) => [l.source, l.arbre])).toEqual([
      ["observation_sante", "Pommier fictif"],
      ["operation_arbre", "Pommier fictif"],
      ["intervention", expect.stringContaining("Poirier parti")],
      ["intervention", "Pommier fictif"],
    ])
    expect(stats).toMatchObject({ total: 4, futurs: 0, familles: { chimique: { total: 1, aCompleter: 1 }, biologique: { total: 0 } } })
    const [fongicide, algues] = lignes
    expect(fongicide.manques.map((m: { cle: string }) => m.cle)).toContain("uniteDose")
    expect(fongicide.manques.map((m: { cle: string }) => m.cle)).not.toContain("dar")
    expect(fongicide.observation).toMatchObject({ produit: "Fongicide fictif", version: expect.anything() })
    expect(algues).toMatchObject({ libelleMethode: "Biostimulant", observation: null })
    expect(await lignesRegistreVerger(autre.id)).toHaveLength(1)
  })

  it("une ancienne ligne datée de l'avenir reste visible sans être comptée", async () => {
    await prisma.intervention.create({ data: intervention(0, { date: new Date(Date.now() + 30 * 86_400_000) }) })
    const { lignes, stats } = await lire()
    expect(lignes[0].manques).toContainEqual({ cle: "dateFuture", libelle: expect.any(String) })
    expect(stats).toMatchObject({ total: 0, futurs: 1 })
  })
})
