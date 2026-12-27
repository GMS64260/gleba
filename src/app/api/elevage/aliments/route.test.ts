/**
 * PATCH /api/elevage/aliments — le stock ne se tient que sur un aliment
 * officiel ou privé du compte (audit 2026-10-19).
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  requireAuthApi: vi.fn(),
  alimentFindFirst: vi.fn(),
  stockUpsert: vi.fn(),
  stockFindUnique: vi.fn(),
}))

vi.mock('@/lib/auth-utils', () => ({ requireAuthApi: mocks.requireAuthApi }))
vi.mock('@/lib/prisma', () => {
  const db = {
    aliment: { findFirst: mocks.alimentFindFirst },
    userStockAliment: { upsert: mocks.stockUpsert, findUnique: mocks.stockFindUnique },
    $queryRaw: vi.fn(),
  }
  return { default: { ...db, $transaction: (f: (tx: typeof db) => unknown) => f(db) } }
})

import { PATCH } from './route'

const patch = (body: object) => PATCH(new NextRequest('http://localhost/api/elevage/aliments', {
  method: 'PATCH',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
}))

beforeEach(() => {
  vi.clearAllMocks()
  mocks.requireAuthApi.mockResolvedValue({ error: null, session: { user: { id: 'user-1' } } })
  mocks.stockUpsert.mockResolvedValue({ alimentId: 'foin', stock: 10 })
})

describe('PATCH /api/elevage/aliments', () => {
  it('refuse l’aliment privé d’un autre compte et n’écrit aucun stock', async () => {
    mocks.alimentFindFirst.mockResolvedValue(null)

    const res = await patch({ id: 'aliment-prive-autre', stock: 10 })

    expect(res.status).toBe(404)
    expect((await res.json()).champ).toBe('id')
    expect(mocks.stockUpsert).not.toHaveBeenCalled()
  })

  // Fiche du 2026-12-27 : « 12,5. » effaçait le stock, « -15 » s'enregistrait.
  it.each([['stock', '12,5.'], ['stock', -15], ['stock', 'abc'], ['prix', '-1'], ['stockMin', '1.2.3'], ['stock', true]])('refuse %s = %s sans rien écrire', async (champ, valeur) => {
    mocks.alimentFindFirst.mockResolvedValue({ id: 'foin' })
    const res = await patch({ id: 'foin', [champ]: valeur })
    expect(res.status).toBe(400)
    expect((await res.json()).champ).toBe(champ)
    expect(mocks.stockUpsert).not.toHaveBeenCalled()
  })

  it('accepte la virgule, le zéro voulu et l’effacement explicite', async () => {
    mocks.alimentFindFirst.mockResolvedValue({ id: 'foin' })
    for (const [valeur, lu] of [['12,5', 12.5], [0, 0], [null, null]] as const) {
      expect((await patch({ id: 'foin', stock: valeur })).status).toBe(200)
      expect(mocks.stockUpsert.mock.lastCall![0].update.stock).toBe(lu)
    }
  })

  // Fiche du 2026-12-27 : 5 kg à l'écran, 4 kg distribués ailleurs, la correction remettait 6 kg.
  it('refuse d’écraser un stock qui a changé depuis l’ouverture de la correction', async () => {
    mocks.alimentFindFirst.mockResolvedValue({ id: 'foin' })
    mocks.stockFindUnique.mockResolvedValue({ stock: 1 })
    const res = await patch({ id: 'foin', stock: 6, stockLu: 5 })
    expect(res.status).toBe(409)
    expect(await res.json()).toMatchObject({ code: 'STOCK_CHANGE', stockActuel: 1, error: expect.stringContaining('1 kg') })
    expect(mocks.stockUpsert).not.toHaveBeenCalled()
    expect((await patch({ id: 'foin', stock: 2, stockLu: 1 })).status).toBe(200)
    mocks.stockFindUnique.mockResolvedValue(null)
    expect((await patch({ id: 'foin', stock: 2, stockLu: null })).status).toBe(200)
  })

  it('tient le stock d’un aliment accessible comme avant', async () => {
    mocks.alimentFindFirst.mockResolvedValue({ id: 'foin' })

    const res = await patch({ id: 'foin', stock: 10 })

    expect(res.status).toBe(200)
    expect(mocks.stockUpsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { userId_alimentId: { userId: 'user-1', alimentId: 'foin' } },
    }))
  })
})
