/**
 * BUG-03 — tests : agrégat unifié récoltes (réalisé + projection).
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/prisma', () => ({
  default: {
    recolte: { findMany: vi.fn() },
    culture: { findMany: vi.fn() },
    // Surcharges de rendement propres à la ferme (2026-08-20) : par défaut
    // aucune, donc le catalogue fait foi et les cas historiques ne bougent pas.
    userStockEspece: { findMany: vi.fn() },
    espece: { findUnique: vi.fn() },
  },
}))

import prisma from '@/lib/prisma'
import { getRecoltesAnneeAggregat } from '../recoltes-annee'

type AnyMock = ReturnType<typeof vi.fn>
const mocked = prisma as unknown as {
  recolte: { findMany: AnyMock }
  culture: { findMany: AnyMock }
  userStockEspece: { findMany: AnyMock }
  espece: { findUnique: AnyMock }
}

describe('getRecoltesAnneeAggregat', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocked.recolte.findMany.mockResolvedValue([])
    mocked.culture.findMany.mockResolvedValue([])
    mocked.userStockEspece.findMany.mockResolvedValue([])
    mocked.espece.findUnique.mockResolvedValue(null)
  })

  it('renvoie 0 sur tous les champs quand aucune donnée', async () => {
    const agg = await getRecoltesAnneeAggregat('u1', 2026)
    expect(agg.realiseesKg).toBe(0)
    expect(agg.projectionKg).toBe(0)
    expect(agg.totalAttenduKg).toBe(0)
    expect(agg.parMois).toHaveLength(12)
    expect(agg.parEspece).toHaveLength(0)
  })

  it('somme les récoltes réelles sans projection (cohérent avec module Récoltes)', async () => {
    mocked.recolte.findMany.mockResolvedValue([
      { quantite: 50, date: new Date(2026, 5, 10), especeId: 'tomate', espece: { couleur: '#f00' } },
      { quantite: 40, date: new Date(2026, 6, 5), especeId: 'tomate', espece: { couleur: '#f00' } },
    ])
    const agg = await getRecoltesAnneeAggregat('u1', 2026)
    expect(agg.realiseesKg).toBe(90)
    expect(agg.projectionKg).toBe(0)
    expect(agg.totalAttenduKg).toBe(90)
    expect(agg.parMois[5].realiseesKg).toBe(50)  // juin
    expect(agg.parMois[6].realiseesKg).toBe(40)  // juillet
  })

  it('ajoute la projection cultures non récoltées (le cas Marc 0 vs 90)', async () => {
    mocked.recolte.findMany.mockResolvedValue([
      { quantite: 90, date: new Date(2026, 6, 1), especeId: 'tomate', espece: { couleur: null } },
    ])
    mocked.culture.findMany.mockResolvedValue([
      // 10 m² × 5 kg/m² = 50 kg projection
      {
        dateRecolte: new Date(2026, 7, 28), // août
        plancheId: 'p1',
        especeId: 'carotte',
        planche: { surface: 10, largeur: null, longueur: null },
        espece: { id: 'carotte', couleur: '#fa0', rendement: 5 },
      },
    ])
    const agg = await getRecoltesAnneeAggregat('u1', 2026)
    expect(agg.realiseesKg).toBe(90)
    expect(agg.projectionKg).toBe(50)
    expect(agg.totalAttenduKg).toBe(140)
  })

  it('fallback surface = largeur × longueur quand surface=null', async () => {
    mocked.culture.findMany.mockResolvedValue([
      {
        dateRecolte: new Date(2026, 6, 26),
        plancheId: 'p1',
        especeId: 'salade',
        planche: { surface: null, largeur: 2, longueur: 5 }, // = 10 m²
        espece: { id: 'salade', couleur: null, rendement: 3 },
      },
    ])
    const agg = await getRecoltesAnneeAggregat('u1', 2026)
    expect(agg.projectionKg).toBe(30) // 10 × 3
  })

  it('projette sur la longueur cultivée plutôt que sur la planche complète', async () => {
    mocked.culture.findMany.mockResolvedValue([
      {
        dateRecolte: new Date(2027, 4, 17),
        longueur: 10,
        plancheId: 'p-radis',
        especeId: 'radis',
        planche: { surface: 18, largeur: 1.2, longueur: 15 },
        espece: { id: 'radis', couleur: null, rendement: 1.5 },
      },
    ])

    const agg = await getRecoltesAnneeAggregat('u1', 2027)

    expect(agg.projectionKg).toBe(18)
  })

  it('ignore une culture sans rendement (projection impossible)', async () => {
    mocked.culture.findMany.mockResolvedValue([
      {
        dateRecolte: new Date(2026, 6, 26),
        plancheId: 'p1',
        especeId: 'inconnue',
        planche: { surface: 100, largeur: null, longueur: null },
        espece: { id: 'inconnue', couleur: null, rendement: null },
      },
    ])
    const agg = await getRecoltesAnneeAggregat('u1', 2026)
    expect(agg.projectionKg).toBe(0)
  })

  it('agrège par espèce avec breakdown réalisé/projection', async () => {
    mocked.recolte.findMany.mockResolvedValue([
      { quantite: 30, date: new Date(2026, 5, 1), especeId: 'tomate', espece: { couleur: '#f00' } },
    ])
    mocked.culture.findMany.mockResolvedValue([
      {
        dateRecolte: new Date(2026, 6, 26),
        plancheId: 'p1',
        especeId: 'tomate',
        planche: { surface: 5, largeur: null, longueur: null },
        espece: { id: 'tomate', couleur: '#f00', rendement: 4 },
      },
    ])
    const agg = await getRecoltesAnneeAggregat('u1', 2026)
    expect(agg.parEspece).toHaveLength(1)
    expect(agg.parEspece[0]).toEqual({
      especeId: 'tomate',
      especeCouleur: '#f00',
      realiseesKg: 30,
      projectionKg: 20,
      realiseesParUnite: { kg: 30 },
      projectionParUnite: { kg: 20 },
    })
  })

  it('ne mêle JAMAIS les tiges aux kilos, et ne les perd pas', async () => {
    // Le cas de la demande du 2026-08-20 : une ferme mixte, légumes au kilo et
    // fleurs à la tige. Les deux totaux existent, séparément.
    mocked.recolte.findMany.mockResolvedValue([
      { quantite: 12, unite: null, date: new Date(2026, 6, 1), especeId: 'carotte', espece: { couleur: null } },
      { quantite: 120, unite: 'tige', date: new Date(2026, 6, 2), especeId: 'Dahlia', espece: { couleur: null } },
    ])
    mocked.culture.findMany.mockResolvedValue([
      {
        dateRecolte: new Date(2026, 7, 10),
        plancheId: 'p1',
        especeId: 'Dahlia',
        planche: { surface: 9, largeur: null, longueur: null },
        espece: { id: 'Dahlia', couleur: null, rendement: 40, uniteRendement: 'tiges_m2' },
      },
    ])
    const agg = await getRecoltesAnneeAggregat('u1', 2026)
    expect(agg.realiseesKg).toBe(12)
    expect(agg.realiseesParUnite).toEqual({ kg: 12, tige: 120 })
    expect(agg.projectionKg).toBe(0)
    expect(agg.projectionParUnite).toEqual({ tige: 360 })
    expect(agg.totalAttenduParUnite).toEqual({ kg: 12, tige: 480 })
    expect(agg.parMois[7].projectionParUnite).toEqual({ tige: 360 })
  })

  it("le rendement déclaré par la ferme prime sur celui du catalogue", async () => {
    // Espèce OFFICIELLE non modifiable par le membre : c'est la surcharge qui
    // rend le choix d'unité accessible.
    mocked.userStockEspece.findMany.mockResolvedValue([
      { especeId: 'Dahlia', rendement: 40, uniteRendement: 'tiges_m2' },
    ])
    mocked.culture.findMany.mockResolvedValue([
      {
        dateRecolte: new Date(2026, 7, 10),
        plancheId: 'p1',
        especeId: 'Dahlia',
        planche: { surface: 10, largeur: null, longueur: null },
        espece: { id: 'Dahlia', couleur: null, rendement: 4, uniteRendement: 'kg_m2' },
      },
    ])
    const agg = await getRecoltesAnneeAggregat('u1', 2026)
    // Sans surcharge : 40 kg. Avec : 400 tiges, et zéro kilo.
    expect(agg.projectionParUnite).toEqual({ tige: 400 })
    expect(agg.projectionKg).toBe(0)
  })

  describe('revue du 2026-12-19', () => {
    const planche = { surface: 10, largeur: 1, longueur: 10 }
    const espece = { id: 'radis', couleur: null, rendement: 2, uniteRendement: 'kg/m2', vivace: false }
    const culture = (id: number, o: Record<string, unknown> = {}) => ({
      id, annee: 2026, especeId: 'radis', plancheId: 'p1', longueur: null, recolteFaite: false, terminee: null,
      dateSemis: new Date(2026, 3, 1), datePlantation: null, dateRecolte: new Date(2026, 5, 1), finRecolte: new Date(2026, 7, 31), planche, espece, ...o,
    })
    const base = (cultures: ReturnType<typeof culture>[], pesees: Array<{ cultureId: number; unite: string | null; _sum: { quantite: number } }> = []) => {
      mocked.culture.findMany.mockResolvedValue(cultures)
      ;(prisma as unknown as { recolte: { groupBy: AnyMock } }).recolte.groupBy = vi.fn().mockResolvedValue(pesees)
    }

    it('garde le reste d’une prévision après la première pesée, dans le mois où il reste à récolter', async () => {
      base([culture(1, { recolteFaite: true, dateRecolte: new Date(2026, 5, 2) })], [{ cultureId: 1, unite: 'kg', _sum: { quantite: 1 } }])
      mocked.recolte.findMany.mockResolvedValue([{ quantite: 1, unite: 'kg', date: new Date(2026, 5, 2), especeId: 'radis', espece: { couleur: null } }])
      const agg = await getRecoltesAnneeAggregat('u1', 2026, new Date(2026, 6, 15))
      expect(agg.realiseesKg).toBe(1)
      expect(agg.projectionKg).toBe(19)
      expect(agg.totalAttenduKg).toBe(20)
      expect(agg.parMois[6].projectionKg).toBe(19)
    })
    it('n’attend plus rien une fois la fenêtre passée, sans fin de fenêtre, ou quand tout est récolté', async () => {
      base([culture(1, { recolteFaite: true })], [{ cultureId: 1, unite: 'kg', _sum: { quantite: 1 } }])
      expect((await getRecoltesAnneeAggregat('u1', 2026, new Date(2026, 8, 15))).projectionKg).toBe(0)
      base([culture(1, { recolteFaite: true, finRecolte: null })], [{ cultureId: 1, unite: 'kg', _sum: { quantite: 1 } }])
      expect((await getRecoltesAnneeAggregat('u1', 2026, new Date(2026, 5, 10))).projectionKg).toBe(0)
      base([culture(1, { recolteFaite: true })], [{ cultureId: 1, unite: 'kg', _sum: { quantite: 25 } }])
      expect((await getRecoltesAnneeAggregat('u1', 2026, new Date(2026, 6, 15))).projectionKg).toBe(0)
    })
    it('ne ressuscite pas la prévision d’une culture marquée récoltée sans aucune pesée', async () => {
      base([culture(1, { recolteFaite: true })])
      expect((await getRecoltesAnneeAggregat('u1', 2026, new Date(2026, 6, 15))).projectionKg).toBe(0)
    })
    it('partage la planche entre deux cultures simultanées : 20 kg et non 40', async () => {
      base([culture(1), culture(2)])
      expect((await getRecoltesAnneeAggregat('u1', 2026, new Date(2026, 4, 1))).projectionKg).toBe(20)
    })
    it('compte la planche entière pour deux cultures successives', async () => {
      base([culture(1, { finRecolte: null }), culture(2, { dateSemis: null, datePlantation: new Date(2026, 5, 1), dateRecolte: new Date(2026, 8, 1), finRecolte: null })])
      expect((await getRecoltesAnneeAggregat('u1', 2026, new Date(2026, 4, 1))).projectionKg).toBe(40)
    })
  })
})
