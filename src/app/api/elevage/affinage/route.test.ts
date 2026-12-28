/**
 * QA 2026-10-19 — Cave : 2 pièces vendues à 2 €/pièce sur un lot de 4 pièces
 * pour 0,30 kg s'affichaient « 2 pc · 0,3 kg » valorisés 0,60 € (0,3 kg × 2 €).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const mocks = vi.hoisted(() => ({
  requireAuthApi: vi.fn(),
  lotFindMany: vi.fn(),
  lotFindFirst: vi.fn(),
  lotUpdate: vi.fn(),
  mouvementFindMany: vi.fn(),
  commandesARevoir: vi.fn(),
  blocages: vi.fn(),
}))

vi.mock("@/lib/auth-utils", () => ({ requireAuthApi: mocks.requireAuthApi }))
vi.mock("@/lib/boutique/fromages-a-revoir", () => ({ commandesARevoirDesLots: mocks.commandesARevoir }))
vi.mock("@/lib/blocage/blocage.server", () => ({ messagesBlocages: mocks.blocages }))
vi.mock("@/lib/prisma", () => ({
  default: { lotFromage: { findMany: mocks.lotFindMany, findFirst: mocks.lotFindFirst, update: mocks.lotUpdate }, mouvementFromage: { findMany: mocks.mouvementFindMany } },
}))

import { GET, PATCH } from "./route"

const lot = (surcharge: Record<string, unknown> = {}) => ({
  id: "lot-1",
  numeroLot: "L-2026-W01-01",
  typeFromage: "Crottin",
  dateFabrication: new Date("2026-10-19T00:00:00Z"),
  etat: "pret",
  dluo: null,
  dlc: null,
  nbPieces: 4,
  poidsTotalKg: 0.3,
  traitementThermique: "cru",
  mouvements: [],
  ventesProduit: [],
  collectes: [],
  ...surcharge,
})

describe("GET /api/elevage/affinage", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.mouvementFindMany.mockResolvedValue([])
    mocks.blocages.mockResolvedValue(new Map())
    mocks.requireAuthApi.mockResolvedValue({ error: null, session: { user: { id: "user-1" } } })
  })

  it("dit qu'un lot en cave est bloqué, pas un lot épuisé", async () => {
    mocks.blocages.mockResolvedValue(new Map([["lot-1", "Lot bloqué : odeur suspecte."], ["parti", "Lot bloqué : odeur suspecte."]]))
    mocks.lotFindMany.mockResolvedValue([lot(), lot({ id: "parti", mouvements: [{ nbPieces: 4, poidsKg: 0.3 }] })])
    const { data } = await (await GET(new NextRequest("http://localhost/api/elevage/affinage?inclureEcoules=1"))).json()
    expect(data.map((l: { id: string; blocage: string | null }) => [l.id, l.blocage])).toEqual([["lot-1", "Lot bloqué : odeur suspecte."], ["parti", null]])
  })

  it("valorise au prix à la pièce et retire le poids moyen des pièces vendues", async () => {
    mocks.lotFindMany.mockResolvedValue([
      lot({
        mouvements: [{ nbPieces: 2, poidsKg: 0 }],
        ventesProduit: [{ quantite: 2, unite: "pièce", prixTotal: 4 }],
      }),
    ])
    const res = await GET(new NextRequest("http://localhost/api/elevage/affinage"))
    const json = await res.json()
    expect(json.data[0]).toMatchObject({
      stockPieces: 2,
      stockKg: 0.15,
      prixConstate: 2,
      unitePrixConstate: "piece",
      valorisation: 4,
    })
    expect(json.stats.valorisationTotale).toBe(4)
    expect(json.stats.nbLotsMasques).toBe(0)
    expect(mocks.lotFindMany.mock.calls[0][0].where).toEqual({ userId: "user-1" })
  })

  it("valorise au kg une vente au poids", async () => {
    mocks.lotFindMany.mockResolvedValue([
      lot({
        typeFromage: "Tomme",
        nbPieces: 1,
        poidsTotalKg: 2,
        mouvements: [{ nbPieces: 0, poidsKg: 0.5 }],
        ventesProduit: [{ quantite: 0.5, unite: "kg", prixTotal: 10 }],
      }),
    ])
    const json = await (await GET(new NextRequest("http://localhost/api/elevage/affinage"))).json()
    expect(json.data[0]).toMatchObject({ stockPieces: 1, stockKg: 1.5, unitePrixConstate: "kg", valorisation: 30 })
  })

  it("nomme les lots épuisés par le calcul que la vue par défaut masque", async () => {
    mocks.lotFindMany.mockResolvedValue([
      lot(),
      // Encore « prêt » en base, mais ses 4 pièces sont sorties.
      lot({ id: "lot-2", numeroLot: "L-2026-W01-02", mouvements: [{ nbPieces: 4, poidsKg: 0 }] }),
    ])
    const json = await (await GET(new NextRequest("http://localhost/api/elevage/affinage"))).json()
    expect(json.data.map((l: { id: string }) => l.id)).toEqual(["lot-1"])
    expect(json.stats.nbLotsMasques).toBe(1)
    const tous = await (await GET(new NextRequest("http://localhost/api/elevage/affinage?inclureEcoules=1"))).json()
    expect(tous.data).toHaveLength(2)
    expect(tous.stats.nbLotsMasques).toBe(0)
  })
  // Revue du 2026-12-19 : la cave ne disait ni qu'un lot contenait du lait
  // écarté, ni qu'une tomme vendue à la coupe n'était plus entière.
  it("signale le lait écarté et les pièces encore entières d'un lot vendu au poids", async () => {
    mocks.lotFindMany.mockResolvedValue([
      lot({ id: "coupe", typeFromage: "Tomme", nbPieces: 3, poidsTotalKg: 0.9, mouvements: [{ nbPieces: 0, poidsKg: 0.2 }], collectes: [{ quantiteLitres: "10" }, { quantiteLitres: "2.5" }] }),
      lot({ id: "sain" }),
    ])
    const { data } = await (await GET(new NextRequest("http://localhost/api/elevage/affinage"))).json()
    expect(data[0]).toMatchObject({ id: "coupe", stockPieces: 3, piecesEntieres: 2, avertissementLait: "Fabriqué avec 2 traites écartées (12,5 L) : vérifiez ce lot avant de le vendre." })
    expect(data[1]).toMatchObject({ id: "sain", piecesEntieres: null, avertissementLait: null })
  })

  // FB-2IIGEK : l'alerte fermée, rien ne disait plus où était parti ce fromage.
  it("garde la liste des sorties d'un lot au lait écarté, épuisé compris", async () => {
    mocks.lotFindMany.mockResolvedValue([
      lot({ id: "parti", mouvements: [{ nbPieces: 4, poidsKg: 0 }], collectes: [{ quantiteLitres: "10" }] }),
      lot({ id: "sain" }),
    ])
    mocks.mouvementFindMany.mockResolvedValue([{ lotFromageId: "parti", date: new Date("2026-10-20T00:00:00Z"), type: "sortie_vente", nbPieces: 4, poidsKg: 0, venteProduitId: null,
      mouvementsCommerciaux: [{ document: null, facture: null, commandeBoutique: { id: 7, numero: "CMD-7", statut: "livree" } }] }])
    const defaut = await (await GET(new NextRequest("http://localhost/api/elevage/affinage"))).json()
    expect(defaut.data).toMatchObject([{ id: "sain", sortiesLaitEcarte: [] }])
    expect(defaut.stats).toMatchObject({ nbLotsMasques: 1, nbLotsMasquesLaitEcarte: 1 })
    const tous = await (await GET(new NextRequest("http://localhost/api/elevage/affinage?inclureEcoules=1"))).json()
    expect(tous.data[0].sortiesLaitEcarte).toEqual([{ origine: "boutique:7", libelle: "commande CMD-7 de la boutique", pieces: 4, kg: 0 }])
    expect(tous.stats.nbLotsMasquesLaitEcarte).toBe(0)
    expect(mocks.mouvementFindMany.mock.calls[0][0].where).toEqual({ userId: "user-1", lotFromageId: { in: ["parti"] } })
  })

  // D37 (2026-11-24) : « DLUO dépassée » s'affichait dès le matin du jour de
  // la DLUO (écart d'instants arrondi vers le bas, sans le fuseau de Paris).
  describe("jours avant l'échéance", () => {
    afterEach(() => { vi.useRealTimers() })

    it("compte 0 le jour de la DLUO et -1 seulement le lendemain", async () => {
      vi.useFakeTimers({ toFake: ["Date"] })
      vi.setSystemTime(new Date("2026-11-24T09:00:00Z"))
      mocks.lotFindMany.mockResolvedValue([
        lot({ id: "jour", dluo: new Date("2026-11-24T00:00:00Z") }),
        lot({ id: "veille", dluo: new Date("2026-11-23T00:00:00Z") }),
        lot({ id: "demain", dlc: new Date("2026-11-25T00:00:00Z") }),
      ])
      const body = await (await GET(new NextRequest("http://localhost/api/elevage/affinage"))).json()
      expect(body.data.map((l: { id: string; joursRestants: number }) => [l.id, l.joursRestants])).toEqual([
        ["jour", 0], ["veille", -1], ["demain", 1],
      ])
    })

    it("reste au jour de Paris en fin de soirée", async () => {
      vi.useFakeTimers({ toFake: ["Date"] })
      // 23:30 UTC le 23 = 00:30 à Paris le 24.
      vi.setSystemTime(new Date("2026-11-23T23:30:00Z"))
      mocks.lotFindMany.mockResolvedValue([lot({ dluo: new Date("2026-11-24T00:00:00Z") })])
      const body = await (await GET(new NextRequest("http://localhost/api/elevage/affinage"))).json()
      expect(body.data[0].joursRestants).toBe(0)
    })
  })
  // Revue du 2026-12-19 : la DLC saisie à la fabrication ou en cave est servie
  // à l'écran (crayon de la colonne Échéance) et prime sur la DLUO.
  describe("date limite servie à l'écran", () => {
    afterEach(() => { vi.useRealTimers() })

    it("la DLC prime, est servie avec la DLUO et compte dans l'alerte à 7 jours", async () => {
      vi.useFakeTimers({ toFake: ["Date"] })
      vi.setSystemTime(new Date("2026-12-19T09:00:00Z"))
      mocks.lotFindMany.mockResolvedValue([
        lot({ id: "frais", dlc: new Date("2026-12-22T00:00:00Z"), dluo: new Date("2027-02-01T00:00:00Z") }),
        lot({ id: "affine", numeroLot: "L-2026-W01-02", dluo: new Date("2027-02-01T00:00:00Z") }),
      ])
      const body = await (await GET(new NextRequest("http://localhost/api/elevage/affinage"))).json()
      const parId = Object.fromEntries(body.data.map((l: { id: string }) => [l.id, l]))
      expect([parId.frais.echeanceType, parId.frais.joursRestants, parId.affine.echeanceType, parId.affine.joursRestants]).toEqual(["DLC", 3, "DLUO", 44])
      expect(parId.frais.dlc).toBe("2026-12-22T00:00:00.000Z")
      expect(parId.frais.dluo).toBe("2027-02-01T00:00:00.000Z")
      expect(body.stats.nbAlerteDlc).toBe(1)
    })
  })
})

// Revue du 2026-12-19 : la cave corrige la date limite par ce PATCH ; passer
// d'une DLC à une DLUO doit écrire la DLUO.
describe("PATCH /api/elevage/affinage — date limite", () => {
  const existant = { id: "lot-1", userId: "user-1", etat: "pret", dateFabrication: new Date("2026-12-10T00:00:00Z"), dlc: new Date("2026-12-24T00:00:00Z"), dluo: null }
  const patch = (corps: object) => PATCH(new NextRequest("http://localhost/api/elevage/affinage", {
    method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: "lot-1", ...corps }),
  }))
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireAuthApi.mockResolvedValue({ error: null, session: { user: { id: "user-1" } } })
    mocks.lotFindFirst.mockResolvedValue(existant)
    mocks.lotUpdate.mockImplementation(async ({ data }: { data: object }) => ({ ...existant, ...data }))
  })

  it("passe d'une DLC à une DLUO", async () => {
    expect((await patch({ dlc: null, dluo: "2027-03-15" })).status).toBe(200)
    expect(mocks.lotUpdate.mock.calls[0][0].data).toEqual({ dlc: null, dluo: new Date("2027-03-15T00:00:00.000Z") })
  })

  it("retire la date limite", async () => {
    expect((await patch({ dlc: null, dluo: null })).status).toBe(200)
    expect(mocks.lotUpdate.mock.calls[0][0].data).toEqual({ dlc: null, dluo: null })
  })

  it("refuse une DLUO antérieure à la fabrication, sans écrire", async () => {
    const res = await patch({ dlc: null, dluo: "2026-12-09" })
    expect(res.status).toBe(422)
    expect((await res.json()).champ).toBe("dluo")
    expect(mocks.lotUpdate).not.toHaveBeenCalled()
  })

  // Revue du 2026-12-19 : une DLC corrigée après le paiement rendait la
  // commande impossible à livrer, sans que rien le dise.
  it("une DLC corrigée et déjà dépassée cite les commandes qui ne peuvent plus partir", async () => {
    mocks.commandesARevoir.mockResolvedValue(["CMD-12", "CMD-14"])
    const res = await patch({ dlc: "2026-12-12", dluo: null })
    expect(res.status).toBe(200)
    expect((await res.json()).commandesARevoir).toEqual(["CMD-12", "CMD-14"])
    expect(mocks.commandesARevoir).toHaveBeenCalledWith(expect.anything(), "user-1", ["lot-1"])
  })

  it("sans DLC dépassée, aucune commande n'est relue", async () => {
    expect((await (await patch({ dlc: null, dluo: null })).json()).commandesARevoir).toEqual([])
    expect(mocks.commandesARevoir).not.toHaveBeenCalled()
  })

  it("la date reste enregistrée quand la lecture des commandes échoue", async () => {
    const journal = vi.spyOn(console, "error").mockImplementation(() => {})
    mocks.commandesARevoir.mockRejectedValue(new Error("base indisponible"))
    const res = await patch({ dlc: "2026-12-12", dluo: null })
    expect(res.status).toBe(200)
    expect((await res.json()).commandesARevoir).toEqual([])
    journal.mockRestore()
  })

  it("un lot écoulé à la main note l'état quitté, un autre choix l'efface", async () => {
    expect((await patch({ etat: "ecoule" })).status).toBe(200)
    expect(mocks.lotUpdate.mock.calls[0][0].data).toEqual({ etat: "ecoule", etatAvantEcoule: "pret" })
    expect((await patch({ etat: "affinage" })).status).toBe(200)
    expect(mocks.lotUpdate.mock.calls[1][0].data).toEqual({ etat: "affinage", etatAvantEcoule: null })
  })
})
