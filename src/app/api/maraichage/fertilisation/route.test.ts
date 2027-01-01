import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const mocks = vi.hoisted(() => ({ requireAuthApi: vi.fn(), chargerSyntheseApports: vi.fn(), chargerBilan: vi.fn() }))

vi.mock('@/lib/auth-utils', () => ({ requireAuthApi: mocks.requireAuthApi }))
vi.mock('@/lib/prisma', () => ({ default: {} }))
vi.mock('@/lib/fertilisation/synthese', () => ({ chargerSyntheseApports: mocks.chargerSyntheseApports }))
// Le bilan se lit en base ailleurs (`charger-bilan.ts`, prouvé sur PostgreSQL).
vi.mock('@/lib/fertilisation/charger-bilan', () => ({ chargerBilan: mocks.chargerBilan }))

import { GET } from './route'

const lire = (suite = '') => GET(new NextRequest(`http://localhost/api/maraichage/fertilisation${suite}`))

beforeEach(() => {
  vi.clearAllMocks()
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-06-15T10:00:00.000Z') })
  mocks.requireAuthApi.mockResolvedValue({ error: null, session: { user: { id: 'u1' } } })
  mocks.chargerBilan.mockImplementation(async (_db: unknown, _userId: string, annee: number) => ({ annee, planches: [] }))
  mocks.chargerSyntheseApports.mockImplementation(async (_db: unknown, _userId: string, annee: number) => ({ annee, planches: [], nonComptes: 0, total: { n: 0, p2o5: 0, k2o: 0, partiels: [], apports: 0 } }))
})

describe('GET /api/maraichage/fertilisation', () => {
  it('calcule les apports de la ferme connectée pour l’année demandée', async () => {
    const res = await lire('?annee=2025')
    expect(res.status).toBe(200)
    expect((await res.json()).annee).toBe(2025)
    expect(mocks.chargerSyntheseApports).toHaveBeenCalledWith(expect.anything(), 'u1', 2025)
  })

  it('joint le bilan de la campagne de la même année, pour la même ferme', async () => {
    const corps = await (await lire('?annee=2025')).json()
    expect(corps.bilan).toEqual({ annee: 2025, planches: [] })
    expect(mocks.chargerBilan).toHaveBeenCalledWith(expect.anything(), 'u1', 2025)
    // Une panne du bilan est une panne de la page : pas de bilan vide affiché à sa place.
    mocks.chargerBilan.mockRejectedValueOnce(new Error('base indisponible'))
    expect((await lire('?annee=2025')).status).toBe(500)
  })

  it('retient l’année en cours quand l’année manque ou n’en est pas une', async () => {
    for (const suite of ['', '?annee=abc', '?annee=12']) expect((await (await lire(suite)).json()).annee).toBe(2026)
  })

  it('reste fermé sans session, et dit la panne sans la détailler', async () => {
    mocks.requireAuthApi.mockResolvedValueOnce({ error: NextResponse.json({ error: 'Non authentifié' }, { status: 401 }), session: null })
    expect((await lire()).status).toBe(401)
    expect(mocks.chargerSyntheseApports).not.toHaveBeenCalled()

    mocks.chargerSyntheseApports.mockRejectedValueOnce(new Error('base indisponible'))
    const panne = await lire('?annee=2026')
    expect(panne.status).toBe(500)
    expect(await panne.json()).toEqual({ error: 'Erreur lors du calcul des apports' })
  })
})
