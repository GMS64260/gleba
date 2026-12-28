/**
 * Écritures automatiques du verger : un taux de TVA que personne n'a saisi est
 * signalé avec son montant (FB-OPPCS1), et les indicateurs suivent une
 * suppression sans attendre la fin du cache (FB-ZGMRAN).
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

import prisma from '@/lib/prisma'
import { POST as creerArbre } from '@/app/api/arbres/route'
import { DELETE as supprimerArbre } from '@/app/api/arbres/[id]/route'
import { POST as creerOperation } from '@/app/api/arbres/operations/route'
import { DELETE as supprimerOperation } from '@/app/api/arbres/operations/[id]/route'
import { DELETE as supprimerCampagne, PUT as modifierCampagne } from '@/app/api/arbres/campagnes/[id]/route'
import { DELETE as supprimerRecolte, PATCH as modifierRecolte } from '@/app/api/arbres/recoltes/[id]/route'
import { DELETE as supprimerBois, PATCH as modifierBois } from '@/app/api/arbres/bois/[id]/route'
import { POST as creerDepense } from '@/app/api/comptabilite/depenses-manuelles/route'
import { GET as aideCa3 } from '@/app/api/comptabilite/tva/ca3/route'
import { createVenteFromProductionBois, createVenteFromRecolteArbre } from '@/lib/auto-compta'
import { WHERE_TAUX_DEPENSE_PRESUME } from '@/lib/comptabilite/ecriture-derivee'
import { getKpiCompta } from '@/lib/kpi/compta'
import { computeTvaPeriode } from '@/lib/kpi/tva'

const url = process.env.DATABASE_URL
const active = !!url && url === process.env.TEST_DATABASE_URL && new URL(url).pathname === '/gleba_tests'

const MAINTENANT = new Date('2026-12-24T10:00:00.000Z')
const requete = (chemin: string, methode = 'GET', corps?: object) => new NextRequest(`http://localhost/api/${chemin}`, corps
  ? { method: methode, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corps) } : { method: methode })
const id = (n: number) => ({ params: Promise.resolve({ id: String(n) }) })

describe.skipIf(!active)('écritures automatiques du verger', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: MAINTENANT }) })
  afterEach(() => { vi.useRealTimers() })
  afterAll(async () => { await prisma.$disconnect() })

  async function verger() {
    const userId = randomUUID(); identite.userId = userId
    await prisma.user.create({ data: { id: userId, email: `${userId}@example.invalid` } })
    await prisma.exploitation.create({ data: { userId, raisonSociale: 'Ferme fictive', formeJuridique: 'EI', regimeFiscal: 'micro-BA',
      regimeTva: 'reel-normal', territoire: 'METROPOLE', devise: 'EUR', siren: '000000000', adresseSiege: '1 voie fictive', codePostal: '64000', ville: 'Essai', emailContact: 'qa@example.invalid' } })
    const lire = async (reponse: Response, statut: number) => {
      const json = await reponse.json()
      expect(reponse.status, JSON.stringify(json)).toBe(statut)
      return json
    }
    const pommier = async (prixAchat: string) => (await lire(await creerArbre(requete('arbres', 'POST', {
      nom: 'Pommier fictif', type: 'fruitier', espece: 'Pommier', datePlantation: '2026-02-10', dateAchat: '2026-02-01', prixAchat, posX: 0, posY: 0,
    })), 201)) as { id: number }
    /** Corps du formulaire Verger > Opérations, sans taux ni facture : l'écran n'en demande pas. */
    const operation = async (arbreId: number, type: string, cout: number) => (await lire(await creerOperation(requete('arbres/operations', 'POST', {
      arbreId, date: '2026-06-10', type, description: null, produit: type === 'traitement' ? 'Produit fictif' : null, natureProduit: null, dar: null,
      quantite: null, unite: null, cout, datePrevue: null, fait: true, notes: null, tempsHeures: null,
    })), 201)) as { id: number }
    const campagne = async (coutReel: number) => {
      const c = await prisma.campagnePlantation.create({ data: { userId, nom: 'Haie fictive', typeFormation: 'haie', datePlantationReelle: new Date('2026-03-01') } })
      await lire(await modifierCampagne(requete(`arbres/campagnes/${c.id}`, 'PUT', { coutReel }), id(c.id)), 200)
      return c
    }
    const tva = () => computeTvaPeriode(userId, new Date(2026, 0, 1), new Date(2026, 11, 31, 23, 59, 59))
    const kpi = () => getKpiCompta(userId, 2026, MAINTENANT)
    return { userId, lire, pommier, operation, campagne, tva, kpi }
  }

  describe('TVA déduite d’un taux que personne n’a saisi (FB-OPPCS1)', () => {
    it.each([
      ['un traitement à 120 €', 20, (f: Awaited<ReturnType<typeof verger>>, arbre: number) => f.operation(arbre, 'traitement', 120)],
      ['une campagne de plantation à 110 €', 10, (f: Awaited<ReturnType<typeof verger>>) => f.campagne(110)],
    ])('%s : la taxe reste déduite et sort « à vérifier »', async (_cas, taxe, enregistrer) => {
      const f = await verger()
      await enregistrer(f, (await f.pommier('')).id)
      const attendu = { nbInfereesDeductibles: 1, tvaInfereeDeductible: taxe }
      expect(await f.tva()).toMatchObject({ deductible: { total: taxe }, details: attendu })
      // Écriture d'avant le signalement : la colonne dit « taux saisi ».
      await prisma.depenseManuelle.updateMany({ where: { userId: f.userId, auto: true }, data: { tvaInferee: false } })
      expect(await f.tva()).toMatchObject({ deductible: { total: taxe }, details: attendu })
    })

    it('une taille ou une fertilisation est du travail, sans facture ni TVA ; une ancienne écriture à 10 % reste « à vérifier »', async () => {
      const f = await verger()
      const arbre = (await f.pommier('')).id
      const taille = await f.operation(arbre, 'taille', 110)
      await f.operation(arbre, 'fertilisation', 50)
      const sansTva = { categorie: 'main_oeuvre', montantTVA: 0, tauxTVA: 0, tvaInferee: false }
      expect(await prisma.depenseManuelle.findMany({ where: { userId: f.userId }, orderBy: { id: 'asc' } })).toMatchObject([
        { ...sansTva, montant: 110, montantHT: 110 }, { ...sansTva, montant: 50, montantHT: 50 },
      ])
      const aVerifier = () => prisma.depenseManuelle.count({ where: { userId: f.userId, ...WHERE_TAUX_DEPENSE_PRESUME } })
      expect(await f.tva()).toMatchObject({ deductible: { total: 0 }, details: { nbInfereesDeductibles: 0, tvaInfereeDeductible: 0 } })
      expect(await aVerifier()).toBe(0)
      await prisma.depenseManuelle.updateMany({ where: { userId: f.userId, sourceId: taille.id }, data: { tauxTVA: 10, montantHT: 100, montantTVA: 10 } })
      expect(await f.tva()).toMatchObject({ deductible: { total: 10 }, details: { nbInfereesDeductibles: 1, tvaInfereeDeductible: 10 } })
      expect(await aVerifier()).toBe(1)
    })

    it('l’aide CA3 donne le nombre et le montant à vérifier, à part de la taxe justifiée par une facture', async () => {
      const f = await verger()
      const arbre = await f.pommier('')
      await f.operation(arbre.id, 'traitement', 120)
      await f.campagne(110)
      await f.lire(await creerDepense(requete('comptabilite/depenses-manuelles', 'POST', {
        date: '2026-06-12', categorie: 'materiel', description: 'Sécateur sur facture', montant: 60, tauxTVA: 20, module: 'verger', paye: true,
      })), 201)
      expect(await f.tva()).toMatchObject({ deductible: { total: 40 }, details: { nbInfereesDeductibles: 2, tvaInfereeDeductible: 30 } })
      const csv = await (await aideCa3(requete('comptabilite/tva/ca3?year=2026&format=csv'))).text()
      expect(csv).toContain('# nb_inferees_deductibles;2')
      expect(csv).toContain('# tva_inferee_deductible;30.00')
      expect(csv).toMatch(/30,00 € de TVA déductible.*2 dépenses.*factures d’achat.*Transactions/)
      expect(csv).toContain('"TVA déductible totale";40.00')
      const pdf = await aideCa3(requete('comptabilite/tva/ca3?year=2026&format=pdf'))
      expect([pdf.status, pdf.headers.get('Content-Type')]).toEqual([200, 'application/pdf'])
    })
  })

  describe('indicateurs après une suppression, sans purge du cache (FB-ZGMRAN)', () => {
    it('l’achat d’un arbre supprimé quitte aussitôt les dépenses', async () => {
      const f = await verger()
      const arbre = await f.pommier('120')
      expect((await f.kpi()).depensesYtd).toBe(120)
      await f.lire(await supprimerArbre(requete(`arbres/${arbre.id}`, 'DELETE'), id(arbre.id)), 200)
      expect((await f.kpi()).depensesYtd).toBe(0)
    })

    it('de même pour une opération, une campagne, une récolte vendue et un lot de bois vendu', async () => {
      const f = await verger()
      const arbre = await f.pommier('')
      const [operation, campagne] = [await f.operation(arbre.id, 'taille', 110), await f.campagne(220)]
      const jour = new Date('2026-09-10')
      const recolte = await prisma.recolteArbre.create({ data: { userId: f.userId, arbreId: arbre.id, date: jour, dateVente: jour, quantite: 10, prixKg: 3, prixTotal: 30, statut: 'vendu' } })
      await createVenteFromRecolteArbre(f.userId, recolte)
      const bois = await prisma.productionBois.create({ data: { userId: f.userId, arbreId: arbre.id, date: jour, dateVente: jour, type: 'elagage', volumeStere: 2, prixVente: 80, statut: 'vendu' } })
      await createVenteFromProductionBois(f.userId, bois)
      const totaux = async () => { const k = await f.kpi(); return [k.depensesYtd, k.revenusYtd] }
      expect(await totaux()).toEqual([330, 110])
      await f.lire(await supprimerOperation(requete(`arbres/operations/${operation.id}`, 'DELETE'), id(operation.id)), 200)
      expect(await totaux()).toEqual([220, 110])
      await f.lire(await supprimerCampagne(requete(`arbres/campagnes/${campagne.id}`, 'DELETE'), id(campagne.id)), 200)
      expect(await totaux()).toEqual([0, 110])
      // Un lot vendu ne s'efface pas avec sa vente : elle s'annule d'abord (2026-12-27).
      await f.lire(await supprimerRecolte(requete(`arbres/recoltes/${recolte.id}`, 'DELETE'), id(recolte.id)), 409)
      await f.lire(await supprimerBois(requete(`arbres/bois/${bois.id}`, 'DELETE'), id(bois.id)), 409)
      expect(await totaux()).toEqual([0, 110])
      await f.lire(await modifierRecolte(requete(`arbres/recoltes/${recolte.id}`, 'PATCH', { statut: 'en_stock' }), id(recolte.id)), 200)
      await f.lire(await supprimerRecolte(requete(`arbres/recoltes/${recolte.id}`, 'DELETE'), id(recolte.id)), 200)
      expect(await totaux()).toEqual([0, 80])
      await f.lire(await modifierBois(requete(`arbres/bois/${bois.id}`, 'PATCH', { statut: 'en_stock' }), id(bois.id)), 200)
      await f.lire(await supprimerBois(requete(`arbres/bois/${bois.id}`, 'DELETE'), id(bois.id)), 200)
      expect(await totaux()).toEqual([0, 0])
    })
  })
})
