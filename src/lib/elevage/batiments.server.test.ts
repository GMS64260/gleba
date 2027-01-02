import { beforeEach, describe, expect, it, vi } from "vitest"

const base = vi.hoisted(() => ({ objets: [] as object[], lots: [] as object[], betes: [] as { id: number; lotId: number | null }[], horsLot: 0, naissances: [] as object[], soins: [] as object[], attentes: [] as object[], tetes: new Map<number, { effectifCalcule: number }>() }))
const mocks = vi.hoisted(() => ({ soins: vi.fn(), attentes: vi.fn(), betes: vi.fn(), naissances: vi.fn(), lotLu: vi.fn(), objetLu: vi.fn(), noter: vi.fn() }))
vi.mock("@/lib/prisma", () => ({ default: {
  objetJardin: { findMany: vi.fn(async () => base.objets), findFirst: mocks.objetLu },
  lotAnimaux: { findMany: vi.fn(async () => base.lots), findFirst: mocks.lotLu, updateMany: mocks.noter },
  parcelleGeo: { findMany: vi.fn(async () => []) },
  animal: { count: vi.fn(async () => base.horsLot), findMany: mocks.betes },
  naissanceAnimale: { findMany: mocks.naissances },
} }))
vi.mock("@/lib/elevage/agenda.server", () => ({ chargerSoinsAttendus: mocks.soins }))
vi.mock("@/lib/elevage/attentes-query", () => ({ chargerAttentesConsolidees: mocks.attentes }))
vi.mock("@/lib/elevage/effectif", () => ({ reconstituerEffectifsLots: vi.fn(async () => base.tetes) }))

import prisma from "@/lib/prisma"
import { chargerElevageDesBatiments, logerLot } from "./batiments.server"

const maintenant = new Date("2026-12-30T09:00:00Z")
const lire = () => chargerElevageDesBatiments("ferme-fictive", maintenant)
const objet = (id: number, type: string, nom: string | null, largeur = 8, longueur = 12) => ({ id, type, nom, largeur, longueur })
const chevre = { id: "chevre_alpine", nom: "Chèvre Alpine", production: "lait", filiere: "rente" }
const lot = (id: number, nom: string | null, batimentId: number | null, especeAnimale: object = chevre) =>
  ({ id, nom, batimentId, especeAnimale, quantiteInitiale: 10, quantiteActuelle: 10 })
const soin = (id: string, joursRestants: number, cible: { animalId?: number; lotId?: number }) =>
  ({ echeance: { id, joursRestants }, libelle: `Soin ${id}`, cible: "Cannelle · FR-1", animalId: null, lotId: null, ...cible })
const attente = (key: string, cible: object, fins: object = {}) =>
  ({ key, traitement: "Produit fictif", cible, finAttenteLait: null, finAttenteOeufs: null, finAttenteViande: null, ...fins })

beforeEach(() => {
  vi.clearAllMocks()
  Object.assign(base, { objets: [objet(1, "batiment", "Chèvrerie")], lots: [], betes: [], horsLot: 0, naissances: [], soins: [], attentes: [], tetes: new Map() })
  mocks.soins.mockImplementation(async () => base.soins)
  mocks.attentes.mockImplementation(async () => base.attentes)
  mocks.betes.mockImplementation(async () => base.betes)
  mocks.naissances.mockImplementation(async () => base.naissances)
})

