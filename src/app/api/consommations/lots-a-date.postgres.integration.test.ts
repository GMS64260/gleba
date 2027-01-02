/**
 * Sorties de légumes : le lot hors date n'est pas donné à la place du lot frais,
 * et ce qui est revenu en stock le 1er janvier ne part pas le 31 décembre
 * (fiches du 2027-01-01). Par les routes et le service des bons, sur PostgreSQL.
 */
import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth-utils', async () => (await import('@/lib/comptabilite/__tests__/fixtures/ferme-comptable')).authFictive)

import db from '@/lib/prisma'
import { agirSurDocument, creerDocument } from '@/lib/commercial/service'
import { contenuDocumentSchema } from '@/lib/commercial/regles'
import { BASE_JETABLE, creerFerme } from '@/lib/comptabilite/__tests__/fixtures/ferme-comptable'
import { dateIsoFacture } from '@/lib/facture-regles'
import { POST as sortir } from './route'

const jour = (n = 0) => dateIsoFacture(new Date(Date.now() + n * 86_400_000))
const fr = (n: number) => jour(n).split('-').reverse().join('/')
const midi = (n: number) => new Date(`${jour(n)}T12:00:00Z`)

describe.skipIf(!BASE_JETABLE)('légumes : lots à date et sorties antidatées', () => {
  let userId: string, especeId: string
  beforeEach(async () => {
    userId = await creerFerme()
    especeId = `epinard-${randomUUID().slice(0, 8)}`
    await db.espece.create({ data: { id: especeId, nom: 'Épinard fictif', userId } })
    for (const id of ['Don', 'Pertes', 'Consommation']) await db.destination.upsert({ where: { id }, create: { id }, update: {} })
  })
  afterAll(async () => { await db.$disconnect() })

  const peser = (n: number, quantite: number, peremption: number | null) =>
    db.recolte.create({ data: { userId, especeId, date: midi(n), quantite, unite: 'kg', datePeremption: peremption == null ? null : midi(peremption) } })
  const donner = async (corps: object, statut: number) => {
    const r = await sortir(new NextRequest('http://localhost/api/consommations', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ especeId, unite: 'kg', destinationId: 'Don', ...corps }) }))
    const c = await r.json()
    expect(r.status, JSON.stringify(c)).toBe(statut)
    return c
  }
  const lots = async () => (await db.recolte.findMany({ where: { userId }, orderBy: [{ date: 'asc' }, { id: 'asc' }] })).map((l) => [dateIsoFacture(l.date), l.statut, l.quantite])

  it('un don prend le lot encore à date, et signale celui qui ne l’est plus', async () => {
    await peser(-4, 2, -1); await peser(-1, 3, 3)
    const don = await donner({ quantite: 2 }, 201)
    expect(don.avertissementPeremption).toMatch(/^Prise dans les lots encore à date : il reste 2 kg hors date en stock\. Si c’est ce lot qui est sorti, annulez/)
    expect(await lots()).toEqual([[jour(-4), 'en_stock', 2], [jour(-1), 'en_stock', 1], [jour(-1), 'don', 2]])
  })

  it('les lots à date ne suffisent pas : le lot hors date est nommé, et rien ne sort sans confirmation', async () => {
    await peser(-4, 2, -1); await peser(-1, 3, 3)
    const refus = await donner({ quantite: 4 }, 422)
    expect(refus).toMatchObject({ code: 'RECOLTE_PERIMEE', peremptionVue: expect.any(String) })
    expect(refus.error).toContain(`cette sortie prendrait 1 kg du lot récolté le ${fr(-4)}, à écouler avant le ${fr(-1)}. Confirmez si ce sont bien ces légumes qui ont été donnés.`)
    expect([await db.consommation.count({ where: { userId } }), await lots()]).toEqual([0, [[jour(-4), 'en_stock', 2], [jour(-1), 'en_stock', 3]]])
    // Sans ce qui a été montré, ou pour une autre quantité, la question se repose.
    await donner({ quantite: 4, confirmerPeremption: true }, 422)
    expect((await donner({ quantite: 5, confirmerPeremption: true, peremptionVue: refus.peremptionVue }, 422)).peremptionVue).not.toBe(refus.peremptionVue)
    const don = await donner({ quantite: 4, confirmerPeremption: true, peremptionVue: refus.peremptionVue }, 201)
    expect(don).not.toHaveProperty('avertissementPeremption')
    expect(await lots()).toEqual([[jour(-4), 'en_stock', 1], [jour(-4), 'don', 1], [jour(-1), 'don', 3]])
  })

  it('une perte prend toujours le plus ancien, sans question ; un don daté d’avant la limite aussi', async () => {
    await peser(-4, 2, -1); await peser(-3, 3, 3)
    await donner({ quantite: 1, destinationId: 'Pertes' }, 201)
    await donner({ quantite: 1, date: jour(-2) }, 201)
    expect(await lots()).toEqual([[jour(-4), 'perte', 1], [jour(-4), 'don', 1], [jour(-3), 'en_stock', 3]].sort())
  })

  const bon = async (recolteId: number, quantite: number, clientId: number) => {
    const d = await creerDocument(userId, randomUUID(), contenuDocumentSchema.parse({
      type: 'livraison', clientId, date: jour(), dateValidite: null, dateLivraison: null, objet: 'Livraison fictive',
      lignes: [{ description: 'Épinards', quantite, unite: 'kg', prixUnitaire: 3, tauxTVA: 5.5, articleStockType: 'recolte', articleStockId: String(recolteId) }],
    }))
    await agirSurDocument(userId, d.id, 'emettre')
    return d.id
  }

  it('un lot hors date déjà lié à un bon ne se donne pas depuis sa ligne : le conseil ne parle que de sa perte', async () => {
    const lot = await peser(-4, 2, -1); await peser(-1, 3, 3)
    await db.recolte.update({ where: { id: lot.id }, data: { stockDisponibleCommercial: 2 } })
    expect((await donner({ quantite: 2 }, 201)).avertissementPeremption).toBe('Prise dans les lots encore à date : il reste 2 kg hors date en stock. S’il est jeté, notez sa perte dans Récoltes > Stock.')
  })

  it('trop peu de stock, quelle que soit la date : le refus le dit, sans parler d’un retour', async () => {
    const lot = await peser(-4, 5, 5)
    const clientId = (await db.client.create({ data: { userId, nom: 'Épicerie fictive' } })).id
    const premier = await bon(lot.id, 3, clientId), second = await bon(lot.id, 3, clientId)
    await agirSurDocument(userId, premier, 'livrer', jour())
    const refus = await agirSurDocument(userId, second, 'livrer', jour(-1)).then(() => '', (e: Error) => e.message)
    expect(refus).toContain('Il en reste 2 aujourd’hui : corrigez la quantité, ou choisissez un autre lot.')
    expect(refus).not.toContain('retour')
  })

  it('la perte antidatée d’un lot désigné ne parle que de ce qui est revenu sur ce lot', async () => {
    const jete = await peser(-4, 1, 5), rendu = await peser(-4, 3, 5)
    const clientId = (await db.client.create({ data: { userId, nom: 'Épicerie fictive' } })).id
    const livre = await bon(rendu.id, 3, clientId)
    await agirSurDocument(userId, livre, 'livrer', jour(-1))
    await agirSurDocument(userId, livre, 'retourner')
    const refus = await donner({ quantite: 2, destinationId: 'Pertes', recolteId: jete.id, date: jour(-1) }, 409)
    expect(refus.error).toContain('1 kg')
    expect(refus.error).not.toContain('revenu')
  })

  it('1,25 kg rendus aujourd’hui ne se livrent pas une seconde fois « hier »', async () => {
    const lot = await peser(-4, 2, 5)
    const clientId = (await db.client.create({ data: { userId, nom: 'Épicerie fictive' } })).id
    const premier = await bon(lot.id, 1.25, clientId)
    await agirSurDocument(userId, premier, 'livrer', jour(-1))
    await agirSurDocument(userId, premier, 'retourner')
    const reste = async () => (await db.recolte.findUniqueOrThrow({ where: { id: lot.id } })).stockDisponibleCommercial
    expect(await reste()).toBe(2)

    const second = await bon(lot.id, 1.25, clientId)
    await expect(agirSurDocument(userId, second, 'livrer', jour(-1))).rejects.toThrow(/Stock insuffisant pour livrer « Épinards » le .*1,25 kg demandé\(s\), et le lot n’en avait que 0,75 ce jour-là/)
    expect([await reste(), await db.mouvementStockCommercial.count({ where: { userId } })]).toEqual([2, 2])

    // Un don du même jour suit la même règle : 0,75 kg étaient là, le reste est revenu depuis.
    const refus = await donner({ quantite: 1, date: jour(-1) }, 409)
    expect(refus.error).toContain('0,75 kg')
    expect(refus.error).toContain('1,25 kg sont revenus en stock après cette date : indiquez le jour réel de la sortie.')
    await donner({ quantite: 0.75, date: jour(-1) }, 201)
    expect(await reste()).toBe(1.25)
    // Aujourd'hui, le retour est bien là.
    await agirSurDocument(userId, second, 'livrer', jour())
    expect(await reste()).toBe(0)
  })
})
