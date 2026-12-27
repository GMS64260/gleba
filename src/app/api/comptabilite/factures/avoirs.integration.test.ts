/**
 * Avoirs rejoués sur base réelle, avec les corps que l'écran envoie : totaux
 * recalculés des lignes, dernier avoir au centime, date, reste dû après
 * l'annulation d'un avoir, statistiques par devise, comptes soldés au FEC.
 *
 * Base jetable uniquement : DATABASE_URL = TEST_DATABASE_URL (base
 * `gleba_tests`), sinon la suite est ignorée.
 */
import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const identite = vi.hoisted(() => ({ userId: '' }))
vi.mock('@/lib/auth-utils', () => ({
  requireAuthApi: async () => ({ error: null, session: { user: { id: identite.userId, acteurId: identite.userId, email: 'qa@example.invalid', peutEcrireExploitation: true, estProprietaireExploitation: true } } }),
}))
vi.mock('@/lib/abonnement/serveur', () => ({ serviceAutorise: async () => true }))

import prisma from '@/lib/prisma'
import { DELETE, GET, PATCH, POST } from './route'
import { GET as bilanRoute } from '@/app/api/comptabilite/bilan/route'
import { GET as fecRoute } from '@/app/api/comptabilite/export/fec/route'
import { GET as impayeesRoute } from '@/app/api/comptabilite/impayees/route'
import { DELETE as annulerVenteElevage, PATCH as facturerVenteElevage, POST as vendreElevage } from '@/app/api/elevage/ventes/route'
import { PATCH as modifierRecolte } from '@/app/api/recoltes/[id]/route'
import { enregistrerReglement, lireReglements } from '@/lib/comptabilite/reglements'
import { lignesAvoirVentile, ventilationOrigine } from '@/lib/comptabilite/ventilation-avoir'
import { invalidateKpi } from '@/lib/kpi/cache'

const url = process.env.DATABASE_URL
const active = !!url && url === process.env.TEST_DATABASE_URL && new URL(url).pathname === '/gleba_tests'

type Route = (r: NextRequest) => Promise<Response>
type Ligne = { description: string; quantite: number; unite: string; prixUnitaire: number; tauxTVA: number; montantHT: number; montantTVA: number; montantTTC: number }
type Piece = { id: number; numero: string; type: string; statut: string; date: string; totalHT: number; totalTVA: number; totalTTC: number; totauxParTauxTva: Record<string, { ht: number; tva: number; ttc: number }>; factureOrigineId: number | null; lignes: Ligne[] }

const c = (n: number) => Math.round(n * 100)
const ligne = (description: string, ht: number, tva: number, tauxTVA = 5.5): Ligne =>
  ({ description, quantite: 1, unite: 'lot', prixUnitaire: ht, tauxTVA, montantHT: ht, montantTVA: tva, montantTTC: (c(ht) + c(tva)) / 100 })
const total = (lignes: readonly Ligne[], cle: 'montantHT' | 'montantTVA' | 'montantTTC') => lignes.reduce((s, l) => s + c(l[cle]), 0) / 100
/** Huit lignes de 3,50 € HT à 5,5 % : 28 € HT + 1,52 € de TVA = 29,52 €. */
const huit = (description = 'Légumes') => Array.from({ length: 8 }, () => ligne(description, 3.5, 0.19))

async function appeler(route: unknown, chemin: string, methode = 'GET', corps?: object) {
  const r = await (route as Route)(new NextRequest(`http://localhost/api/comptabilite/${chemin}`, corps
    ? { method: methode, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corps) } : { method: methode }))
  return { statut: r.status, json: await r.json() }
}
const factures = async () => (await appeler(GET, 'factures?year=all')).json.data as Piece[]

