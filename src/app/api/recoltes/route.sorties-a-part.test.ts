import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

/**
 * Fiche du 2026-12-31 : un lot soldé par un bon de livraison garde le statut
 * « en stock » ; le registre ne le montrait dans aucun onglet. L'API sert les
 * sorties de son journal, par nature, pour que l'écran les affiche à part.
 */
const mocks = vi.hoisted(() => ({
  requireAuthApi: vi.fn(),
  findMany: vi.fn(),
  mouvements: vi.fn(),
}))

vi.mock('@/lib/auth-utils', () => ({ requireAuthApi: mocks.requireAuthApi }))
vi.mock('@/lib/kpi', () => ({ invalidateKpi: vi.fn() }))
vi.mock('@/lib/recolte/valorisation', () => ({ chargerPrixVentesMoyens: vi.fn(async () => new Map()), valoriserLot: vi.fn(() => null) }))
vi.mock('@/lib/facture-utils', () => ({ facturesCouvertes: vi.fn(async () => new Set()) }))
vi.mock('@/lib/blocage/blocage.server', () => ({ chargerBlocages: vi.fn(async () => new Map()) }))
vi.mock('@/lib/stocks-helpers', () => ({ chargerIdsRecoltesHorsStock: vi.fn(async () => []) }))
vi.mock('@/lib/prisma', () => ({
  default: {
    recolte: { findMany: mocks.findMany, count: vi.fn(async () => 2), groupBy: vi.fn(async () => []) },
    mouvementStockCommercial: { groupBy: mocks.mouvements },
  },
}))

import { GET } from './route'

const lot = (id: number, over: Record<string, unknown> = {}) => ({
  id, userId: 'u1', especeId: 'radis', unite: 'kg', quantite: 10.5, statut: 'en_stock', stockDisponibleCommercial: null,
  factureId: null, prixKg: null, produitsBoutique: [], espece: { id: 'radis', nom: 'Radis', userId: null }, culture: null, ...over,
})
const lister = async () => (await (await GET(new NextRequest('http://localhost/api/recoltes?statut=en_stock'))).json()).data as Array<{ id: number; sorties?: Record<string, number> }>

beforeEach(() => {
  vi.clearAllMocks()
  mocks.requireAuthApi.mockResolvedValue({ error: null, session: { user: { id: 'u1' } } })
  mocks.mouvements.mockResolvedValue([])
})

describe('GET /api/recoltes — sorties des lots suivis', () => {
  it('sert les sorties du journal par nature, retours déduits, pour le lot soldé par un bon', async () => {
    mocks.findMany.mockResolvedValue([lot(1, { stockDisponibleCommercial: 0 }), lot(2)])
    mocks.mouvements.mockResolvedValue([
      { recolteId: 1, nature: 'livraison', _sum: { quantite: 10.5 } },
    ])
    const data = await lister()
    expect(data.find((r) => r.id === 1)?.sorties).toEqual({ livraison: 10.5 })
    expect(data.find((r) => r.id === 2)).not.toHaveProperty('sorties')
    expect(mocks.mouvements.mock.calls[0][0]).toMatchObject({ by: ['recolteId', 'nature'], where: { userId: 'u1', recolteId: { in: [1] } } })
  })

  it('n’interroge pas le journal quand aucun lot n’est suivi', async () => {
    mocks.findMany.mockResolvedValue([lot(2)])
    await lister()
    expect(mocks.mouvements).not.toHaveBeenCalled()
  })
})
