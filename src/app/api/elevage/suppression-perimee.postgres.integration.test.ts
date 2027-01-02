/**
 * Élevage : une suppression confirmée sur un poste pendant qu'un autre corrige
 * la fiche, et deux distributions envoyées ensemble (fiches du 2027-01-01). Par
 * les routes de l'écran, sur PostgreSQL. Seule l'identité est simulée.
 */
import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth-utils', async () => (await import('@/lib/comptabilite/__tests__/fixtures/ferme-comptable')).authFictive)
vi.mock('@/lib/abonnement/serveur', () => ({ serviceAutorise: async () => true }))

import db from '@/lib/prisma'
import { avecEtatVu, vueVersion } from '@/lib/api/etat-vu'
import { BASE_JETABLE, creerFerme } from '@/lib/comptabilite/__tests__/fixtures/ferme-comptable'
import { DELETE as annulerAbattage } from './abattages/route'
import { DELETE as supprimerDistribution, PATCH as corrigerDistribution, POST as distribuer } from './consommations-aliments/route'
import { DELETE as supprimerNaissance } from './naissances/route'
import { DELETE as supprimerRuche } from './production-ruche/route'
import { DELETE as supprimerReservation } from './reservations/route'
import { DELETE as supprimerSoin } from './soins/route'

type Supprimer = (r: NextRequest) => Promise<Response>
const env = (method: string, corps: object) => new NextRequest('http://localhost/api/elevage/consommations-aliments', { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(corps) })
const lire = async (r: Response, statut: number) => { const c = await r.json(); expect(r.status, JSON.stringify(c)).toBe(statut); return c }
const effacer = (route: Supprimer, id: number | string, vue?: { version: number }) => {
  const url = `http://localhost/api/elevage/x?id=${id}`
  return route(new NextRequest(vue ? avecEtatVu(url, vueVersion(vue)) : url, { method: 'DELETE' }))
}
const aliments: string[] = [], especes: string[] = []

