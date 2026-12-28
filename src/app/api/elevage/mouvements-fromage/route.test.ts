/**
 * Sorties de cave (perte, don, ajustement), revue du 2026-12-19 : la route
 * acceptait une perte vide, datée avant la fabrication, ou un ajustement plus
 * grand que le stock ; elle refuse désormais avant d'écrire le mouvement.
 * Supprimer la sortie qui avait épuisé un lot lui rend l'état quitté.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const h = vi.hoisted(() => ({
  lot: {} as Record<string, unknown>,
  mouvements: [] as Array<Record<string, unknown> & { id: string; nbPieces: number; poidsKg: number }>,
  commerciaux: 0,
}))

vi.mock('@/lib/auth-utils', () => ({ requireAuthApi: async () => ({ error: null, session: { user: { id: 'user-1' } } }) }))
vi.mock('@/lib/prisma', () => {
  const tx = {
    blocageLot: { findMany: vi.fn().mockResolvedValue([]) },
    collecteLait: { findMany: async () => [] },
    $executeRaw: async () => 0,
    $queryRaw: async () => [],
    caisseLot: { findMany: async () => [] },
    caisseAffectation: { findMany: async () => [] },
    lotFromage: {
      findFirst: async ({ where }: { where: { id: string } }) => where.id === h.lot.id ? { ...h.lot, mouvements: h.mouvements.map((m) => ({ ...m })) } : null,
      update: async ({ data }: { data: Record<string, unknown> }) => Object.assign(h.lot, data),
    },
    mouvementFromage: {
      findFirst: async ({ where }: { where: { id: string } }) => h.mouvements.find((m) => m.id === where.id) ?? null,
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const mouvement = { id: `m${h.mouvements.length + 1}`, ...data } as (typeof h.mouvements)[number]
        h.mouvements.push(mouvement)
        return mouvement
      },
      delete: async ({ where }: { where: { id: string } }) => { h.mouvements = h.mouvements.filter((m) => m.id !== where.id) },
    },
    mouvementStockCommercial: { count: async () => h.commerciaux },
  }
  return { default: { ...tx, $transaction: (fn: (t: typeof tx) => unknown) => fn(tx) } }
})

import { DELETE, POST } from './route'
import { MESSAGE_SORTIE_STOCK_FUTURE } from '@/lib/interventions/date-realisee'

const sortir = (corps: Record<string, unknown>) => POST(new NextRequest('http://localhost/api/elevage/mouvements-fromage', {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ lotFromageId: 'lot-1', date: '2026-12-19', type: 'sortie_perte', ...corps }),
}))
const supprimer = (id: string) => DELETE(new NextRequest(`http://localhost/api/elevage/mouvements-fromage?id=${id}`, { method: 'DELETE' }))

beforeEach(() => {
  h.lot = { id: 'lot-1', userId: 'user-1', nbPieces: 4, poidsTotalKg: 1.2, etat: 'pret', etatAvantEcoule: null, dateFabrication: new Date('2026-12-15'), dlc: null }
  h.mouvements = []
  h.commerciaux = 0
})

describe('POST /api/elevage/mouvements-fromage', () => {
  it.each([
    ['vide', {}, 400, 'nombre de pièces ou le poids'],
    ['de moins d’un gramme', { poidsKg: 0.0004 }, 400, 'nombre de pièces ou le poids'],
    ['datée avant la fabrication', { nbPieces: 1, date: '2026-12-12' }, 409, 'fabriqué le 15/12/2026'],
    ['de plus de pièces que le stock', { nbPieces: 5 }, 409, '4 pièce(s) en cave, 5 demandée(s)'],
    ['de plus de poids que le stock', { poidsKg: 1.3 }, 409, '1,2 kg en cave, 1,3 kg demandé(s)'],
    ['d’ajustement au-delà du stock', { type: 'ajustement', nbPieces: 50 }, 409, '4 pièce(s) en cave, 50 demandée(s)'],
  ])('refuse une sortie %s sans rien écrire', async (_cas, corps, statut, extrait) => {
    const reponse = await sortir(corps)
    expect(reponse.status).toBe(statut)
    expect((await reponse.json()).error).toContain(extrait)
    expect(h.mouvements).toEqual([])
    expect(h.lot.etat).toBe('pret')
  })

  it('refuse une perte à venir, qui viderait la cave dès aujourd’hui (FB-KY5BSB)', async () => {
    const reponse = await sortir({ nbPieces: 3, date: '2099-12-29' })
    expect(reponse.status).toBe(422)
    expect(await reponse.json()).toMatchObject({ error: MESSAGE_SORTIE_STOCK_FUTURE, champ: 'date' })
    expect(h.mouvements).toEqual([])
  })

  it('accepte une perte le jour de la fabrication, et le retrait de tout un lot périmé', async () => {
    expect((await sortir({ nbPieces: 1, date: '2026-12-15' })).status).toBe(201)
    h.lot.dlc = new Date('2026-12-16')
    expect((await sortir({ nbPieces: 3 })).status).toBe(201)
    expect(h.lot).toMatchObject({ etat: 'ecoule', etatAvantEcoule: 'pret' })
  })

  it('sur un lot vendu en partie au poids, un ajustement en pièces demande aussi le poids', async () => {
    // Trois tommes de 0,3 kg données au kilo : le compte en dit toujours quatre.
    expect((await sortir({ type: 'sortie_don', poidsKg: 0.9 })).status).toBe(201)
    for (const nbPieces of [1, 3]) {
      const refus = await sortir({ type: 'ajustement', nbPieces })
      expect(refus.status).toBe(400)
      expect((await refus.json()).error).toContain('0,001 kg si elles ont déjà été vendues au kilo')
    }
    expect(h.mouvements).toHaveLength(1)
    expect((await sortir({ type: 'ajustement', nbPieces: 3, poidsKg: 0.001 })).status).toBe(201)
    expect(h.lot.etat).toBe('pret')
  })

  it('sur ce lot, une perte sans pesée ne le vide pas avant sa dernière pièce', async () => {
    // Trois tommes un peu lourdes, données au kilo : la dernière ne pèse que 0,24 kg.
    for (const poidsKg of [0.33, 0.33, 0.3]) await sortir({ type: 'sortie_don', poidsKg })
    expect((await sortir({ nbPieces: 1 })).status).toBe(201)
    expect(h.mouvements[3]).toMatchObject({ nbPieces: 1, poidsKg: 0.237 })
    expect(h.lot.etat).toBe('pret')
    // Le compte en garde trois ; les retirer toutes vide le lot.
    expect((await sortir({ nbPieces: 3 })).status).toBe(201)
    expect(h.lot.etat).toBe('ecoule')
  })

  it('un ajustement qui vide le lot l’écoule, comme une perte', async () => {
    expect((await sortir({ type: 'ajustement', nbPieces: 4 })).status).toBe(201)
    expect(h.lot.etat).toBe('ecoule')
  })
})

describe('DELETE /api/elevage/mouvements-fromage', () => {
  it.each([
    ['affinage', true],
    ['pret', false],
  ])('rend l’état « %s » au lot que la sortie avait épuisé', async (etat, signale) => {
    h.lot.etat = etat
    await sortir({ nbPieces: 4 })
    expect(h.lot.etat).toBe('ecoule')
    const corps = await (await supprimer('m1')).json()
    expect(h.lot).toMatchObject({ etat, etatAvantEcoule: null })
    expect(corps.success).toBe(true)
    expect('info' in corps).toBe(signale)
  })

  it('remet en affinage un lot épuisé avant que l’état quitté soit noté', async () => {
    h.lot.etat = 'ecoule'
    h.mouvements = [{ id: 'm1', lotFromageId: 'lot-1', venteProduitId: null, nbPieces: 4, poidsKg: 0 }]
    expect((await supprimer('m1')).status).toBe(200)
    expect(h.lot.etat).toBe('affinage')
  })

  it.each([
    ['issue d’une vente', () => { h.mouvements[0].venteProduitId = 7 }, 409, 'annulez la vente'],
    ['liée à un document commercial', () => { h.commerciaux = 1 }, 409, 'document commercial'],
    ['inconnue', () => { h.mouvements = [] }, 404, 'introuvable'],
  ])('refuse de supprimer une sortie %s', async (_cas, preparer, statut, extrait) => {
    h.mouvements = [{ id: 'm1', lotFromageId: 'lot-1', venteProduitId: null, nbPieces: 1, poidsKg: 0 }]
    preparer()
    const avant = h.mouvements.length
    const reponse = await supprimer('m1')
    expect(reponse.status).toBe(statut)
    expect((await reponse.json()).error).toContain(extrait)
    expect(h.mouvements).toHaveLength(avant)
  })
})
