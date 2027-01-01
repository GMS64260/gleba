/**
 * Coûts de production, des saisies à l'écran : chaque dépense comptée une fois
 * et dans son poste, ratios par unité de vente, semences à leur quantité et à
 * l'unité de leur prix, parts au centime, revenus de l'élevage lus au même
 * endroit que ceux des deux autres ateliers.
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
import { PUT as modifierCampagne } from '@/app/api/arbres/campagnes/[id]/route'
import { POST as creerCampagne } from '@/app/api/arbres/campagnes/route'
import { POST as creerOperation } from '@/app/api/arbres/operations/route'
import { POST as creerArbre } from '@/app/api/arbres/route'
import { GET as coutsRoute } from '@/app/api/comptabilite/couts-production/route'
import { POST as creerDepense } from '@/app/api/comptabilite/depenses-manuelles/route'
import { POST as creerFacture } from '@/app/api/comptabilite/factures/route'
import { POST as creerVente } from '@/app/api/comptabilite/ventes-manuelles/route'
import { GET as economieElevage } from '@/app/api/elevage/analyse-couts/route'
import { PATCH as modifierVenteElevage, POST as creerVenteElevage } from '@/app/api/elevage/ventes/route'
import { POST as creerIntervention } from '@/app/api/interventions/route'
import { arrondiEuros } from '@/lib/comptabilite/arrondi'
import type { computeCoutsProduction } from '@/lib/comptabilite/couts-production'
import { POSTES_COUT } from '@/lib/comptabilite/postes-couts'
import { invalidateKpi } from '@/lib/kpi/cache'
import { getBesoinsSemences } from '@/lib/planification'

const url = process.env.DATABASE_URL
const active = !!url && url === process.env.TEST_DATABASE_URL && new URL(url).pathname === '/gleba_tests'

const MAINTENANT = new Date('2026-12-24T10:00:00.000Z')
type Route = (requete: NextRequest) => Promise<Response>

/** Fiche de fertilisant d'essai : depuis le 2026-12-31 une fiche porte un nom distinct de sa clé. */
const ficheNommee = (id: string) => ({ id, nom: id, nomNormalise: id.toLowerCase() })