/** Corps envoyé par l'onglet Avoir. */
const corpsAvoir = (origine: { id: number; numero: string }, lignes: Ligne[], date: string, extra: object = {}) => ({
  type: 'avoir', factureOrigineId: origine.id, date, clientId: null, clientNom: 'Client fictif', clientAdresse: null,
  objet: `Avoir sur facture ${origine.numero}`, notes: 'Retour',
  totalHT: total(lignes, 'montantHT'), totalTVA: total(lignes, 'montantTVA'), totalTTC: total(lignes, 'montantTTC'),
  lignes, ...extra,
})
const poster = (corps: object) => appeler(POST, 'factures', 'POST', corps)
const reussir = async (reponse: Promise<{ statut: number; json: { data: Piece } }>) => {
  const { statut, json } = await reponse
  expect(statut, JSON.stringify(json)).toBeLessThan(300)
  return json.data
}
const facturer = (lignes: Ligne[], extra: object = {}) => reussir(poster({
  type: 'facture', date: '2026-06-01', clientId: null, clientNom: 'Client fictif', clientAdresse: null, objet: 'Vente fictive',
  totalHT: total(lignes, 'montantHT'), totalTVA: total(lignes, 'montantTVA'), totalTTC: total(lignes, 'montantTTC'), lignes, ...extra,
}))
const emettreAvoir = (origine: Piece, lignes: Ligne[], date = '2026-06-10', extra: object = {}) =>
  reussir(poster(corpsAvoir(origine, lignes, date, extra)))
/** Lignes construites par l'écran, qui connaît la facture et ses avoirs précédents. */
async function lignesEcran(origine: Piece, ttcParTaux: Record<string, number>) {
  const liste = await factures()
  const precedents = liste.filter((a) => a.type === 'avoir' && a.factureOrigineId === origine.id && a.statut !== 'annulee').flatMap((a) => a.lignes)
  return lignesAvoirVentile(ventilationOrigine(liste.find((f) => f.id === origine.id)!.lignes, precedents), ttcParTaux, 'Retour', false)
}
/** Export du FEC : solde de chaque compte, en centimes (débits moins crédits). */
async function fec(exercice = 2026) {
  const r = await fecRoute(new NextRequest(`http://localhost/api/comptabilite/export/fec?exercice=${exercice}`))
  const texte = await r.text()
  if (r.status !== 200) return { statut: r.status, texte, soldes: {} as Record<string, number> }
  const [entete, ...lignes] = texte.replace(/^\uFEFF/, '').trim().split(/\r?\n/).map((l) => l.split('\t'))
  const [compte, debit, credit] = ['CompteNum', 'Debit', 'Credit'].map((nom) => entete.indexOf(nom))
  const soldes: Record<string, number> = {}
  for (const l of lignes) soldes[l[compte]] = (soldes[l[compte]] ?? 0) + c(Number(l[debit].replace(',', '.'))) - c(Number(l[credit].replace(',', '.')))
  return { statut: r.status, texte, soldes }
}

