import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const mocks = vi.hoisted(() => ({ requireAuthApi: vi.fn(), findMany: vi.fn(), findFirst: vi.fn(), create: vi.fn(), update: vi.fn() }))

vi.mock('@/lib/auth-utils', () => ({ requireAuthApi: mocks.requireAuthApi }))
vi.mock('@/lib/prisma', () => ({ default: { fertilisant: { findMany: mocks.findMany, findFirst: mocks.findFirst, create: mocks.create, update: mocks.update } } }))
// La création rejouable ne change rien sans clé : hors sujet ici.
vi.mock('@/lib/api/creation-rejouable', () => ({ creationRejouable: (route: unknown) => route }))

import { GET, PATCH, POST } from './route'

const requete = (chemin = '', method = 'GET', corps?: unknown) => new NextRequest(`http://localhost/api/stocks/fertilisants${chemin}`, {
  method, ...(corps === undefined ? {} : { body: JSON.stringify(corps), headers: { 'content-type': 'application/json' } }),
})
const fiche = (extra: Record<string, unknown>) => ({ type: null, n: null, p: null, k: null, densite: null, nDisponiblePct: null, description: null, actif: true, userId: null, ...extra })

beforeEach(() => {
  vi.clearAllMocks()
  mocks.requireAuthApi.mockResolvedValue({ error: null, session: { user: { id: 'u1', role: 'USER' } } })
  mocks.findFirst.mockResolvedValue(null)
})

describe('GET /api/stocks/fertilisants', () => {
  it('rend les fiches de la ferme puis le catalogue, avec teneurs, densité et azote disponible', async () => {
    mocks.findMany.mockResolvedValue([
      fiche({ id: 'Fumier de mouton', nom: 'Fumier de mouton', type: 'amendement_organique', n: 0.8, p: 0.45, k: 1.2, densite: 0.55, nDisponiblePct: 20 }),
      fiche({ id: 'c1', nom: 'Mon compost', type: 'amendement_organique', n: 1, p: 0.5, k: 0.9, densite: 0.6, userId: 'u1' }),
    ])
    const res = await GET(requete())
    expect(res.status).toBe(200)
    expect((await res.json()).data).toEqual([
      { id: 'c1', nom: 'Mon compost', type: 'amendement_organique', n: 1, p: 0.5, k: 0.9, densite: 0.6, nDisponiblePct: null, description: null, actif: true, personnel: true },
      { id: 'Fumier de mouton', nom: 'Fumier de mouton', type: 'amendement_organique', n: 0.8, p: 0.45, k: 1.2, densite: 0.55, nDisponiblePct: 20, description: null, actif: true, personnel: false },
    ])
    expect(mocks.findMany.mock.calls[0][0].where).toEqual({ AND: [{ OR: [{ userId: null }, { userId: 'u1' }] }, { actif: true }] })
  })

  it('reste fermé sans session', async () => {
    mocks.requireAuthApi.mockResolvedValue({ error: NextResponse.json({ error: 'Non authentifié' }, { status: 401 }), session: null })
    expect((await GET(requete())).status).toBe(401)
    expect(mocks.findMany).not.toHaveBeenCalled()
  })
})

describe('POST /api/stocks/fertilisants', () => {
  it('crée la fiche au nom de la ferme : une teneur vide reste inconnue, une virgule est un nombre', async () => {
    mocks.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({ id: 'c7', ...fiche(data) }))
    const res = await POST(requete('', 'POST', { nom: '  Mon  compost ', type: 'amendement_organique', n: '1,2', p: '', k: null, densite: '0,6' }))
    expect(res.status).toBe(201)
    expect(mocks.create.mock.calls[0][0].data).toMatchObject({
      nom: 'Mon compost', nomNormalise: 'mon compost', userId: 'u1', type: 'amendement_organique', n: 1.2, p: null, k: null, densite: 0.6, nDisponiblePct: null,
    })
    const { data } = await res.json()
    expect(data).toMatchObject({ id: 'c7', nom: 'Mon compost', personnel: true })
    expect(data).not.toHaveProperty('userId')
  })

  it('dit quel champ refuser : nom vide, teneur hors bornes, nature inconnue, somme au-delà de 100 %', async () => {
    const refus = async (corps: Record<string, unknown>) => {
      const res = await POST(requete('', 'POST', corps))
      return { statut: res.status, ...(await res.json()) as { error: string; champ?: string } }
    }
    expect(await refus({ nom: '   ' })).toMatchObject({ statut: 400, champ: 'nom', error: 'Nom requis' })
    expect(await refus({ nom: 'Sac', n: 120 })).toMatchObject({ statut: 400, champ: 'n', error: 'Teneur en azote : un pourcentage, 100 au plus.' })
    expect(await refus({ nom: 'Sac', k: 'beaucoup' })).toMatchObject({ statut: 400, champ: 'k', error: 'Teneur en potasse : un nombre est attendu.' })
    expect(await refus({ nom: 'Sac', densite: 0 })).toMatchObject({ statut: 400, champ: 'densite' })
    expect(await refus({ nom: 'Sac', type: 'Organique' })).toMatchObject({ statut: 400, champ: 'type', error: 'Nature de fertilisant inconnue.' })
    expect(await refus({ nom: 'Sac', n: 40, p: 40, k: 40 })).toMatchObject({ statut: 400, champ: 'n', error: 'N, P₂O₅ et K₂O dépassent ensemble 100 % du produit.' })
    expect(mocks.create).not.toHaveBeenCalled()
  })

  it("réserve le catalogue Gleba à l'équipe", async () => {
    const res = await POST(requete('', 'POST', { nom: 'Sac', partage: true }))
    expect(res.status).toBe(403)
    expect(mocks.create).not.toHaveBeenCalled()
  })
})

describe('PATCH /api/stocks/fertilisants', () => {
  it("ne touche qu'aux champs envoyés, et juge la somme des teneurs sur la fiche finale", async () => {
    mocks.findFirst.mockResolvedValue({ id: 'c1', nom: 'Mon compost', userId: 'u1', n: 50, p: 30, k: 10 })
    mocks.update.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({ id: 'c1', nom: 'Mon compost', ...fiche({ userId: 'u1', ...data }) }))

    expect((await PATCH(requete('', 'PATCH', { id: 'c1', k: 30 }))).status).toBe(400)
    expect(mocks.update).not.toHaveBeenCalled()

    const res = await PATCH(requete('', 'PATCH', { id: 'c1', k: '', densite: '0,7' }))
    expect(res.status).toBe(200)
    expect(mocks.update.mock.calls[0][0].data).toEqual({ k: null, densite: 0.7 })
  })

  it("répond 404 pour la fiche d'une autre ferme, 403 pour une fiche du catalogue", async () => {
    expect((await PATCH(requete('', 'PATCH', { id: 'ailleurs', n: 1 }))).status).toBe(404)
    // L'accès se demande à la base avec la ferme de la session.
    expect(mocks.findFirst.mock.calls[0][0].where).toEqual({ id: 'ailleurs', OR: [{ userId: null }, { userId: 'u1' }] })
    mocks.findFirst.mockResolvedValue({ id: 'Compost maison', nom: 'Compost maison', userId: null, n: 0.8, p: 0.4, k: 0.8 })
    expect((await PATCH(requete('', 'PATCH', { id: 'Compost maison', n: 1 }))).status).toBe(403)
    expect(mocks.update).not.toHaveBeenCalled()
  })
})
