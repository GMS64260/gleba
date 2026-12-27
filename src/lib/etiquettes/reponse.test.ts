import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const m = vi.hoisted(() => ({ auth: vi.fn(), recolte: vi.fn(), fruit: vi.fn(), exploitation: vi.fn(), qr: vi.fn() }))
vi.mock("@/lib/auth-utils", () => ({ requireAuthApi: m.auth }))
vi.mock("@/lib/prisma", () => ({ default: {
  recolte: { findFirst: m.recolte }, recolteArbre: { findFirst: m.fruit }, exploitation: { findUnique: m.exploitation },
} }))
vi.mock("qrcode", async (original) => {
  const vrai = await original<typeof import("qrcode")>()
  const toBuffer = (...args: Parameters<typeof vrai.toBuffer>) => { m.qr(args[0]); return vrai.toBuffer(...args) }
  return { ...vrai, toBuffer, default: { ...vrai, toBuffer } }
})

import { GET as GET_LEGUME } from "@/app/api/recoltes/[id]/etiquettes/route"
import { GET as GET_FRUIT } from "@/app/api/arbres/recoltes/[id]/etiquettes/route"

const FERME = { raisonSociale: "Ferme du Test", adresseSiege: "1 chemin des Essais", codePostal: "64000", ville: "Pau", pays: "France", certifBioOrganisme: "FR-BIO-01", devise: "EUR", territoire: "METROPOLE" }
const RECOLTE = {
  id: 52, recolteOrigineId: 41, date: new Date("2026-12-27T00:00:00.000Z"), unite: null, prixKg: 2.5, statutBioSnapshot: "AB", especeId: "Carotte",
  espece: { nom: "Carotte" }, culture: { variete: { id: "Touchon", nom: "Touchon" }, planche: { nom: "B10" } },
}
const FRUIT = {
  id: 7, date: new Date("2026-09-30T00:00:00.000Z"), prixKg: null, statutBioSnapshot: null, numLot: "LOT-MAISON-3", categorieCommerciale: "Cat I",
  parcelle: null, arbre: { id: 12, nom: "Pommier du puits", espece: "Pommier", variete: "Reinette" },
}

const legume = (query = "", id = "52") => GET_LEGUME(new NextRequest(`http://localhost/api/recoltes/${id}/etiquettes${query}`), { params: Promise.resolve({ id }) })
const fruit = (query = "") => GET_FRUIT(new NextRequest(`http://localhost/api/arbres/recoltes/7/etiquettes${query}`), { params: Promise.resolve({ id: "7" }) })
const pages = (pdf: ArrayBuffer) => (Buffer.from(pdf).toString("latin1").match(/\/Type \/Page\b/g) ?? []).length

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubEnv("APP_URL", "https://ferme.example")
  m.auth.mockResolvedValue({ error: null, session: { user: { id: "ferme-test" } } })
  m.recolte.mockResolvedValue(RECOLTE)
  m.fruit.mockResolvedValue(FRUIT)
  m.exploitation.mockResolvedValue(FERME)
})

describe("étiquettes de caisses", () => {
  it("décrit le lot sous le numéro de la récolte d'origine", async () => {
    const reponse = await legume()
    expect(reponse.status).toBe(200)
    expect(await reponse.json()).toMatchObject({
      produit: "Carotte", variete: "Touchon", numeroLot: "20261227-B10-Carotte-41", recolteLe: "2026-12-27", unite: "kg", prix: 2.5,
      producteur: "Ferme du Test", adresse: "1 chemin des Essais, 64000 Pau", origine: "France", bio: "Issu de l'agriculture biologique · FR-BIO-01", remarques: [],
    })
    expect(m.recolte.mock.calls[0][0].where).toEqual({ id: 52, userId: "ferme-test" })
  })

  it("garde le numéro de lot saisi au verger, et sa catégorie", async () => {
    expect(await (await fruit()).json()).toMatchObject({ produit: "Pommes", variete: "Reinette", categorie: "Cat I", numeroLot: "LOT-MAISON-3", bio: null })
    expect(m.fruit.mock.calls[0][0].where).toEqual({ id: 7, userId: "ferme-test" })
  })

  it("imprime huit étiquettes par page, QR code vers la récolte d'origine", async () => {
    const reponse = await legume("?format=pdf&nombre=9&quantite=5&derniere=3&prix=2.5")
    expect(reponse.headers.get("Content-Type")).toBe("application/pdf")
    expect(reponse.headers.get("Content-Disposition")).toBe('inline; filename="etiquettes-20261227-B10-Carotte-41.pdf"')
    expect(pages(await reponse.arrayBuffer())).toBe(2)
    expect(m.qr).toHaveBeenCalledWith("https://ferme.example/maraichage/recoltes/41")
  })

  it("une page pour huit étiquettes, même avec des textes très longs", async () => {
    m.exploitation.mockResolvedValue({ ...FERME, raisonSociale: "Groupement agricole ".repeat(8), adresseSiege: "Lieu-dit ".repeat(20) })
    m.recolte.mockResolvedValue({ ...RECOLTE, espece: { nom: "Courge musquée de Provence très longue ".repeat(3) } })
    expect(pages(await (await legume("?format=pdf&nombre=8")).arrayBuffer())).toBe(1)
  })

  it.each(["?format=pdf", "?format=pdf&nombre=161", "?format=pdf&nombre=2&quantite=-1"])("refuse %s", async (query) => {
    const reponse = await legume(query)
    expect(reponse.status).toBe(400)
    expect(await reponse.json()).toHaveProperty("champ")
  })

  it("404 pour la récolte d'une autre ferme, 400 pour un numéro illisible", async () => {
    m.recolte.mockResolvedValue(null)
    expect((await legume()).status).toBe(404)
    m.recolte.mockClear()
    expect((await legume("", "12abc")).status).toBe(400)
    expect(m.recolte).not.toHaveBeenCalled()
  })

  it("sans fiche d'exploitation, dit quoi remplir", async () => {
    m.exploitation.mockResolvedValue(null)
    const reponse = await legume()
    expect(reponse.status).toBe(409)
    expect(await reponse.json()).toMatchObject({ lien: "/parametres/exploitation" })
  })
})
