import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  productionFindMany: vi.fn(),
  soinFindMany: vi.fn(),
  animalFindFirst: vi.fn(),
  animalFindMany: vi.fn(),
}))

vi.mock("@/lib/prisma", () => ({
  default: {
    productionOeuf: { findMany: mocks.productionFindMany },
    soinAnimal: { findMany: mocks.soinFindMany },
    blocageLot: { findMany: async () => [] },
    animal: { findFirst: mocks.animalFindFirst, findMany: mocks.animalFindMany },
  },
}))

import { computeStockOeufsParLots } from "./stock-oeufs-lots"

const ponte = (id: number, date: string, lotId: number | null = 54, animalId: number | null = null) => ({
  id,
  date: new Date(date),
  lotId,
  animalId,
  quantite: 12,
  casses: 0,
  sales: 0,
  calibre: null,
  lot: lotId != null ? { id: lotId, nom: "Pondeuses 2026" } : null,
  mouvementsStock: [],
})

// Preuve du ticket cmsoeyhs5 : Dectomax fait sur le lot 54, fin d'attente
// œufs au 2026-09-04 — une ponte du 11/08 était « commercialisable ».
const soinLot54 = (overrides: Record<string, unknown> = {}) => ({
  date: new Date("2026-08-01T00:00:00Z"),
  finAttenteOeufs: new Date("2026-09-04T00:00:00Z"),
  animalId: null,
  lotId: 54,
  ...overrides,
})

describe("stock d'œufs par lots — délai d'attente vétérinaire (cmsoeyhs5)", () => {
  const now = new Date("2026-08-11T12:00:00Z")

  beforeEach(() => {
    vi.clearAllMocks()
    mocks.soinFindMany.mockResolvedValue([])
    mocks.animalFindFirst.mockResolvedValue(null)
    mocks.animalFindMany.mockResolvedValue([])
  })

  it('explique tous les flux, conserve les lots épuisés au bilan et signale les ventes futures déjà déduites', async () => {
    mocks.productionFindMany.mockResolvedValue([
      { ...ponte(1, '2050-04-01T12:00:00Z'), quantite: 100, casses: 2, mouvementsStock: [{ id: 'epuise', date: new Date('2050-04-02T12:00:00Z'), type: 'vente', quantite: 98 }] },
      { ...ponte(2, '2050-04-02T12:00:00Z'), quantite: 50, casses: 3, mouvementsStock: [{ id: 'futur', date: new Date('2050-04-11T12:00:00Z'), type: 'vente', quantite: 12 }] },
      { ...ponte(3, '2050-04-11T12:00:00Z'), quantite: 20 },
    ])
    const stock = await computeStockOeufsParLots('ferme-fictive', new Date('2050-04-10T12:00:00Z'))
    expect(stock.bilan).toMatchObject({ pondus: 150, casses: 5, sorties: 110, stockPhysique: 35, ecartPlancher: 0 })
    expect(stock.bilanLotsActifs).toMatchObject({ pondus: 50, casses: 3, sorties: 12, stockPhysique: 35 })
    expect(stock.bilanPontes21Jours).toMatchObject({ pondus: 150, casses: 5, stockPhysique: 35 })
    expect(stock.stats).toMatchObject({ sortiesVentesFutures: 12, aVenir: 20, stockPhysique: 35 })
    expect(stock.data[0]).toMatchObject({ quantiteInitiale: 50, casses: 3, sales: 0, restant: 35 })
    expect(mocks.productionFindMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { userId: 'ferme-fictive' },
      include: expect.objectContaining({ mouvementsStock: expect.objectContaining({ where: { userId: 'ferme-fictive' } }) }),
    }))
  })

  it("bloque une ponte pendant le délai d'attente œufs d'un soin fait sur le lot", async () => {
    mocks.productionFindMany.mockResolvedValue([ponte(1, "2026-08-11T00:00:00Z")])
    mocks.soinFindMany.mockResolvedValue([soinLot54()])

    const stock = await computeStockOeufsParLots("user-1", now)

    expect(stock.data).toHaveLength(1)
    expect(stock.data[0].statut).toBe("bloque_attente_veto")
    expect(stock.data[0].remiseEnVente?.toISOString().slice(0, 10)).toBe("2026-09-05")
    expect(stock.stats.commercialisables).toBe(0)
    expect(stock.stats.bloquesVeto).toBe(12)
    expect(stock.stats.stockPhysique).toBe(12)
  })

  it("laisse commercialisable une ponte postérieure à finAttenteOeufs", async () => {
    mocks.productionFindMany.mockResolvedValue([ponte(2, "2026-08-08T00:00:00Z")])
    mocks.soinFindMany.mockResolvedValue([soinLot54({
      date: new Date("2026-07-28T00:00:00Z"),
      finAttenteOeufs: new Date("2026-08-05T00:00:00Z"),
    })])

    const stock = await computeStockOeufsParLots("user-1", now)

    expect(stock.data[0].statut).toBe("commercialisable")
    expect(stock.data[0].remiseEnVente).toBeNull()
    expect(stock.stats.commercialisables).toBe(12)
    expect(stock.stats.bloquesVeto).toBe(0)
  })

  // Ticket cmv9dy2ow : le 15/10, des pontes du 10/10 sous un délai fini le
  // 13/10 s'affichaient « vendables dès le 14/10 ». Elles restent écartées
  // après la fin du délai, et le lot porte la fin du délai qui les a écartées.
  it("garde écartée une ponte faite pendant le délai une fois le délai passé", async () => {
    mocks.productionFindMany.mockResolvedValue([ponte(3, "2026-10-10T00:00:00Z")])
    mocks.soinFindMany.mockResolvedValue([soinLot54({
      date: new Date("2026-10-10T00:00:00Z"),
      finAttenteOeufs: new Date("2026-10-13T00:00:00Z"),
    })])

    const stock = await computeStockOeufsParLots("user-1", new Date("2026-10-15T12:00:00Z"))

    expect(stock.data[0].statut).toBe("bloque_attente_veto")
    expect(stock.data[0].finAttenteVeto?.toISOString().slice(0, 10)).toBe("2026-10-13")
    expect(stock.stats.commercialisables).toBe(0)
    expect(stock.stats.bloquesVeto).toBe(12)
  })

  it("ignore les soins non faits : le filtre fait=true est poussé dans la requête", async () => {
    mocks.productionFindMany.mockResolvedValue([ponte(3, "2026-08-11T00:00:00Z")])

    const stock = await computeStockOeufsParLots("user-1", now)

    expect(stock.data[0].statut).toBe("commercialisable")
    expect(mocks.soinFindMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        userId: "user-1",
        fait: true,
        finAttenteOeufs: expect.objectContaining({ not: null }),
      }),
    }))
  })

  it("bloque la ponte du lot quand le soin vise un animal membre du lot", async () => {
    mocks.productionFindMany.mockResolvedValue([ponte(4, "2026-08-11T00:00:00Z")])
    mocks.soinFindMany.mockResolvedValue([soinLot54({ lotId: null, animalId: 9 })])
    // ciblesAffectees : l'animal 9 appartient au lot 54.
    mocks.animalFindFirst.mockResolvedValue({ lotId: 54 })

    const stock = await computeStockOeufsParLots("user-1", now)

    expect(stock.data[0].statut).toBe("bloque_attente_veto")
    expect(stock.stats.bloquesVeto).toBe(12)
  })

  it("garde « périmé » terminal même sous délai vétérinaire", async () => {
    mocks.productionFindMany.mockResolvedValue([ponte(5, "2026-08-02T00:00:00Z")])
    mocks.soinFindMany.mockResolvedValue([soinLot54()])

    const stock = await computeStockOeufsParLots("user-1", new Date("2026-09-15T00:00:00Z"))

    expect(stock.data[0].statut).toBe("perime")
    expect(stock.stats.perimes).toBe(12)
    expect(stock.stats.bloquesVeto).toBe(0)
  })
})

