import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextResponse } from 'next/server'

const mocks = vi.hoisted(() => ({ requireAuthApi: vi.fn(), findMany: vi.fn() }))

vi.mock('@/lib/auth-utils', () => ({ requireAuthApi: mocks.requireAuthApi }))
vi.mock('@/lib/prisma', () => ({ default: { fertilisant: { findMany: mocks.findMany } } }))

import { GET } from './route'

beforeEach(() => {
  vi.clearAllMocks()
  mocks.requireAuthApi.mockResolvedValue({ error: null, session: { user: { id: 'u1' } } })
})

describe('GET /api/stocks/fertilisants', () => {
  it('rend le catalogue avec les teneurs et la densité, par ordre alphabétique', async () => {
    mocks.findMany.mockResolvedValue([
      { id: 'Fumier de mouton', type: 'Amendement', n: 1.3, p: 0.63, k: 1.3, densite: null },
      { id: 'Compost maison', type: 'Organique', n: 1.5, p: 0.8, k: 1.2, densite: 0.6 },
    ])
    const res = await GET()
    expect(res.status).toBe(200)
    expect((await res.json()).data).toEqual([
      { id: 'Compost maison', nom: 'Compost maison', type: 'Organique', n: 1.5, p: 0.8, k: 1.2, densite: 0.6 },
      { id: 'Fumier de mouton', nom: 'Fumier de mouton', type: 'Amendement', n: 1.3, p: 0.63, k: 1.3, densite: null },
    ])
  })

  it('reste fermé sans session', async () => {
    mocks.requireAuthApi.mockResolvedValue({ error: NextResponse.json({ error: 'Non authentifié' }, { status: 401 }), session: null })
    expect((await GET()).status).toBe(401)
    expect(mocks.findMany).not.toHaveBeenCalled()
  })
})
