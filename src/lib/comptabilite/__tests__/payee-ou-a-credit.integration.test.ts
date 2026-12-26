/**
 * « Payée » et « À crédit » s'excluent. Les deux à la fois, une écriture était
 * réglée à l'écran, encore due au FEC, et absente des pièces sans mode de
 * règlement à compléter. Rejoué avec les corps qu'envoient les écrans.
 *
 * Base jetable uniquement (`gleba_tests`), sinon la suite est ignorée.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth-utils', async () => (await import('./fixtures/ferme-comptable')).authFictive)
vi.mock('@/lib/abonnement/serveur', async (importOriginal) => ({ ...(await importOriginal<object>()), serviceAutorise: async () => true }))

import { NextRequest } from 'next/server'
import prisma from '@/lib/prisma'
import { PATCH as corrigerVente, POST as creerVente } from '@/app/api/comptabilite/ventes-manuelles/route'
import { PATCH as corrigerDepense, POST as creerDepense } from '@/app/api/comptabilite/depenses-manuelles/route'
import { PATCH as corrigerElevage, POST as vendreElevage } from '@/app/api/elevage/ventes/route'
import { chargerEncoursCompta } from '@/lib/comptabilite/encours'
import { appeler, BASE_JETABLE, creerFerme, soldesFec, total } from './fixtures/ferme-comptable'

const VENTES = 'comptabilite/ventes-manuelles', DEPENSES = 'comptabilite/depenses-manuelles', ELEVAGE = 'elevage/ventes'
const vente = { date: '2026-10-05', categorie: 'legumes', description: 'Paniers', montant: 100, tauxTVA: 0 }
const depense = { date: '2026-10-05', categorie: 'carburant', description: 'Gazole', montant: 60, tauxTVA: 0 }

describe.skipIf(!BASE_JETABLE)('une écriture est payée ou à crédit, jamais les deux', () => {
  let userId = ''
  beforeEach(async () => { userId = await creerFerme('franchise-293b') })
  afterEach(async () => { await prisma.user.delete({ where: { id: userId } }) })

  const lue = async () => {
    const select = { paye: true, modeReglement: true } as const
    return (await prisma.venteManuelle.findFirst({ where: { userId }, select })) ?? prisma.depenseManuelle.findFirst({ where: { userId }, select })
  }
  /** Reste dû à l'écran, puis soldes de tiers et de trésorerie au FEC. */
  const comptes = async () => {
    const { creances, dettes } = await chargerEncoursCompta(userId, null, new Date('2026-12-31T22:59:59Z'), 'EUR')
    const soldes = await soldesFec()
    const [clients, fournisseurs, banque] = ['411', '401', '512'].map((racine) => total(Object.entries(soldes).filter(([compte]) => compte.startsWith(racine)).map(([, solde]) => solde)))
    return { du: [creances.total, dettes.total], fec: [clients, 0 - fournisseurs], banque }
  }

  it.each([
    ['vente', creerVente, corrigerVente, VENTES, vente, { du: [100, 0], fec: [100, 0], banque: 0 }, { du: [0, 0], fec: [0, 0], banque: 100 }],
    ['dépense', creerDepense, corrigerDepense, DEPENSES, depense, { du: [0, 60], fec: [0, 60], banque: 0 }, { du: [0, 0], fec: [0, 0], banque: -60 }],
  ])('%s de Transactions : à crédit elle reste due, payée elle perd ce mode', async (_, creer, corriger, chemin, corps, aCredit, reglee) => {
    const { id } = await appeler(creer, chemin, 'POST', { ...corps, modeReglement: 'À crédit' })
    expect(await lue()).toEqual({ paye: false, modeReglement: 'À crédit' })
    expect(await comptes()).toEqual(aCredit)

    await appeler(corriger, chemin, 'PATCH', { id, paye: true })
    expect(await lue()).toEqual({ paye: true, modeReglement: null })

    await appeler(corriger, chemin, 'PATCH', { id, modeReglement: 'Virement' })
    expect(await comptes()).toEqual(reglee)

    await appeler(corriger, chemin, 'PATCH', { id, modeReglement: 'À crédit' })
    expect(await lue()).toEqual({ paye: false, modeReglement: 'À crédit' })
    expect(await comptes()).toEqual(aCredit)
  })

  it.each([
    ['vente', creerVente, corrigerVente, VENTES, vente],
    ['dépense', creerDepense, corrigerDepense, DEPENSES, depense],
  ])('%s demandée payée et à crédit : refusée, rien n’est écrit', async (_, creer, corriger, chemin, corps) => {
    const envoyer = async (route: unknown, method: string, demande: object) => {
      const r = await (route as (r: NextRequest) => Promise<Response>)(new NextRequest(`http://localhost/api/${chemin}`, { method, body: JSON.stringify(demande) }))
      return [r.status, JSON.stringify(await r.json())] as const
    }
    const refus = expect.stringContaining('À crédit, l’écriture reste à régler')
    expect(await envoyer(creer, 'POST', { ...corps, paye: true, modeReglement: 'À crédit' })).toEqual([400, refus])
    expect(await lue()).toBeNull()
    const { id } = await appeler(creer, chemin, 'POST', { ...corps, modeReglement: 'CB' })
    expect(await envoyer(corriger, 'PATCH', { id, paye: true, modeReglement: 'À crédit' })).toEqual([400, refus])
    expect(await lue()).toEqual({ paye: true, modeReglement: 'CB' })
  })

  it('viande vendue à crédit puis cochée payée dans l’atelier : le mode est à compléter, pas « À crédit »', async () => {
    await appeler(vendreElevage, ELEVAGE, 'POST', { date: '2026-10-05', type: 'viande', quantite: 12, unite: 'kg', prixUnitaire: 0.5, modeReglement: 'À crédit' })
    const { id } = await prisma.venteProduit.findFirstOrThrow({ where: { userId } })
    expect(await lue()).toEqual({ paye: false, modeReglement: 'À crédit' })
    await appeler(corrigerElevage, ELEVAGE, 'PATCH', { id, paye: true })
    expect(await lue()).toEqual({ paye: true, modeReglement: null })
    // Transactions la repasse à crédit : l'atelier suit.
    const { id: ecriture } = await prisma.venteManuelle.findFirstOrThrow({ where: { userId } })
    await appeler(corrigerVente, VENTES, 'PATCH', { id: ecriture, modeReglement: 'À crédit' })
    expect(await prisma.venteProduit.findFirst({ where: { id }, select: { paye: true } })).toEqual({ paye: false })
    expect(await comptes()).toEqual({ du: [6, 0], fec: [6, 0], banque: 0 })
  })
})
