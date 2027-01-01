/**
 * Fiches du 2026-12-31 sur la ruche : une récolte bloquée était annoncée disponible, et sa destruction de
 * 125 g, réponse perdue puis ressaisie après rechargement, était comptée deux fois.
 * Base jetable uniquement.
 */
import { NextRequest } from 'next/server'
import { afterAll, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth-utils', async () => (await import('@/lib/comptabilite/__tests__/fixtures/ferme-comptable')).authFictive)

import prisma from '@/lib/prisma'
import { ENTETE_CLE_CREATION, ENTETE_DEJA_CREE } from '@/lib/creation-cliente'
import { BASE_JETABLE, creerFerme } from '@/lib/comptabilite/__tests__/fixtures/ferme-comptable'
import { GET as lire } from '../production-ruche/route'
import { POST as sortir } from './route'

const aujourdhui = () => new Date().toISOString().slice(0, 10)
const envoyer = (corps: object, cle: string) =>
  sortir(new NextRequest('http://localhost/api/elevage/stock-ruche', { method: 'POST', headers: { 'content-type': 'application/json', [ENTETE_CLE_CREATION]: cle }, body: JSON.stringify(corps) }))
const lecture = async () => (await lire(new NextRequest(`http://localhost/api/elevage/production-ruche?annee=${new Date().getFullYear()}`))).json() as Promise<{
  porteeSortie: string
  data: Array<{ id: number; quantiteDisponible: number; quantiteBloquee: number; blocage: string | null }>
  stocks: Array<{ produit: string; disponible: number; bloque?: number }>
}>

describe.skipIf(!BASE_JETABLE)('ruche : récolte bloquée et sortie rejouée', () => {
  afterAll(async () => { await prisma.$disconnect() })

  it('la récolte bloquée sort du disponible, se détruit en la désignant, et la même destruction rejouée ne compte qu’une fois', async () => {
    const userId = await creerFerme('franchise-293b')
    const jour = new Date(`${aujourdhui()}T00:00:00.000Z`)
    const libre = await prisma.productionRuche.create({ data: { userId, date: jour, produit: 'miel', quantite: 0.5, unite: 'kg', numeroLot: 'A' } })
    const bloquee = await prisma.productionRuche.create({ data: { userId, date: jour, produit: 'miel', quantite: 1.625, unite: 'kg', numeroLot: 'B' } })
    await prisma.blocageLot.create({ data: { userId, nom: 'Miel B', type: 'ruche', date: jour, motif: 'Analyse en attente', rucheId: bloquee.id } })

    // Lecture : 0,5 kg disponible, 1,625 kg bloqué, et la portée sous laquelle l'écran garde sa clé.
    const avant = await lecture()
    expect(avant.porteeSortie).toMatch(/^[0-9a-f]{64}$/)
    expect(avant.stocks).toEqual([expect.objectContaining({ produit: 'miel', disponible: 0.5, bloque: 1.625 })])
    expect(avant.data.find((p) => p.id === bloquee.id)).toMatchObject({ quantiteDisponible: 0, quantiteBloquee: 1.625, blocage: expect.stringContaining('Analyse en attente') })
    expect(avant.data.find((p) => p.id === libre.id)).toMatchObject({ quantiteDisponible: 0.5, quantiteBloquee: 0, blocage: null })

    // Destruction de 125 g de la récolte bloquée, envoyée deux fois sous la même clé : un seul mouvement.
    const perte = { date: aujourdhui(), produit: 'miel', quantite: 0.125, unite: 'kg', type: 'destruction', productionId: bloquee.id, notes: 'Pot fêlé' }
    const cle = crypto.randomUUID()
    const premiere = await envoyer(perte, cle)
    expect(premiere.status, JSON.stringify(await premiere.clone().json())).toBe(201)
    const rejouee = await envoyer(perte, cle)
    expect([rejouee.status, rejouee.headers.has(ENTETE_DEJA_CREE)]).toEqual([201, true])
    expect(await prisma.mouvementStockRuche.count({ where: { userId } })).toBe(1)
    const apres = await lecture()
    expect(apres.stocks).toEqual([expect.objectContaining({ disponible: 0.5, bloque: 1.5 })])

    // Supprimée entre-temps : le réessai le dit sans la refaire ; notée de nouveau, elle compte.
    await prisma.mouvementStockRuche.deleteMany({ where: { userId } })
    const annulee = await envoyer(perte, cle)
    expect([annulee.status, (await annulee.json()).code]).toEqual([409, 'ENVOI_ANNULE'])
    expect(await prisma.mouvementStockRuche.count({ where: { userId } })).toBe(0)
    expect((await envoyer(perte, crypto.randomUUID())).status).toBe(201)

    // Une autoconsommation ne touche pas la récolte bloquée : seul le demi-kilo libre peut sortir.
    const trop = await envoyer({ date: aujourdhui(), produit: 'miel', quantite: 0.75, unite: 'kg', type: 'autoconsommation', notes: null }, crypto.randomUUID())
    expect(trop.status).toBeGreaterThanOrEqual(400)
    expect((await trop.json()).error).toContain('0,5 kg disponible')
  })
})
