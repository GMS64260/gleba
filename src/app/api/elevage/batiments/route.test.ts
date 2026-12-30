import { NextRequest, NextResponse } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ auth: vi.fn(), charger: vi.fn(), loger: vi.fn() }))
vi.mock('@/lib/auth-utils', () => ({ requireAuthApi: mocks.auth }))
vi.mock('@/lib/elevage/batiments.server', () => ({ chargerElevageDesBatiments: mocks.charger, logerLot: mocks.loger }))

import { GET } from './route'
import { PUT } from '../lots/[id]/batiment/route'

const lire = () => GET()
const loger = (id: string, corps: unknown) => PUT(
  new NextRequest(`http://localhost/api/elevage/lots/${id}/batiment`, { method: 'PUT', body: typeof corps === 'string' ? corps : JSON.stringify(corps) }),
  { params: Promise.resolve({ id }) })

beforeEach(() => {
  vi.resetAllMocks()
  mocks.auth.mockResolvedValue({ error: null, session: { user: { id: 'ferme-fictive' } } })
  mocks.loger.mockResolvedValue(null)
})

describe('bâtiments de l’élevage', () => {
  it('rend ceux de la ferme de la session', async () => {
    mocks.charger.mockResolvedValue({ batiments: [], sansBatiment: [], animauxHorsLot: 0 })
    const res = await lire()
    expect(await res.json()).toEqual({ data: { batiments: [], sansBatiment: [], animauxHorsLot: 0 } })
    expect(mocks.charger).toHaveBeenCalledWith('ferme-fictive')
  })

  it('un module fermé au membre ne lit ni n’écrit rien', async () => {
    mocks.auth.mockImplementation(async () => ({ error: NextResponse.json({ error: 'Module fermé' }, { status: 403 }), session: null }))
    expect((await lire()).status).toBe(403)
    expect((await loger('10', { batimentId: 1 })).status).toBe(403)
    expect(mocks.charger).not.toHaveBeenCalled()
    expect(mocks.loger).not.toHaveBeenCalled()
  })

  it('une panne se dit sans détail interne', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mocks.charger.mockRejectedValue(new Error('relation "lots_animaux" fictive'))
    const res = await lire()
    expect(res.status).toBe(500)
    expect(await res.text()).not.toContain('lots_animaux')
  })
})

// Passer la requête à la garde fait compter l'appel dans un quota par adresse IP, commun à toute la
// ferme : vingt lots logés d'affilée bloquaient aussi les factures et les registres.
it('ni la lecture ni le choix du bâtiment n’entament le quota par adresse IP', async () => {
  await lire()
  await loger('10', { batimentId: 1 })
  expect(mocks.auth.mock.calls).toEqual([[], []])
})

describe('bâtiment d’un lot', () => {
  it.each([[{ batimentId: 1 }, 1], [{ batimentId: null }, null]])('enregistre %j', async (corps, attendu) => {
    const res = await loger('10', corps)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ data: { batimentId: attendu } })
    expect(mocks.loger).toHaveBeenCalledWith('ferme-fictive', 10, attendu)
  })

  // Un corps sans `batimentId` ne doit pas passer pour « retirer le bâtiment ».
  it.each([['10', {}], ['10', { batimentId: '1' }], ['10', { batimentId: 0 }], ['10', { batimentId: 1.5 }], ['10', { batimentId: 3e9 }], ['10', 'pas du JSON'], ['abc', { batimentId: 1 }]])(
    'refuse lot %s, corps %j', async (id, corps) => {
      expect((await loger(id, corps)).status).toBe(400)
      expect(mocks.loger).not.toHaveBeenCalled()
    })

  it('transmet le motif du refus', async () => {
    mocks.loger.mockResolvedValue({ statut: 404, error: 'Lot introuvable' })
    const res = await loger('10', { batimentId: 1 })
    expect([res.status, (await res.json()).error]).toEqual([404, 'Lot introuvable'])
  })
})