describe("élevage des bâtiments", () => {
  it("range chaque lot dans son bâtiment, avec l'effectif que lisent les autres écrans", async () => {
    base.objets = [objet(1, "batiment", "Chèvrerie"), objet(2, "autre", "Poulailler", 3, 2.5), objet(3, "haie", null), objet(4, "serre", null)]
    base.lots = [lot(10, "Laitières", 1), lot(11, null, 1), lot(12, "Chevrettes", null)]
    base.tetes = new Map([[10, { effectifCalcule: 12 }], [12, { effectifCalcule: 5 }]])
    const { batiments, sansBatiment } = await lire()
    expect(batiments.map((b) => [b.id, b.nom, b.type])).toEqual([[1, "Chèvrerie", "batiment"], [2, "Poulailler", "batiment"], [4, "Serre 8\u00a0×\u00a012\u00a0m", "serre"]])
    expect(batiments[0].lots.map((l) => [l.id, l.nom, l.tetes, l.famille])).toEqual([[10, "Laitières", 12, "chevre"], [11, "Lot #11", 10, "chevre"]])
    expect(sansBatiment.map((l) => [l.id, l.tetes])).toEqual([[12, 5]])
  })

  it("un lot vidé de ses bêtes n'attend pas de bâtiment ; des ruches non plus", async () => {
    base.lots = [lot(10, "Vendues", null), lot(11, "Rucher", null, { id: "abeille", nom: "Abeille", production: "miel", filiere: "rente" }), lot(12, "Au rucher", 1, { id: "abeille", nom: "Abeille", production: "miel", filiere: "rente" })]
    base.tetes = new Map([[10, { effectifCalcule: 0 }]])
    const { batiments, sansBatiment } = await lire()
    expect(sansBatiment).toEqual([])
    expect(batiments[0].lots).toEqual([])
  })

  it("ne lit que les lots actifs de la ferme, et les soins seulement si un lot est logé", async () => {
    base.lots = [lot(10, "Chevrettes", null)]
    base.horsLot = 3
    expect((await lire()).animauxHorsLot).toBe(3)
    expect(prisma.lotAnimaux.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { userId: "ferme-fictive", statut: "actif" } }))
    expect(prisma.objetJardin.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { userId: "ferme-fictive" } }))
    // Une bête restée active dans un lot terminé n'est dans aucun lot présent : elle se compte aussi.
    expect(prisma.animal.count).toHaveBeenCalledWith({ where: { userId: "ferme-fictive", statut: "actif", OR: [{ lotId: null }, { lot: { statut: { not: "actif" } } }] } })
    expect(mocks.soins).not.toHaveBeenCalled()
    expect(mocks.attentes).not.toHaveBeenCalled()
  })

  it("rattache au lot ses soins et ceux de ses bêtes, le plus pressé d'abord", async () => {
    base.lots = [lot(10, "Laitières", 1), lot(11, "Boucs", 1)]
    base.betes = [{ id: 100, lotId: 10 }, { id: 101, lotId: null }]
    base.soins = [soin("a", 9, { animalId: 100 }), soin("b", -2, { lotId: 10 }), soin("c", 1, { lotId: 11 }), soin("d", 1, { animalId: 101 }), soin("e", 0, {})]
    const [laitieres, boucs] = (await lire()).batiments[0].lots
    // « b » vise tout le lot ; « d » une bête sans lot et « e » le troupeau : ni l'un ni l'autre n'est au bâtiment.
    expect(laitieres.soins).toEqual([{ id: "b", libelle: "Soin b", cible: null, joursRestants: -2 }, { id: "a", libelle: "Soin a", cible: "Cannelle · FR-1", joursRestants: 9 }])
    expect(boucs.soins.map((s) => s.id)).toEqual(["c"])
    expect(mocks.soins).toHaveBeenCalledWith("ferme-fictive", { horizonJours: 30, maintenant })
  })

  it("donne le jour de remise en vente, celui de l'écran des délais d'attente", async () => {
    base.lots = [lot(10, "Laitières", 1)]
    base.betes = [{ id: 100, lotId: 10 }]
    base.attentes = [
      attente("t1", { type: "animal", id: 100, label: "FR-1", nom: "Cannelle" }, { finAttenteLait: new Date("2027-01-03T00:00:00Z") }),
      attente("t2", { type: "lot", id: 10, label: "Laitières", nom: "Laitières" }, { finAttenteViande: new Date("2027-01-14T00:00:00Z") }),
      attente("t3", { type: "animal", id: 100, label: "Biscotte", nom: "Biscotte" }),
      attente("t4", { type: "global", id: null, label: "Troupeau", nom: null }),
    ]
    const { attentes } = (await lire()).batiments[0].lots[0]
    expect(attentes?.map((a) => [a.id, a.cible])).toEqual([["t1", "Cannelle · FR-1"], ["t2", null], ["t3", "Biscotte"]])
    expect(attentes?.[0]).toMatchObject({ viande: null, oeufs: null })
    expect(new Date(attentes![0].lait!).toLocaleDateString("fr-FR")).toBe("04/01/2027")
    expect(new Date(attentes![1].viande!).toLocaleDateString("fr-FR")).toBe("15/01/2027")
  })

  it("un chenil n'a pas de délai d'attente, ce que l'écran ne doit pas dire « aucun »", async () => {
    base.lots = [lot(10, "Chiots", 1, { id: "chien", nom: "Chien", production: "compagnie", filiere: "compagnie" })]
    expect((await lire()).batiments[0].lots[0].attentes).toBeNull()
  })

  it("dit à quoi ressemblent les bêtes logées, sans rien qui les nomme", async () => {
    base.lots = [lot(10, "Laitières", 1), lot(11, "Au pré", null)]
    base.tetes = new Map([[10, { effectifCalcule: 3 }], [11, { effectifCalcule: 5 }]])
    base.betes = [{ id: 100, lotId: 10, nom: "Cannelle", especeAnimaleId: "chevre_alpine", race: null, raceAnimale: { nom: "Saanen" }, sexe: "femelle", dateNaissance: null, couleur: null } as never]
    const { batiments, sansBatiment } = await lire()
    expect(batiments[0].lots[0].allures).toEqual([{ modele: "chevre/alpine", stature: "femelle", nombre: 2 }, { modele: "chevre/saanen", stature: "femelle", nombre: 1 }])
    expect(sansBatiment[0]).not.toHaveProperty("allures")
    // Seules les bêtes présentes des lots logés de la ferme sont lues, sans leur nom ni leur numéro.
    const demande = mocks.betes.mock.calls.map(([d]) => d).find((d) => d.where.lotId)
    expect(demande.where).toEqual({ userId: "ferme-fictive", statut: "actif", lotId: { in: [10] } })
    expect(Object.keys(demande.select).sort()).toEqual(["couleur", "dateNaissance", "especeAnimaleId", "lotId", "race", "raceAnimale", "sexe"])
  })

  it("compte à part les petits nés dans le lot et pas encore enregistrés", async () => {
    base.lots = [lot(10, "Laitières", 1)]
    base.tetes = new Map([[10, { effectifCalcule: 15 }]])
    base.naissances = [{ lotId: 10, date: new Date("2026-12-20T00:00:00Z"), nombreVivants: 5, _count: { petits: 2 } }]
    expect((await lire()).batiments[0].lots[0].allures).toEqual([{ modele: "chevre/alpine", stature: "femelle", nombre: 12 }, { modele: "chevre/alpine", stature: "petit", nombre: 3 }])
    // Dix chèvres à l'arrivée, dix têtes aujourd'hui : les chevreaux sont partis.
    base.tetes = new Map([[10, { effectifCalcule: 10 }]])
    expect((await lire()).batiments[0].lots[0].allures).toEqual([{ modele: "chevre/alpine", stature: "femelle", nombre: 10 }])
    // Les naissances d'il y a plus d'une enfance ne changent plus rien au dessin : on ne les lit pas.
    const [{ where }] = mocks.naissances.mock.calls[0]
    expect(where).toEqual({ userId: "ferme-fictive", lotId: { in: [10] }, date: { gte: new Date("2026-05-04T09:00:00Z") } })
  })

  it("aucun lot logé : aucune bête n'est lue", async () => {
    base.lots = [lot(10, "Au pré", null)]
    await lire()
    expect(mocks.betes).not.toHaveBeenCalled()
    expect(mocks.naissances).not.toHaveBeenCalled()
  })

  it("un bâtiment devenu une haie reste listé tant qu'un lot y est noté", async () => {
    base.objets = [objet(1, "haie", "Ancienne chèvrerie"), objet(2, "haie", null)]
    base.lots = [lot(10, "Laitières", 1)]
    expect((await lire()).batiments.map((b) => [b.id, b.ouvrable])).toEqual([[1, false]])
  })
})

