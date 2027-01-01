/**
 * Journal des encaissements (évolution E62) : une vente de 120 € de décembre,
 * payée 30 € en décembre et 90 € en janvier, compte 30 € une année et 90 €
 * l'autre ; un rapprochement ou un dépôt d'espèces n'y ajoute rien.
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
import { GET as lireJournal } from '@/app/api/comptabilite/encaissements/route'
import { importerReleve, noterMouvementEspeces, rapprocherOperation, rapprocherVirement } from '@/lib/comptabilite/banque/service'
import { chargerFecReglements } from '@/lib/comptabilite/banque/fec-reglements'
import { totaliser } from '@/lib/comptabilite/journal-encaissements'
import type { JournalEncaissements } from '@/lib/comptabilite/journal-encaissements.server'
import { annulerReglement, enregistrerReglement } from '@/lib/comptabilite/reglements'

const url = process.env.DATABASE_URL
const active = !!url && url === process.env.TEST_DATABASE_URL && new URL(url).pathname === '/gleba_tests'
const jour = (d: string) => new Date(`${d}T00:00:00.000Z`)

describe.skipIf(!active)('journal des encaissements', () => {
  let userId: string
  // Un rejet ou une annulation est daté de « maintenant », et les cas le lisent dans l'année 2026 :
  // horloge figée, sans quoi deux cas tombaient dès le 1er janvier 2027.
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-29T10:00:00Z') }) })
  afterEach(() => { vi.useRealTimers() })
  beforeEach(async () => {
    userId = identite.userId = randomUUID()
    await prisma.user.create({ data: { id: userId, email: `${userId}@example.invalid` } })
    await prisma.exploitation.create({ data: { userId, raisonSociale: 'Ferme fictive', formeJuridique: 'EI', regimeFiscal: 'micro-ba', regimeTva: 'reel-simplifie', territoire: 'METROPOLE', devise: 'EUR', siret: '73282932000074', siren: '732829320', adresseSiege: '1 rue fictive', codePostal: '64000', ville: 'Essai', emailContact: 'qa@example.invalid' } })
  })
  afterAll(async () => { await prisma.$disconnect() })

  const get = (requete: string) => lireJournal(new NextRequest(`http://localhost/api/comptabilite/encaissements?${requete}`))
  const annee = async (a: number, plus = ''): Promise<JournalEncaissements> => {
    const reponse = await get(`debut=${a}-01-01&fin=${a}-12-31${plus}`), corps = await reponse.json()
    expect(reponse.status, JSON.stringify(corps)).toBe(200)
    return corps.data
  }
  const total = (j: JournalEncaissements) => { const [t] = totaliser(j.mouvements); return t ? { ttc: t.recu.ttc, taxe: t.recu.taxe, ht: t.recu.ht } : null }
  const vendre = (plus: object = {}) => prisma.venteManuelle.create({ data: { userId, categorie: 'legumes', description: 'Paniers', date: jour('2025-12-15'), montant: 120, montantHT: 113.74, montantTVA: 6.26, tauxTVA: 5.5, paye: false, ...plus } })
  const facturer = (plus: object = {}) => prisma.facture.create({ data: {
    userId, numero: `F-${randomUUID().slice(0, 8)}`, type: 'facture', statut: 'emise', date: jour('2025-12-15'), clientNom: 'Client fictif', objet: 'Légumes',
    totalHT: 100, totalTVA: 5.5, totalTTC: 105.5, totauxParTauxTva: { '5.5': { ht: 100, tva: 5.5, ttc: 105.5 } }, emetteurSnapshot: { regimeTva: 'reel-simplifie' }, ...plus,
  } })
  const regler = (id: number, montant: number, date: string, plus: object = {}, type: 'VenteManuelle' | 'Facture' = 'VenteManuelle') =>
    enregistrerReglement(userId, userId, { type, id, montant, date: jour(date), modeReglement: 'Virement', cleIdempotence: randomUUID(), ...plus })
  const compte = async (nom: string, releve?: string) => {
    const { id } = await prisma.compteBancaire.create({ data: { userId, nom, devise: 'EUR' } })
    if (releve) await importerReleve(userId, id, `Date;Libellé;Montant\n${releve}`)
    return id
  }
  const operation = (libelle: string) => prisma.operationBancaire.findFirstOrThrow({ where: { userId, libelle } })

  it('partage une vente entre deux années au jour de ses paiements, taxe comprise', async () => {
    const v = await vendre()
    await regler(v.id, 30, '2025-12-20')
    await regler(v.id, 90, '2026-01-10')
    const [a, b] = [await annee(2025), await annee(2026)]
    expect([total(a), total(b)]).toEqual([{ ttc: 3000, taxe: 157, ht: 2843 }, { ttc: 9000, taxe: 469, ht: 8531 }])
    expect(b.mouvements).toMatchObject([{ jour: '2026-01-10', jourPiece: '2025-12-15', nature: 'encaissement', certitude: 'detaille', mode: 'Virement', rapprochement: 'a_rapprocher', ateliers: [{ module: 'potager' }] }])
    // Hors taxes ou avec elle, chaque atelier redonne le total ; un autre atelier n'y est pour rien.
    expect([total(await annee(2026, '&atelier=potager'))?.ttc, (await annee(2026, '&atelier=verger')).mouvements]).toEqual([9000, []])
  })

  it('un rapprochement ne crée aucune recette, et explique l’entrée en banque', async () => {
    const v = await vendre()
    const r = await regler(v.id, 90, '2026-01-10')
    await compte('Courant', '12/01/2026;Virement client;90,00\n15/01/2026;Inconnu;40,00')
    const avant = await annee(2026)
    expect([total(avant)?.ttc, avant.creditsSansPiece.map((c) => [c.libelle, c.reste])]).toEqual([9000, [['Virement client', 9000], ['Inconnu', 4000]]])
    await rapprocherOperation(userId, userId, { operationId: (await operation('Virement client')).id, partie: 'principal', reglementId: r.id, cleIdempotence: randomUUID() })
    const apres = await annee(2026)
    expect([total(apres)?.ttc, apres.mouvements.length, apres.creditsSansPiece.map((c) => c.libelle)]).toEqual([9000, 1, ['Inconnu']])
    expect(apres.mouvements[0]).toMatchObject({ rapprochement: 'rapproche', banque: 'Courant · 12/01/2026 · Virement client' })
  })

  it('l’argent qui change de poche n’est pas une recette', async () => {
    const v = await vendre({ date: jour('2026-02-01') })
    await regler(v.id, 120, '2026-02-01', { modeReglement: 'Espèces' })
    await compte('Courant', '03/02/2026;Dépôt espèces;100,00\n10/02/2026;Vers épargne;-50,00')
    await compte('Épargne', '10/02/2026;Du courant;50,00')
    await noterMouvementEspeces(userId, (await operation('Dépôt espèces')).id, false)
    await rapprocherVirement(userId, userId, (await operation('Vers épargne')).id, (await operation('Du courant')).id)
    const j = await annee(2026)
    expect(total(j)?.ttc).toBe(12000)
    expect(j.mouvements).toMatchObject([{ mode: 'Espèces', rapprochement: 'caisse' }])
    expect(j.transferts.map((t) => [t.montant, t.de, t.vers])).toEqual([[10000, 'Caisse', 'Courant'], [5000, 'Courant', 'Épargne']])
    expect(j.creditsSansPiece).toEqual([])
  })

  it('un remboursement et un rejet se lisent à leur jour, une erreur de saisie à aucun', async () => {
    const v = await vendre({ date: jour('2025-11-01') }), f = await facturer({ date: jour('2025-11-01') })
    await regler(v.id, 120, '2025-11-05')
    await regler(v.id, 20, '2026-01-08', { remboursement: true })
    const rejete = await regler(f.id, 105.5, '2025-11-10', { modeReglement: 'Chèque' }, 'Facture')
    await annulerReglement(userId, userId, rejete.id, 'Chèque sans provision', 'rejet')
    const erreur = await regler(f.id, 50, '2025-11-12', {}, 'Facture')
    await annulerReglement(userId, userId, erreur.id, 'Saisi deux fois')
    const [a, b] = [await annee(2025), await annee(2026)]
    expect(total(a)).toEqual({ ttc: 22550, taxe: 1176, ht: 21374 })
    expect(b.mouvements.map((m) => [m.nature, m.ttc, m.piece === `VM-${v.id}`])).toEqual([['remboursement', -2000, true], ['rejet', -10550, false]])
    expect(b.annulees).toMatchObject([{ montant: 5000, motif: 'Saisi deux fois' }])
  })

  it('un chèque rejeté sur une vente déjà pointée payée la rend due, et ne compte plus', async () => {
    const v = await vendre({ paye: true, modeReglement: 'Chèque', date: jour('2026-03-01') })
    const cheque = await regler(v.id, 120, '2026-03-04', { modeReglement: 'Chèque', regularisationHistorique: true })
    await annulerReglement(userId, userId, cheque.id, 'Sans provision', 'rejet')
    const { mouvements } = await annee(2026)
    expect(mouvements.map((m) => [m.nature, m.ttc])).toEqual([['encaissement', 12000], ['rejet', -12000]])
    expect(await prisma.venteManuelle.findUniqueOrThrow({ where: { id: v.id } })).toMatchObject({ paye: false })
    // Une simple erreur de saisie, elle, rend le pointage d'avant.
    const autre = await vendre({ paye: true, modeReglement: 'Chèque', date: jour('2026-03-01') })
    const erreur = await regler(autre.id, 120, '2026-03-04', { regularisationHistorique: true })
    await annulerReglement(userId, userId, erreur.id, 'Saisi deux fois')
    expect(await prisma.venteManuelle.findUniqueOrThrow({ where: { id: autre.id } })).toMatchObject({ paye: true })
  })

  it('une facture à deux taux garde la taxe de chaque atelier', async () => {
    const ligne = (description: string, atelier: string, montantHT: number, tauxTVA: number, montantTVA: number, ordre: number) => ({ ordre, description, quantite: 1, unite: 'lot', prixUnitaire: montantHT, tauxTVA, montantHT, montantTVA, montantTTC: montantHT + montantTVA, atelier, categorieComptable: 'legumes' })
    await facturer({ statut: 'payee', date: jour('2026-01-05'), datePaiement: jour('2026-01-10'), modePaiement: 'virement', totalHT: 200, totalTVA: 25.5, totalTTC: 225.5,
      lignes: { create: [ligne('Légumes', 'potager', 100, 5.5, 5.5, 0), ligne('Laine', 'elevage', 100, 20, 20, 1)] } })
    const [t] = totaliser((await annee(2026)).mouvements)
    expect(t.parAtelier.map((a) => [a.cle, a.ht, a.taxe])).toEqual([['potager', 10000, 550], ['elevage', 10000, 2000]])
  })

  const ligneDe = (description: string, atelier: string, montantHT: number, tauxTVA: number, montantTVA: number, ordre: number) =>
    ({ ordre, description, quantite: 1, unite: 'lot', prixUnitaire: montantHT, tauxTVA, montantHT, montantTVA, montantTTC: Math.round((montantHT + montantTVA) * 100) / 100, atelier, categorieComptable: 'legumes' })
  const crediter = (f: { id: number }, date: string, lignes: ReturnType<typeof ligneDe>[], numero = `A-${randomUUID().slice(0, 8)}`) => {
    const s = (cle: 'montantHT' | 'montantTVA' | 'montantTTC') => Math.round(lignes.reduce((n, l) => n + l[cle], 0) * 100) / 100
    return facturer({ type: 'avoir', numero, date: jour(date), factureOrigineId: f.id, totalHT: s('montantHT'), totalTVA: s('montantTVA'), totalTTC: s('montantTTC'), lignes: { create: lignes } })
  }

  it.each([['le même atelier', 'autre'], ['deux ateliers', 'elevage']])('un avoir de 24 € à 20 % remboursé enlève ses 4 € de taxe, sur %s (QA-158)', async (_, materiel) => {
    const potager = materiel === 'autre' ? 'autre' : 'potager'
    const f = await facturer({ date: jour('2026-06-01'), totalHT: 40, totalTVA: 5.1, totalTTC: 45.1, lignes: { create: [ligneDe('Légumes', potager, 20, 5.5, 1.1, 0), ligneDe('Matériel', materiel, 20, 20, 4, 1)] } })
    await regler(f.id, 45.1, '2026-06-01', {}, 'Facture')
    await crediter(f, '2026-06-01', [ligneDe('Retour', 'autre', 20, 20, 4, 0)])
    await regler(f.id, 24, '2026-06-01', { remboursement: true }, 'Facture')
    const j = await annee(2026)
    expect(j.mouvements.map((m) => [m.ttc, m.taxe]).sort((a, b) => b[0]! - a[0]!)).toEqual([[4510, 510], [-2400, -400]])
    expect(total(j)).toEqual({ ttc: 2110, taxe: 110, ht: 2000 })
    expect(totaliser(j.mouvements)[0].parAtelier.find((a) => a.cle === potager)).toMatchObject({ ttc: 2110, taxe: 110 })
    expect(j.mouvements.every((m) => m.motif === null)).toBe(true)
  })

  it('deux avoirs remboursés laissent à chaque atelier les centimes des pièces (QA-157)', async () => {
    await prisma.exploitation.update({ where: { userId }, data: { regimeTva: 'franchise' } })
    const f = await facturer({ date: jour('2026-06-01'), totalHT: 32.85, totalTVA: 0, totalTTC: 32.85, lignes: { create: [ligneDe('Jus', 'verger', 19.5, 0, 0, 0), ligneDe('Jus', 'verger', 9.75, 0, 0, 1), ligneDe('Carottes', 'potager', 3.6, 0, 0, 2)] } })
    for (const montant of [8.22, 8.25, 8.25, 8.13]) await regler(f.id, montant, '2026-06-01', {}, 'Facture')
    for (const n of [1, 2]) { await crediter(f, '2026-06-01', [ligneDe('Remise', 'autre', 1.5, 0, 0, 0)], `A-${n}-${f.id}`); await regler(f.id, 1.5, '2026-06-01', { remboursement: true }, 'Facture') }
    const [t] = totaliser((await annee(2026)).mouvements)
    expect(t.parAtelier.map((a) => [a.cle, a.ttc])).toEqual([['potager', 328], ['verger', 2657]])
  })

  it('pointée payée après un avoir, la facture ne compte que ce qu’elle valait encore', async () => {
    const f = await facturer({ statut: 'payee', date: jour('2026-01-05'), datePaiement: jour('2026-02-10'), modePaiement: 'virement', totalHT: 40, totalTVA: 5.1, totalTTC: 45.1, lignes: { create: [ligneDe('Légumes', 'potager', 20, 5.5, 1.1, 0), ligneDe('Matériel', 'elevage', 20, 20, 4, 1)] } })
    await crediter(f, '2026-01-20', [ligneDe('Retour', 'autre', 20, 20, 4, 0)])
    await crediter(f, '2026-03-01', [ligneDe('Remise', 'autre', 10, 5.5, 0.55, 0)])
    const j = await annee(2026)
    expect(j.mouvements.map((m) => [m.jour, m.ttc, m.taxe, m.ateliers.map((a) => a.module)])).toEqual([['2026-02-10', 2110, 110, ['potager']], ['2026-03-01', -1055, -55, ['potager']]])
  })

  it('payée en partie puis soldée par un avoir, la facture se corrige par une ligne à zéro au jour de l’avoir', async () => {
    const f = await facturer({ date: jour('2025-12-15'), totalHT: 40, totalTVA: 5.1, totalTTC: 45.1, lignes: { create: [ligneDe('Légumes', 'potager', 20, 5.5, 1.1, 0), ligneDe('Matériel', 'elevage', 20, 20, 4, 1)] } })
    await regler(f.id, 21.1, '2025-12-20', {}, 'Facture')
    const avant = await annee(2025)
    const a = await crediter(f, '2026-02-01', [ligneDe('Retour', 'autre', 20, 20, 4, 0)])
    // L'année du versement ne bouge pas ; celle de l'avoir n'a aucun règlement, et porte la correction.
    expect(await annee(2025)).toEqual(avant)
    const j = await annee(2026), [t] = totaliser(j.mouvements)
    expect(j.mouvements).toMatchObject([{ id: `avoir:${a.id}`, jour: '2026-02-01', nature: 'avoir', piece: a.numero, libelle: `Taxe et ateliers corrigés, facture ${f.numero}`, ttc: 0, motif: null }])
    expect([t.recu.ttc, t.aQualifier.nombre]).toEqual([0, 0])
    const deux = [...avant.mouvements, ...j.mouvements]
    expect(totaliser(deux)[0].recu).toMatchObject({ ttc: 2110, taxe: 110, ht: 2000 })
    expect(totaliser(deux)[0].parAtelier.map((x) => [x.cle, x.ttc, x.taxe])).toEqual([['potager', 2110, 110], ['elevage', 0, 0]])
    const csv = await (await get('debut=2026-01-01&fin=2026-12-31&format=csv')).text()
    expect(csv).toContain('Avoir déduit')
  })

  it('ce qui est pointé payé sans détail est compté à part de ce qui reste à qualifier', async () => {
    await vendre({ paye: true, modeReglement: 'CB', date: jour('2026-03-01') })
    await vendre({ paye: true, date: jour('2026-03-02') })
    await vendre({ paye: false, date: jour('2026-03-03') })
    await facturer({ statut: 'payee', datePaiement: jour('2026-01-20'), modePaiement: 'virement' })
    const payeeSansJour = await facturer({ statut: 'payee', date: jour('2026-04-01') })
    const j = await annee(2026), [t] = totaliser(j.mouvements)
    expect(j.mouvements.map((m) => [m.jour, m.ttc, m.certitude])).toEqual([['2026-01-20', 10550, 'declare'], ['2026-03-01', 12000, 'declare'], ['2026-03-02', 12000, 'a_qualifier'], ['2026-04-01', 10550, 'a_qualifier']])
    expect([t.recu.ttc, t.aQualifier.ttc]).toEqual([22550, 22550])
    expect(j.mouvements.at(-1)).toMatchObject({ piece: payeeSansJour.numero, motif: 'Facture pointée payée : il manque le jour du paiement et le mode de règlement.' })
    // Détaillée ensuite, la pièce ne compte qu'une fois.
    const v = await prisma.venteManuelle.findFirstOrThrow({ where: { userId, date: jour('2026-03-02') } })
    await regler(v.id, 120, '2026-03-05', { regularisationHistorique: true })
    const apres = (await annee(2026)).mouvements.filter((m) => m.piece === `VM-${v.id}`)
    expect(apres.map((m) => [m.jour, m.ttc, m.certitude])).toEqual([['2026-03-05', 12000, 'detaille']])
  })

  it('un avoir émis après le paiement attend son remboursement, une fois', async () => {
    const f = await facturer({ statut: 'payee', date: jour('2026-01-05'), datePaiement: jour('2026-01-10'), modePaiement: 'virement' })
    await facturer({ type: 'avoir', numero: `A-${randomUUID().slice(0, 8)}`, date: jour('2026-02-01'), factureOrigineId: f.id, totalHT: 20, totalTVA: 1.1, totalTTC: 21.1 })
    const j = await annee(2026), [t] = totaliser(j.mouvements)
    expect(j.mouvements.map((m) => [m.jour, m.ttc, m.taxe, m.certitude])).toEqual([['2026-01-10', 10550, 550, 'declare'], ['2026-02-01', -2110, -110, 'a_qualifier']])
    expect([t.recu.ttc, t.aQualifier.ttc]).toEqual([10550, -2110])
  })

  it('le détail reçu est celui des écritures de trésorerie du FEC', async () => {
    const v = await vendre(), f = await facturer()
    await regler(v.id, 30, '2025-12-20')
    await regler(v.id, 90, '2026-01-10')
    await regler(f.id, 105.5, '2026-01-15', {}, 'Facture')
    await regler(f.id, 10, '2026-02-01', { remboursement: true }, 'Facture')
    for (const a of [2025, 2026]) {
      const fec = await chargerFecReglements(userId, jour(`${a}-01-01`), new Date(`${a}-12-31T23:59:59Z`))
      expect(fec.reglements.filter((r) => r.sens === 'encaissement').reduce((n, r) => n + Math.round(r.montant * 100), 0)).toBe(total(await annee(a))?.ttc)
    }
  })

  it('les deux tableurs retombent sur les totaux de l’écran', async () => {
    const v = await vendre()
    await regler(v.id, 30, '2025-12-20')
    await regler(v.id, 90, '2026-01-10')
    const csv = async (plus: string) => (await (await get(`debut=2025-12-01&fin=2026-01-31&format=csv${plus}`)).text()).replace(/^\uFEFF/, '').trim().split('\r\n').map((l) => l.split(';').map((c) => c.replace(/^"|"$/g, '')))
    const [entete, ...lignes] = await csv(''), ttc = entete.indexOf('TTC')
    expect(lignes.map((l) => Number(l[ttc].replace(',', '.')))).toEqual([30, 90])
    const sousTotaux = await csv('&contenu=sous-totaux')
    expect(sousTotaux.find((l) => l[1] === 'Total')).toMatchObject({ 3: '2', 6: '120' })
    expect(sousTotaux.filter((l) => l[1] === 'Par mois').map((l) => l[6])).toEqual(['30', '90'])
  })

  it('refuse une période vide, à l’envers, trop longue, ou un atelier inconnu', async () => {
    for (const q of ['debut=2026-01-01', 'debut=2026-02-01&fin=2026-01-01', 'debut=2024-01-01&fin=2026-01-01', 'debut=2026-13-01&fin=2026-01-01', 'debut=2026-01-01&fin=2026-02-01&atelier=lune']) expect((await get(q)).status).toBe(400)
  })
})
