/**
 * Fiches du 2026-12-31 : une casse de trois œufs, ou une vente, dont la réponse se perd puis que l'on ressaisit
 * après rechargement, ne compte qu'une fois ; retirée entre-temps, elle se recrée.
 * Base jetable uniquement.
 */
import { NextRequest } from 'next/server'
import { afterAll, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth-utils', async () => (await import('@/lib/comptabilite/__tests__/fixtures/ferme-comptable')).authFictive)

import prisma from '@/lib/prisma'
import { ENTETE_CLE_CREATION, ENTETE_DEJA_CREE } from '@/lib/creation-cliente'
import { BASE_JETABLE, creerFerme } from '@/lib/comptabilite/__tests__/fixtures/ferme-comptable'
import { GET as lireStock, POST as sortir } from './route'
import { GET as lireVentes, POST as vendre } from '../ventes/route'

const envoyer = (route: (r: NextRequest) => Promise<Response>, chemin: string, corps: object, cle: string) =>
  route(new NextRequest(`http://localhost/api/${chemin}`, { method: 'POST', headers: { 'content-type': 'application/json', [ENTETE_CLE_CREATION]: cle }, body: JSON.stringify(corps) }))

describe.skipIf(!BASE_JETABLE)('élevage : une création rejouée ne compte qu’une fois', () => {
  afterAll(async () => { await prisma.$disconnect() })

  it('sortie d’œufs : même clé, un seul mouvement ; retiré depuis, il se recrée ; la lecture sert la portée', async () => {
    const userId = await creerFerme('franchise-293b')
    const ponte = await prisma.productionOeuf.create({ data: { userId, date: new Date(Date.now() - 2 * 86_400_000), quantite: 14 } })
    const casse = { productionId: ponte.id, type: 'casse', quantite: 3, date: new Date().toISOString().slice(0, 10), notes: null }
    const cle = crypto.randomUUID()
    const premiere = await envoyer(sortir, 'elevage/stock-oeufs', casse, cle)
    expect(premiere.status, JSON.stringify(await premiere.clone().json())).toBe(201)
    const rejouee = await envoyer(sortir, 'elevage/stock-oeufs', casse, cle)
    expect([rejouee.status, rejouee.headers.has(ENTETE_DEJA_CREE)]).toEqual([201, true])
    expect(await prisma.mouvementStockOeuf.count({ where: { userId } })).toBe(1)
    // Retiré entre-temps : le réessai le dit sans refaire la casse ; notée de nouveau, elle compte.
    await prisma.mouvementStockOeuf.deleteMany({ where: { userId } })
    const annulee = await envoyer(sortir, 'elevage/stock-oeufs', casse, cle)
    expect([annulee.status, (await annulee.json()).code]).toEqual([409, 'ENVOI_ANNULE'])
    expect(await prisma.mouvementStockOeuf.count({ where: { userId } })).toBe(0)
    expect((await envoyer(sortir, 'elevage/stock-oeufs', casse, crypto.randomUUID())).status).toBe(201)
    const lu = await (await lireStock()).json()
    expect(lu.porteeSortie).toMatch(/^[0-9a-f]{64}$/)
  })

  it('vente : même clé, une seule vente et un seul mouvement d’œufs ; la lecture sert la portée', async () => {
    const userId = await creerFerme('franchise-293b')
    await prisma.productionOeuf.create({ data: { userId, date: new Date(Date.now() - 2 * 86_400_000), quantite: 13 } })
    const vente = { date: new Date().toISOString().slice(0, 10), type: 'oeufs', quantite: 6, unite: 'unite', prixUnitaire: 0.35, paye: false, modeReglement: 'À crédit', client: 'Client fictif' }
    const cle = crypto.randomUUID()
    const premiere = await envoyer(vendre, 'elevage/ventes', vente, cle)
    expect(premiere.status, JSON.stringify(await premiere.clone().json())).toBe(201)
    const rejouee = await envoyer(vendre, 'elevage/ventes', vente, cle)
    expect([rejouee.status, rejouee.headers.has(ENTETE_DEJA_CREE)]).toEqual([201, true])
    expect([await prisma.venteProduit.count({ where: { userId } }), await prisma.mouvementStockOeuf.count({ where: { userId } })]).toEqual([1, 1])
    const lu = await (await lireVentes(new NextRequest('http://localhost/api/elevage/ventes?annee=all'))).json()
    expect(lu.porteeVente).toMatch(/^[0-9a-f]{64}$/)
    expect(lu.data).toHaveLength(1)
  })
})
