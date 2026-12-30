import { NextResponse } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ auth: vi.fn(), charger: vi.fn() }))
vi.mock('@/lib/auth-utils', () => ({ requireAuthApi: mocks.auth }))
vi.mock('@/lib/elevage/carte.server', () => ({ chargerElevageDeLaCarte: mocks.charger }))

import { GET } from './route'

beforeEach(() => {
  vi.resetAllMocks()
  mocks.auth.mockResolvedValue({ error: null, session: { user: { id: 'ferme-fictive' } } })
})

describe('GET /api/elevage/carte', () => {
  it('lit la ferme de la session, sans entamer le quota par adresse IP', async () => {
    mocks.charger.mockResolvedValue({ lots: [], betes: [], batiments: [], animauxSansParcelle: 0 })
    expect(await (await GET()).json()).toEqual({ data: { lots: [], betes: [], batiments: [], animauxSansParcelle: 0 } })
    expect(mocks.charger).toHaveBeenCalledWith('ferme-fictive')
    expect(mocks.auth.mock.calls).toEqual([[]])
  })

  it('un module fermé au membre ne lit rien', async () => {
    mocks.auth.mockResolvedValue({ error: NextResponse.json({ error: 'Module fermé' }, { status: 403 }), session: null })
    expect((await GET()).status).toBe(403)
    expect(mocks.charger).not.toHaveBeenCalled()
  })

  it('une panne se dit sans détail interne', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mocks.charger.mockRejectedValue(new Error('relation "lots_animaux" fictive'))
    const res = await GET()
    expect(res.status).toBe(500)
    expect(await res.text()).not.toContain('lots_animaux')
  })
})
