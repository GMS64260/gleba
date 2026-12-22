import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  AUTRE,
  MOI,
  delegueMemoire,
  jeuReferentiel,
  sessionDe,
  type Ligne,
} from '@/lib/__tests__/fixtures/referentiel-memoire'

/**
 * Revue 2026-10-20 — la fiche et la modification d'une rotation embarquent
 * l'ITP de chaque étape et son espèce : l'id de l'auteur d'une entrée
 * partagée par un autre compte sortait.
 */

const mocks = vi.hoisted(() => ({
  requireAuthApi: vi.fn(),
  requireAdminApi: vi.fn(),
  db: {} as Record<string, unknown>,
}))

vi.mock('@/lib/auth-utils', () => ({
  requireAuthApi: mocks.requireAuthApi,
  requireAdminApi: mocks.requireAdminApi,
}))
vi.mock('@/lib/prisma', () => ({ default: mocks.db }))
vi.mock('@/lib/rotations/itp-etapes', async (original) => ({
  ...(await original<typeof import('@/lib/rotations/itp-etapes')>()),
  etapesRotationInvalides: vi.fn(async () => []),
  messageEtapesInvalides: vi.fn(() => ''),
}))

import { GET as liste } from '../route'
import { GET, PUT } from './route'

const especes = jeuReferentiel((id, nom) => ({ id, nom, type: 'legume', familleId: null, famille: null }))
const itps = jeuReferentiel((id, nom) => ({
  id: `i-${id}`, nom: `Itinéraire ${nom}`, especeId: id, espece: especes[id === 'gleba-1' ? 'gleba' : 'partagee'],
}))

const rotation = (): Ligne => ({
  id: 'Rotation courte',
  active: true,
  nbAnnees: 2,
  notes: null,
  details: [
    { id: 1, rotationId: 'Rotation courte', annee: 1, itpId: 'i-cm-partagee', itp: itps.partagee },
    { id: 2, rotationId: 'Rotation courte', annee: 2, itpId: 'i-gleba-1', itp: itps.gleba },
  ],
  planches: [
    { id: 'p1', userId: MOI, ilot: null, longueur: 24, largeur: 0.9 },
    { id: 'p2', userId: AUTRE, ilot: null, longueur: 10, largeur: 1 },
  ],
  _count: { planches: 1 },
})

const params = (id: string) => ({ params: Promise.resolve({ id }) })
const requete = (method: string, url: string, body?: object) =>
  new NextRequest(`http://localhost${url}`, {
    method,
    body: body ? JSON.stringify(body) : undefined,
    headers: { 'content-type': 'application/json' },
  })

let rotations: ReturnType<typeof delegueMemoire>

beforeEach(() => {
  vi.clearAllMocks()
  mocks.requireAuthApi.mockResolvedValue(sessionDe(MOI))
  mocks.requireAdminApi.mockResolvedValue(sessionDe('admin-1', 'ADMIN'))
  rotations = delegueMemoire([rotation()])
  mocks.db.rotation = rotations
  mocks.db.rotationDetail = { deleteMany: vi.fn(), create: vi.fn(), findMany: vi.fn(async () => []) }
  mocks.db.planche = { count: vi.fn(async () => 0) }
  // Comme Prisma : la ligne écrite revient avec les seules relations incluses
  // par le PUT (`details.itp.espece`), sans les planches.
  const update = vi.fn(async ({ data }: { data: Ligne }) => {
    const ligne = rotation()
    delete ligne.planches
    delete ligne._count
    return { ...ligne, ...data }
  })
  mocks.db.$transaction = async (fn: (tx: unknown) => unknown) =>
    fn({ rotation: { ...rotations, update }, rotationDetail: mocks.db.rotationDetail })
})

