/**
 * Jour et mode de paiement d'une pièce, rejoués sur base réelle avec les corps
 * que l'écran « Règlements » envoie :
 * - annuler tout le détail d'une pièce déjà « payée » lui rend son pointage (FB-URVLQZ) ;
 * - la pièce est payée le jour où le cumul de ses versements atteint le montant
 *   dû, quel que soit l'ordre de saisie (FB-D8GC95).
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
import { DELETE as annulerRoute, GET as suiviRoute, POST as reglerRoute } from '@/app/api/comptabilite/reglements/route'
import { PATCH as modifierFacture, POST as creerPiece } from '@/app/api/comptabilite/factures/route'
import { GET as fecRoute } from '@/app/api/comptabilite/export/fec/route'
import { PATCH as modifierVente } from '@/app/api/elevage/ventes/route'
import { createVenteFromVenteProduit } from '@/lib/auto-compta'
import { chargerFecReglements } from '@/lib/comptabilite/banque/fec-reglements'
import { preparerExportFacture } from '@/lib/facture-structuree'
import { buildUblInvoice } from '@/lib/facture-ubl'
import { buildCiiInvoice } from '@/lib/facturx/cii'

const url = process.env.DATABASE_URL
const active = !!url && url === process.env.TEST_DATABASE_URL && new URL(url).pathname === '/gleba_tests'

type Route = (r: NextRequest) => Promise<Response>
type Cible = { type: 'Facture' | 'VenteProduit' | 'VenteManuelle' | 'DepenseManuelle'; id: number }

async function appeler(route: unknown, chemin: string, methode = 'GET', corps?: object) {
  const r = await (route as Route)(new NextRequest(`http://localhost/api/${chemin}`, corps
    ? { method: methode, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corps) } : { method: methode }))
  const json = await r.json()
  expect(r.status, JSON.stringify(json)).toBeLessThan(300)
  return json
}
/** Corps de la fenêtre « Règlements ». */
async function regler(cible: Cible, montant: string, date: string, modeReglement: string, extra: object = {}): Promise<string> {
  const { data } = await appeler(reglerRoute, 'comptabilite/reglements', 'POST', {
    ...cible, montant, date, modeReglement, reference: '', notes: '', remboursement: false, regularisationHistorique: false, cleIdempotence: randomUUID(), ...extra,
  })
  return data.id
}
/** Case « Je détaille un règlement historique déjà déclaré payé », cochée d'office. */
const detailler = (cible: Cible, montant: string, date: string, mode: string) => regler(cible, montant, date, mode, { regularisationHistorique: true })
const annuler = (id: string) => appeler(annulerRoute, 'comptabilite/reglements', 'DELETE', { id, motif: 'Saisie par erreur' })

const jour = (d: Date | null | undefined) => d?.toISOString().slice(0, 10) ?? null
const exercice = (annee: number) => [new Date(Date.UTC(annee, 0, 1)), new Date(Date.UTC(annee, 11, 31, 23, 59, 59))] as const
/** Encaissements que le journal du FEC porte pour un exercice : [jour, mode, montant]. */
async function encaissements(userId: string, annee = 2026) {
  const { reglements } = await chargerFecReglements(userId, ...exercice(annee))
  return reglements.map((r) => [jour(r.date), r.modeReglement, r.montant])
}
/** Soldes des comptes de caisse (531) et de banque (512) dans le FEC téléchargé, en euros. */
async function tresorerie(annee = 2026) {
  const r = await fecRoute(new NextRequest(`http://localhost/api/comptabilite/export/fec?exercice=${annee}`))
  const texte = await r.text()
  // Aucune écriture dans l'exercice : l'export le dit au lieu de rendre un fichier vide.
  if (r.status !== 200) return { caisse: 0, banque: 0 }
  const [entete, ...lignes] = texte.replace(/^\uFEFF/, '').trim().split(/\r?\n/).map((l) => l.split('\t'))
  const [compte, debit, credit] = ['CompteNum', 'Debit', 'Credit'].map((nom) => entete.indexOf(nom))
  const centimes = (v: string) => Math.round(Number(v.replace(',', '.')) * 100)
  const solde = (prefixe: string) => lignes.filter((l) => l[compte].startsWith(prefixe)).reduce((n, l) => n + centimes(l[debit]) - centimes(l[credit]), 0) / 100
  return { caisse: solde('53'), banque: solde('512') }
}