describe.skipIf(!active)('coûts de production', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: MAINTENANT }) })
  afterEach(() => { vi.useRealTimers() })
  afterAll(async () => { await prisma.$disconnect() })

  async function ferme(profil: object = {}) {
    const userId = randomUUID(); identite.userId = userId
    await prisma.user.create({ data: { id: userId, email: `${userId}@example.invalid` } })
    await prisma.exploitation.create({ data: { userId, raisonSociale: 'Ferme fictive', formeJuridique: 'EI', regimeFiscal: 'micro-BA',
      regimeTva: 'reel-normal', territoire: 'METROPOLE', devise: 'EUR', siren: '000000000', adresseSiege: '1 voie fictive', codePostal: '64000', ville: 'Essai', emailContact: 'qa@example.invalid', ...profil } })

    const envoyer = async <T = { id: number }>(route: Route, corps: object, methode = 'POST') => {
      const reponse = await route(new NextRequest('http://localhost/api/essai', { method: methode, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corps) }))
      const json = await reponse.json()
      expect(reponse.ok, JSON.stringify(json)).toBe(true)
      return json as T
    }
    /** Corps du formulaire Transactions. */
    const transaction = { date: '2026-06-10', paye: true, tauxTVA: 20, modeReglement: null, numeroPiece: null, pjUrl: null }
    const depense = (module: string | null, categorie: string, montant: number) => envoyer(creerDepense, {
      ...transaction, categorie, description: `Achat ${categorie}`, montant, fournisseurNom: null, module, journal: 'AC' })
    const vente = (module: string, categorie: string, montant: number) => envoyer(creerVente, {
      ...transaction, categorie, description: `Vente ${categorie}`, quantite: null, unite: null, prixUnitaire: null, montant, clientNom: null, module, journal: 'VE' })
    /** Corps du formulaire Interventions : le coût des intrants y est un texte. */
    const intervention = (champs: object) => envoyer(creerIntervention, {
      date: '2026-06-10', type: 'binage', cultureId: null, plancheId: null, description: '', dureeMinutes: null, nbPersonnes: 1, coutMainOeuvre: null, fait: true,
      intrantNom: '', intrantQuantite: null, intrantUnite: 'kg', intrantCout: null, intrantNumLot: '', notes: '', arbreId: null, observationLieeId: null, justification: null, ...champs })
    const pommier = (prixAchat: number | null) => envoyer(creerArbre, {
      nom: 'Pommier fictif', type: 'fruitier', espece: 'Pommier', dateAchat: '2026-03-10', datePlantation: '2026-03-10', prixAchat })

    /** Vente de plusieurs produits qui garde son détail : panier du marché ou commande en ligne. */
    const panier = (articles: Array<[libelle: string, atelier: string, categorie: string, montant: number]>, source: object = {}) => {
      const montant = articles.reduce((s, a) => s + a[3], 0)
      return prisma.venteManuelle.create({ data: { userId, date: new Date('2026-07-02'), categorie: 'autre', description: 'Panier', montant, montantHT: montant, montantTVA: 0, tauxTVA: 0, module: 'autre', auto: true, ...source,
        lignes: { create: articles.map(([libelle, atelier, categorie, montantTTC], ordre) => ({ ordre, libelle, atelier, categorie, quantite: 1, unite: 'pièce', tauxTVA: 0, montantHT: montantTTC, montantTVA: 0, montantTTC })) } } })
    }
    /** Produit publié dans la boutique de la ferme. */
    const produit = async (nom: string, categorie: string) => {
      const boutique = await prisma.boutique.upsert({ where: { userId }, update: {}, create: { userId, slug: `ferme-${userId}`, nom: 'Ferme fictive', active: true } })
      return prisma.produitBoutique.create({ data: { userId, boutiqueId: boutique.id, nom, prix: 1, unite: 'kg', categorie, stockDispo: 50 } })
    }

    const espece = (champs: object = {}) => prisma.espece.create({ data: { userId, nom: 'Tomate fictive', uniteRendement: 'kg_m2', ...champs } })
    const culture = (especeId: string, champs: object = {}) => prisma.culture.create({ data: { userId, especeId, annee: 2026, datePlantation: new Date('2026-05-02'), ...champs } })
    const planche = (longueur = 10) => prisma.planche.create({ data: { userId, nom: `P${randomUUID().slice(0, 4)}`, largeur: 1, longueur } })

    /** Ce que l'écran reçoit. */
    const lire = async () => {
      invalidateKpi(userId)
      const reponse = await coutsRoute(new NextRequest('http://localhost/api/comptabilite/couts-production?annee=2026&module=all'))
      expect(reponse.status).toBe(200)
      return await reponse.json() as Awaited<ReturnType<typeof computeCoutsProduction>>
    }
    /** Postes non nuls du graphique « Répartition des coûts ». */
    const postes = (couts: Awaited<ReturnType<typeof lire>>) =>
      Object.fromEntries(POSTES_COUT.flatMap((p) => (couts.totaux[p.cle] ? [[p.libelle, couts.totaux[p.cle]]] : [])))
    return { userId, envoyer, depense, vente, intervention, pommier, panier, produit, espece, culture, planche, lire, postes }
  }

  describe('dépenses de semences : celles des cultures seulement (FB-4YUF17)', () => {
    it('un pommier de 120 € coûte 120 € au verger, rien à la tomate', async () => {
      const f = await ferme()
      await f.culture((await f.espece()).id)
      await f.pommier(120)
      const couts = await f.lire()
      expect({ verger: couts.parModule.verger.couts, tomate: couts.parCulture[0].coutSemences, ferme: couts.totaux.coutTotal, comptable: couts.totaux.depensesComptables })
        .toEqual({ verger: 120, tomate: 0, ferme: 120, comptable: 120 })
    })

    it('une campagne de plantation de 500 € reste au verger', async () => {
      const f = await ferme()
      await f.culture((await f.espece()).id)
      const { id } = await f.envoyer(creerCampagne, { nom: 'Haie fictive', typeFormation: 'haie_champetre', datePlantationPrevue: '2026-11-20', genererEtapes: false })
      await f.envoyer((r) => modifierCampagne(r, { params: Promise.resolve({ id: String(id) }) }), { coutReel: 500, datePlantationReelle: '2026-11-20' }, 'PUT')
      const couts = await f.lire()
      expect({ verger: couts.parModule.verger.couts, tomate: couts.parCulture[0].coutSemences, ferme: couts.totaux.coutTotal }).toEqual({ verger: 500, tomate: 0, ferme: 500 })
    })

    it.each([['du maraîchage', 'potager'], ['sans atelier', null]] as const)('un achat de semences %s se répartit entre les cultures, une seule fois', async (_cas, module) => {
      const f = await ferme()
      const tomate = await f.espece()
      const planches = [await f.planche(30), await f.planche(10)]
      const grande = await f.culture(tomate.id, { plancheId: planches[0].id })
      await f.culture(tomate.id, { plancheId: planches[1].id })
      await f.pommier(120)
      await f.depense(module, 'semences', 40)
      const couts = await f.lire()
      expect(Object.fromEntries(couts.parCulture.map((c) => [c.cultureId === grande.id ? '30 m²' : '10 m²', c.coutSemences]))).toEqual({ '30 m²': 30, '10 m²': 10 })
      expect(f.postes(couts)).toEqual({ Semences: 40, Verger: 120 })
      expect(couts.totaux.coutTotal).toBe(160)
    })

    it('des semences fourragères saisies en élevage restent à l’élevage', async () => {
      const f = await ferme()
      await f.culture((await f.espece()).id)
      await f.depense('elevage', 'semences', 60)
      const couts = await f.lire()
      expect([f.postes(couts), couts.totaux.coutTotal]).toEqual([{ 'Élevage': 60 }, 60])
    })
  })

  describe('cultures à venir et cultures passées (contre-revue du 2026-12-28)', () => {
    const jour = (j: string) => new Date(`${j}T12:00:00Z`)
    it('une culture encore à semer cette année prend sa part des semences', async () => {
      const f = await ferme()
      vi.setSystemTime(new Date('2026-06-15T10:00:00.000Z'))
      const tomate = await f.espece()
      const planches = [await f.planche(30), await f.planche(10)]
      const enTerre = await f.culture(tomate.id, { plancheId: planches[0].id, dateSemis: jour('2026-03-01') })
      await f.culture(tomate.id, { plancheId: planches[1].id, datePlantation: null, dateSemis: jour('2026-09-01') })
      await f.depense('potager', 'semences', 40)
      const couts = await f.lire()
      expect(Object.fromEntries(couts.parCulture.map((c) => [c.cultureId === enTerre.id ? '30 m²' : '10 m²', c.coutSemences]))).toEqual({ '30 m²': 30, '10 m²': 10 })
    })

    // Fiche du 2027-01-01 : le travail et le produit notés sur un artichaut planté l'an dernier restaient au
    // maraîchage sans culture ; une pesée faisait apparaître la culture et ses frais, la retirer les effaçait.
    it('une vivace plantée avant porte ses frais dès que le travail est fait, pesée ou non', async () => {
      const f = await ferme()
      const artichaut = await f.espece({ nom: 'Artichaut fictif', vivace: true })
      const planche = await f.planche(10)
      const vivace = await f.culture(artichaut.id, { plancheId: planche.id, annee: 2025, datePlantation: jour('2025-04-10') })
      await f.intervention({ cultureId: vivace.id, type: 'fertilisation', dureeMinutes: 15, coutMainOeuvre: 4.25, intrantCout: '3.25' })
      const frais = async () => {
        const c = await f.lire(), ligne = c.parCulture.find((x) => x.cultureId === vivace.id)
        return { travail: ligne?.coutMainOeuvre, intrants: ligne?.coutIntrants, total: ligne?.coutTotal, espece: c.parEspece.map((e) => [e.especeNom, e.coutTotal]), ferme: c.totaux.coutTotal, kilos: ligne?.production }
      }
      const sansPesee = { travail: 4.25, intrants: 3.25, total: 7.5, espece: [['Artichaut fictif', 7.5]], ferme: 7.5, kilos: 0 }
      expect(await frais()).toEqual(sansPesee)
      const pesee = await prisma.recolte.create({ data: { userId: f.userId, especeId: artichaut.id, cultureId: vivace.id, date: jour('2026-06-20'), quantite: 1.5 } })
      expect(await frais()).toEqual({ ...sansPesee, kilos: 1.5 })
      await prisma.recolte.delete({ where: { id: pesee.id } })
      expect(await frais()).toEqual(sansPesee)
    })

    it('le travail de sa planche lui revient aussi sans pesée, pas celui d’une planche préparée pour l’an prochain', async () => {
      const f = await ferme()
      const artichaut = await f.espece({ nom: 'Artichaut fictif', vivace: true })
      const [planche, nue] = [await f.planche(10), await f.planche(10)]
      const vivace = await f.culture(artichaut.id, { plancheId: planche.id, annee: 2025, datePlantation: jour('2025-04-10') })
      await f.culture(artichaut.id, { plancheId: nue.id, annee: 2027, datePlantation: jour('2027-03-01') })
      await f.intervention({ plancheId: planche.id, coutMainOeuvre: 20 })
      await f.intervention({ plancheId: nue.id, coutMainOeuvre: 30 })
      const c = await f.lire()
      expect(c.parCulture.map((x) => [x.cultureId, x.coutTotal])).toEqual([[vivace.id, 20]])
      expect(c.totaux.coutTotal).toBe(50)
    })

    it('arrachée sur sa dernière fiche, une vivace ne prend plus rien ; le compost va à la salade qui suit', async () => {
      const f = await ferme()
      const fraisier = await f.espece({ nom: 'Fraisier fictif', vivace: true }), salade = await f.espece({ nom: 'Salade fictive' })
      const planche = await f.planche(10)
      const suite = { plancheId: planche.id, plantationFaite: true }
      await f.culture(fraisier.id, { ...suite, annee: 2024, datePlantation: jour('2024-04-10'), terminee: 'v' })
      await f.culture(fraisier.id, { ...suite, annee: 2025, datePlantation: jour('2025-04-10'), terminee: 'x', termineeLe: jour('2025-11-02') })
      const suivante = await f.culture(salade.id, { plancheId: planche.id, datePlantation: jour('2026-05-01'), dateRecolte: jour('2026-07-15') })
      await f.intervention({ plancheId: planche.id, date: '2026-04-01', coutMainOeuvre: 40 })
      await f.intervention({ plancheId: planche.id, date: '2026-06-10', coutMainOeuvre: 10 })
      expect((await f.lire()).parCulture.map((x) => [x.cultureId, x.coutTotal])).toEqual([[suivante.id, 50]])
    })

    it('une fiche par an : le travail de février va à l’ancienne, celui de juin à la nouvelle ; l’ail d’octobre garde les siens', async () => {
      const f = await ferme()
      const rhubarbe = await f.espece({ nom: 'Rhubarbe fictive', vivace: true }), ail = await f.espece({ nom: 'Ail fictif' })
      const [planche, planchesAil] = [await f.planche(10), await f.planche(10)]
      const suite = { plancheId: planche.id, plantationFaite: true }
      const ancienne = await f.culture(rhubarbe.id, { ...suite, annee: 2025, datePlantation: jour('2025-04-10') })
      const nouvelle = await f.culture(rhubarbe.id, { ...suite, annee: 2026, datePlantation: jour('2026-04-10') })
      const plantAil = await f.culture(ail.id, { plancheId: planchesAil.id, annee: 2025, datePlantation: jour('2025-10-15'), dateRecolte: jour('2026-06-20'), plantationFaite: true })
      await f.intervention({ plancheId: planche.id, date: '2026-02-10', coutMainOeuvre: 7 })
      await f.intervention({ plancheId: planche.id, date: '2026-06-10', coutMainOeuvre: 5 })
      await f.intervention({ plancheId: planchesAil.id, date: '2026-03-10', coutMainOeuvre: 3 })
      const c = await f.lire()
      expect(Object.fromEntries(c.parCulture.map((x) => [x.cultureId, x.coutTotal]))).toEqual({ [ancienne.id]: 7, [nouvelle.id]: 5, [plantAil.id]: 3 })
      expect(c.totaux.coutTotal).toBe(15)
    })

    it('une vivace « continue » garde les travaux de sa planche, pesée ou non', async () => {
      const f = await ferme()
      const artichaut = await f.espece({ nom: 'Artichaut fictif', vivace: true })
      const planche = await f.planche(10)
      const plante = await f.culture(artichaut.id, { plancheId: planche.id, annee: 2024, datePlantation: jour('2024-04-10'), dateRecolte: jour('2024-08-01'), plantationFaite: true, terminee: 'v' })
      await f.intervention({ plancheId: planche.id, coutMainOeuvre: 20 })
      const frais = async () => (await f.lire()).parCulture.map((x) => [x.cultureId, x.coutTotal])
      expect(await frais()).toEqual([[plante.id, 20]])
      const pesee = await prisma.recolte.create({ data: { userId: f.userId, especeId: artichaut.id, cultureId: plante.id, date: jour('2026-06-20'), quantite: 2 } })
      expect(await frais()).toEqual([[plante.id, 20]])
      await prisma.recolte.delete({ where: { id: pesee.id } })
      expect(await frais()).toEqual([[plante.id, 20]])
    })

    it('une vieille annuelle sans date de récolte, close ou oubliée, ne prend rien du travail de sa planche', async () => {
      const f = await ferme()
      const salade = await f.espece({ nom: 'Salade fictive' }), tomate = await f.espece()
      const planche = await f.planche(10)
      for (const terminee of ['x', null]) await f.culture(salade.id, { plancheId: planche.id, annee: 2024, datePlantation: jour('2024-03-01'), terminee })
      const actuelle = await f.culture(tomate.id, { plancheId: planche.id, datePlantation: jour('2026-04-01'), dateRecolte: jour('2026-08-15') })
      await f.intervention({ plancheId: planche.id, coutMainOeuvre: 20 })
      expect((await f.lire()).parCulture.map((x) => [x.cultureId, x.coutTotal])).toEqual([[actuelle.id, 20]])
    })

    it('une culture de l’an dernier, vendue cette année, ne prend rien des coûts de sa planche', async () => {
      const f = await ferme()
      const tomate = await f.espece()
      const planche = await f.planche(10)
      const ancienne = await f.culture(tomate.id, { plancheId: planche.id, annee: 2025, datePlantation: null, dateSemis: jour('2025-04-01'), dateRecolte: jour('2025-08-15'), terminee: 'x' })
      const actuelle = await f.culture(tomate.id, { plancheId: planche.id, dateSemis: jour('2026-04-01'), dateRecolte: jour('2026-08-15') })
      await prisma.recolte.create({ data: { userId: f.userId, especeId: tomate.id, cultureId: ancienne.id, date: jour('2025-08-15'), quantite: 5, statut: 'vendu', dateVente: jour('2026-02-01'), prixTotal: 20 } })
      await f.intervention({ plancheId: planche.id, coutMainOeuvre: 50 })
      const couts = await f.lire()
      const parts = Object.fromEntries(couts.parCulture.map((c) => [c.cultureId, c.coutTotal]))
      expect([parts[ancienne.id] ?? 0, parts[actuelle.id]]).toEqual([0, 50])
    })
  })

  describe('« Répartition des coûts » explique tout le total (FB-4JHEVT)', () => {
    it('180 € de matériel d’élevage, puis une taille de 60 € au verger', async () => {
      const f = await ferme()
      await f.depense('elevage', 'materiel', 180)
      const seul = await f.lire()
      expect([f.postes(seul), seul.totaux.coutTotal]).toEqual([{ 'Élevage': 180 }, 180])
      const arbre = await f.pommier(null)
      await f.envoyer(creerOperation, { arbreId: arbre.id, type: 'taille', date: '2026-06-12', cout: 60, fait: true })
      const deux = await f.lire()
      expect([f.postes(deux), deux.totaux.coutTotal]).toEqual([{ Verger: 60, 'Élevage': 180 }, 240])
    })

    it('chaque nature de coût a son poste, et leur somme est le total au centime', async () => {
      const f = await ferme()
      const tomate = await f.espece()
      const planche = await f.planche()
      for (let i = 0; i < 3; i++) await f.culture(tomate.id, { plancheId: planche.id })
      const fertilisant = await prisma.fertilisant.create({ data: { ...ficheNommee(`Compost fictif ${f.userId}`), prix: 0.77 } })
      await prisma.fertilisation.create({ data: { userId: f.userId, plancheId: planche.id, fertilisantId: fertilisant.id, quantite: 13, date: new Date('2026-04-20') } })
      const aliment = await prisma.aliment.create({ data: { id: `Blé fictif ${f.userId}`, nom: 'Blé fictif', type: 'cereale', prix: 0.333 } })
      await prisma.consommationAliment.create({ data: { userId: f.userId, alimentId: aliment.id, quantite: 10, date: new Date('2026-04-21') } })
      await f.depense('potager', 'semences', 20)
      await f.intervention({ plancheId: planche.id, intrantCout: '10', coutMainOeuvre: 10 })
      await f.pommier(120)
      await f.depense('elevage', 'veterinaire', 45.1)
      await f.depense(null, 'abonnement', 12.34)
      const couts = await f.lire()
      expect(f.postes(couts)).toEqual({ Semences: 20, Intrants: 10, Fertilisation: 10.01, 'Main d’œuvre': 10, Verger: 120, 'Élevage': 48.43, 'Frais généraux': 12.34 })
      expect(couts.totaux.coutTotal).toBe(230.78)
      expect(couts.parModule.elevage.detailCouts).toEqual({ alimentation: 3.33, soins: 45.1, autres: 0 })
      await prisma.fertilisation.deleteMany({ where: { userId: f.userId } })
      await prisma.fertilisant.delete({ where: { id: fertilisant.id } })
    })
  })

  describe('chaque dépense compte une fois, dans son atelier', () => {
    /** Une culture sur sa planche, et ce que l'écran compte ensuite. */
    async function maraicher() {
      const f = await ferme()
      const { id: cultivee } = await f.planche()
      await f.culture((await f.espece()).id, { plancheId: cultivee })
      const lireTotal = async () => { const c = await f.lire(); return [f.postes(c), c.totaux.coutTotal, c.totaux.depensesComptables] }
      const epandre = async (plancheId: string, valeur: number) => {
        const { id: fertilisantId } = await prisma.fertilisant.create({ data: { ...ficheNommee(`Compost ${randomUUID()}`), prix: 1 } })
        await prisma.fertilisation.create({ data: { userId: f.userId, plancheId, fertilisantId, quantite: valeur, date: new Date('2026-04-20') } })
      }
      const nourrir = async (valeur: number) => {
        const { id: alimentId } = await prisma.aliment.create({ data: { id: `Blé ${randomUUID()}`, nom: 'Blé fictif', type: 'cereale', prix: 1 } })
        await prisma.consommationAliment.create({ data: { userId: f.userId, alimentId, quantite: valeur, date: new Date('2026-04-21') } })
      }
      return { ...f, cultivee, lireTotal, epandre, nourrir }
    }

    it('atelier « Autre », boutique ou aucun : frais généraux ; outillage du maraîchage : au maraîchage', async () => {
      const f = await maraicher()
      await f.depense('autre', 'abonnement', 12)
      await f.depense('boutique', 'autre', 8)
      await f.depense(null, 'carburant', 30)
      await f.depense('potager', 'petit_outillage', 25)
      expect(await f.lireTotal()).toEqual([{ 'Maraîchage, hors cultures': 25, 'Frais généraux': 50 }, 75, 75])
      const { parModule, totauxEspeces } = await f.lire()
      expect([parModule.potager.couts, parModule.general.couts, totauxEspeces.coutTotal]).toEqual([25, 50, 0])
    })

    it('avec le hors atelier, les ateliers font les totaux de la ferme, revenus compris (2026-12-29)', async () => {
      const f = await maraicher()
      await f.vente('autre', 'service', 115.5); await f.vente('elevage', 'oeufs', 40)
      await f.depense('autre', 'abonnement', 12); await f.depense('elevage', 'autre', 7)
      const { parModule: p, totaux } = await f.lire()
      expect(p.general).toMatchObject({ revenus: 115.5, couts: 12, marge: 103.5 })
      const ensemble = (cle: 'revenus' | 'couts' | 'marge') => Object.values(p).reduce((s, a) => s + a[cle], 0)
      expect([ensemble('revenus'), ensemble('couts'), ensemble('marge')]).toEqual([totaux.revenus, totaux.coutTotal, totaux.margeBrute])
    })

    it('un travail sans culture cette année compte au maraîchage, heures comprises', async () => {
      const f = await maraicher()
      await f.intervention({ plancheId: (await f.planche()).id, coutMainOeuvre: 40, dureeMinutes: 90, nbPersonnes: 2 })
      await f.intervention({ intrantCout: '15' })
      expect(await f.lireTotal()).toEqual([{ 'Maraîchage, hors cultures': 55 }, 55, 55])
      const { parModule, totaux } = await f.lire()
      expect([parModule.potager.couts, parModule.potager.heures, totaux.heuresTravaillees]).toEqual([55, 3, 3])
    })

    it.each([
      ['mangé sans achat', null, 40, 40],
      ['acheté pour l’élevage', 'elevage', 40, 100],
      ['acheté sans atelier', undefined, 40, 100],
      ['acheté et pas encore mangé', 'elevage', 0, 100],
    ] as const)('aliment %s : compté une fois', async (_cas, module, mange, attendu) => {
      const f = await maraicher()
      if (mange) await f.nourrir(mange)
      if (module !== null) await f.depense(module ?? null, 'aliments', 100)
      expect(await f.lireTotal()).toEqual([{ 'Élevage': attendu }, attendu, module === null ? 0 : 100])
      expect((await f.lire()).parModule.elevage.detailCouts).toEqual({ alimentation: attendu, soins: 0, autres: 0 })
    })

    it('aliment rangé par erreur au verger : il y reste, sans que le blé mangé s’ajoute', async () => {
      const f = await maraicher()
      await f.nourrir(40)
      await f.depense('verger', 'aliments', 100)
      expect(await f.lireTotal()).toEqual([{ Verger: 100 }, 100, 100])
    })

    it.each([
      ['sans achat, sa valeur', 0, null, { Fertilisation: 30, 'Maraîchage, hors cultures': 5 }, 35],
      ['acheté pour plus : le reste au maraîchage', 100, 'potager', { Fertilisation: 30, 'Maraîchage, hors cultures': 70 }, 100],
      ['acheté pour moins : l’achat', 20, 'potager', { Fertilisation: 20 }, 20],
      ['acheté sans atelier : le reste en frais généraux', 100, null, { Fertilisation: 30, 'Frais généraux': 70 }, 100],
    ] as const)('engrais épandu %s', async (_cas, achat, module, attendu, total) => {
      const f = await maraicher()
      await f.epandre(f.cultivee, 30)
      await f.epandre((await f.planche()).id, 5)
      if (achat) await f.depense(module, 'fertilisants', achat)
      expect(await f.lireTotal()).toEqual([attendu, total, achat])
    })

    it('une dépense datée de demain attend demain, ici comme au tableau de bord', async () => {
      const f = await maraicher()
      await f.depense('potager', 'carburant', 10)
      await prisma.depenseManuelle.updateMany({ where: { userId: f.userId }, data: { date: new Date('2026-12-25T10:00:00.000Z') } })
      expect(await f.lireTotal()).toEqual([{}, 0, 0])
    })
  })

  describe('prix moyen par unité de vente (FB-YBJ1JF)', () => {
    it('50 pièces à 2 € puis 10 kg à 2 € : 120 € de revenus, 2 € le kilo et 2 € la pièce', async () => {
      const f = await ferme()
      const espece = await f.espece({ uniteRendement: 'pieces_m2' })
      const culture = await f.culture(espece.id)
      const vendue = (quantite: number, unite: string) => prisma.recolte.create({ data: { userId: f.userId, especeId: espece.id, cultureId: culture.id, date: new Date('2026-07-01'),
        quantite, unite, statut: 'vendu', dateVente: new Date('2026-07-01'), prixKg: 2, prixTotal: quantite * 2 } })
      await vendue(50, 'piece')
      await prisma.espece.update({ where: { id: espece.id }, data: { uniteRendement: 'kg_m2' } })
      await vendue(10, 'kg')
      const couts = await f.lire()
      const attendu = { revenus: 120, unite: 'kg', quantiteVendue: 10, prixMoyenUnitaire: 2, ventesParUnite: [
        { unite: 'kg', revenus: 20, quantite: 10, prixMoyen: 2 }, { unite: 'piece', revenus: 100, quantite: 50, prixMoyen: 2 }] }
      expect(couts.parCulture[0]).toMatchObject(attendu)
      expect(couts.parEspece[0]).toMatchObject(attendu)
      // Récoltée dans deux unités : pas de coût du kilo, qui porterait aussi celui des pièces.
      expect([couts.parCulture[0].coutUnitaire, couts.parEspece[0].coutUnitaire]).toEqual([null, null])
      // Les deux récoltes restent dans tous les totaux, chacune dans son unité (C17).
      for (const niveau of [couts.parCulture[0], couts.parEspece[0], couts.totauxEspeces, couts.totaux, couts.parModule.potager]) expect(niveau.productionParUnite).toEqual({ kg: 10, piece: 50 })
    })
  })

  describe('coût de semis (FB-X7RLIX)', () => {
    /** 10 m² de semis direct à 2 g/m², sans marge : 20 g à l'écran Semences. */
    async function semis(variete: object, espece: object = {}) {
      const f = await ferme()
      const radis = await f.espece({ nom: 'Radis fictif', modeSemis: 'graine_directe', doseSemis: 2, uniteDose: 'g_m2', tauxGermination: 100, margeSecuritePct: 0, ...espece })
      const v = await prisma.variete.create({ data: { userId: f.userId, especeId: radis.id, nom: 'Rond fictif', nomNormalise: 'rond fictif', ...variete } })
      await f.culture(radis.id, { varieteId: v.id, plancheId: (await f.planche()).id, datePlantation: null, dateSemis: new Date('2026-04-02'), semisFait: true })
      const lireSemis = async () => { const c = (await f.lire()).parCulture[0]; return [c.coutSemences, c.semencesAPreciser] }
      return { ...f, lireSemis }
    }

    it('20 g à 100 € le kilo : 2 €, pour la quantité de l’écran Semences', async () => {
      const f = await semis({ prixGraine: 100, unitePrixGraine: 'kg' })
      expect((await getBesoinsSemences(f.userId, 2026))[0].grainesNecessaires).toBe(20)
      expect(await f.lireSemis()).toEqual([2, null])
    })

    // Fiche du 2026-12-31 : un semis encore à faire retirait déjà 17,25 € à la marge réalisée.
    it('un semis seulement prévu ne coûte rien encore ; fait, planté ou déjà récolté, il compte', async () => {
      const f = await semis({ prixGraine: 100, unitePrixGraine: 'kg' })
      const marquer = (data: object) => prisma.culture.updateMany({ where: { userId: f.userId }, data: { semisFait: false, plantationFaite: false, recolteFaite: false, ...data } })
      await marquer({})
      expect(await f.lireSemis()).toEqual([0, null])
      for (const fait of [{ semisFait: true }, { plantationFaite: true }, { recolteFaite: true }]) {
        await marquer(fait)
        expect(await f.lireSemis()).toEqual([2, null])
      }
    })

    it('sans unité : lu au kilo, et annoncé comme une estimation', async () => {
      const f = await semis({ prixGraine: 100 })
      expect(await f.lireSemis()).toEqual([2, { etat: 'estimation', raison: 'unite_prix' }])
    })

    it('au prix des 1 000 graines : converti par les graines par gramme, inconnu sans elles', async () => {
      const f = await semis({ prixGraine: 3, unitePrixGraine: 'mille_graines', nbGrainesG: 100 })
      expect(await f.lireSemis()).toEqual([6, null])
      await prisma.variete.updateMany({ where: { userId: f.userId }, data: { nbGrainesG: null } })
      expect(await f.lireSemis()).toEqual([0, { etat: 'inconnu', raison: 'graines_par_gramme' }])
    })

    it('sans dose : coût inconnu et signalé, aucune dose inventée', async () => {
      const f = await semis({ prixGraine: 100, unitePrixGraine: 'kg' }, { doseSemis: null })
      expect(await f.lireSemis()).toEqual([0, { etat: 'inconnu', raison: 'dose' }])
    })

    it('un achat de semences enregistré remplace l’estimation', async () => {
      const f = await semis({ prixGraine: 100 })
      await f.depense('potager', 'semences', 7.5)
      expect(await f.lireSemis()).toEqual([7.5, null])
    })

    it('des plants repiqués se comptent aux graines semées', async () => {
      const f = await semis({ prixGraine: 40, unitePrixGraine: 'mille_graines' }, { modeSemis: 'plant_repique', uniteDose: 'graines_plant', doseSemis: 2, margeSecuritePct: 20 })
      await prisma.culture.updateMany({ where: { userId: f.userId }, data: { quantite: 100 } })
      // 100 plants × 2 graines + 20 % = 240 graines à 40 € les 1 000.
      expect(await f.lireSemis()).toEqual([9.6, null])
    })
  })

  describe('semences et petites récoltes (revue du 2026-12-27)', () => {
    it('C16 : deux récoltes de 0,125 kg font 0,250 kg à 80 €/kg, à la culture comme à l’espèce', async () => {
      const f = await ferme()
      const espece = await f.espece()
      for (let i = 0; i < 2; i++) {
        const c = await f.culture(espece.id, { plancheId: (await f.planche()).id, dateSemis: new Date('2026-04-02') })
        await prisma.recolte.create({ data: { userId: f.userId, especeId: espece.id, cultureId: c.id, date: new Date('2026-07-01'), quantite: 0.125, unite: 'kg', statut: 'en_stock' } })
      }
      await f.depense('potager', 'semences', 20)
      const couts = await f.lire()
      expect(couts.parCulture.map((c) => [c.production, c.coutUnitaire])).toEqual([[0.125, 80], [0.125, 80]])
      expect([couts.parEspece[0].production, couts.parEspece[0].coutUnitaire, couts.totauxEspeces.productionParUnite]).toEqual([0.25, 80, { kg: 0.25 }])
    })

    it('C48 : 100 € de semences suivent les 8, 2 et 10 m² occupés ; deux rotations gardent chacune leur planche', async () => {
      const f = await ferme()
      const espece = await f.espece()
      const planche = () => prisma.planche.create({ data: { userId: f.userId, nom: randomUUID(), largeur: 1, longueur: 10, surface: 10 } })
      const a = await planche(), b = await planche(), c = await planche()
      const cycle = { dateSemis: new Date('2026-04-02'), dateRecolte: new Date('2026-07-01'), finRecolte: new Date('2026-08-01'), datePlantation: null }
      await f.culture(espece.id, { ...cycle, plancheId: a.id, longueur: 8 })
      await f.culture(espece.id, { ...cycle, plancheId: a.id })
      await f.culture(espece.id, { ...cycle, plancheId: b.id })
      await f.depense('potager', 'semences', 100)
      expect((await f.lire()).parCulture.map((x) => [x.surface, x.coutSemences])).toEqual([[8, 40], [2, 10], [10, 50]])
      await f.culture(espece.id, { ...cycle, plancheId: c.id })
      await f.culture(espece.id, { plancheId: c.id, datePlantation: null, dateSemis: new Date('2026-09-01'), dateRecolte: new Date('2026-10-01'), finRecolte: new Date('2026-11-01') })
      const parts = (await f.lire()).parCulture
      expect(parts.map((x) => x.surface)).toEqual([8, 2, 10, 10, 10])
      expect(arrondiEuros(parts.reduce((s, x) => s + x.coutSemences, 0))).toBe(100)
    })

    it('C49 : vendre le reliquat d’une ancienne culture ne lui impute pas les semences de l’année', async () => {
      const f = await ferme()
      const espece = await f.espece()
      const planche = (longueur: number) => prisma.planche.create({ data: { userId: f.userId, nom: randomUUID(), largeur: 1, longueur, surface: longueur } })
      const ancienne = await f.culture(espece.id, { plancheId: (await planche(90)).id, annee: 2025, datePlantation: null, dateSemis: new Date('2025-04-02') })
      await f.depense('potager', 'semences', 100)
      // Sans semis cette année, l'achat attend au maraîchage : il ne disparaît pas.
      await prisma.recolte.create({ data: { userId: f.userId, especeId: espece.id, cultureId: ancienne.id, date: new Date('2025-10-01'), quantite: 8, unite: 'kg', statut: 'vendu', dateVente: new Date('2026-02-01'), prixKg: 5, prixTotal: 40 } })
      const seule = await f.lire()
      expect([seule.parCulture[0].coutSemences, seule.parCulture[0].revenus, seule.totaux.coutMaraichage, seule.totaux.coutTotal]).toEqual([0, 40, 100, 100])
      const neuve = await f.culture(espece.id, { plancheId: (await planche(10)).id, datePlantation: null, dateSemis: new Date('2026-04-02') })
      const couts = await f.lire()
      expect(couts.parCulture.map((c) => [c.cultureId, c.revenus, c.coutSemences])).toEqual([[ancienne.id, 40, 0], [neuve.id, 0, 100]])
      expect(couts.totaux.coutTotal).toBe(100)
    })
  })

  describe('postes partagés entre cultures (FB-XJBRLQ)', () => {
    it('une intervention de 20 € sur trois cultures vaut 20 € au détail, à l’espèce et à la ferme', async () => {
      const f = await ferme()
      const tomate = await f.espece()
      const planche = await f.planche()
      for (let i = 0; i < 3; i++) await f.culture(tomate.id, { plancheId: planche.id })
      await f.intervention({ plancheId: planche.id, intrantCout: '10', coutMainOeuvre: 10 })
      const couts = await f.lire()
      const detail = couts.parCulture.map((c) => c.coutTotal)
      expect({ detail, somme: Math.round(detail.reduce((s, c) => s + c, 0) * 100) / 100, espece: couts.parEspece[0].coutTotal, sousTotal: couts.totauxEspeces.coutTotal,
        atelier: couts.parModule.potager.couts, ferme: couts.totaux.coutTotal, comptable: couts.totaux.depensesComptables })
        .toEqual({ detail: [6.68, 6.66, 6.66], somme: 20, espece: 20, sousTotal: 20, atelier: 20, ferme: 20, comptable: 20 })
      expect(couts.parCulture.map((c) => [c.coutIntrants, c.coutMainOeuvre])).toEqual([[3.34, 3.34], [3.33, 3.33], [3.33, 3.33]])
    })

    it('en francs CFP, les parts sont des francs entiers : 100 F restent 100 F à l’écran', async () => {
      const f = await ferme({ territoire: 'NOUVELLE_CALEDONIE', devise: 'XPF', regimeTva: 'tgc' })
      const tomate = await f.espece()
      const planche = await f.planche()
      for (let i = 0; i < 3; i++) await f.culture(tomate.id, { plancheId: planche.id })
      await f.intervention({ plancheId: planche.id, intrantCout: '100', coutMainOeuvre: 50 })
      const couts = await f.lire()
      expect(couts.parCulture.map((c) => [c.coutIntrants, c.coutMainOeuvre, c.coutTotal])).toEqual([[34, 17, 51], [33, 17, 50], [33, 16, 49]])
      expect([f.postes(couts), couts.totaux.coutTotal]).toEqual([{ Intrants: 100, 'Main d’œuvre': 50 }, 150])
    })

    it('le travail d’une intervention liée à une planche et à un arbre n’est compté qu’une fois, au verger', async () => {
      const f = await ferme()
      const planche = await f.planche()
      await f.culture((await f.espece()).id, { plancheId: planche.id })
      const arbre = await f.pommier(null)
      await f.intervention({ plancheId: planche.id, arbreId: arbre.id, intrantCout: '10', coutMainOeuvre: 10, dureeMinutes: 60 })
      const couts = await f.lire()
      expect([f.postes(couts), couts.totaux.coutTotal, couts.totaux.depensesComptables]).toEqual([{ Verger: 20 }, 20, 20])
      expect(couts.parCulture[0].minutesTravaillees).toBe(60)
    })
  })

  describe('revenus de l’élevage (FB-LW35SX)', () => {
    it('une vente d’œufs de 105,50 € saisie dans Transactions entre dans la carte Élevage', async () => {
      const f = await ferme()
      await f.vente('elevage', 'oeufs', 105.5)
      const couts = await f.lire()
      expect({ ferme: couts.totaux.revenus, elevage: couts.parModule.elevage.revenus, marge: couts.parModule.elevage.marge }).toEqual({ ferme: 105.5, elevage: 105.5, marge: 105.5 })
    })

    it('facture mixte, avoir, vente facturée et panier du marché : chacun compté une fois', async () => {
      const f = await ferme()
      const ligne = (description: string, montantHT: number, montantTVA: number, produitId?: number) => ({ description, quantite: 1, unite: 'kg', prixUnitaire: montantHT, tauxTVA: 5.5, montantHT, montantTVA,
        montantTTC: arrondiEuros(montantHT + montantTVA), ...(produitId ? { articleStockType: 'boutique', articleStockId: String(produitId) } : {}) })
      const piece = async (type: string, lignes: ReturnType<typeof ligne>[], extra: object) => {
        const somme = (cle: 'montantHT' | 'montantTVA' | 'montantTTC') => arrondiEuros(lignes.reduce((s, l) => s + l[cle], 0))
        return (await f.envoyer<{ data: { id: number } }>(creerFacture, { type, clientNom: 'Client fictif', objet: 'Produits de la ferme', date: '2026-12-24',
          totalHT: somme('montantHT'), totalTVA: somme('montantTVA'), totalTTC: somme('montantTTC'), statut: 'emise', lignes, ...extra })).data.id
      }
      // 21,10 € d'œufs et 10,55 € de radis, puis 10 € d'avoir : 14,43 € et 7,22 €.
      const factureId = await piece('facture', [ligne('Œufs', 20, 1.1, (await f.produit('Œufs', 'oeufs')).id), ligne('Radis', 10, 0.55, (await f.produit('Radis', 'legumes')).id)], { cleCreationStock: randomUUID() })
      await piece('avoir', [ligne('Rabais', 9.48, 0.52)], { factureOrigineId: factureId })
      // Vente d'élevage facturée ensuite : la facture porte la recette, à la place de la vente.
      const vente = await f.envoyer<{ data: { id: number } }>(creerVenteElevage, { date: '2026-12-20', type: 'autre', description: 'Fumier', quantite: 1, unite: 'unite', prixUnitaire: 25, paye: true })
      await f.envoyer(modifierVenteElevage, { id: vente.data.id, creerFacture: true }, 'PATCH')
      // Panier du marché : 8 € d'œufs et 5 € de pommes dans une seule vente.
      await f.panier([['Œufs', 'elevage', 'oeufs', 8], ['Pommes', 'verger', 'fruits', 5]], { sourceType: 'caisse', sourceRef: 'ticket-1' })
      const { parModule, totaux } = await f.lire()
      expect({ maraichage: parModule.potager.revenus, verger: parModule.verger.revenus, elevage: parModule.elevage.revenus, ferme: totaux.revenus })
        .toEqual({ maraichage: 7.22, verger: 5, elevage: 47.43, ferme: 59.65 })
    })

    it('un avoir baisse la carte Élevage et l’Économie de l’élevage du même montant', async () => {
      const f = await ferme({ regimeTva: 'franchise-293b' })
      const vente = await f.envoyer<{ data: { id: number } }>(creerVenteElevage, { date: '2026-12-20', type: 'autre', description: 'Fumier', quantite: 1, unite: 'unite', prixUnitaire: 25, paye: true })
      await f.envoyer(modifierVenteElevage, { id: vente.data.id, creerFacture: true }, 'PATCH')
      const { factureId } = await prisma.venteProduit.findUniqueOrThrow({ where: { id: vente.data.id } })
      await f.envoyer(creerFacture, { type: 'avoir', clientNom: 'Client fictif', objet: 'Rabais', date: '2026-12-24', totalHT: 10, totalTVA: 0, totalTTC: 10, statut: 'emise', factureOrigineId: factureId,
        lignes: [{ description: 'Rabais', quantite: 1, unite: 'unité', prixUnitaire: 10, tauxTVA: 0, montantHT: 10, montantTVA: 0, montantTTC: 10 }] })

      const economie = await (await economieElevage(new NextRequest('http://localhost/api/elevage/analyse-couts?annee=2026'))).json()
      expect({ carte: (await f.lire()).parModule.elevage.revenus, economie: economie.stats.totalRevenus }).toEqual({ carte: 15, economie: 15 })
    })

    it('Économie de l’élevage compte aussi la boutique et le marché, et laisse à répartir ce que rien ne rattache', async () => {
      const f = await ferme()
      const poule = await prisma.especeAnimale.create({ data: { id: `poule-${f.userId}`, nom: 'Poule fictive', type: 'volaille', production: 'oeufs' } })
      const { id: lotId } = await prisma.lotAnimaux.create({ data: { userId: f.userId, especeAnimaleId: poule.id, quantiteInitiale: 10, quantiteActuelle: 10 } })
      // Donnée, une volaille ne rapporte rien, même si un prix est resté sur sa fiche.
      await prisma.abattage.create({ data: { userId: f.userId, lotId, date: new Date('2026-12-20'), quantite: 1, destination: 'don', prixVente: 12 } })
      await f.envoyer(creerVenteElevage, { date: '2026-12-20', type: 'autre', description: 'Fumier', quantite: 1, unite: 'unite', prixUnitaire: 25, paye: true })
      // Au marché : 8 € d'œufs et 5 € de pommes, puis 2 € d'œufs remboursés.
      await f.panier([['Œufs', 'elevage', 'oeufs', 8], ['Pommes', 'verger', 'fruits', 5]], { sourceType: 'caisse', sourceRef: 'ticket-1' })
      await f.panier([['Œufs', 'elevage', 'oeufs', -2]], { sourceType: 'caisse_avoir', sourceRef: 'remboursement-1' })
      // En ligne : une commande annulée, puis une ancienne commande sans détail (6 € de miel, 4 € de radis).
      await f.panier([['Poulet', 'elevage', 'viande', 18]], { sourceType: 'commande_boutique', sourceId: 900_001 })
      await f.panier([['Poulet', 'elevage', 'viande', -18]], { sourceType: 'commande_boutique', sourceRef: '900001:annulation' })
      const miel = await f.produit('Miel', 'miel'), radis = await f.produit('Radis', 'legumes')
      const ligne = (p: { id: number; nom: string }, total: number) => ({ produitId: p.id, nom: p.nom, unite: 'kg', quantite: 1, prixUnitaire: total, total })
      const commande = await prisma.commandeBoutique.create({ data: { userId: f.userId, boutiqueId: miel.boutiqueId, numero: 'CMD-1', clientNom: 'Client fictif', clientEmail: 'client@example.invalid', statut: 'livree', total: 10, lignes: { create: [ligne(miel, 6), ligne(radis, 4)] } } })
      await f.panier([], { montant: 10, montantHT: 10, sourceType: 'commande_boutique', sourceId: commande.id })

      const reponse = await economieElevage(new NextRequest('http://localhost/api/elevage/analyse-couts?annee=2026'))
      const economie = await reponse.json()
      expect(reponse.status, JSON.stringify(economie)).toBe(200)
      const revenus = economie.ateliers.flatMap((a: { libelle: string; revenus: { total: number } }) => (a.revenus.total ? [[a.libelle, a.revenus.total]] : []))
      expect(Object.fromEntries(revenus)).toEqual({ 'À répartir': 37 })
      expect(economie.aRattacher.map((g: { famille: string; montant: number }) => [g.famille, g.montant])).toEqual([['Autre', 25], ['Œufs', 6], ['Miel', 6]])
      expect(economie.data.map((lot: { revenus: { ventes: number } }) => lot.revenus.ventes)).toEqual([0])
      // Le même total que la carte Élevage de Coûts de production.
      expect({ economie: economie.stats.totalRevenus, couts: (await f.lire()).parModule.elevage.revenus }).toEqual({ economie: 37, couts: 37 })
    })
  })
})
