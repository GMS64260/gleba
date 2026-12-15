import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({ requireAuthApi: vi.fn(), updateMany: vi.fn() }))
vi.mock('@/lib/auth-utils', () => ({ requireAuthApi: mocks.requireAuthApi }))
vi.mock('@/lib/prisma', () => ({ default: { lotFromage: { updateMany: mocks.updateMany } } }))

import { PATCH } from './route'

const corriger = (body: unknown) => PATCH(
  new NextRequest('http://localhost/api/elevage/lots-fromage/lot-1', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
  { params: Promise.resolve({ id: 'lot-1' }) },
)

beforeEach(() => {
  vi.clearAllMocks()
  mocks.requireAuthApi.mockResolvedValue({ error: null, session: { user: { id: 'u1' } } })
  mocks.updateMany.mockResolvedValue({ count: 1 })
})

describe('PATCH /api/elevage/lots-fromage/[id]', () => {
  it('corrige les ingrédients du lot du compte, et seulement eux', async () => {
    const res = await corriger({ ingredients: ' jus de citron ' })
    expect(res.status).toBe(200)
    expect(mocks.updateMany).toHaveBeenCalledWith({ where: { id: 'lot-1', userId: 'u1' }, data: { ingredients: 'jus de citron' } })
  })

  it('vide la mention quand le lait est le seul ingrédient', async () => {
    await corriger({ ingredients: '' })
    expect(mocks.updateMany.mock.calls[0][0].data).toEqual({ ingredients: null })
  })

  it('répond 404 pour le lot d’un autre compte et 400 au-delà de 300 caractères', async () => {
    mocks.updateMany.mockResolvedValue({ count: 0 })
    expect((await corriger({ ingredients: 'sel' })).status).toBe(404)
    expect((await corriger({ ingredients: 'x'.repeat(301) })).status).toBe(400)
    expect((await corriger({})).status).toBe(400)
  })
})
