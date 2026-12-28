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
 * Revue 2026-10-20 — isolation des variétés entre comptes : liste, PUT et
 * DELETE (corps envoyés par OrigineControls). La variété privée d'un autre
 * compte ne sort pas et répond comme une variété inexistante ; aucun id
 * d'un autre compte ne sort, ni sur la variété ni sur son espèce.
 */

const mocks = vi.hoisted(() => ({
  requireAuthApi: vi.fn(),
  db: {} as Record<string, unknown>,
}))

vi.mock('@/lib/auth-utils', () => ({
  requireAuthApi: mocks.requireAuthApi,
  requireAdminApi: vi.fn(),
}))
vi.mock('@/lib/avis/stats-liste', () => ({ statsAvisPourRefs: vi.fn() }))
vi.mock('@/lib/prisma', () => ({ default: mocks.db }))

import { GET } from './route'
import { DELETE, PUT } from './[id]/route'

const especePartagee = { id: 'cm-esp-partagee', nom: 'Espèce partagée', userId: AUTRE, partageCommunaute: true, famille: null }
const especePrivee = { id: 'cm-esp-privee', nom: 'Espèce privée secrète', userId: AUTRE, partageCommunaute: false, famille: null }

const jeu = jeuReferentiel((id, nom) => ({
  id: `v-${id}`,
  nom,
  especeId: especePartagee.id,
  espece: especePartagee,
  fournisseur: null,
  userStocks: [],
  _count: { cultures: 0 },
}))
/** Variété « Non spécifiée » du catalogue rattachée à l'espèce privée d'un autre compte. */
const surEspecePrivee = { ...jeu.gleba, id: 'v-non-specifiee', espece: especePrivee, especeId: especePrivee.id }

const params = (id: string) => ({ params: Promise.resolve({ id }) })
const requete = (method: string, url: string, body?: object) =>
  new NextRequest(`http://localhost${url}`, {
    method,
    body: body ? JSON.stringify(body) : undefined,
    headers: { 'content-type': 'application/json' },
  })

let variete: ReturnType<typeof delegueMemoire>

beforeEach(() => {
  vi.clearAllMocks()
  mocks.requireAuthApi.mockResolvedValue(sessionDe(MOI))
  variete = delegueMemoire([...Object.values(jeu), surEspecePrivee] as Ligne[])
  mocks.db.variete = variete
  mocks.db.userStockVariete = { findUnique: vi.fn(async () => null) }
  mocks.db.$transaction = vi.fn(async (fn: (tx: unknown) => unknown) => fn(mocks.db))
})

describe('GET /api/varietes', () => {
  it("sert Gleba, la variété du compte et la partagée, sans aucun id d'un autre compte", async () => {
    const res = await GET(requete('GET', '/api/varietes?pageSize=100'))
    expect(res.status).toBe(200)
    const corps = await res.json()
    expect(corps.data.map((v: Ligne) => [v.id, v.userId])).toEqual([
      ['v-gleba-1', null],
      ['v-cm-moi', MOI],
      ['v-cm-partagee', 'communaute'],
    ])
    // L'espèce embarquée, partagée par un autre compte, porte le marqueur.
    expect(corps.data[0].espece.userId).toBe('communaute')
    expect(JSON.stringify(corps)).not.toContain(AUTRE)
    expect(JSON.stringify(corps)).not.toContain('secrète')
  })
})

describe('GET /api/varietes : stock lu par l’alerte de semis', () => {
  it('sert le stock du compte, jamais les colonnes communes de la variété', async () => {
    mocks.db.variete = variete = delegueMemoire([{
      ...jeu.moi,
      nbGrainesG: 90,
      stockGraines: 999,
      stockPlants: 999,
      userStocks: [
        { userId: AUTRE, stockGraines: 500, stockNbGraines: 500, stockPlants: 500, dateStock: null },
        { userId: MOI, stockGraines: 12, stockNbGraines: 80, stockPlants: 3, dateStock: null },
      ],
    }, { ...jeu.gleba, stockGraines: 999 }] as Ligne[])
    const res = await GET(requete('GET', '/api/varietes?especeId=cm-esp-partagee&pageSize=500'))
    const [avecStock, sansStock] = (await res.json()).data
    expect(avecStock).toMatchObject({ userStockGraines: 12, userStockNbGraines: 80, userStockPlants: 3, nbGrainesG: 90 })
    expect(sansStock).toMatchObject({ userStockGraines: null, userStockNbGraines: null, userStockPlants: null })
    for (const colonne of ['stockGraines', 'stockPlants', 'userStocks']) expect(avecStock).not.toHaveProperty(colonne)
  })
})

