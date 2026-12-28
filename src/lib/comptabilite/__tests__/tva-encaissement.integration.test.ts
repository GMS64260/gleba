/**
 * TVA du réel simplifié agricole, due au paiement (revue du 2026-12-27) :
 * une vente de 2025 payée en partie l'année suivante était déclarée
 * entièrement en 2025.
 *
 * Base jetable uniquement : DATABASE_URL = TEST_DATABASE_URL (base
 * `gleba_tests`), sinon la suite est ignorée.
 */
import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { afterAll, describe, expect, it, vi } from 'vitest'

const identite = vi.hoisted(() => ({ userId: '' }))
vi.mock('@/lib/auth-utils', () => ({
  requireAuthApi: async () => ({ error: null, session: { user: { id: identite.userId, acteurId: identite.userId, peutEcrireExploitation: true, estProprietaireExploitation: true } } }),
}))

import prisma from '@/lib/prisma'
import { GET as aideTva } from '@/app/api/comptabilite/tva/ca3/route'
import { GET as bilan } from '@/app/api/comptabilite/bilan/route'
import { bornesPeriodeTva } from '@/lib/comptabilite/periode-tva'
import { annulerReglement, enregistrerReglement } from '@/lib/comptabilite/reglements'
import { computeTvaPeriode } from '@/lib/kpi/tva'

const url = process.env.DATABASE_URL
const active = !!url && url === process.env.TEST_DATABASE_URL && new URL(url).pathname === '/gleba_tests'
const jour = (d: string) => new Date(`${d}T00:00:00.000Z`)

