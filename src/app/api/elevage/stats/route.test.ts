/**
 * Revue 2026-10-20 — Élevage > Tableau de bord, « Répartition par espèce » :
 * la part des lots lisait la somme des compteurs stockés `quantiteActuelle`,
 * qui dérive (la mort d'une fiche rattachée ne le décrémente pas), et les
 * fiches rattachées s'y ajoutaient alors que l'effectif du lot les compte.
 * Démo : Pintade perle 5 au lieu de 4 (lot 71), Chèvre Alpine 8 au lieu de 4
 * (lot 58, quatre fiches nominatives). La part d'un lot est désormais sa part
 * collective reconstituée, comme les ateliers de l'économie de l'élevage.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const mocks = vi.hoisted(() => ({
  requireAuthApi: vi.fn(),
  lotFindMany: vi.fn(),
  animalGroupBy: vi.fn(),
  animalCount: vi.fn(),
  especeFindMany: vi.fn(),
  reconstituerEffectifsLots: vi.fn(),
  oeufsAggregate: vi.fn().mockResolvedValue({ _sum: {}, _count: 0 }),
  queryRaw: vi.fn().mockResolvedValue([]),
  ventesAggregate: vi.fn().mockResolvedValue({ _sum: {}, _count: 0 }),
  ventesFindMany: vi.fn().mockResolvedValue([]),
  avoirs: vi.fn().mockResolvedValue([]),
  aggregatVide: () => vi.fn().mockResolvedValue({ _sum: {}, _count: 0 }),
}))

vi.mock("@/lib/auth-utils", () => ({ requireAuthApi: mocks.requireAuthApi }))
vi.mock("@/lib/elevage/effectif", () => ({ reconstituerEffectifsLots: mocks.reconstituerEffectifsLots }))
vi.mock("@/lib/elevage/pondeuses-datees.server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/elevage/pondeuses-datees.server")>()),
  pondeusesParJour: vi.fn(async (_userId: string, jours: string[]) => jours.map((jour) => ({ jour, total: 0, especes: [] }))),
}))
vi.mock("@/lib/elevage/effectif-au-jour.server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/elevage/effectif-au-jour.server")>()),
  chargerCheptelAuJour: vi.fn().mockResolvedValue({ lots: [], animaux: [], total: 0 }),
}))
vi.mock("@/lib/elevage/stock-oeufs-lots", () => ({
  computeStockOeufsParLots: vi.fn().mockResolvedValue({ stats: { commercialisables: 0 } }),
}))
vi.mock("@/lib/stocks-helpers", () => ({
  calculerStockOeufs: vi.fn().mockResolvedValue({
    stockNet: 0,
    detail: { produits: 0, casses: 0, sales: 0, vendus: 0, autresSorties: 0 },
  }),
}))
vi.mock("@/lib/prisma", () => ({
  default: {
    animal: { count: mocks.animalCount, groupBy: mocks.animalGroupBy, findMany: vi.fn().mockResolvedValue([]) },
    lotAnimaux: { findMany: mocks.lotFindMany, count: vi.fn().mockResolvedValue(0) },
    mouvementEffectifLot: { findMany: async () => [] },
    productionOeuf: { aggregate: mocks.oeufsAggregate },
    venteProduit: { aggregate: mocks.ventesAggregate, findMany: mocks.ventesFindMany },
    facture: { findMany: mocks.avoirs },
    livraisonLait: { findMany: vi.fn().mockResolvedValue([]) },
    ligneCommandeBoutique: { findMany: vi.fn().mockResolvedValue([]) },
    mouvementStockCommercial: { findMany: vi.fn().mockResolvedValue([]) },
    abattage: { aggregate: mocks.aggregatVide() },
    userStockAliment: { count: vi.fn().mockResolvedValue(0), findMany: vi.fn().mockResolvedValue([]) },
    consommationAliment: { aggregate: mocks.aggregatVide() },
    especeAnimale: { findMany: mocks.especeFindMany },
    collecteLait: { aggregate: mocks.aggregatVide(), findMany: vi.fn().mockResolvedValue([]) },
    lotFromage: { aggregate: mocks.aggregatVide(), findMany: vi.fn().mockResolvedValue([]) },
    $queryRaw: mocks.queryRaw,
  },
}))

import { GET } from "./route"

// Ces essais interrogent l'exercice 2026 comme l'exercice en cours : l'horloge y reste. Au 1er janvier
// 2027 la route lisait 2026 comme une année close, par un chemin que ces simulations ne servent pas,
// et trente essais tombaient sans qu'aucune ligne du code ait changé.
beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-11-03T10:00:00Z") }) })
afterEach(() => { vi.useRealTimers() })

describe("GET /api/elevage/stats — répartition par espèce", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireAuthApi.mockResolvedValue({ error: null, session: { user: { id: "user-1" } } })
  })

  it("compte chaque lot pour sa part collective reconstituée, pas son compteur stocké", async () => {
    const pintades = { id: 71, especeAnimaleId: "pintade", quantiteInitiale: 2, quantiteActuelle: 5 }
    const chevres = { id: 58, especeAnimaleId: "chevre", quantiteInitiale: 4, quantiteActuelle: 4 }
    // Premier appel : lots actifs ; second : lots pondeurs (non utilisés ici).
    mocks.lotFindMany.mockImplementation(async ({ where }: { where: Record<string, unknown> }) =>
      where.especeAnimale ? [] : [pintades, chevres],
    )
    mocks.reconstituerEffectifsLots.mockResolvedValue(new Map([
      [71, { effectifCalcule: 4, nominatifsActifs: 0, effectifCollectif: 4 }],
      [58, { effectifCalcule: 4, nominatifsActifs: 4, effectifCollectif: 0 }],
    ]))
    // Les quatre chèvres du lot 58 sont des fiches actives rattachées.
    mocks.animalGroupBy.mockResolvedValue([{ especeAnimaleId: "chevre", _count: 4 }])
    mocks.animalCount.mockImplementation(async ({ where }: { where: Record<string, unknown> }) =>
      where.statut === "actif" ? ("OR" in where ? 0 : 4) : 0,
    )
    mocks.especeFindMany.mockResolvedValue([
      { id: "pintade", nom: "Pintade perle", couleur: null, production: "mixte", productions: [] },
      { id: "chevre", nom: "Chèvre Alpine", couleur: null, production: "lait", productions: [] },
    ])

    const res = await GET(new NextRequest("http://localhost/api/elevage/stats?annee=2026"))
    const json = await res.json()

    expect(res.status).toBe(200)
    expect(mocks.reconstituerEffectifsLots).toHaveBeenCalledTimes(1)
    expect(mocks.reconstituerEffectifsLots).toHaveBeenCalledWith("user-1", [pintades, chevres])
    const parEspece = Object.fromEntries(
      json.animauxParType.map((e: { nom: string; count: number }) => [e.nom, e.count]),
    )
    // Avant : Pintade perle 5 (compteur), Chèvre Alpine 8 (4 fiches + compteur 4).
    expect(parEspece).toEqual({ "Pintade perle": 4, "Chèvre Alpine": 4 })
    // La répartition retombe sur le total du cheptel de la même tuile.
    expect(json.stats.animauxTotal).toBe(8)
  })

  // Revue du 2026-10-29 — numérateur et dénominateur sur les mêmes fiches :
  // les pertes d'un lot (simple baisse de son compteur) ne sont pas des morts
  // datées, ses têtes ne diluent plus le taux ni l'alerte « > 5 % ».
  it("rapporte les fiches mortes de l'année aux seules fiches, pas aux têtes des lots", async () => {
    const poules = { id: 80, especeAnimaleId: "poule", quantiteInitiale: 100, quantiteActuelle: 100 }
    mocks.lotFindMany.mockImplementation(async ({ where }: { where: Record<string, unknown> }) =>
      where.especeAnimale ? [] : [poules],
    )
    mocks.reconstituerEffectifsLots.mockResolvedValue(new Map([
      [80, { effectifCalcule: 100, nominatifsActifs: 0, effectifCollectif: 100 }],
    ]))
    mocks.animalGroupBy.mockResolvedValue([{ especeAnimaleId: "chevre", _count: 6 }])
    // Six chèvres actives hors lot ; une septième morte en mai.
    mocks.animalCount.mockImplementation(async ({ where }: { where: Record<string, unknown> }) =>
      where.statut === "actif" ? 6 : where.statut === "mort" ? 1 : 0,
    )
    mocks.especeFindMany.mockResolvedValue([
      { id: "poule", nom: "Poule pondeuse", couleur: null, production: "oeufs", productions: [] },
      { id: "chevre", nom: "Chèvre Alpine", couleur: null, production: "lait", productions: [] },
    ])

    const json = await (await GET(new NextRequest("http://localhost/api/elevage/stats?annee=2026"))).json()

    expect(json.stats).toMatchObject({ animauxTotal: 106, mortaliteAnnee: 1, tauxMortalite: 14.3 })
  })

  it("exclut une ponte future du total annuel et du graphique mensuel", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-11-03T10:00:00Z"))
    try {
      mocks.lotFindMany.mockResolvedValue([])
      mocks.animalCount.mockResolvedValue(0)
      mocks.animalGroupBy.mockResolvedValue([])
      mocks.especeFindMany.mockResolvedValue([])
      mocks.reconstituerEffectifsLots.mockResolvedValue(new Map())
      const pontes = [
        { date: new Date("2026-11-03"), quantite: 20 },
        { date: new Date("2026-11-28"), quantite: 44 },
      ]
      const somme = (debut: Date, fin: Date) => pontes
        .filter(p => p.date >= debut && p.date <= fin).reduce((n, p) => n + p.quantite, 0)
      mocks.oeufsAggregate.mockImplementation(async ({ where }) => ({
        _sum: { quantite: somme(where.date.gte, where.date.lte) },
      }))
      mocks.queryRaw.mockImplementation(async (sql: TemplateStringsArray, ...values: unknown[]) => {
        if (!sql.join('').includes('FROM production_oeufs')) return []
        const dates = values.filter((v): v is Date => v instanceof Date)
        return [{ mois: 11, total: BigInt(somme(dates[0], dates[1])) }]
      })
      const json = await (await GET(new NextRequest("http://localhost/api/elevage/stats?annee=2026"))).json()
      expect(json.stats.productionOeufsAnnee).toBe(20)
      expect(json.productionOeufsMois).toEqual([{ mois: 11, total: 20 }])
    } finally {
      vi.useRealTimers()
    }
  })
})

describe("GET /api/elevage/stats — comparaison avec l'année précédente", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireAuthApi.mockResolvedValue({ error: null, session: { user: { id: "user-1" } } })
    mocks.lotFindMany.mockResolvedValue([])
    mocks.animalGroupBy.mockResolvedValue([])
    mocks.animalCount.mockResolvedValue(0)
    mocks.especeFindMany.mockResolvedValue([])
    mocks.reconstituerEffectifsLots.mockResolvedValue(new Map())
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(2027, 0, 5, 10) })
  })
  afterEach(() => vi.useRealTimers())

  const bornesN1 = async (annee: number) => {
    expect((await GET(new NextRequest(`http://localhost/api/elevage/stats?annee=${annee}`))).status).toBe(200)
    // Second appel de chaque agrégat : l'année précédente.
    return [mocks.oeufsAggregate, mocks.ventesAggregate].map((m) => m.mock.calls[1][0].where.date)
  }

  it("s'arrête au même jour pour l'année en cours : le 5 janvier, 2026 n'est pas comptée en entier", async () => {
    for (const { gte, lte } of await bornesN1(2027)) {
      expect(gte).toEqual(new Date(2026, 0, 1))
      expect(lte).toEqual(new Date(2026, 0, 5, 23, 59, 59, 999))
    }
  })

  it("prend l'année précédente entière pour une année passée", async () => {
    for (const { lte } of await bornesN1(2026)) expect(lte).toEqual(new Date(2025, 11, 31, 23, 59, 59, 999))
  })
})

// Fiche du 2026-12-31 : 24,09 € et 5,48 € de miel facturés, la seconde vente créditée en entier par deux
// avoirs ; le tableau de bord gardait 29,57 €.
describe("GET /api/elevage/stats — chiffre d'affaires net des avoirs", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireAuthApi.mockResolvedValue({ error: null, session: { user: { id: "user-1" } } })
    mocks.lotFindMany.mockResolvedValue([])
    mocks.animalGroupBy.mockResolvedValue([])
    mocks.animalCount.mockResolvedValue(0)
    mocks.especeFindMany.mockResolvedValue([])
    mocks.reconstituerEffectifsLots.mockResolvedValue(new Map())
  })
  afterEach(() => {
    mocks.ventesAggregate.mockResolvedValue({ _sum: {}, _count: 0 })
    mocks.ventesFindMany.mockResolvedValue([])
    mocks.avoirs.mockResolvedValue([])
  })

  const lire = async () => (await GET(new NextRequest("http://localhost/api/elevage/stats?annee=2026"))).json()
  const miel = (id: number, prixTotal: number) => ({ id, factureId: 100 + id, type: "miel", date: new Date(2026, 0, 10 + id), prixTotal })

  it("déduit les avoirs du total de l'année et du graphique, et le dit", async () => {
    mocks.ventesAggregate.mockImplementation(async ({ where }: { where: { date: { gte: Date } } }) =>
      where.date.gte.getFullYear() === 2026 ? { _sum: { prixTotal: 29.57 }, _count: 2 } : { _sum: {}, _count: 0 })
    mocks.ventesFindMany.mockImplementation(async ({ where }: { where: { date: { gte: Date } } }) =>
      where.date.gte.getFullYear() === 2026 ? [miel(1, 24.09), miel(2, 5.48)] : [])
    mocks.avoirs.mockResolvedValue([{ factureOrigineId: 102, totalTTC: 1.83 }, { factureOrigineId: 102, totalTTC: 3.65 }])
    const json = await lire()
    expect([json.stats.ventesAnnee, json.stats.avoirsVentesAnnee, json.stats.nbVentes]).toEqual([24.09, 5.48, 2])
    expect(JSON.stringify(json.ventesParCategorie.mois[0])).toContain("24.09")
    expect(JSON.stringify(json.ventesParCategorie)).not.toContain("29.57")
  })

  it("sans avoir, le total reste celui des ventes", async () => {
    mocks.ventesAggregate.mockResolvedValue({ _sum: { prixTotal: 29.57 }, _count: 2 })
    mocks.ventesFindMany.mockResolvedValue([miel(1, 24.09), miel(2, 5.48)])
    const json = await lire()
    expect([json.stats.ventesAnnee, json.stats.avoirsVentesAnnee]).toEqual([29.57, 0])
  })
})