describe('GET /api/varietes?id=', () => {
  const lire = async (id: string) =>
    (await (await GET(requete('GET', `/api/varietes?especeId=${especePartagee.id}&id=${id}`))).json()).data

  it("ne sert que la variété demandée, et rien pour la privée d'un autre compte", async () => {
    expect((await lire('v-cm-moi')).map((v: Ligne) => v.id)).toEqual(['v-cm-moi'])
    expect(await lire('v-cm-privee')).toEqual([])
  })
})

describe('PUT / DELETE /api/varietes/[id]', () => {
  it("PUT { partageCommunaute } sur la privée d'un autre : 404 comme une inexistante", async () => {
    const privee = await PUT(requete('PUT', '/api/varietes/v-cm-privee', { partageCommunaute: true }), params('v-cm-privee'))
    const absente = await PUT(requete('PUT', '/api/varietes/x', { partageCommunaute: true }), params('x'))
    expect(privee.status).toBe(404)
    expect(absente.status).toBe(404)
    expect(variete.update).not.toHaveBeenCalled()
  })

  it('PUT : 403 sur la partagée d’un autre, 200 sur la sienne avec une espèce masquée', async () => {
    const partagee = await PUT(requete('PUT', '/api/varietes/v-cm-partagee', { partageCommunaute: false }), params('v-cm-partagee'))
    expect(partagee.status).toBe(403)
    const mienne = await PUT(requete('PUT', '/api/varietes/v-cm-moi', { partageCommunaute: true }), params('v-cm-moi'))
    expect(mienne.status).toBe(200)
    const corps = await mienne.json()
    expect(corps.userId).toBe(MOI)
    expect(corps.espece.userId).toBe('communaute')
    expect(JSON.stringify(corps)).not.toContain(AUTRE)
  })

  it("PUT sur sa variété d'une espèce retirée du partage : l'espèce revient sans ses notes ni son prix", async () => {
    const espece = { ...especePrivee, nom: 'Espèce retirée', description: 'Notes de culture', prixKg: 4 }
    mocks.db.variete = delegueMemoire([{ ...jeu.moi, espece }] as Ligne[])
    const res = await PUT(requete('PUT', `/api/varietes/${jeu.moi.id}`, { partageCommunaute: true }), params(String(jeu.moi.id)))
    expect(res.status).toBe(200)
    expect((await res.json()).espece).toEqual({ id: espece.id, nom: 'Espèce retirée', userId: 'communaute', famille: null })
  })

  it("DELETE sur la privée d'un autre : 404, rien supprimé", async () => {
    const res = await DELETE(requete('DELETE', '/api/varietes/v-cm-privee'), params('v-cm-privee'))
    expect(res.status).toBe(404)
    expect(variete.delete).not.toHaveBeenCalled()
  })
})

describe('GET /api/varietes : fournisseur embarqué (revue du 2026-11-04)', () => {
  it("ne sert ni l'IBAN, ni le BIC, ni la clé RIB du fournisseur de la variété", async () => {
    const fournisseur = { id: 'Graines SA', email: 'contact@graines.example', iban: 'FR7630006000011234567890189', bic: 'AGRIFRPP', ribCle: '89' }
    mocks.db.variete = delegueMemoire([{ ...jeu.gleba, fournisseur }] as Ligne[])
    const res = await GET(requete('GET', '/api/varietes?pageSize=100'))
    expect(res.status).toBe(200)
    const corps = await res.json()
    expect(corps.data[0].fournisseur).toEqual({ id: 'Graines SA', email: 'contact@graines.example' })
    expect(JSON.stringify(corps)).not.toContain('FR7630006000011234567890189')
  })
})

describe('DELETE /api/varietes/[id] — stocks des autres comptes (revue du 2026-11-04)', () => {
  it("refuse en 409 la suppression d'une variété où d'autres exploitations ont un stock, sans rien supprimer", async () => {
    mocks.db.variete = delegueMemoire([{ ...jeu.moi, _count: { cultures: 0, userStocks: 2 } }] as Ligne[])
    const res = await DELETE(requete('DELETE', `/api/varietes/${jeu.moi.id}`), params(String(jeu.moi.id)))
    expect(res.status).toBe(409)
    expect((await res.json()).details).toEqual({ stocksAutresComptes: 2 })
    expect((mocks.db.variete as ReturnType<typeof delegueMemoire>).delete).not.toHaveBeenCalled()
  })
})