describe.skipIf(!active)('TVA à l’encaissement du réel simplifié agricole', () => {
  afterAll(async () => { await prisma.$disconnect() })

  async function ferme(regimeTva = 'reel-simplifie', optionTvaDebits = false) {
    const userId = randomUUID(); identite.userId = userId
    await prisma.user.create({ data: { id: userId, email: `${userId}@example.invalid` } })
    await prisma.exploitation.create({ data: { userId, raisonSociale: 'Ferme fictive', formeJuridique: 'EI', regimeFiscal: 'reel-simplifie', regimeTva, optionTvaDebits, territoire: 'METROPOLE', devise: 'EUR', siret: '73282932000074', siren: '732829320', adresseSiege: '1 rue fictive', codePostal: '64000', ville: 'Essai', emailContact: 'qa@example.invalid' } })
    const annee = (a: number) => { const { debut, fin } = bornesPeriodeTva(a, null); return computeTvaPeriode(userId, debut, fin) }
    /** 100 € HT, TVA 5,5 %. */
    const facturer = (date: string, extra: object = {}) => prisma.facture.create({
      data: {
        userId, numero: `F-${randomUUID().slice(0, 8)}`, type: 'facture', statut: 'emise', date: jour(date), clientNom: 'Client fictif', objet: 'Légumes',
        totalHT: 100, totalTVA: 5.5, totalTTC: 105.5, totauxParTauxTva: { '5.5': { ht: 100, tva: 5.5, ttc: 105.5 } }, emetteurSnapshot: { regimeTva, optionTvaDebits }, ...extra,
      },
    })
    const regler = (id: number, montant: number, date: string, type: 'Facture' | 'VenteManuelle' = 'Facture', extra: object = {}) =>
      enregistrerReglement(userId, userId, { type, id, montant, date: jour(date), modeReglement: 'Virement', cleIdempotence: randomUUID(), ...extra })
    return { userId, annee, facturer, regler }
  }

  it('déclare chaque paiement dans son année, et le solde au centime', async () => {
    const f = await ferme()
    const { id } = await f.facturer('2025-12-15')
    await f.regler(id, 21.1, '2025-12-20')
    await f.regler(id, 84.4, '2026-01-10')
    const [a2025, a2026] = [await f.annee(2025), await f.annee(2026)]
    expect(a2025.collectee).toMatchObject({ total: 1.1, baseTotal: 20 })
    expect(a2025.facturee).toBe(5.5)
    expect(a2025.enAttente).toEqual({ base: 80, tva: 4.4, nombre: 1 })
    expect(a2026.collectee).toMatchObject({ total: 4.4, baseTotal: 80 })
    expect(a2026.facturee).toBe(0)
    expect(a2026.enAttente).toEqual({ base: 0, tva: 0, nombre: 0 })
  })

  it('trois paiements qui ne tombent pas juste font la TVA de la facture', async () => {
    const f = await ferme()
    const { id } = await f.facturer('2024-11-15')
    await f.regler(id, 35.17, '2024-12-01')
    await f.regler(id, 35.17, '2025-03-01')
    await f.regler(id, 35.16, '2026-02-01')
    const parts = [await f.annee(2024), await f.annee(2025), await f.annee(2026)].map((t) => t.collectee)
    expect(parts.reduce((n, c) => n + Math.round(c.total * 100), 0)).toBe(550)
    expect(parts.reduce((n, c) => n + Math.round(c.baseTotal * 100), 0)).toBe(10000)
  })

  it('ne déclare rien d’une facture que personne n’a payée, et garde son résultat hors taxes', async () => {
    const f = await ferme()
    await f.facturer('2025-06-15')
    expect((await f.annee(2025)).collectee.total).toBe(0)
    const reponse = await (await bilan(new NextRequest('http://localhost/api/comptabilite/bilan?year=2025'))).json()
    expect(reponse.passif).toMatchObject({ resultatExercice: 100, tvaAPayer: 0, tvaEnAttente: 5.5 })
    expect(reponse.actif.creances).toBe(105.5)
  })

  it('un avoir retire la TVA de ce qui ne sera jamais payé, à sa date', async () => {
    const f = await ferme()
    const facture = await f.facturer('2025-06-15')
    await f.regler(facture.id, 105.5, '2025-06-20')
    await f.facturer('2026-02-01', { type: 'avoir', factureOrigineId: facture.id })
    expect((await f.annee(2025)).collectee.total).toBe(5.5)
    expect((await f.annee(2026)).collectee).toMatchObject({ total: -5.5, baseTotal: -100 })
  })

  it('un paiement rejeté l’année suivante retire sa TVA à ce moment-là, pas avant', async () => {
    const f = await ferme()
    const facture = await f.facturer('2025-06-15')
    const r = await f.regler(facture.id, 105.5, '2025-06-20')
    await annulerReglement(f.userId, f.userId, r.id, 'Chèque sans provision', 'rejet')
    const annuleLe = (await prisma.reglement.findUniqueOrThrow({ where: { id: r.id } })).annuleLe!
    expect((await f.annee(2025)).collectee.total).toBe(5.5)
    expect((await f.annee(annuleLe.getFullYear())).collectee.total).toBe(-5.5)
  })

  // 1 055 € saisis pour 105,50 € : corrigée en janvier, la saisie laissait sa TVA dans l'année d'avant.
  it('une erreur de saisie corrigée ne compte à aucune date', async () => {
    const f = await ferme()
    const facture = await f.facturer('2025-06-15')
    const r = await f.regler(facture.id, 105.5, '2025-06-20')
    await annulerReglement(f.userId, f.userId, r.id, 'Payé en fait en janvier')
    await f.regler(facture.id, 105.5, '2026-01-10')
    const annuleLe = (await prisma.reglement.findUniqueOrThrow({ where: { id: r.id } })).annuleLe!
    expect((await f.annee(2025)).collectee.total).toBe(0)
    expect((await f.annee(2026)).collectee.total).toBe(5.5)
    if (annuleLe.getFullYear() !== 2026) expect((await f.annee(annuleLe.getFullYear())).collectee.total).toBe(0)
  })

  it('l’option pour les débits ne déplace pas la TVA des ventes d’avant', async () => {
    const f = await ferme('reel-simplifie', true)
    await prisma.exploitation.update({ where: { userId: f.userId }, data: { optionTvaDebitsHistorique: [{ du: '2026-01-01', option: true }] } })
    const vente = (date: string) => prisma.venteManuelle.create({ data: { userId: f.userId, categorie: 'legumes', description: 'Panier', date: jour(date), montant: 105.5, montantHT: 100, montantTVA: 5.5, tauxTVA: 5.5, paye: false } })
    const avant = await vente('2025-12-15')
    await vente('2026-02-01')
    // Décembre reste dû au paiement ; février se déclare à sa date.
    expect((await f.annee(2025)).collectee.total).toBe(0)
    expect(await f.annee(2026)).toMatchObject({ collectee: { total: 5.5 }, aLEncaissement: false })
    await f.regler(avant.id, 105.5, '2026-03-01', 'VenteManuelle')
    expect((await f.annee(2026)).collectee.total).toBe(11)
    // Arrêtée ensuite : ce qui a été déclaré à sa date n'est pas déclaré deux fois.
    await prisma.exploitation.update({ where: { userId: f.userId }, data: { optionTvaDebits: false, optionTvaDebitsHistorique: [{ du: '2026-01-01', option: true }, { du: '2026-12-01', option: false }] } })
    expect((await f.annee(2026)).collectee.total).toBe(11)
  })

  it('nomme les ventes d’avant la période que l’ancienne aide comptait déjà', async () => {
    const f = await ferme()
    const facture = await f.facturer('2025-12-15')
    await f.regler(facture.id, 105.5, '2026-01-10')
    const t = await f.annee(2026)
    expect(t.dejaDeclarables).toEqual({ tva: 5.5, ventes: [{ libelle: `Facture ${facture.numero}`, date: '2025-12-15', tva: 5.5 }] })
    expect((await f.annee(2025)).dejaDeclarables).toBeNull()
    const csv = await (await aideTva(new NextRequest('http://localhost/api/comptabilite/tva/ca3?year=2026&format=csv'))).text()
    expect(csv).toContain('si vous l’aviez déjà déclarée ainsi, retirez-la')
  })

  it('une vente faite et payée depuis la nouvelle règle n’est pas signalée', async () => {
    const f = await ferme()
    const facture = await f.facturer('2027-01-05')
    await prisma.facture.update({ where: { id: facture.id }, data: { statut: 'payee', datePaiement: jour('2028-01-10') } })
    expect(await f.annee(2028)).toMatchObject({ collectee: { total: 5.5 }, dejaDeclarables: null })
  })

  it('suit les ventes au détail comme les factures', async () => {
    const f = await ferme()
    const vente = (data: object) => prisma.venteManuelle.create({ data: { userId: f.userId, categorie: 'legumes', description: 'Panier', date: jour('2025-12-15'), montant: 105.5, montantHT: 100, montantTVA: 5.5, tauxTVA: 5.5, ...data } })
    const due = await vente({ paye: false })
    await vente({ paye: true })
    expect((await f.annee(2025)).collectee.total).toBe(5.5)
    await f.regler(due.id, 105.5, '2026-01-10', 'VenteManuelle')
    expect((await f.annee(2025)).collectee.total).toBe(5.5)
    expect((await f.annee(2026)).collectee.total).toBe(5.5)
  })

  it.each([['reel-normal', false], ['reel-simplifie', true]] as const)('garde la date de la facture (%s, débits : %s)', async (regime, debits) => {
    const f = await ferme(regime, debits)
    await f.facturer('2025-12-15')
    const t = await f.annee(2025)
    expect(t.collectee.total).toBe(5.5)
    expect(t.enAttente).toBeNull()
  })

  it('déclare encore, une fois en franchise, ce qui a été vendu au réel simplifié', async () => {
    const f = await ferme('franchise')
    await prisma.regimeTvaPeriode.createMany({ data: [{ userId: f.userId, regimeTva: 'reel-simplifie', dateEffet: null }, { userId: f.userId, regimeTva: 'franchise', dateEffet: jour('2026-01-01') }] })
    const { id } = await f.facturer('2025-12-15', { emetteurSnapshot: { regimeTva: 'reel-simplifie', optionTvaDebits: false } })
    await f.regler(id, 105.5, '2026-01-10')
    const t = await f.annee(2026)
    expect(t).toMatchObject({ franchise: false, solde: { tvaAPayer: 5.5 } })
    expect((await f.annee(2027)).franchise).toBe(true)
  })

  it('nomme la bonne déclaration et signale les ventes à 0 %', async () => {
    const f = await ferme()
    await f.facturer('2025-06-15', { statut: 'payee', datePaiement: jour('2025-06-20') })
    await prisma.venteManuelle.create({ data: { userId: f.userId, categorie: 'legumes', description: 'Vente à l’export', date: jour('2025-07-01'), montant: 1000, montantHT: 1000, montantTVA: 0, tauxTVA: 0, paye: true } })
    const r = await aideTva(new NextRequest('http://localhost/api/comptabilite/tva/ca3?year=2025&format=csv'))
    const csv = await r.text()
    expect(r.headers.get('content-disposition')).toContain('TVA-2025')
    expect(csv).toContain('3517-AGR')
    expect(csv).not.toContain('Aide à la déclaration TVA CA3')
    expect(csv).toContain('"Base HT 0 % (opérations sans TVA, à qualifier)";1000.00')
    expect(csv).toContain('"TVA nette due (solde à payer)";5.50')
  })
})
