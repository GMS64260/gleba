import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const mocks = vi.hoisted(() => ({
  requireAuthApi: vi.fn(),
  animalFindMany: vi.fn(),
  lotAnimauxFindMany: vi.fn(),
  lotsClosFindMany: vi.fn(),
  collecteFindMany: vi.fn(),
  lotFromageFindMany: vi.fn(),
  venteFindMany: vi.fn(),
  ligneBoutiqueFindMany: vi.fn(),
  sortiesPiecesFindMany: vi.fn(),
  factureFindMany: vi.fn(),
  consommationFindMany: vi.fn(),
  soinFindMany: vi.fn(),
  paieFindMany: vi.fn(),
  reconstituerEffectifsLots: vi.fn(),
  exploitationFindUnique: vi.fn().mockResolvedValue({ regimeTva: 'reel-simplifie' }),
  miroirFindMany: vi.fn(),
}))

vi.mock("@/lib/auth-utils", () => ({ requireAuthApi: mocks.requireAuthApi }))
vi.mock("@/lib/prisma", () => ({
  default: {
    animal: { findMany: mocks.animalFindMany },
    // Lots actifs d'un côté, lots clos dans l'exercice de l'autre.
    lotAnimaux: {
      findMany: (args: { where: { statut: unknown } }) =>
        args.where.statut === "actif" ? mocks.lotAnimauxFindMany(args) : mocks.lotsClosFindMany(args),
    },
    collecteLait: { findMany: mocks.collecteFindMany },
    lotFromage: { findMany: mocks.lotFromageFindMany },
    venteProduit: { findMany: mocks.venteFindMany },
    ligneCommandeBoutique: { findMany: mocks.ligneBoutiqueFindMany },
    mouvementStockCommercial: { findMany: mocks.sortiesPiecesFindMany },
    facture: { findMany: mocks.factureFindMany },
    consommationAliment: { findMany: mocks.consommationFindMany },
    depenseManuelle: { findMany: vi.fn(async () => []) },
    soinAnimal: { findMany: mocks.soinFindMany },
    paieLait: { findMany: mocks.paieFindMany },
    venteManuelle: { findMany: mocks.miroirFindMany },
    regimeTvaPeriode: { findMany: vi.fn().mockResolvedValue([]) },
    exploitation: { findUnique: mocks.exploitationFindUnique },
  },
}))

vi.mock("@/lib/elevage/effectif", () => ({ reconstituerEffectifsLots: mocks.reconstituerEffectifsLots }))

vi.mock("@/lib/elevage/ventes-fromage", () => ({ chargerVentesFromage: async () => [] }))

import { GET } from "./route"

type LotMock = { id: number; quantiteActuelle: number }
/** Effectif reconstitué : le compteur stocké, sauf surcharge par lot. */
const effectifs = (surcharges: Record<number, number> = {}) =>
  mocks.reconstituerEffectifsLots.mockImplementation(async (_userId: string, lots: LotMock[]) =>
    new Map(lots.map((l) => [l.id, { effectifCalcule: surcharges[l.id] ?? l.quantiteActuelle }])),
  )

const especeLait = { production: "lait", productions: ["Lait"] }
const especeViande = { production: "viande", productions: ["Viande"] }

// Ces essais interrogent l'exercice 2026 comme l'exercice en cours : l'horloge y reste. Au 1er janvier
// 2027 la route lisait 2026 comme une année close, par un chemin que ces simulations ne servent pas,
// et trente essais tombaient sans qu'aucune ligne du code ait changé.
beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-11-03T10:00:00Z") }) })
afterEach(() => { vi.useRealTimers() })