describe.skipIf(!BASE_JETABLE)('élevage : suppressions confirmées et distributions simultanées', () => {
  let userId: string, foin: string
  beforeEach(async () => {
    userId = await creerFerme()
    foin = `foin-${randomUUID()}`; aliments.push(foin)
    await db.aliment.create({ data: { id: foin, nom: 'Foin fictif', ownerUserId: userId, origine: 'prive', prix: 0.46 } })
    await db.userStockAliment.create({ data: { userId, alimentId: foin, stock: 12, prix: 0.46 } })
  })
  afterAll(async () => {
    await db.consommationAliment.deleteMany({ where: { alimentId: { in: aliments } } })
    await db.aliment.deleteMany({ where: { id: { in: aliments } } })
    await db.$disconnect()
  })

  const stock = async () => (await db.userStockAliment.findUniqueOrThrow({ where: { userId_alimentId: { userId, alimentId: foin } } })).stock
  const charges = async () => (await db.depenseManuelle.findMany({ where: { userId }, orderBy: { id: 'asc' } })).map((d) => d.montant)
  const distribution = (quantite: number, plus: object = {}) => ({ alimentId: foin, date: new Date().toISOString(), quantite, ...plus })

  it('la distribution corrigée à 6,5 kg n’est pas emportée par la question posée sur 2,5 kg', async () => {
    const { data: servie } = await lire(await distribuer(env('POST', distribution(2.5))), 201)
    expect([await stock(), await charges()]).toEqual([9.5, [1.15]])
    // Au bureau : la même distribution passe à 6,5 kg.
    await lire(await corrigerDistribution(env('PATCH', { id: servie.id, ...distribution(6.5), versionLue: servie.version })), 200)
    expect([await stock(), await charges()]).toEqual([5.5, [2.99]])

    const refus = await lire(await effacer(supprimerDistribution, servie.id, servie), 409)
    expect(refus).toMatchObject({ code: 'FICHE_CHANGEE', error: expect.stringMatching(/^Cette consommation a changé depuis que la question s’est affichée : rien n’a été supprimé/) })
    expect([await stock(), await charges()]).toEqual([5.5, [2.99]])

    // Relue, la même question passe et rend ce qui a vraiment été servi.
    await lire(await effacer(supprimerDistribution, servie.id, await db.consommationAliment.findUniqueOrThrow({ where: { id: servie.id } })), 200)
    expect([await stock(), await charges(), await db.consommationAliment.count({ where: { userId } })]).toEqual([12, [], 0])
    // Une seconde demande ne rend rien de plus.
    await lire(await effacer(supprimerDistribution, servie.id), 404)
    expect(await stock()).toBe(12)
  })

  it('deux suppressions envoyées ensemble ne rendent le foin qu’une fois', async () => {
    const { data: servie } = await lire(await distribuer(env('POST', distribution(4))), 201)
    const statuts = (await Promise.all([effacer(supprimerDistribution, servie.id, servie), effacer(supprimerDistribution, servie.id, servie)])).map((r) => r.status).sort()
    expect([statuts, await stock()]).toEqual([[200, 404], 12])
  })

  it('7 kg et 6 kg validés ensemble sur 12 kg : la seconde demande confirmation', async () => {
    const reponses = await Promise.all([distribuer(env('POST', distribution(7, { notes: 'Étable' }))), distribuer(env('POST', distribution(6, { notes: 'Pâture' })))])
    expect(reponses.map((r) => r.status).sort()).toEqual([201, 422])
    const refusee = reponses.findIndex((r) => r.status === 422)
    expect(await reponses[refusee].json()).toMatchObject({ code: 'STOCK_INSUFFISANT' })
    const [passee, autre] = refusee === 0 ? [6, 7] : [7, 6]
    expect([await stock(), (await charges()).length]).toEqual([12 - passee, 1])
    // Confirmée, elle s'enregistre, charge comprise.
    await lire(await distribuer(env('POST', distribution(autre, { overrideStock: true }))), 201)
    expect([await stock(), (await charges()).length]).toEqual([-1, 2])
  })

  it('un aliment jamais compté le dit sous son propre code, sans rien écrire', async () => {
    await db.userStockAliment.deleteMany({ where: { userId } })
    expect((await lire(await distribuer(env('POST', distribution(1))), 422)).code).toBe('STOCK_NON_INITIALISE')
    expect(await db.consommationAliment.count({ where: { userId } })).toBe(0)
  })

  it('soin, récolte de ruche, abattage, naissance, réservation : même garde, et la fiche relue se supprime', async () => {
    const especeAnimaleId = randomUUID(); especes.push(especeAnimaleId)
    await db.especeAnimale.create({ data: { id: especeAnimaleId, nom: `Poule ${especeAnimaleId}`, type: 'volaille', production: 'oeufs' } })
    const lot = await db.lotAnimaux.create({ data: { userId, especeAnimaleId, nom: 'Lot fictif', quantiteInitiale: 20, quantiteActuelle: 20, dateArrivee: new Date(Date.now() - 100 * 86_400_000) } })
    const hier = new Date(Date.now() - 86_400_000)
    const soin = await db.soinAnimal.create({ data: { userId, lotId: lot.id, date: hier, type: 'Parage', fait: false } })
    const miel = await db.productionRuche.create({ data: { userId, date: hier, produit: 'miel', quantite: 5, unite: 'kg' } })
    const abattage = await db.abattage.create({ data: { userId, lotId: lot.id, date: hier, quantite: 2, destination: 'auto_consommation' } })
    const naissance = await db.naissanceAnimale.create({ data: { userId, lotId: lot.id, date: hier, nombreNes: 3, nombreVivants: 3 } })
    const reservation = await db.reservationElevage.create({ data: { userId, acquereurNom: 'Client fictif' } })
    const corrigee = { version: { increment: 1 } }
    const cas = [
      { nom: 'Ce soin', route: supprimerSoin, fiche: soin, corriger: () => db.soinAnimal.update({ where: { id: soin.id }, data: { ...corrigee, notes: 'Corrigé au bureau' } }), reste: () => db.soinAnimal.count({ where: { id: soin.id } }) },
      { nom: 'Cette récolte', route: supprimerRuche, fiche: miel, corriger: () => db.productionRuche.update({ where: { id: miel.id }, data: { ...corrigee, quantite: 8 } }), reste: () => db.productionRuche.count({ where: { id: miel.id } }) },
      { nom: 'Cet abattage', route: annulerAbattage, fiche: abattage, corriger: () => db.abattage.update({ where: { id: abattage.id }, data: { ...corrigee, quantite: 4 } }), reste: () => db.abattage.count({ where: { id: abattage.id, annule: false } }) },
      { nom: 'Cette naissance', route: supprimerNaissance, fiche: naissance, corriger: () => db.naissanceAnimale.update({ where: { id: naissance.id }, data: { ...corrigee, nombreVivants: 2 } }), reste: () => db.naissanceAnimale.count({ where: { id: naissance.id } }) },
      { nom: 'Cette réservation', route: supprimerReservation, fiche: reservation, corriger: () => db.reservationElevage.update({ where: { id: reservation.id }, data: { ...corrigee, montant: 120 } }), reste: () => db.reservationElevage.count({ where: { id: reservation.id } }) },
    ]
    for (const c of cas) {
      const suite = await c.corriger()
      const refus = await lire(await effacer(c.route as Supprimer, c.fiche.id, c.fiche), 409)
      expect([refus.code, refus.error.startsWith(`${c.nom} a changé`), await c.reste()], c.nom).toEqual(['FICHE_CHANGEE', true, 1])
      await lire(await effacer(c.route as Supprimer, c.fiche.id, suite), 200)
      expect(await c.reste(), c.nom).toBe(0)
    }
  })
})