describe('GET /api/rotations/[id] — fiche', () => {
  it("ITP et espèce de chaque étape masqués, planches du seul compte", async () => {
    const res = await GET(requete('GET', '/api/rotations/Rotation%20courte'), params('Rotation courte'))
    expect(res.status).toBe(200)
    const corps = await res.json()
    expect(corps.details.map((d: { itp: Ligne & { espece: Ligne } }) => [d.itp.nom, d.itp.userId, d.itp.espece.userId])).toEqual([
      ['Itinéraire Entrée partagée', 'communaute', 'communaute'],
      ['Itinéraire Entrée Gleba', null, null],
    ])
    expect(corps.planches.map((p: Ligne) => p.id)).toEqual(['p1'])
    expect(JSON.stringify(corps)).not.toContain(AUTRE)
  })

  // Revue du 2026-12-22 : l'auteur peut repasser en privé un itinéraire qu'une
  // rotation commune cite déjà ; ses notes se lisaient encore ici.
  it("l'itinéraire repassé en privé par un autre membre ne se lit plus, l'étape garde son identifiant", async () => {
    const ligne = rotation()
    ligne.details = [{ id: 3, rotationId: 'Rotation courte', annee: 1, itpId: 'i-cm-privee', itp: itps.privee }]
    mocks.db.rotation = delegueMemoire([ligne])
    const res = await GET(requete('GET', '/api/rotations/Rotation%20courte'), params('Rotation courte'))
    const corps = await res.json()
    expect(corps.details).toEqual([{ id: 3, rotationId: 'Rotation courte', annee: 1, itpId: 'i-cm-privee', itp: null }])
    expect(JSON.stringify(corps)).not.toContain(String(itps.privee.nom))
  })

  it("l'espèce repassée en privé d'un itinéraire resté partagé ne donne que son nom, à la lecture et après une modification", async () => {
    const retiree = { ...especes.privee, couleur: '#7a5', description: 'Note secrète', prixKg: 7.5 }
    const ligne = { ...rotation(), details: [{ id: 5, rotationId: 'Rotation courte', annee: 1, itpId: 'i-cm-partagee', itp: { ...itps.partagee, espece: retiree } }] }
    mocks.db.rotation = delegueMemoire([ligne])
    mocks.db.$transaction = async (fn: (tx: unknown) => unknown) =>
      fn({ rotation: { ...delegueMemoire([ligne]), update: vi.fn(async () => ligne) }, rotationDetail: mocks.db.rotationDetail })

    const lue = await GET(requete('GET', '/api/rotations/Rotation%20courte'), params('Rotation courte'))
    const modifiee = await PUT(requete('PUT', '/api/rotations/Rotation%20courte', { notes: 'cycle court' }), params('Rotation courte'))
    for (const reponse of [lue, modifiee]) {
      expect(reponse.status).toBe(200)
      const { itp } = (await reponse.json()).details[0]
      expect(itp.nom).toBe(itps.partagee.nom)
      expect(itp.espece).toEqual({ id: retiree.id, nom: retiree.nom, type: 'legume', userId: 'communaute', couleur: '#7a5', familleId: null, famille: null })
    }
  })
})

// Revue du 2026-12-22 : la liste donnait encore l'espèce de l'itinéraire que la fiche masque.
describe('GET /api/rotations — liste', () => {
  it("l'itinéraire repassé en privé n'y donne pas son espèce, et aucun auteur ne sort", async () => {
    const ligne = rotation()
    ligne.details = [
      { id: 3, annee: 1, itpId: 'i-cm-privee', itp: itps.privee },
      { id: 4, annee: 2, itpId: 'i-cm-partagee', itp: itps.partagee },
    ]
    mocks.db.rotation = delegueMemoire([ligne])
    const corps = await (await liste(requete('GET', '/api/rotations'))).json()
    expect(corps.data[0].details).toEqual([
      { id: 3, annee: 1, itpId: 'i-cm-privee', itp: null },
      { id: 4, annee: 2, itpId: 'i-cm-partagee', itp: { id: 'i-cm-partagee', espece: expect.objectContaining({ id: 'cm-partagee' }) } },
    ])
    expect(JSON.stringify(corps)).not.toContain(AUTRE)
  })
})

describe('PUT /api/rotations/[id] — corps de la fiche rotation (admin)', () => {
  it("la rotation modifiée revient sans l'id de l'auteur des ITP", async () => {
    const res = await PUT(requete('PUT', '/api/rotations/Rotation%20courte', { notes: 'cycle court' }), params('Rotation courte'))
    expect(res.status).toBe(200)
    const corps = await res.json()
    expect(corps.notes).toBe('cycle court')
    expect(corps.details[0].itp).toMatchObject({ nom: 'Itinéraire Entrée partagée', userId: 'communaute' })
    expect(corps.details[0].itp.espece.userId).toBe('communaute')
    expect(JSON.stringify(corps)).not.toContain(AUTRE)
  })
})