describe.skipIf(!active)('jour et mode de paiement d’une pièce', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-24T10:00:00.000Z') }) })
  afterEach(() => { vi.useRealTimers() })
  afterAll(async () => { await prisma.$disconnect() })

  async function ferme() {
    const userId = randomUUID(); identite.userId = userId
    await prisma.user.create({ data: { id: userId, email: `${userId}@example.invalid` } })
    await prisma.exploitation.create({ data: { userId, raisonSociale: 'Ferme fictive', formeJuridique: 'EI', regimeFiscal: 'reel-simplifie', regimeTva: 'reel-normal', territoire: 'METROPOLE', devise: 'EUR', siren: '732829320', siret: '73282932000074', numeroTvaIntracom: 'FR44732829320', adresseSiege: '1 rue fictive', codePostal: '64000', ville: 'Essai', emailContact: 'qa@example.invalid' } })
    return userId
  }
  /** Vente de 29,52 € et son écriture automatique, comme l'enregistre Élevage. */
  async function vendre(userId: string, { date = '2026-06-01', paye = true, mode = 'Espèces' as string | null } = {}) {
    const vente = await prisma.venteProduit.create({ data: { userId, date: new Date(date), type: 'autre', description: 'Panier fictif', quantite: 8, unite: 'lot', prixUnitaire: 3.69, prixTotal: 29.52, paye, client: 'Client fictif' } })
    await createVenteFromVenteProduit(userId, { ...vente, destination: null, modeReglement: mode } as never)
    return vente
  }
  const miroir = (userId: string, sourceId: number) => prisma.venteManuelle.findFirstOrThrow({ where: { userId, auto: true, sourceType: 'vente_produit', sourceId } })
  /** Bouton « Facturer » de la vente, au nom d'un client dont la fiche est complète. */
  async function facturer(vente: { id: number; userId: string }) {
    const client = await prisma.client.create({ data: { userId: vente.userId, nom: 'Client fictif', type: 'particulier', email: 'client@example.invalid', adresse: '2 rue fictive', codePostal: '64000', ville: 'Essai', pays: 'FR' } })
    await appeler(modifierVente, 'elevage/ventes', 'PATCH', { id: vente.id, creerFacture: true, clientId: client.id })
    const { factureId } = await prisma.venteProduit.findUniqueOrThrow({ where: { id: vente.id } })
    return prisma.facture.findUniqueOrThrow({ where: { id: factureId! } })
  }
  /** Corps envoyé par l'onglet Avoir. */
  async function crediter(factureOrigineId: number, date: string, montantHT: number, montantTVA: number): Promise<{ id: number }> {
    const montantTTC = Math.round((montantHT + montantTVA) * 100) / 100
    const { data } = await appeler(creerPiece, 'comptabilite/factures', 'POST', {
      type: 'avoir', factureOrigineId, date, clientId: null, clientNom: 'Client fictif', clientAdresse: null, objet: 'Avoir', notes: 'Retour',
      totalHT: montantHT, totalTVA: montantTVA, totalTTC: montantTTC,
      lignes: [{ description: 'Retour', quantite: 1, unite: 'lot', prixUnitaire: montantHT, tauxTVA: 5.5, montantHT, montantTVA, montantTTC }],
    })
    return data
  }
  const etat = async (id: number) => {
    const f = await prisma.facture.findUniqueOrThrow({ where: { id }, include: { ventesProduits: { select: { paye: true } } } })
    return { statut: f.statut, le: jour(f.datePaiement), mode: f.modePaiement, ventes: f.ventesProduits.map((v) => v.paye) }
  }

  describe('annuler tout le détail rend le pointage d’avant (FB-URVLQZ)', () => {
    it('facture payée en espèces le 1er juin : le virement du 20 saisi puis annulé ne laisse rien, au FEC non plus', async () => {
      const userId = await ferme()
      const facture = await facturer(await vendre(userId))
      const cible: Cible = { type: 'Facture', id: facture.id }
      const avant = { statut: 'payee', le: '2026-06-01', mode: 'especes', ventes: [true] }
      expect([await etat(facture.id), await encaissements(userId), await tresorerie()])
        .toEqual([avant, [['2026-06-01', 'Espèces', 29.52]], { caisse: 29.52, banque: 0 }])

      const saisie = await detailler(cible, '29.52', '2026-06-20', 'Virement')
      expect([await etat(facture.id), await encaissements(userId), await tresorerie()])
        .toEqual([{ ...avant, le: '2026-06-20', mode: 'virement' }, [['2026-06-20', 'Virement', 29.52]], { caisse: 0, banque: 29.52 }])

      await annuler(saisie)
      expect([await etat(facture.id), await encaissements(userId), await tresorerie()])
        .toEqual([avant, [['2026-06-01', 'Espèces', 29.52]], { caisse: 29.52, banque: 0 }])
      // La fenêtre se rouvre comme avant la saisie, et une nouvelle erreur se corrige aussi bien.
      expect(await appeler(suiviRoute, `comptabilite/reglements?type=Facture&id=${facture.id}`)).toMatchObject({ detaille: false, historiquePaye: true, resteAPayer: 0 })
      await annuler(await detailler(cible, '10', '2026-07-01', 'CB'))
      expect(await etat(facture.id)).toEqual(avant)
    })

    it('le paiement d’un autre exercice y retourne', async () => {
      const userId = await ferme()
      const facture = await facturer(await vendre(userId, { date: '2025-12-15' }))
      const saisie = await detailler({ type: 'Facture', id: facture.id }, '29.52', '2026-06-20', 'Virement')
      expect([await encaissements(userId, 2025), await encaissements(userId, 2026)]).toEqual([[], [['2026-06-20', 'Virement', 29.52]]])
      await annuler(saisie)
      expect([await encaissements(userId, 2025), await encaissements(userId, 2026)]).toEqual([[['2025-12-15', 'Espèces', 29.52]], []])
      expect([await tresorerie(2025), await tresorerie(2026)]).toEqual([{ caisse: 29.52, banque: 0 }, { caisse: 0, banque: 0 }])
    })

    it.each([['en espèces', 'Espèces', { caisse: 29.52, banque: 0 }], ['sans mode précisé', null, { caisse: 0, banque: 0 }]])('vente payée %s, non facturée : son écriture retrouve ce mode', async (_cas, mode, comptes) => {
      const userId = await ferme()
      const vente = await vendre(userId, { mode })
      expect(await tresorerie()).toMatchObject(comptes)
      await annuler(await detailler({ type: 'VenteProduit', id: vente.id }, '29.52', '2026-06-20', 'Virement'))
      expect(await miroir(userId, vente.id)).toMatchObject({ paye: true, modeReglement: mode })
      expect((await prisma.venteProduit.findUniqueOrThrow({ where: { id: vente.id } })).paye).toBe(true)
      expect(await tresorerie()).toMatchObject(comptes)
    })

    // Une vente à encaisser porte son mode prévu ; annuler son seul versement
    // l'effaçait : la vente revenait « Mode non renseigné » (FB-2XUJ87).
    it('vente à encaisser « Virement » : le seul versement annulé lui rend son mode', async () => {
      const userId = await ferme()
      const vente = await vendre(userId, { paye: false, mode: 'Virement' })
      const cible: Cible = { type: 'VenteProduit', id: vente.id }
      const versement = await regler(cible, '29.52', '2026-06-20', 'Espèces')
      expect(await miroir(userId, vente.id)).toMatchObject({ paye: true, modeReglement: 'Espèces' })

      await annuler(versement)
      expect(await miroir(userId, vente.id)).toMatchObject({ paye: false, modeReglement: 'Virement' })
      expect(await prisma.venteProduit.findUniqueOrThrow({ where: { id: vente.id } })).toMatchObject({ paye: false })
    })

    it('dépense payée en espèces : la caisse la porte de nouveau', async () => {
      const userId = await ferme()
      const depense = await prisma.depenseManuelle.create({ data: { userId, date: new Date('2026-06-01'), categorie: 'materiel', description: 'Outil fictif', montant: 29.52, paye: true, modeReglement: 'Espèces' } })
      await annuler(await detailler({ type: 'DepenseManuelle', id: depense.id }, '29.52', '2026-06-20', 'Virement'))
      expect(await prisma.depenseManuelle.findUniqueOrThrow({ where: { id: depense.id } })).toMatchObject({ paye: true, modeReglement: 'Espèces' })
      expect(await tresorerie()).toEqual({ caisse: -29.52, banque: 0 })
    })

    it('détail ouvert sur la vente, annulé une fois celle-ci facturée : la facture prend le pointage de la vente', async () => {
      const userId = await ferme()
      const vente = await vendre(userId)
      const saisie = await detailler({ type: 'VenteProduit', id: vente.id }, '29.52', '2026-06-20', 'Virement')
      const facture = await facturer(vente)
      expect(await etat(facture.id)).toMatchObject({ statut: 'payee', le: '2026-06-20', mode: 'virement' })
      await annuler(saisie)
      expect(await etat(facture.id)).toEqual({ statut: 'payee', le: '2026-06-01', mode: 'especes', ventes: [true] })
      expect([await encaissements(userId), await tresorerie()]).toEqual([[['2026-06-01', 'Espèces', 29.52]], { caisse: 29.52, banque: 0 }])
    })

    it('dossier ouvert avant que le pointage soit gardé : la pièce reste payée, au jour qu’elle porte', async () => {
      const userId = await ferme()
      const facture = await facturer(await vendre(userId))
      const saisie = await detailler({ type: 'Facture', id: facture.id }, '29.52', '2026-06-20', 'Virement')
      await prisma.dossierReglement.updateMany({ where: { userId }, data: { datePaiementDeclaree: null, modePaiementDeclare: null } })
      await annuler(saisie)
      expect(await etat(facture.id)).toEqual({ statut: 'payee', le: '2026-06-20', mode: 'virement', ventes: [true] })
    })

    it('un avoir émis puis annulé laisse la facture payée, à son jour et dans son mode', async () => {
      const userId = await ferme()
      const facture = await facturer(await vendre(userId))
      const avant = await etat(facture.id)
      const saisie = await detailler({ type: 'Facture', id: facture.id }, '29.52', '2026-06-20', 'Virement')
      await annuler(saisie)
      const avoir = await crediter(facture.id, '2026-07-01', 3.5, 0.19)
      expect(await etat(facture.id)).toEqual(avant)
      await appeler(modifierFacture, 'comptabilite/factures', 'PATCH', { id: avoir.id, statut: 'annulee' })
      expect(await etat(facture.id)).toEqual(avant)
      // Dossier d'avant le détachement : resté attaché à la pièce, sans versement actif.
      const { dossierId } = await prisma.reglement.findUniqueOrThrow({ where: { id: saisie } })
      await prisma.cibleReglement.create({ data: { userId, dossierId, cle: `facture:${facture.id}`, type: 'Facture', reference: String(facture.id) } })
      const second = await crediter(facture.id, '2026-07-02', 3.5, 0.19)
      expect(await etat(facture.id)).toEqual(avant)
      await appeler(modifierFacture, 'comptabilite/factures', 'PATCH', { id: second.id, statut: 'annulee' })
      expect(await etat(facture.id)).toEqual(avant)
    })
  })

  describe('une pièce est payée le jour où ses versements atteignent le montant dû (FB-D8GC95)', () => {
    const versements = [['14.76', '2026-06-20', 'Virement'], ['14.76', '2026-06-01', 'Espèces']] as const
    const aCredit = async (userId: string) => facturer(await vendre(userId, { paye: false, mode: null }))
    /** Ce que la facture structurée dit payé dès l'émission, dans les deux formats. */
    async function payeALEmission(userId: string, id: number) {
      const facture = await prisma.facture.findUniqueOrThrow({ where: { id }, include: { client: true, lignes: true } })
      return Promise.all((['UBL', 'Factur-X'] as const).map(async (format) => {
        const preparation = await preparerExportFacture(facture, userId, format)
        if (!preparation.ok) throw new Error(preparation.error)
        const xml = format === 'UBL' ? buildUblInvoice(preparation.donnees) : buildCiiInvoice(preparation.donnees)
        return { jour: jour(preparation.donnees.paiement?.date), montant: Number(/(?:PrepaidAmount[^>]*|TotalPrepaidAmount)>([\d.]+)</.exec(xml)?.[1] ?? 0) }
      }))
    }
    /** Pas payée à l'émission, mais les 14,76 € reçus ce jour-là se déduisent : une avance (fiche du 2027-01-01). */
    const avance = [{ jour: null, montant: 14.76 }, { jour: null, montant: 14.76 }]

    it.each([['le 20 puis le 1er', versements], ['le 1er puis le 20', [...versements].reverse()]])('deux versements saisis %s : soldée le 20, non payée à l’émission', async (_ordre, saisies) => {
      const userId = await ferme()
      const facture = await aCredit(userId)
      for (const [montant, date, mode] of saisies) await regler({ type: 'Facture', id: facture.id }, montant, date, mode)
      expect(await etat(facture.id)).toEqual({ statut: 'payee', le: '2026-06-20', mode: 'virement', ventes: [true] })
      expect(await payeALEmission(userId, facture.id)).toEqual(avance)
    })

    it('réglée en deux fois le jour de la facture : payée à l’émission', async () => {
      const userId = await ferme()
      const facture = await aCredit(userId)
      for (const mode of ['Espèces', 'CB']) await regler({ type: 'Facture', id: facture.id }, '14.76', '2026-06-01', mode)
      expect(await etat(facture.id)).toMatchObject({ le: '2026-06-01', mode: 'cb' })
      expect(await payeALEmission(userId, facture.id)).toEqual([{ jour: '2026-06-01', montant: 29.52 }, { jour: '2026-06-01', montant: 29.52 }])
    })

    it('une date fausse d’avant la règle reste écrite, l’export lit le journal', async () => {
      const userId = await ferme()
      const facture = await aCredit(userId)
      for (const [montant, date, mode] of versements) await regler({ type: 'Facture', id: facture.id }, montant, date, mode)
      await prisma.facture.update({ where: { id: facture.id }, data: { datePaiement: new Date('2026-06-01') } })
      expect(await payeALEmission(userId, facture.id)).toEqual(avance)
      expect((await etat(facture.id)).le).toBe('2026-06-01')
    })

    it('annuler un versement recalcule le jour ; un remboursement puis un nouveau versement le déplacent', async () => {
      const userId = await ferme()
      const facture = await aCredit(userId)
      const cible: Cible = { type: 'Facture', id: facture.id }
      await regler(cible, '14.76', '2026-06-10', 'Chèque')
      const erreur = await regler(cible, '14.76', '2026-06-20', 'Virement')
      await annuler(erreur)
      expect(await etat(facture.id)).toEqual({ statut: 'emise', le: null, mode: 'cheque', ventes: [false] })
      await regler(cible, '14.76', '2026-06-05', 'Espèces')
      expect(await etat(facture.id)).toMatchObject({ statut: 'payee', le: '2026-06-10', mode: 'cheque' })
      await regler(cible, '5', '2026-07-01', 'Virement', { remboursement: true })
      expect(await etat(facture.id)).toMatchObject({ statut: 'emise', le: null })
      await regler(cible, '5', '2026-07-15', 'CB')
      expect(await etat(facture.id)).toMatchObject({ statut: 'payee', le: '2026-07-15', mode: 'cb' })
    })

    it('un avoir avance le jour du solde, sans faire croire la facture payée à l’émission', async () => {
      const userId = await ferme()
      const facture = await aCredit(userId)
      for (const [montant, date, mode] of versements) await regler({ type: 'Facture', id: facture.id }, montant, date, mode)
      const avoir = await crediter(facture.id, '2026-06-25', 13.99, 0.77)
      expect(await etat(facture.id)).toMatchObject({ statut: 'payee', le: '2026-06-01', mode: 'especes' })
      expect(await payeALEmission(userId, facture.id)).toEqual(avance)
      // Le remboursement du trop-perçu ne change ni le jour ni le mode du solde.
      await regler({ type: 'Facture', id: facture.id }, '14.76', '2026-06-30', 'CB', { remboursement: true })
      expect(await etat(facture.id)).toMatchObject({ statut: 'payee', le: '2026-06-01', mode: 'especes' })
      expect(await payeALEmission(userId, facture.id)).toEqual(avance)
      await appeler(modifierFacture, 'comptabilite/factures', 'PATCH', { id: avoir.id, statut: 'annulee' })
      expect(await etat(facture.id)).toMatchObject({ statut: 'emise', le: null })
    })

    it('vente réglée en deux fois dans le désordre, puis facturée : soldée le 20', async () => {
      const userId = await ferme()
      const vente = await vendre(userId, { paye: false, mode: null })
      for (const [montant, date, mode] of versements) await regler({ type: 'VenteProduit', id: vente.id }, montant, date, mode)
      expect(await miroir(userId, vente.id)).toMatchObject({ paye: true, modeReglement: 'Virement' })
      const facture = await facturer(vente)
      expect(await etat(facture.id)).toEqual({ statut: 'payee', le: '2026-06-20', mode: 'virement', ventes: [true] })
      expect(await payeALEmission(userId, facture.id)).toEqual(avance)
    })

    it('annoter la vente d’une facture soldée par un avoir ne la rouvre pas', async () => {
      const userId = await ferme()
      const vente = await vendre(userId, { paye: false, mode: null })
      await regler({ type: 'VenteProduit', id: vente.id }, '25.83', '2026-06-05', 'Virement')
      const facture = await facturer(vente)
      await crediter(facture.id, '2026-06-10', 3.5, 0.19)
      const soldee = { statut: 'payee', le: '2026-06-05', mode: 'virement', ventes: [true] }
      expect(await etat(facture.id)).toEqual(soldee)
      await appeler(modifierVente, 'elevage/ventes', 'PATCH', { id: vente.id, notes: 'Livrée au marché' })
      expect(await etat(facture.id)).toEqual(soldee)
    })

    it('le seul versement d’une facture créditée en entier est annulé : rien n’a été encaissé, elle n’est pas payée', async () => {
      const userId = await ferme()
      const facture = await aCredit(userId)
      const saisie = await regler({ type: 'Facture', id: facture.id }, '29.52', '2026-06-05', 'Virement')
      await crediter(facture.id, '2026-06-10', 27.98, 1.54)
      expect(await etat(facture.id)).toMatchObject({ statut: 'payee', le: '2026-06-05' })
      await annuler(saisie)
      expect(await etat(facture.id)).toMatchObject({ statut: 'emise', le: null })
    })
  })
})
