/**
 * Liste des récoltes de la ruche coupée à 200 par année sans le dire
 * (défaut ouvert de Gleba-motifs-bugs) : le nombre réel est exposé et
 * `limit = null` rend toute l'année.
 */
import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  findMany: vi.fn(),
  groupBy: vi.fn(),
  blocages: vi.fn(),
}))

vi.mock("@/lib/prisma", () => ({
  default: { productionRuche: { findMany: mocks.findMany, groupBy: mocks.groupBy }, blocageLot: { findMany: mocks.blocages } },
}))

import { computeProductionsRuche } from "../productions-ruche-lecture"

const recolte = (id: number) => ({
  id,
  produit: "miel",
  unite: "kg",
  quantite: 10,
  date: new Date("2025-06-01"),
  mouvementsStock: [],
  lot: null,
  animal: null,
})

describe("computeProductionsRuche", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.blocages.mockResolvedValue([])
    mocks.groupBy.mockImplementation(async ({ where }: { where: { AND: [{ date: { lte?: Date } }] } }) => where.AND[0].date.lte
      ? [
          { produit: "miel", unite: "kg", _sum: { quantite: 2500 }, _count: 250 },
          { produit: "cire", unite: "kg", _sum: { quantite: 30 }, _count: 10 },
        ]
      : [{ produit: "cire", unite: "kg", _sum: { quantite: 17 }, _count: 2 }])
  })

  it("borne la liste mais annonce le nombre réel de récoltes de l'année", async () => {
    mocks.findMany.mockImplementation((args: { take?: number; where: { date?: unknown } }) =>
      Promise.resolve(args.where.date ? Array.from({ length: args.take ?? 262 }, (_, i) => recolte(i)) : []),
    )
    const lecture = await computeProductionsRuche("user-1", 2025)
    expect(mocks.findMany.mock.calls[0][0].take).toBe(200)
    expect(lecture.meta).toEqual({ annee: 2025, total: 262, affichees: 200 })
  })

  // Fiche du 2026-12-27 : 17 kg de cire du 31 décembre comptés dès le 27.
  it("sépare les récoltes à venir du total acquis", async () => {
    mocks.findMany.mockResolvedValue([])
    const lecture = await computeProductionsRuche("user-1", 2025)
    expect(lecture.stats.find((s) => s.produit === "cire")).toMatchObject({ quantite: 30 })
    expect(lecture.aVenir).toEqual([{ produit: "cire", unite: "kg", quantite: 17, nbRecoltes: 2 }])
  })

  it("limit = null rend toutes les récoltes de l'année", async () => {
    mocks.findMany.mockImplementation((args: { take?: number; where: { date?: unknown } }) =>
      Promise.resolve(args.where.date ? Array.from({ length: args.take ?? 262 }, (_, i) => recolte(i)) : []),
    )
    const lecture = await computeProductionsRuche("user-1", 2025, null)
    expect(mocks.findMany.mock.calls[0][0]).not.toHaveProperty("take")
    expect(lecture.meta).toEqual({ annee: 2025, total: 262, affichees: 262 })
  })

  // Fiche du 2026-12-31 : 1,75 kg de miel annoncés « disponibles » alors que la récolte était bloquée et que
  // la sortie en refusait chaque gramme.
  it("une récolte bloquée n'est plus disponible : son reste est dit bloqué, sur la ligne et sur la carte", async () => {
    const premiere = { ...recolte(1), unite: "g", quantite: 1125, mouvementsStock: [{ quantite: 1125 }] }
    const seconde = { ...recolte(2), quantite: 2.125, mouvementsStock: [{ quantite: 0.375 }] }
    mocks.findMany.mockResolvedValue([seconde, premiere])
    mocks.blocages.mockResolvedValue([{ rucheId: 2, date: new Date("2026-12-31T00:00:00.000Z"), motif: "Analyse en attente." }])
    const lecture = await computeProductionsRuche("user-1", 2025)
    expect(lecture.data.map((p) => [p.id, p.quantiteDisponible, p.quantiteBloquee, p.blocage])).toEqual([
      [2, 0, 1.75, expect.stringMatching(/^Lot bloqué depuis le .* : Analyse en attente$/)],
      [1, 0, 0, null],
    ])
    expect(lecture.stocks).toEqual([{ produit: "miel", unite: "kg", quantiteProduite: 3.25, sorti: 1.5, disponible: 0, bloque: 1.75 }])
    expect(mocks.blocages.mock.calls[0][0].where).toMatchObject({ userId: "user-1", leveLe: null, rucheId: { in: [2, 1] } })
  })

  it("sans blocage, rien ne change : tout le reste est disponible et rien n'est dit bloqué", async () => {
    mocks.findMany.mockResolvedValue([{ ...recolte(2), quantite: 2.125, mouvementsStock: [{ quantite: 0.375 }] }])
    const lecture = await computeProductionsRuche("user-1", 2025)
    expect(lecture.data.map((p) => [p.quantiteDisponible, p.quantiteBloquee, p.blocage])).toEqual([[1.75, 0, null]])
    expect(lecture.stocks).toEqual([{ produit: "miel", unite: "kg", quantiteProduite: 2.125, sorti: 0.375, disponible: 1.75 }])
  })
})
