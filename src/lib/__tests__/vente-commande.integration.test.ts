/**
 * Paiement et annulation d'une commande de boutique en comptabilité, à leurs
 * dates (FB-H3EYZ2 et FB-UBVQAS), sur PostgreSQL et par les seules fonctions
 * communes : la suite vaut dans le dépôt public comme dans l'arbre complet.
 *
 * Base jetable uniquement : DATABASE_URL = TEST_DATABASE_URL (base
 * `gleba_tests`), sinon la suite est ignorée.
 */
import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const identite = vi.hoisted(() => ({ userId: '' }))
vi.mock('@/lib/auth-utils', () => ({
  requireAuthApi: async () => ({ error: null, session: { user: { id: identite.userId, acteurId: identite.userId, peutEcrireExploitation: true, estProprietaireExploitation: true } } }),
}))

import prisma from '@/lib/prisma'
import { GET as fecRoute } from '@/app/api/comptabilite/export/fec/route'
import { annulerCommandeBoutique, confirmCommandeBoutique, livrerCommandeBoutique } from '@/lib/commande-boutique'
import { annulerReglement, enregistrerReglement, lireReglements } from '@/lib/comptabilite/reglements'
import { encaissementsCommandes, type MouvementCommande } from '@/lib/comptabilite/vente-commande'
import { tauxFiges } from './helpers/taux-figes'

const url = process.env.DATABASE_URL
const active = !!url && url === process.env.TEST_DATABASE_URL && new URL(url).pathname === '/gleba_tests'
const jour = (d: string) => new Date(`${d}T00:00:00.000Z`)
const nous = (d: string) => vi.setSystemTime(new Date(`${d}T10:00:00.000Z`))

