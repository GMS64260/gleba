import { NextRequest, NextResponse } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ auth: vi.fn(), placer: vi.fn(), ajouter: vi.fn() }))
vi.mock('@/lib/auth-utils', () => ({ requireAuthApi: mocks.auth }))
vi.mock('@/lib/elevage/batiments.server', () => ({ chargerElevageDesBatiments: vi.fn() }))
vi.mock('@/lib/elevage/placement.server', () => ({ placerCheptel: mocks.placer, ajouterBatiment: mocks.ajouter }))

import { ErreurMouvementCheptel } from '@/lib/elevage/creation-mouvement-cheptel'
import { POST as ajouter } from '../batiments/route'
import { POST as placer } from './route'

const envoyer = (route: typeof placer, corps: unknown) => route(new NextRequest('http://localhost/api/elevage/x', { method: 'POST', body: typeof corps === 'string' ? corps : JSON.stringify(corps) }))
const lot = { id: 10, depuis: null }, grange = { nom: ' Grange ', type: 'batiment', largeur: 8, longueur: 12.5, parcelleId: 'pre' }

beforeEach(() => {
  vi.resetAllMocks()
  mocks.auth.mockResolvedValue({ error: null, session: { user: { id: 'ferme-fictive' } } })
  mocks.ajouter.mockResolvedValue({ id: 9 })
})

describe('placer des bêtes', () => {
  it('sur une parcelle, ou hors de la carte', async () => {
    const res = await envoyer(placer, { parcelleId: 'pre', lots: [lot], animaux: [{ id: 7, depuis: 'verger' }] })
    expect([res.status, await res.json()]).toEqual([201, { data: { lots: 1, animaux: 1 } }])
    expect(mocks.placer).toHaveBeenCalledWith('ferme-fictive', { parcelleId: 'pre', lots: [lot], animaux: [{ id: 7, depuis: 'verger' }] })
    expect((await envoyer(placer, { parcelleId: null, lots: [{ id: 10, depuis: 'pre' }] })).status).toBe(201)
  })

  // Sans `parcelleId` ou sans `depuis`, on ne sait pas : cela ne doit pas passer pour « aucune parcelle ».
  it.each([[{ lots: [lot] }], [{ parcelleId: 'pre' }], [{ parcelleId: 'pre', lots: [{ id: 10 }] }], [{ parcelleId: '', lots: [lot] }], [{ parcelleId: 'pre', lots: [{ id: 3e9, depuis: null }] }], ['pas du JSON']])('refuse %j', async (corps) => {
    expect((await envoyer(placer, corps)).status).toBe(400)
    expect(mocks.placer).not.toHaveBeenCalled()
  })

  it('dit la limite au lieu d’un refus sans cause', async () => {
    const res = await envoyer(placer, { parcelleId: 'pre', animaux: Array.from({ length: 501 }, (_, i) => ({ id: i + 1, depuis: null })) })
    expect([res.status, await res.json()]).toEqual([400, { error: '500 lots ou animaux au plus en une fois.' }])
  })

  it('transmet le motif d’un refus, et tait le détail d’une panne', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mocks.placer.mockRejectedValueOnce(new ErreurMouvementCheptel('La position a changé', 409)).mockRejectedValueOnce(new Error('relation "animaux" fictive'))
    const refus = await envoyer(placer, { parcelleId: 'pre', lots: [lot] })
    expect([refus.status, await refus.json()]).toEqual([409, { error: 'La position a changé' }])
    const panne = await envoyer(placer, { parcelleId: 'pre', lots: [lot] })
    expect([panne.status, await panne.json()]).toEqual([500, { error: 'Rien n’a été enregistré. Réessayez.' }])
  })
})

describe('ajouter un bâtiment', () => {
  it('avec ses mesures', async () => {
    expect((await envoyer(ajouter, grange)).status).toBe(201)
    expect(mocks.ajouter).toHaveBeenCalledWith('ferme-fictive', { ...grange, nom: 'Grange', lots: [] })
  })

  it.each([[{ ...grange, largeur: 0 }], [{ ...grange, longueur: 501 }], [{ ...grange, largeur: null }], [{ ...grange, type: 'haie' }], [{ ...grange, parcelleId: undefined }]])('refuse %j', async (corps) => {
    expect((await envoyer(ajouter, corps)).status).toBe(400)
    expect(mocks.ajouter).not.toHaveBeenCalled()
  })
})

it('un module fermé au membre n’écrit rien', async () => {
  mocks.auth.mockImplementation(async () => ({ error: NextResponse.json({ error: 'Module fermé' }, { status: 403 }), session: null }))
  expect([(await envoyer(placer, { parcelleId: 'pre', lots: [lot] })).status, (await envoyer(ajouter, grange)).status]).toEqual([403, 403])
  expect([mocks.placer.mock.calls, mocks.ajouter.mock.calls]).toEqual([[], []])
})