// Revue du 2026-11-01 — une ponte datée de la fin du mois était comptée
// commercialisable dès le 1er : stock et valorisation étaient surestimés.
describe("stock d'œufs par lots — pontes futures (revue 2026-11-01)", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.soinFindMany.mockResolvedValue([])
    mocks.animalFindFirst.mockResolvedValue(null)
    mocks.animalFindMany.mockResolvedValue([])
  })

  it("exclut du stock à date une ponte datée après aujourd'hui et la signale", async () => {
    mocks.productionFindMany.mockResolvedValue([
      ponte(10, "2026-10-30T00:00:00Z"),
      ponte(11, "2026-11-28T00:00:00Z"),
    ])

    const stock = await computeStockOeufsParLots("user-1", new Date("2026-11-01T10:00:00Z"))

    expect(stock.data.map((lot) => lot.id)).toEqual([10])
    expect(stock.stats.commercialisables).toBe(12)
    expect(stock.stats.stockPhysique).toBe(12)
    expect(stock.stats.aVenir).toBe(12)
    expect(stock.pontesFutures).toEqual([
      expect.objectContaining({ id: 11, oeufs: 12, datePonte: new Date("2026-11-28T00:00:00Z") }),
    ])
  })

  it("garde une ponte du jour même saisie avant minuit (heure de Paris)", async () => {
    // 2026-11-01 23:30 à Paris = 22:30 UTC ; ponte datée du jour civil.
    mocks.productionFindMany.mockResolvedValue([ponte(12, "2026-11-01T00:00:00Z")])

    const stock = await computeStockOeufsParLots("user-1", new Date("2026-11-01T22:30:00Z"))

    expect(stock.stats.commercialisables).toBe(12)
    expect(stock.stats.aVenir).toBe(0)
  })

  it("ne croise pas les pontes futures avec les délais vétérinaires", async () => {
    mocks.productionFindMany.mockResolvedValue([ponte(13, "2026-11-28T00:00:00Z")])

    const stock = await computeStockOeufsParLots("user-1", new Date("2026-11-01T10:00:00Z"))

    expect(stock.data).toHaveLength(0)
    expect(mocks.soinFindMany).not.toHaveBeenCalled()
  })
})