describe.skipIf(!active)('vente d’une commande de boutique : paiement et annulation à leurs dates', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-24T10:00:00.000Z') }) })
  afterEach(() => { vi.useRealTimers() })
  afterAll(async () => { await prisma.$disconnect() })

  /** Commande de 21,10 € du 24/12, remise au client le 31/12 sans être payée. */
  async function livreeACredit() {
    const userId = randomUUID(); identite.userId = userId
    await prisma.user.create({ data: { id: userId, email: `${userId}@example.invalid` } })
    await prisma.exploitation.create({ data: { userId, raisonSociale: 'Ferme fictive', formeJuridique: 'EI', regimeFiscal: 'reel-simplifie', regimeTva: 'reel-normal', territoire: 'METROPOLE', devise: 'EUR', siren: '000000000', adresseSiege: '1 rue fictive', codePostal: '64000', ville: 'Essai', emailContact: 'qa@example.invalid' } })
    const boutique = await prisma.boutique.create({ data: { userId, slug: `ferme-${userId}`, nom: 'Ferme fictive', active: true } })
    const produit = await prisma.produitBoutique.create({ data: { userId, boutiqueId: boutique.id, nom: 'Tomme', prix: 21.1, unite: 'pièce', categorie: 'transformations', stockDispo: 10 } })
    const ligne = { produitId: produit.id, nom: 'Tomme', unite: 'pièce', quantite: 1, prixUnitaire: 21.1, total: 21.1 }
    const { id } = await prisma.commandeBoutique.create({ data: { userId, ...tauxFiges([{ ...ligne, categorie: produit.categorie }], 'reel-normal', 5.5), boutiqueId: boutique.id, numero: 'CMD-2026-0001', clientNom: 'Client fictif', clientEmail: 'client@example.invalid', total: 21.1, statut: 'confirmee', createdAt: new Date(),
      lignes: { create: [ligne] } } })
    nous('2026-12-31')
    await prisma.$transaction((tx) => livrerCommandeBoutique(id, tx), { timeout: 30_000 })
    await prisma.commandeBoutique.update({ where: { id }, data: { statut: 'livree' } })
    const payer = (modeReglement: string | null, date?: Date) => prisma.$transaction((tx) => confirmCommandeBoutique(id, { modeReglement, date }, tx), { timeout: 30_000 })
    const annuler = (remboursement?: MouvementCommande) => prisma.$transaction((tx) => annulerCommandeBoutique(id, 'Annulé', tx, { remboursement }), { timeout: 30_000 })
    const commande = () => prisma.commandeBoutique.findUniqueOrThrow({ where: { id }, select: { statut: true, paiementStatut: true } })
    const ventes = async () => (await prisma.venteManuelle.findMany({ where: { userId }, orderBy: { id: 'asc' } }))
    /** Ce que le courriel et le suivi disent au client de son argent. */
    const argent = async () => {
      const c = await prisma.commandeBoutique.findUniqueOrThrow({ where: { id }, include: { venteManuelle: true } })
      const { aRembourser, rembourse, payeeSansMode } = (await encaissementsCommandes(prisma, userId, [c])).get(id)!
      return { aRembourser, rembourse, payeeSansMode }
    }
    const journal = async () => (await prisma.reglement.findMany({ where: { userId, annuleLe: null }, orderBy: { date: 'asc' } })).map((r) => [r.date.toISOString().slice(0, 10), Number(r.montantCentimes), r.modeReglement])
    const stock = async () => (await prisma.produitBoutique.findUniqueOrThrow({ where: { id: produit.id } })).stockDispo
    return { userId, id, payer, annuler, commande, ventes, journal, stock, argent }
  }
  /** Soldes en centimes par famille de comptes, sur un exercice du FEC. */
  async function soldesFec(exercice: number, comptes: string[]) {
    const r = await fecRoute(new NextRequest(`http://localhost/api/comptabilite/export/fec?exercice=${exercice}`))
    const texte = await r.text()
    if (r.status !== 200) throw new Error(`FEC ${exercice} refusé : ${texte}`)
    const [entete, ...lignes] = texte.replace(/^\uFEFF/, '').trim().split(/\r?\n/).map((l) => l.split('\t'))
    const [c, d, k] = ['CompteNum', 'Debit', 'Credit'].map((nom) => entete.indexOf(nom))
    const n = (s: string) => Math.round(Number(s.replace(',', '.')) * 100)
    return comptes.map((compte) => lignes.filter((l) => l[c]?.startsWith(compte)).reduce((s, l) => s + n(l[d]) - n(l[k]), 0))
  }

  it('payée en janvier puis remboursée : la vente reste en décembre, chaque mouvement a sa date', async () => {
    const f = await livreeACredit()
    nous('2027-01-05')
    await f.payer('Virement', jour('2027-01-03'))
    expect(await f.commande()).toEqual({ statut: 'livree', paiementStatut: 'Confirmé' })
    expect((await f.ventes()).map((v) => [v.date.toISOString().slice(0, 10), v.montant, v.paye, v.modeReglement])).toEqual([['2026-12-24', 21.1, true, 'Virement']])
    expect(await f.journal()).toEqual([['2027-01-03', 2110, 'Virement']])
    expect(await f.stock()).toBe(9)

    await f.annuler({ date: jour('2027-01-04'), modeReglement: 'Virement' })
    expect(await f.commande()).toEqual({ statut: 'annulee', paiementStatut: 'Remboursé' })
    expect(await f.argent()).toEqual({ aRembourser: 0, rembourse: 21.1, payeeSansMode: false })
    const [vente, inverse] = await f.ventes()
    expect([vente.date.toISOString().slice(0, 10), vente.montant, inverse.date.toISOString().slice(0, 10), inverse.montant]).toEqual(['2026-12-24', 21.1, '2027-01-05', -21.1])
    expect(await f.journal()).toEqual([['2027-01-03', 2110, 'Virement'], ['2027-01-04', -2110, 'Virement']])
    expect(await f.stock()).toBe(10)

    expect(vente.tvaInferee).toBe(false)
    expect(await soldesFec(2026, ['411', '512', '7', '445'])).toEqual([2110, 0, -2000, -110])
    expect(await soldesFec(2027, ['411', '512', '7', '445'])).toEqual([-2110, 0, 2000, 110])
  })

  it('jamais payée : la vente et son annulation se compensent, plus rien n’est dû ni remboursable', async () => {
    const f = await livreeACredit()
    nous('2027-01-05')
    await expect(f.annuler({ date: jour('2027-01-05'), modeReglement: 'CB' })).rejects.toMatchObject({ status: 409 })
    expect((await f.ventes()).map((v) => v.montant)).toEqual([21.1])
    await f.annuler()
    await f.annuler()
    expect(await f.argent()).toEqual({ aRembourser: 0, rembourse: 0, payeeSansMode: false })
    const ventes = await f.ventes()
    expect(ventes.map((v) => v.montant)).toEqual([21.1, -21.1])
    for (const v of ventes) expect(await lireReglements(f.userId, { type: 'VenteManuelle', id: v.id })).toMatchObject({ resteAPayer: 0, tropPercu: 0 })
    expect(await f.commande()).toEqual({ statut: 'annulee', paiementStatut: 'Annulé' })
    expect(await f.stock()).toBe(10)
  })

  it('annulée sans remboursement : la somme reste due au client, puis se rembourse depuis Règlements', async () => {
    const f = await livreeACredit()
    await f.payer('Espèces', jour('2026-12-31'))
    nous('2027-01-05')
    await f.annuler()
    expect(await f.commande()).toEqual({ statut: 'annulee', paiementStatut: 'Annulé' })
    const [vente] = await f.ventes()
    const piece = { type: 'VenteManuelle' as const, id: vente.id }
    expect(await lireReglements(f.userId, piece)).toMatchObject({ resteAPayer: 0, tropPercu: 21.1 })
    expect(await f.argent()).toEqual({ aRembourser: 21.1, rembourse: 0, payeeSansMode: false })
    const r = await enregistrerReglement(f.userId, f.userId, { ...piece, montant: 21.1, date: jour('2027-01-05'), modeReglement: 'Espèces', remboursement: true, cleIdempotence: `essai-remboursement-${f.id}` })
    expect(await f.commande()).toEqual({ statut: 'annulee', paiementStatut: 'Remboursé' })
    expect(await f.argent()).toEqual({ aRembourser: 0, rembourse: 21.1, payeeSansMode: false })
    await annulerReglement(f.userId, f.userId, r.id, 'Saisie erronée')
    expect(await f.commande()).toEqual({ statut: 'annulee', paiementStatut: 'Annulé' })
    expect(await f.argent()).toEqual({ aRembourser: 21.1, rembourse: 0, payeeSansMode: false })
  })

  it('payée sans mode précisé : pointée, sans mouvement de banque ni de caisse', async () => {
    const f = await livreeACredit()
    await f.payer(null)
    expect(await f.commande()).toEqual({ statut: 'livree', paiementStatut: 'Confirmé' })
    expect(await f.journal()).toEqual([])
    expect((await f.ventes()).map((v) => [v.paye, v.modeReglement])).toEqual([[true, null]])
    expect((await f.argent()).payeeSansMode).toBe(false)

    // Annulée : aucun compte n'a reçu la somme, mais le client, lui, a payé.
    await f.annuler()
    expect(await f.argent()).toEqual({ aRembourser: 0, rembourse: 0, payeeSansMode: true })
  })
})