describe("loger un lot", () => {
  beforeEach(() => {
    mocks.lotLu.mockResolvedValue({ id: 10 })
    mocks.objetLu.mockResolvedValue({ type: "batiment", nom: "Chèvrerie" })
  })

  it("note le bâtiment par son identifiant, dans la ferme de la session", async () => {
    expect(await logerLot("ferme-fictive", 10, 1)).toBeNull()
    expect(mocks.lotLu).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 10, userId: "ferme-fictive" } }))
    expect(mocks.objetLu).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 1, userId: "ferme-fictive" } }))
    expect(mocks.noter).toHaveBeenCalledWith({ where: { id: 10, userId: "ferme-fictive" }, data: { batimentId: 1 } })
  })

  it("le retire sans relire le plan", async () => {
    expect(await logerLot("ferme-fictive", 10, null)).toBeNull()
    expect(mocks.objetLu).not.toHaveBeenCalled()
    expect(mocks.noter).toHaveBeenCalledWith(expect.objectContaining({ data: { batimentId: null } }))
  })

  it.each([["absent du plan", null], ["qui n'est pas un bâtiment", { type: "haie", nom: null }]])("refuse un objet %s", async (_, trouve) => {
    mocks.objetLu.mockResolvedValue(trouve)
    expect(await logerLot("ferme-fictive", 10, 1)).toMatchObject({ statut: 400 })
    expect(mocks.noter).not.toHaveBeenCalled()
  })

  it("refuse le lot d'une autre ferme", async () => {
    mocks.lotLu.mockResolvedValue(null)
    expect(await logerLot("ferme-fictive", 10, 1)).toEqual({ statut: 404, error: "Lot introuvable" })
    expect(mocks.noter).not.toHaveBeenCalled()
  })
})
