import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  requireAuthApi: vi.fn(),
  especeFindFirst: vi.fn(),
  stockFindUnique: vi.fn(),
  stockUpdate: vi.fn(),
}))

vi.mock('@/lib/auth-utils', () => ({ requireAuthApi: mocks.requireAuthApi }))
vi.mock('@/lib/prisma', () => ({
  default: {
    espece: { findFirst: mocks.especeFindFirst, findUnique: mocks.especeFindFirst },
    userStockEspece: { findUnique: mocks.stockFindUnique, update: mocks.stockUpdate },
  },
}))

import { DELETE } from './route'

const params = { params: Promise.resolve({ id: 'Carotte' }) }
const supprimer = () => DELETE(new NextRequest('http://localhost/api/especes/Carotte/mon-rendement', { method: 'DELETE' }), params)

beforeEach(() => {
  vi.clearAllMocks()
  mocks.requireAuthApi.mockResolvedValue({ error: null, session: { user: { id: 'user-1', role: 'USER' } } })
  mocks.especeFindFirst.mockResolvedValue({ id: 'Carotte', userId: null, rendement: 3, uniteRendement: 'kg_m2' })
})

describe('DELETE /api/especes/[id]/mon-rendement', () => {
  // D325 — la réponse disait `monRendement: null` : l'écran vidait l'objectif
  // annuel, et l'enregistrement suivant l'effaçait en base.
  it("rend l'objectif annuel resté en base après le retour au catalogue", async () => {
    mocks.stockFindUnique.mockResolvedValue({ id: 'stock-1' })
    mocks.stockUpdate.mockResolvedValue({ rendement: null, uniteRendement: null, objectifAnnuel: 50 })

    const res = await supprimer()

    expect(res.status).toBe(200)
    expect(mocks.stockUpdate).toHaveBeenCalledWith(expect.objectContaining({
      data: { rendement: null, uniteRendement: null },
    }))
    const corps = await res.json()
    expect(corps.monRendement).toEqual({ rendement: null, uniteRendement: null, objectifAnnuel: 50 })
  })

  it("rend null quand la ferme n'a aucune ligne pour l'espèce", async () => {
    mocks.stockFindUnique.mockResolvedValue(null)
    const res = await supprimer()
    expect(res.status).toBe(200)
    expect((await res.json()).monRendement).toBeNull()
    expect(mocks.stockUpdate).not.toHaveBeenCalled()
  })
})