describe.skipIf(!active)('avoirs et factures', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-24T10:00:00.000Z') }) })
  afterEach(() => { vi.useRealTimers() })
  afterAll(async () => { await prisma.$disconnect() })

  async function ferme(autres: object = {}) {
    const userId = randomUUID(); identite.userId = userId
    await prisma.user.create({ data: { id: userId, email: `${userId}@example.invalid` } })
    await prisma.exploitation.create({ data: { userId, raisonSociale: 'Ferme fictive', formeJuridique: 'EI', regimeFiscal: 'reel-simplifie', regimeTva: 'reel-normal', territoire: 'METROPOLE', devise: 'EUR', siren: '000000000', adresseSiege: '1 rue fictive', codePostal: '64000', ville: 'Essai', emailContact: 'qa@example.invalid', ...autres } })
    return userId
  }

  describe('totaux d’un avoir (FB-P2ZHOB)', () => {
    it('un total reçu faux de 4 centimes est recalculé des lignes, et le FEC s’exporte', async () => {
      await ferme()
      const origine = await facturer(huit())
      const avoir = await emettreAvoir(origine, [ligne('Retour', 3.5, 0.19)], '2026-06-10', { totalTTC: 3.73 })
      expect([avoir.totalHT, avoir.totalTVA, avoir.totalTTC]).toEqual([3.5, 0.19, 3.69])
      expect(avoir.totauxParTauxTva).toEqual({ '5.5': { ht: 3.5, tva: 0.19, ttc: 3.69 } })
      expect((await fec()).statut).toBe(200)
    })

    it.each([
      [{}, '30,00 €', '29,52 €', huit(), [ligne('Retour', 28.44, 1.56)]],
      [{ territoire: 'NOUVELLE_CALEDONIE', devise: 'XPF', regimeTva: 'non-assujetti' }, '1 200 F', '1 000 F', [ligne('Ignames', 1000, 0, 0)], [ligne('Retour', 1200, 0, 0)]],
    ])('un avoir trop élevé est refusé dans la monnaie de la facture (%o)', async (monnaie, demande, plafond, vendu, rendu) => {
      await ferme(monnaie)
      const origine = await facturer(vendu)
      const { statut, json } = await poster(corpsAvoir(origine, rendu, '2026-06-10'))
      expect([statut, json.error.replace(/\s/g, ' ')]).toEqual([400, `Le total des avoirs (${demande}) dépasserait le montant de la facture ${origine.numero} (${plafond})`])
    })

    it('une ligne dont HT et TVA ne font pas le TTC est refusée, même d’un centime, et le message la nomme', async () => {
      await ferme()
      const origine = await facturer(huit())
      const { statut, json } = await poster(corpsAvoir(origine, [ligne('Retour', 3.5, 0.19), { ...ligne('Casse au transport', 3.5, 0.19), montantTTC: 3.7 }], '2026-06-10'))
      expect([statut, json.error]).toEqual([400, 'Ligne « Casse au transport » : 3,50 HT et 0,19 de TVA font 3,69 TTC, pas 3,70.'])
      expect(await factures()).toHaveLength(1)
    })

    it('un brouillon faux est recalculé à son émission, et refusé si une de ses lignes est fausse', async () => {
      await ferme()
      const origine = await facturer(huit())
      const brouillon = await emettreAvoir(origine, [ligne('Retour', 3.5, 0.19)], '2026-06-10', { statut: 'brouillon' })
      // Enregistré par une version antérieure.
      await prisma.facture.update({ where: { id: brouillon.id }, data: { totalTTC: 3.73, totauxParTauxTva: { '5.5': { ht: 3.5, tva: 0.19, ttc: 3.73 } } } })
      await prisma.ligneFacture.updateMany({ where: { factureId: brouillon.id }, data: { montantTTC: 3.7 } })
      const refus = await appeler(PATCH, 'factures', 'PATCH', { id: brouillon.id, statut: 'emise' })
      expect([refus.statut, refus.json.error]).toEqual([400, 'Ligne « Retour » : 3,50 HT et 0,19 de TVA font 3,69 TTC, pas 3,70.'])
      await prisma.ligneFacture.updateMany({ where: { factureId: brouillon.id }, data: { montantTTC: 3.69 } })
      const emis = await reussir(appeler(PATCH, 'factures', 'PATCH', { id: brouillon.id, statut: 'emise' }))
      expect([emis.statut, emis.totalHT, emis.totalTVA, emis.totalTTC, emis.totauxParTauxTva]).toEqual(['emise', 3.5, 0.19, 3.69, { '5.5': { ht: 3.5, tva: 0.19, ttc: 3.69 } }])
      expect((await fec()).statut).toBe(200)
    })

    it('une pièce déjà émise fausse n’est pas réécrite : l’export la nomme', async () => {
      await ferme()
      const avoir = await emettreAvoir(await facturer(huit()), [ligne('Retour', 3.5, 0.19)])
      await prisma.facture.update({ where: { id: avoir.id }, data: { totalTTC: 3.73 } })
      const { statut, texte } = await fec()
      expect(statut).toBe(422)
      expect(JSON.parse(texte).details).toContain(avoir.numero)
      const verification = await appeler(fecRoute, 'export/fec?exercice=2026&check=1')
      expect(verification.json.validation.erreursParEcriture).toEqual([expect.objectContaining({ piece: avoir.numero, ecart: -0.04 })])
      expect((await prisma.facture.findUniqueOrThrow({ where: { id: avoir.id } })).totalTTC).toBe(3.73)
    })
  })

  describe('dernier avoir d’une facture (FB-X59O1W)', () => {
    it('deux avoirs de 14,76 € construits par l’écran soldent le HT, la TVA et chaque compte du FEC', async () => {
      await ferme()
      const origine = await facturer(huit())
      await emettreAvoir(origine, await lignesEcran(origine, { '5.5': 14.76 }), '2026-06-10')
      const second = await emettreAvoir(origine, await lignesEcran(origine, { '5.5': 14.76 }), '2026-06-11')
      expect([second.totalHT, second.totalTVA, second.totalTTC]).toEqual([14.01, 0.75, 14.76])
      expect(second.lignes.map((l) => [l.prixUnitaire, l.montantHT, l.montantTVA, l.montantTTC])).toEqual([[14.01, 14.01, 0.75, 14.76]])
      const { statut, soldes } = await fec()
      expect([statut, Object.values(soldes).filter((s) => s !== 0)]).toEqual([200, []])
    })

    it('le serveur corrige la répartition reçue quand l’avoir solde un taux, à deux taux et dans le désordre', async () => {
      await ferme()
      const origine = await facturer([...huit(), ligne('Consigne', 10.42, 2.08, 20)])
      const partiel = () => ligne('Retour', 13.99, 0.77)
      await emettreAvoir(origine, [ligne('Consigne', 5.21, 1.04, 20), partiel()])
      // Écran ouvert avant le premier avoir : la répartition d'un montant seul.
      const second = await emettreAvoir(origine, [partiel(), ligne('Consigne', 5.21, 1.04, 20)])
      expect(second.totauxParTauxTva).toEqual({ '5.5': { ht: 14.01, tva: 0.75, ttc: 14.76 }, '20': { ht: 5.21, tva: 1.04, ttc: 6.25 } })
      expect([second.totalHT, second.totalTVA, second.totalTTC]).toEqual([19.22, 1.79, 21.01])
    })
  })

  it('un avoir ne précède pas sa facture ; le même jour et l’exercice suivant passent (FB-0L823C)', async () => {
    await ferme()
    const origine = await facturer(huit())
    const refus = await poster(corpsAvoir(origine, huit(), '2025-12-31'))
    expect([refus.statut, refus.json.error]).toEqual([400, `La facture ${origine.numero} est datée du 01/06/2026 : son avoir ne peut pas porter une date antérieure.`])
    expect((await fec(2025)).soldes).toEqual({})
    await emettreAvoir(origine, [ligne('Retour', 3.5, 0.19)], '2026-06-01')
    await emettreAvoir(origine, [ligne('Retour', 3.5, 0.19)], '2027-01-04')
    // Un brouillon s'émet au jour même : pas avant la facture qu'il corrige.
    const aVenir = await facturer(huit(), { date: '2026-12-31' })
    const brouillon = await emettreAvoir(aVenir, [ligne('Retour', 3.5, 0.19)], '2026-12-31', { statut: 'brouillon' })
    const emission = await appeler(PATCH, 'factures', 'PATCH', { id: brouillon.id, statut: 'emise' })
    expect([emission.statut, emission.json.error]).toEqual([400, `La facture ${aVenir.numero} est datée du 31/12/2026 : son avoir ne peut pas porter une date antérieure.`])
  })

  describe('reste dû après un avoir (FB-8ZO1CU)', () => {
    const regler = (userId: string, id: number, montant: string, date: string, remboursement = false) =>
      enregistrerReglement(userId, userId, { type: 'Facture', id, montant, date: new Date(date), modeReglement: 'Virement', cleIdempotence: randomUUID(), ...(remboursement ? { remboursement } : {}) } as never)
    /** Le reste dû que disent Impayées, le journal des règlements et le bilan. */
    async function resteDu(userId: string, id: number) {
      invalidateKpi(userId)
      return {
        impayees: (await appeler(impayeesRoute, 'impayees')).json.totaux[0].montant,
        journal: (await lireReglements(userId, { type: 'Facture', id })).resteAPayer,
        bilan: (await appeler(bilanRoute, 'bilan?year=2026')).json.actif.creances,
      }
    }
    const partout = (reste: number) => ({ impayees: reste, journal: reste, bilan: reste })
    const etat = async (id: number) => {
      const f = await prisma.facture.findUniqueOrThrow({ where: { id }, include: { ventesProduits: { select: { paye: true } } } })
      return { statut: f.statut, le: f.datePaiement?.toISOString().slice(0, 10) ?? null, ventes: f.ventesProduits.map((v) => v.paye) }
    }
    /** Facture de 29,52 € portant une vente, encaissée en entier le 5 juin. */
    async function encaissee(userId: string) {
      const origine = await facturer(huit())
      await prisma.venteProduit.create({ data: { userId, date: new Date('2026-06-01'), type: 'oeufs', quantite: 8, unite: 'lot', prixUnitaire: 3.69, prixTotal: 29.52, paye: false, factureId: origine.id } })
      await regler(userId, origine.id, '29.52', '2026-06-05')
      return origine
    }

    it.each([
      ['PATCH', (id: number) => appeler(PATCH, 'factures', 'PATCH', { id, statut: 'annulee' })],
      ['DELETE', (id: number) => appeler(DELETE, `factures?id=${id}`, 'DELETE')],
    ])('avoir remboursé puis annulé par %s : 3,69 € restent dus partout, le remboursement reste au journal', async (_methode, annuler) => {
      const userId = await ferme()
      const origine = await encaissee(userId)
      const avoir = await emettreAvoir(origine, [ligne('Retour', 3.5, 0.19)])
      await regler(userId, origine.id, '3.69', '2026-06-12', true)
      expect(await etat(origine.id)).toMatchObject({ statut: 'payee', ventes: [true] })
      expect((await annuler(avoir.id)).statut).toBe(200)
      expect(await resteDu(userId, origine.id)).toEqual(partout(3.69))
      expect(await etat(origine.id)).toEqual({ statut: 'emise', le: null, ventes: [false] })
      expect((await lireReglements(userId, { type: 'Facture', id: origine.id })).reglements).toHaveLength(2)
      // Une facture laissée « payée » par une annulation d'avant cette règle se lit au même reste.
      await prisma.facture.update({ where: { id: origine.id }, data: { statut: 'payee' } })
      expect(await resteDu(userId, origine.id)).toEqual(partout(3.69))
    })

    it('avoir émis sur une facture encaissée puis annulé sans remboursement : la facture reste payée à sa date', async () => {
      const userId = await ferme()
      const origine = await encaissee(userId)
      const payee = { statut: 'payee', le: '2026-06-05', ventes: [true] }
      const avoir = await emettreAvoir(origine, [ligne('Retour', 3.5, 0.19)])
      expect(await etat(origine.id)).toEqual(payee)
      expect((await lireReglements(userId, { type: 'Facture', id: origine.id })).tropPercu).toBe(3.69)
      await reussir(appeler(PATCH, 'factures', 'PATCH', { id: avoir.id, statut: 'annulee' }))
      expect(await etat(origine.id)).toEqual(payee)
      expect(await resteDu(userId, origine.id)).toEqual(partout(0))
    })

    it('un avoir qui couvre le reste solde une facture réglée en partie, au jour du versement', async () => {
      const userId = await ferme()
      const origine = await facturer(huit())
      await regler(userId, origine.id, '25.83', '2026-06-05')
      const brouillon = await emettreAvoir(origine, [ligne('Retour', 3.5, 0.19)], '2026-06-10', { statut: 'brouillon' })
      expect(await etat(origine.id)).toMatchObject({ statut: 'emise', le: null })
      await reussir(appeler(PATCH, 'factures', 'PATCH', { id: brouillon.id, statut: 'emise' }))
      expect(await etat(origine.id)).toMatchObject({ statut: 'payee', le: '2026-06-05' })
      expect(await resteDu(userId, origine.id)).toEqual(partout(0))
    })

    it('sans versement au journal, l’avoir total ne déclare pas la facture payée', async () => {
      const userId = await ferme()
      const origine = await facturer(huit())
      const avoir = await emettreAvoir(origine, huit())
      expect(await etat(origine.id)).toMatchObject({ statut: 'emise' })
      expect(await resteDu(userId, origine.id)).toEqual(partout(0))
      await reussir(appeler(PATCH, 'factures', 'PATCH', { id: avoir.id, statut: 'annulee' }))
      expect(await resteDu(userId, origine.id)).toEqual(partout(29.52))
    })
  })

  describe('avoir d’une vente supprimée', () => {
    const LE = '2026-12-24'
    /** Vente payée puis facturée depuis l'élevage. Annulée, elle garde son lien vers la facture. */
    async function venteElevage() {
      const { id } = await reussir(appeler(vendreElevage, '../elevage/ventes', 'POST', { date: LE, type: 'autre', quantite: 1, unite: 'unite', prixUnitaire: 40, paye: true, modeReglement: 'Espèces' }))
      await reussir(appeler(facturerVenteElevage, '../elevage/ventes', 'PATCH', { id, creerFacture: true }))
      return async () => (await appeler(annulerVenteElevage, `../elevage/ventes?id=${id}`, 'DELETE')).statut
    }
    /** Récolte vendue avec facture depuis le potager. Remise en stock, elle quitte la facture. */
    async function recolteVendue(userId: string) {
      const espece = await prisma.espece.create({ data: { id: `Laitue-${userId}`, nom: 'Laitue', type: 'legume', userId } })
      const { id } = await prisma.recolte.create({ data: { userId, especeId: espece.id, date: new Date('2026-12-20'), quantite: 20, unite: 'kg', statut: 'en_stock' } })
      const modifier = async (corps: object) =>
        (await appeler((r: NextRequest) => modifierRecolte(r, { params: Promise.resolve({ id: String(id) }) }), `../recoltes/${id}`, 'PATCH', corps)).statut
      expect(await modifier({ statut: 'vendu', dateVente: LE, prixTotal: 40, clientNom: 'Épicerie fictive', creerFacture: true })).toBe(200)
      return () => modifier({ statut: 'en_stock' })
    }

    it.each<[cas: string, vendre: (userId: string) => Promise<() => Promise<number>>]>([
      ['vente d’élevage annulée', venteElevage],
      ['récolte remise en stock', recolteVendue],
    ])('%s : l’avoir de sa facture s’annulait avant, il se garde après', async (_cas, vendre) => {
      const annulerLaVente = await vendre(await ferme())
      const [origine] = await factures()
      const crediter = async () => emettreAvoir(origine, await lignesEcran(origine, { '5.5': origine.totalTTC }), LE)
      await reussir(appeler(PATCH, 'factures', 'PATCH', { id: (await crediter()).id, statut: 'annulee' }))
      const avoir = await crediter()
      expect(await annulerLaVente()).toBe(200)
      for (const refus of [
        await appeler(PATCH, 'factures', 'PATCH', { id: avoir.id, statut: 'annulee' }),
        await appeler(DELETE, `factures?id=${avoir.id}`, 'DELETE'),
      ]) expect([refus.statut, refus.json.error]).toEqual([409, `La vente de la facture ${origine.numero} n’existe plus : gardez cet avoir. Si la vente a bien eu lieu, enregistrez-la de nouveau.`])
      expect((await factures()).find((f) => f.id === avoir.id)?.statut).toBe('emise')
    })

    it('un avoir partiel s’annule encore quand la récolte a été effacée avec les données de culture', async () => {
      const userId = await ferme()
      await recolteVendue(userId)
      const [origine] = await factures()
      const avoir = await emettreAvoir(origine, [ligne('Casse', 3.5, 0.19)], LE)
      await prisma.recolte.deleteMany({ where: { userId } })
      await reussir(appeler(PATCH, 'factures', 'PATCH', { id: avoir.id, statut: 'annulee' }))
    })
  })

  it('les statistiques comptent les pièces émises, l’avoir en moins, sans mêler deux devises (FB-V0HJFA)', async () => {
    const userId = await ferme()
    const stats = async () => (await appeler(GET, 'factures?year=2026')).json.stats
    const origine = await facturer(huit())
    await facturer(huit(), { statut: 'brouillon' })
    const annulee = await facturer(huit())
    await reussir(appeler(PATCH, 'factures', 'PATCH', { id: annulee.id, statut: 'annulee' }))
    const avoir = await emettreAvoir(origine, [ligne('Retour', 3.5, 0.19)])
    expect(await stats()).toEqual({
      total: 4, totalHT: 24.5, totalTTC: 25.83,
      totalHTParDevise: [{ monnaie: 'EUR', total: 24.5, count: 2 }], totalTTCParDevise: [{ monnaie: 'EUR', total: 25.83, count: 2 }],
      parStatut: { brouillon: 1, emise: 2, payee: 0, annulee: 1 },
    })
    await reussir(appeler(PATCH, 'factures', 'PATCH', { id: avoir.id, statut: 'annulee' }))
    await prisma.exploitation.update({ where: { userId }, data: { territoire: 'NOUVELLE_CALEDONIE', devise: 'XPF', regimeTva: 'non-assujetti' } })
    await facturer([ligne('Légumes', 3000, 0, 0)])
    expect(await stats()).toMatchObject({
      totalHT: null, totalTTC: null,
      totalHTParDevise: [{ monnaie: 'EUR', total: 28, count: 1 }, { monnaie: 'XPF', total: 3000, count: 1 }],
      totalTTCParDevise: [{ monnaie: 'EUR', total: 29.52, count: 1 }, { monnaie: 'XPF', total: 3000, count: 1 }],
    })
  })

  it('un avoir intégral solde chaque compte de vente et la TVA, sans centime entre légumes et fruits (FB-6D87VD)', async () => {
    await ferme()
    const origine = await facturer([...huit('Légumes'), ligne('Fruits', 28, 1.54)])
    expect(origine.totalTTC).toBe(59.06)
    expect((await fec()).soldes).toMatchObject({ '701100': -2800, '701200': -2800 })
    await emettreAvoir(origine, await lignesEcran(origine, { '5.5': 59.06 }))
    const { statut, soldes } = await fec()
    expect([statut, Object.entries(soldes).filter(([, s]) => s !== 0)]).toEqual([200, []])
  })
})