describe("GET /api/elevage/economie-lait", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireAuthApi.mockResolvedValue({
      error: null,
      session: { user: { id: "user-1" } },
    })
    mocks.animalFindMany.mockResolvedValue([])
    mocks.lotAnimauxFindMany.mockResolvedValue([])
    mocks.lotsClosFindMany.mockResolvedValue([])
    mocks.collecteFindMany.mockResolvedValue([])
    mocks.lotFromageFindMany.mockResolvedValue([])
    mocks.venteFindMany.mockResolvedValue([])
    mocks.ligneBoutiqueFindMany.mockResolvedValue([])
    mocks.sortiesPiecesFindMany.mockResolvedValue([])
    mocks.factureFindMany.mockResolvedValue([])
    mocks.consommationFindMany.mockResolvedValue([])
    mocks.soinFindMany.mockResolvedValue([])
    mocks.paieFindMany.mockResolvedValue([])
    mocks.miroirFindMany.mockResolvedValue([])
    effectifs()
  })

  // Revue du 2026-12-19 : deux paies de 501 € HT affichaient
  // 1 057,11 € contre 1 057,12 € au FEC, qui arrondit chaque écriture.
  it.each([
    ["écritures d'avant l'arrondi", [{ sourceId: 202601, montant: 528.555 }, { sourceId: 202602, montant: 528.555 }], "reel-simplifie", 1057.12],
    ["sans écriture, au réel", [], "reel-simplifie", 1057.12],
    ["sans écriture, en franchise", [], "franchise-293b", 1002],
  ])("arrondit chaque paie au centime : %s", async (_cas, miroirs, regimeTva, attendu) => {
    mocks.exploitationFindUnique.mockResolvedValueOnce({ regimeTva })
    mocks.paieFindMany.mockResolvedValue([1, 2].map((mois) => ({ annee: 2026, mois, litres: 1000, montantHT: 501 })))
    mocks.miroirFindMany.mockResolvedValue(miroirs)
    const json = await (await GET(new NextRequest("http://localhost/api/elevage/economie-lait?annee=2026"))).json()
    expect(json.valorisation.laitLivre).toBe(attendu)
  })

  // Revue du 2026-12-19 : le lait cru livré par bon puis facturé ne figurait
  // ni dans les litres vendus, ni dans les recettes.
  it("compte le lait cru livré par bon et facturé, et nomme une pièce écartée", async () => {
    mocks.collecteFindMany.mockResolvedValue([{ animalId: 1, lotId: null, date: new Date("2026-12-04T06:00:00Z"), quantiteLitres: 10, ecarteAttente: false, lotFromageId: null }])
    mocks.sortiesPiecesFindMany.mockResolvedValue([{ id: "m1", date: new Date("2026-12-04T09:00:00Z"), quantite: 3, laitCruLitres: 1, retour: null }])
    const facture = {
      id: 5, numero: "FA-2026-005", type: "facture", statut: "emise", date: new Date("2026-12-05T10:00:00Z"), totalTTC: 16, emetteurSnapshot: { devise: "EUR" },
      mouvementsStock: [{ ligneDocument: { montantTTC: 6 }, ligneFacture: null }],
      avoirsLies: [{ id: 6, numero: "AV-2026-001", statut: "emise", date: new Date("2026-12-10T10:00:00Z"), totalTTC: 2 }],
    }
    mocks.factureFindMany.mockResolvedValue([facture])
    const json = await (await GET(new NextRequest("http://localhost/api/elevage/economie-lait?annee=2026"))).json()

    expect(json.production.litresVendusCru).toBe(3)
    expect(json.valorisation.laitCru).toBe(6)
    expect(json.piecesEcartees).toEqual([expect.objectContaining({ factureId: 6, type: "avoir", typesFromage: [] })])
  })

  it("FB-XC9SF2 : un avoir sur une vente directe facturée baisse la recette, pas les litres", async () => {
    mocks.venteFindMany.mockResolvedValue([{ type: "lait", quantite: 10, unite: "L", prixTotal: 20, lotFromageId: null }])
    mocks.factureFindMany.mockResolvedValue([{
      id: 5, numero: "FA-2026-005", type: "facture", statut: "emise", date: new Date("2026-12-05T10:00:00Z"), totalTTC: 20, emetteurSnapshot: { devise: "EUR" },
      mouvementsStock: [], ventesProduits: [{ prixTotal: 20 }],
      avoirsLies: [{ id: 6, numero: "AV-2026-001", statut: "emise", date: new Date("2026-12-10T10:00:00Z"), totalTTC: 5 }],
    }])
    const json = await (await GET(new NextRequest("http://localhost/api/elevage/economie-lait?annee=2026"))).json()
    expect(json.valorisation.laitCru).toBe(15)
    expect(json.indicateurs.valorisation).toBe(15)
    expect(json.production.litresVendusCru).toBe(10)
    expect(json.piecesEcartees).toEqual([])
  })

  // Revue 2026-10-20 — le prorata des têtes laitières lit l'effectif
  // reconstitué (écran Lots), pas le compteur stocké qui dérive.
  it("compte les lots à leur effectif reconstitué, pas au compteur stocké", async () => {
    mocks.lotAnimauxFindMany.mockResolvedValue([
      { id: 58, quantiteInitiale: 2, quantiteActuelle: 5, especeAnimale: especeLait },
      { id: 59, quantiteInitiale: 6, quantiteActuelle: 6, especeAnimale: especeViande },
    ])
    effectifs({ 58: 4 })

    const response = await GET(new NextRequest("http://localhost/api/elevage/economie-lait?annee=2026"))
    const json = await response.json()

    expect(mocks.reconstituerEffectifsLots).toHaveBeenCalledWith("user-1", expect.any(Array))
    expect(json.methode.tetesLaitieres).toBe(4)
    expect(json.methode.tetesTotales).toBe(10)
  })

  // Ticket cmsoga3zp — les animaux nominatifs rattachés à un lot étaient
  // comptés deux fois (une fois via animaux.length, une fois via la
  // quantiteActuelle du lot) : « 8/102 » au lieu de 4/98.
  it("ne compte pas deux fois les animaux nominatifs rattachés à un lot", async () => {
    mocks.animalFindMany.mockResolvedValue([
      { id: 1, lotId: 58, statut: "actif", especeAnimale: especeLait },
      { id: 2, lotId: 58, statut: "actif", especeAnimale: especeLait },
      { id: 3, lotId: 58, statut: "actif", especeAnimale: especeLait },
      { id: 4, lotId: 58, statut: "actif", especeAnimale: especeLait },
    ])
    mocks.lotAnimauxFindMany.mockResolvedValue([
      { id: 58, quantiteActuelle: 4, especeAnimale: especeLait },
      { id: 59, quantiteActuelle: 94, especeAnimale: especeViande },
    ])

    const response = await GET(new NextRequest("http://localhost/api/elevage/economie-lait?annee=2026"))
    const json = await response.json()

    expect(response.status).toBe(200)
    expect(json.methode.tetesLaitieres).toBe(4)
    expect(json.methode.tetesTotales).toBe(98)
  })

  it("compte une fois les animaux hors lot, en plus des effectifs de lots", async () => {
    mocks.animalFindMany.mockResolvedValue([
      { id: 1, lotId: 58, statut: "actif", especeAnimale: especeLait },
      { id: 5, lotId: null, statut: "actif", especeAnimale: especeLait },
      { id: 6, lotId: null, statut: "actif", especeAnimale: especeViande },
    ])
    mocks.lotAnimauxFindMany.mockResolvedValue([
      { id: 58, quantiteActuelle: 3, especeAnimale: especeLait },
    ])

    const response = await GET(new NextRequest("http://localhost/api/elevage/economie-lait?annee=2026"))
    const json = await response.json()

    expect(response.status).toBe(200)
    // 3 têtes du lot laitier + la femelle laitière hors lot (l'animal #1 est
    // déjà dans la quantiteActuelle du lot 58).
    expect(json.methode.tetesLaitieres).toBe(4)
    // + l'animal viande hors lot.
    expect(json.methode.tetesTotales).toBe(5)
  })

  // Revue du 2026-10-29 — seuls les animaux actifs étaient lus : la ration
  // d'une laitière vendue en cours d'année, sans collecte cette année-là,
  // n'était plus affectée au lait (prorata avant fdd9a06, 0 € depuis).
  it("affecte au lait la consommation d'une laitière sortie pendant l'exercice", async () => {
    type Fiche = { id: number; lotId: null; statut: string; dateSortie: Date | null; especeAnimale: typeof especeLait }
    const fiches: Fiche[] = [
      { id: 1, lotId: null, statut: "actif", dateSortie: null, especeAnimale: especeLait },
      { id: 2, lotId: null, statut: "vendu", dateSortie: new Date(2026, 4, 15), especeAnimale: especeLait },
      { id: 3, lotId: null, statut: "vendu", dateSortie: new Date(2025, 4, 15), especeAnimale: especeLait },
    ]
    // Le `where` de la route est réellement appliqué.
    const retenue = (where: Record<string, unknown>, a: Fiche): boolean => {
      if (Array.isArray(where.OR)) return where.OR.some((clause: Record<string, unknown>) => retenue(clause, a))
      if (where.statut !== undefined && a.statut !== where.statut) return false
      const sortie = where.dateSortie as { gte?: Date } | undefined
      if (sortie?.gte && !(a.dateSortie && a.dateSortie >= sortie.gte)) return false
      return true
    }
    mocks.animalFindMany.mockImplementation(async ({ where }: { where: Record<string, unknown> }) =>
      fiches.filter((a) => retenue(where, a)),
    )
    mocks.consommationFindMany.mockResolvedValue([
      { quantite: 10, lotId: null, animalId: 2, aliment: { prix: 0.5, userStocks: [] } },
    ])

    const json = await (await GET(new NextRequest("http://localhost/api/elevage/economie-lait?annee=2026"))).json()

    expect(json.couts.alimentaire).toBe(5)
    // Le prorata des charges globales reste sur les têtes présentes.
    expect(json.methode).toMatchObject({ tetesLaitieres: 1, tetesTotales: 1 })
  })

  // Revue du 2026-10-29 — un lot laitier clos dans l'année (ici par son
  // dernier abattage, sans date de réforme) tombait à 0 € : seuls les lots
  // actifs étaient lus.
  it("garde la ration d'un lot laitier clos en mai jusqu'à sa clôture, lot actif inchangé", async () => {
    mocks.lotAnimauxFindMany.mockResolvedValue([
      { id: 58, quantiteInitiale: 4, quantiteActuelle: 4, especeAnimale: especeLait },
    ])
    mocks.lotsClosFindMany.mockResolvedValue([
      {
        id: 70,
        dateReforme: null,
        especeAnimale: especeLait,
        abattages: [{ date: new Date("2026-05-12T00:00:00.000Z") }],
        animaux: [{ dateSortie: new Date("2026-04-02T00:00:00.000Z") }],
      },
    ])
    const ration = (lotId: number, jour: string, quantite: number) => ({
      quantite, date: new Date(`${jour}T00:00:00.000Z`), lotId, animalId: null, aliment: { prix: 1, userStocks: [] },
    })
    mocks.consommationFindMany.mockResolvedValue([
      ration(70, "2026-03-10", 100), // avant la clôture
      ration(70, "2026-05-12", 20), // le jour du dernier abattage
      ration(70, "2026-06-01", 7), // après : hors du lot
      ration(58, "2026-01-15", 30), // lot actif, toute l'année
      ration(58, "2026-11-20", 40),
    ])
    mocks.soinFindMany.mockResolvedValue([
      { cout: 15, date: new Date("2026-02-01T00:00:00.000Z"), animalId: null, lotId: 70 },
      { cout: 9, date: new Date("2026-08-01T00:00:00.000Z"), animalId: null, lotId: 70 },
    ])

    const json = await (await GET(new NextRequest("http://localhost/api/elevage/economie-lait?annee=2026"))).json()

    expect(mocks.lotsClosFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ userId: "user-1", statut: { not: "actif" } }) }),
    )
    expect(json.couts.alimentaire).toBe(100 + 20 + 30 + 40)
    expect(json.couts.sanitaire).toBe(15)
    // Le prorata des charges globales reste sur les têtes présentes.
    expect(json.methode).toMatchObject({ tetesLaitieres: 4, tetesTotales: 4 })
  })

  it("préfère la date de réforme saisie et laisse à 0 € un lot clos sans date fiable", async () => {
    mocks.lotsClosFindMany.mockResolvedValue([
      {
        id: 71,
        dateReforme: new Date("2026-05-31T09:30:00.000Z"),
        especeAnimale: especeLait,
        abattages: [{ date: new Date("2026-05-10T00:00:00.000Z") }],
        animaux: [],
      },
      // Clos par des pertes non datées (forçage) : comportement antérieur.
      { id: 72, dateReforme: null, especeAnimale: especeLait, abattages: [], animaux: [] },
    ])
    const ration = (lotId: number, jour: string, quantite: number) => ({
      quantite, date: new Date(`${jour}T00:00:00.000Z`), lotId, animalId: null, aliment: { prix: 1, userStocks: [] },
    })
    mocks.consommationFindMany.mockResolvedValue([
      ration(71, "2026-05-20", 11), // après le dernier abattage, avant la réforme
      ration(71, "2026-06-02", 5),
      ration(72, "2026-03-01", 50),
    ])

    const json = await (await GET(new NextRequest("http://localhost/api/elevage/economie-lait?annee=2026"))).json()

    expect(json.couts.alimentaire).toBe(11)
  })
})
