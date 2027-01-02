/**
 * Commandes des clients (#14) par leurs routes, sur PostgreSQL. Base jetable
 * uniquement : DATABASE_URL = TEST_DATABASE_URL (base `gleba_tests`).
 */
import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

const identite = vi.hoisted(() => ({ userId: '' }))
vi.mock('@/lib/auth-utils', () => ({
  requireAuthApi: async () => ({ error: null, session: { user: { id: identite.userId, acteurId: identite.userId, peutEcrireExploitation: true, estProprietaireExploitation: true } } }),
}))

import prisma from '@/lib/prisma'
import { exportAccount, importAccount } from '@/lib/account-transfer'
import { GET as lister, POST as creer } from '@/app/api/planification/commandes/route'
import { GET as lire, PATCH as changer, PUT as modifier } from '@/app/api/planification/commandes/[id]/route'
import { agirSurDocument, creerDocument, modifierDocument, supprimerBrouillon } from '@/lib/commercial/service'
import type { ContenuDocument } from '@/lib/commercial/regles'
import { aujourdhuiPiece } from '@/lib/facture-regles'
import { bloquerLot, leverBlocage } from '@/lib/blocage/blocage.server'
import { enregistrerSortieConsommation } from '@/lib/stocks/sortie-consommation'
import { lundiDe } from './couverture'
import { GET as feuille } from '@/app/api/planification/commandes/preparation/route'
import { PUT as preparer } from '@/app/api/planification/commandes/[id]/preparation/route'
import { POST as annulerRecolte } from '@/app/api/cultures/[id]/annuler-recolte/route'
import { supprimerCulture } from '@/lib/cultures/suppression'
import { DELETE as supprimerRecolte, PATCH as corrigerRecolte, PUT as rectifierRecolte } from '@/app/api/recoltes/[id]/route'
import { facturerDocuments } from '@/lib/commercial/service'
import { POST as actionFacture } from '@/app/api/comptabilite/factures/[id]/stock/route'
import { GET as stockAChoisir } from '@/app/api/comptabilite/documents/stock/route'
import { PATCH as agirRoute } from '@/app/api/comptabilite/documents/[id]/route'
import { chargerIdsRecoltesHorsStock } from '@/lib/stocks-helpers'
import type { FeuillePreparation } from './preparation'
import type { CommandeVue, TableauCommandes } from './service'

const url = process.env.DATABASE_URL
const active = !!url && url === process.env.TEST_DATABASE_URL && new URL(url).pathname === '/gleba_tests'
const API = 'http://localhost/api/planification/commandes'
const appel = (method: string, corps?: unknown, chemin = '') => new NextRequest(API + chemin, { method, ...(corps !== undefined && { body: JSON.stringify(corps) }) })
const de = (id: string) => ({ params: Promise.resolve({ id }) })
/** Jour de la ferme, comme l'application : en heure universelle, ces essais échouaient de minuit à une heure. */
const jourDans = (jours: number) => aujourdhuiPiece(new Date(Date.now() + jours * 86_400_000))

describe.skipIf(!active)('commandes des clients', () => {
  let userId: string, clientId: number, especeId: string
  beforeEach(async () => {
    userId = randomUUID(); identite.userId = userId; especeId = `Navet-${userId}`
    await prisma.user.create({ data: { id: userId, email: `${userId}@example.invalid` } })
    clientId = (await prisma.client.create({ data: { userId, nom: 'Restaurant fictif' } })).id
    await prisma.espece.create({ data: { id: especeId, nom: 'Navet', userId, type: 'legume', rendement: 2, uniteRendement: 'kg_m2' } })
  })
  afterAll(async () => { await prisma.$disconnect() })

  const contenu = (plus: object = {}) => ({ cle: randomUUID(), clientId, dateLivraison: jourDans(14), notes: '', lignes: [{ especeId, produit: '', quantite: 12, unite: 'kg' }], ...plus })
  const commander = async (plus: object = {}) => {
    const r = await creer(appel('POST', contenu(plus)))
    expect(r.status).toBe(201)
    return (await r.json()).data.id as string
  }
  const tableau = async (): Promise<TableauCommandes> => (await (await lister(appel('GET'))).json()).data
  const passees = async (): Promise<CommandeVue[]> => (await (await lister(appel('GET', undefined, '?historique=1'))).json()).data

  it('compte la récolte d’une culture créée et le stock vendable, pas le lot périmé', async () => {
    const planche = await prisma.planche.create({ data: { userId, nom: 'P1', largeur: 1, longueur: 4 } })
    const recolte = new Date(`${jourDans(14)}T12:00:00Z`)
    await prisma.culture.create({ data: { userId, especeId, plancheId: planche.id, longueur: 4, annee: recolte.getUTCFullYear(), datePlantation: new Date(`${jourDans(-30)}T12:00:00Z`), dateRecolte: recolte } })
    await commander()
    let t = await tableau()
    expect(t.semaines).toHaveLength(1)
    expect(t.semaines[0].lundi).toBe(lundiDe(jourDans(14)))
    // 4 m² à 2 kg/m² : 8 kg pour 12 commandés.
    expect(t.semaines[0].besoins[0]).toMatchObject({ nom: 'Navet', jour: jourDans(14), confirme: 0, aConfirmer: 12, recolte: 8, manque: 0, manqueSiConfirme: 4, verdict: 'hypothese' })
    expect(t.produits).toEqual([{ especeId, nom: 'Navet', unite: 'kg' }])

    const lot = { userId, especeId, date: new Date(`${jourDans(-1)}T12:00:00Z`), unite: 'kg', statut: 'en_stock' }
    await prisma.recolte.create({ data: { ...lot, quantite: 5 } })
    await prisma.recolte.create({ data: { ...lot, quantite: 50, datePeremption: new Date(`${jourDans(-2)}T12:00:00Z`) } })
    t = await tableau()
    expect(t.semaines[0].besoins[0]).toMatchObject({ recolte: 8, sansDate: 4, manqueSiConfirme: 0, physique: 5, verdict: 'verifier' })
  })

  it('confirme, livre et rouvre ; une commande close ne se modifie plus et ne pèse plus', async () => {
    const id = await commander()
    expect((await changer(appel('PATCH', { statut: 'confirmee', versionLue: 0 }), de(id))).status).toBe(200)
    expect((await tableau()).semaines[0].besoins[0]).toMatchObject({ confirme: 12, aConfirmer: 0, manque: 12 })
    // Écran resté ouvert ailleurs : refus, rien n'est écrasé.
    expect((await modifier(appel('PUT', { ...contenu(), versionLue: 0 }), de(id))).status).toBe(409)
    expect((await modifier(appel('PUT', { ...contenu({ lignes: [{ especeId: null, produit: 'Miel', quantite: 3, unite: 'piece' }] }), versionLue: 1 }), de(id))).status).toBe(200)
    expect((await tableau()).semaines[0]).toMatchObject({ besoins: [], commandes: [{ lignes: [{ produit: 'Miel', quantite: 3, unite: 'piece' }] }] })

    expect((await changer(appel('PATCH', { statut: 'livree', versionLue: 2 }), de(id))).status).toBe(200)
    expect((await tableau()).semaines).toEqual([])
    expect(await passees()).toMatchObject([{ id, statut: 'livree', clientNom: 'Restaurant fictif' }])
    expect((await modifier(appel('PUT', { ...contenu(), versionLue: 3 }), de(id))).status).toBe(409)
    expect((await changer(appel('PATCH', { statut: 'confirmee', versionLue: 3 }), de(id))).status).toBe(200)
    expect((await tableau()).semaines).toHaveLength(1)
  })

  it('étale une récolte longue et laisse à la boutique son stock', async () => {
    const planche = await prisma.planche.create({ data: { userId, nom: 'P1', largeur: 1, longueur: 4 } })
    const debut = new Date(`${lundiDe(jourDans(14))}T12:00:00Z`), fin = new Date(debut.getTime() + 27 * 86_400_000)
    await prisma.culture.create({ data: { userId, especeId, plancheId: planche.id, longueur: 4, annee: debut.getUTCFullYear(), datePlantation: new Date(`${jourDans(-30)}T12:00:00Z`), dateRecolte: debut, finRecolte: fin } })
    const lot = await prisma.recolte.create({ data: { userId, especeId, date: new Date(`${jourDans(-1)}T12:00:00Z`), unite: 'kg', statut: 'en_stock', quantite: 30 } })
    const boutique = await prisma.boutique.create({ data: { userId, slug: randomUUID(), nom: 'Boutique fictive' } })
    await prisma.produitBoutique.create({ data: { userId, boutiqueId: boutique.id, nom: 'Navet en ligne', prix: 3, unite: 'kg', recolteId: lot.id, stockDispo: 30 } })
    await commander()
    // 8 kg sur quatre semaines, et rien des 30 kg déjà proposés en ligne.
    expect((await tableau()).semaines[0].besoins[0]).toMatchObject({ recolte: 2, sansDate: 0, manqueSiConfirme: 10, ailleurs: [{ canal: 'boutique', quantite: 30 }] })
  })

  it('un envoi rejoué ne crée pas une seconde commande', async () => {
    const corps = contenu()
    const ids = await Promise.all([1, 2].map(async () => (await (await creer(appel('POST', corps))).json()).data.id))
    expect(ids[0]).toBe(ids[1])
    expect(await prisma.commandeClient.count({ where: { userId } })).toBe(1)
  })

  const exploitation = () => prisma.exploitation.create({ data: { userId, raisonSociale: 'Ferme fictive', formeJuridique: 'EI', regimeFiscal: 'micro-BA', regimeTva: 'reel-normal', territoire: 'METROPOLE', devise: 'EUR', adresseSiege: '1 rue fictive', codePostal: '64000', ville: 'Essai', emailContact: 'qa@example.invalid' } })
  const bonLibre = (quantite: number, client = clientId): ContenuDocument => ({
    type: 'livraison', clientId: client, date: jourDans(0), dateValidite: null, dateLivraison: jourDans(0), objet: 'Navets', notes: '', adresseLivraison: '', categorieOperation: 'biens',
    lignes: [{ description: 'Navet', quantite, unite: 'kg', articleStockType: null, articleStockId: null, prixUnitaire: 2, tauxTVA: 5.5 }],
  })

  // Fiche du 2026-12-27 : livrer le bon du client B soldait la commande du client A.
  it('un bon garde le client de sa commande, à la création, à la correction et à la livraison', async () => {
    await exploitation()
    const autre = (await prisma.client.create({ data: { userId, nom: 'Autre client' } })).id
    const id = await commander({ dateLivraison: jourDans(0) })
    await expect(creerDocument(userId, randomUUID(), bonLibre(12, autre), { id })).rejects.toThrow(/reste à son nom/)
    const bon = await creerDocument(userId, randomUUID(), bonLibre(12), { id })
    await expect(modifierDocument(userId, bon.id, bonLibre(12, autre))).rejects.toThrow(/reste à son nom/)
    await expect(modifierDocument(userId, bon.id, bonLibre(12))).resolves.toMatchObject({ clientId })
    // Bon établi avant ce refus : il se livre, mais ne solde pas la commande d'un autre.
    await prisma.documentCommercial.update({ where: { id: bon.id }, data: { clientId: autre, clientNom: 'Autre client' } })
    await agirSurDocument(userId, bon.id, 'emettre')
    await agirSurDocument(userId, bon.id, 'livrer', jourDans(0))
    expect((await tableau()).semaines[0].commandes).toMatchObject([{ id, statut: 'a_confirmer', bons: [] }])
  })

  // Fiche du 2026-12-27 : passée de 3 à 30 kg, la commande se fermait sur un bon de 3 kg.
  it('une commande relevée après un bon garde son reste, sans descendre sous ce qui est servi', async () => {
    await exploitation()
    const lignes = (quantite: number) => [{ especeId, produit: '', quantite, unite: 'kg' }]
    const id = await commander({ lignes: lignes(3) })
    const bon = await creerDocument(userId, randomUUID(), bonLibre(3), { id, version: 0 })
    const changee = async (plus: object) => { const r = await modifier(appel('PUT', { ...contenu(plus) }), de(id)); return { status: r.status, error: (await r.json()).error as string | undefined } }
    expect(await changee({ lignes: lignes(2) })).toMatchObject({ status: 409, error: expect.stringContaining('bon en brouillon') })
    expect(await changee({ lignes: [{ especeId: null, produit: 'Miel', quantite: 1, unite: 'piece' }] })).toMatchObject({ status: 409 })
    const autre = (await prisma.client.create({ data: { userId, nom: 'Autre client' } })).id
    expect(await changee({ clientId: autre, lignes: lignes(3) })).toMatchObject({ status: 409, error: expect.stringContaining('au nom de Restaurant fictif') })
    await agirSurDocument(userId, bon.id, 'emettre')
    expect(await changee({ lignes: lignes(2) })).toMatchObject({ status: 409, error: expect.stringMatching(/Annulez d’abord le bon BL-\d{4}-\d+/) })
    expect(await changee({ lignes: lignes(30), dateLivraison: jourDans(21), notes: 'Sonner deux fois' })).toMatchObject({ status: 200 })
    await agirSurDocument(userId, bon.id, 'livrer', jourDans(0))
    expect((await tableau()).semaines[0]).toMatchObject({ besoins: [{ aConfirmer: 27 }], commandes: [{ id, suivi: [{ commande: 30, livre: 3, reste: 27 }] }] })
    // Ramenée à ce qui est parti, elle est livrée.
    expect(await changee({ lignes: lignes(3) })).toMatchObject({ status: 200 })
    expect(await passees()).toMatchObject([{ id, statut: 'livree' }])
    // Bon préparé sur l'écran d'avant la correction : refusé.
    const autreId = await commander({ lignes: lignes(3) })
    await modifier(appel('PUT', contenu({ lignes: lignes(4) })), de(autreId))
    await expect(creerDocument(userId, randomUUID(), bonLibre(3), { id: autreId, version: 0 })).rejects.toThrow(/a changé/)
  })

  const lotDe = (quantite: number, plus: object = {}) => prisma.recolte.create({ data: { userId, especeId, date: new Date(`${jourDans(-1)}T12:00:00Z`), unite: 'kg', statut: 'en_stock', quantite, ...plus } })
  const bonDuLot = (quantite: number, lot: number): ContenuDocument => ({ ...bonLibre(quantite), lignes: [{ ...bonLibre(quantite).lignes[0], articleStockType: 'recolte', articleStockId: String(lot) }] })
  const livrer = async (contenuDuBon: ContenuDocument, commande: string) => {
    const bon = await creerDocument(userId, randomUUID(), contenuDuBon, { id: commande })
    await agirSurDocument(userId, bon.id, 'emettre')
    await agirSurDocument(userId, bon.id, 'livrer', jourDans(0))
    return bon.id
  }
  const reste = async (lot: number) => { const r = await prisma.recolte.findUniqueOrThrow({ where: { id: lot } }); return r.stockDisponibleCommercial ?? r.quantite }
  const confirmee = async (plus: object = {}) => commander({ confirmee: true, dateLivraison: jourDans(0), ...plus })
  const patch = async (id: string, corps: object) => { const r = await changer(appel('PATCH', corps), de(id)); return { status: r.status, ...(await r.json()) as { error?: string } } }

  // Recette du 2026-12-27 : 30 kg commandés, 3 kg puis 27 kg.
  it('se livre en deux bons : le reste compte dans les besoins, le second clôt, un retour rouvre', async () => {
    await exploitation()
    const lot = await lotDe(40)
    const id = await confirmee({ lignes: [{ especeId, produit: '', quantite: 30, unite: 'kg' }] })
    const premier = await livrer(bonDuLot(3, lot.id), id)
    let t = await tableau()
    expect(t.semaines[0].besoins).toMatchObject([{ confirme: 27, stock: 27, manque: 0 }])
    expect(t.semaines[0].commandes).toMatchObject([{ statut: 'confirmee', suivi: [{ commande: 30, livre: 3, enBon: 0, reste: 27, aPreparer: 27 }], bons: [{ id: premier, statut: 'livre' }] }])
    expect(await reste(lot.id)).toBe(37)

    const second = await livrer(bonDuLot(27, lot.id), id)
    expect((await tableau()).semaines).toEqual([])
    expect(await passees()).toMatchObject([{ id, statut: 'livree', soldeMotif: null, bons: [{ id: premier }, { id: second }] }])
    expect(await reste(lot.id)).toBe(10)
    // Chaque bon se facture une fois.
    const facture = await facturerDocuments(userId, [premier, second], jourDans(30))
    expect(facture.totalHT).toBe(60)
    expect((await facturerDocuments(userId, [premier, second], jourDans(30))).id).toBe(facture.id)

    await agirSurDocument(userId, second, 'retourner')
    t = await tableau()
    expect(t.semaines[0].commandes).toMatchObject([{ id, statut: 'confirmee', suivi: [{ livre: 3, reste: 27 }] }])
    expect(await reste(lot.id)).toBe(37)
  })

  it('le reste se reporte, ou se solde avec un motif ; un retour ne rouvre pas ce qui a été soldé', async () => {
    await exploitation()
    const id = await confirmee()
    const bon = await livrer(bonLibre(5), id)
    expect(await patch(id, { dateLivraison: jourDans(21) })).toMatchObject({ status: 200 })
    expect((await tableau()).semaines).toMatchObject([{ lundi: lundiDe(jourDans(21)), commandes: [{ dateLivraison: jourDans(21), suivi: [{ reste: 7 }] }] }])
    expect(await patch(id, { statut: 'annulee' })).toMatchObject({ status: 409, error: expect.stringContaining('Soldez son reste') })
    expect(await patch(id, { statut: 'livree' })).toMatchObject({ status: 400, error: expect.stringContaining('pourquoi') })
    expect(await patch(id, { statut: 'livree', motif: 'Le client n’en veut plus' })).toMatchObject({ status: 200 })
    expect(await passees()).toMatchObject([{ id, statut: 'livree', soldeMotif: 'Le client n’en veut plus', suivi: [{ reste: 7 }] }])
    await agirSurDocument(userId, bon, 'retourner')
    expect(await passees()).toMatchObject([{ id, statut: 'livree' }])
    // Rouverte, elle oublie son motif.
    expect(await patch(id, { statut: 'confirmee' })).toMatchObject({ status: 200 })
    expect((await tableau()).semaines[0].commandes).toMatchObject([{ id, soldeMotif: null }])
  })

  it('un bon qui attend interdit de clore, et deux écrans ne préparent pas deux fois la même marchandise', async () => {
    await exploitation()
    const id = await confirmee()
    const bon = await creerDocument(userId, randomUUID(), bonLibre(12), { id })
    await expect(creerDocument(userId, randomUUID(), bonLibre(12), { id })).rejects.toThrow(/déjà livré ou sur un bon/)
    for (const statut of ['livree', 'annulee']) expect(await patch(id, { statut })).toMatchObject({ status: 409, error: expect.stringContaining('bon de livraison en brouillon') })
    await supprimerBrouillon(userId, bon.id)
    expect(await patch(id, { statut: 'livree' })).toMatchObject({ status: 200 })
  })

  // Recette du 2026-12-27 : 2 kg le surlendemain, deux lots de 0,64 kg périmés avant, 1,15 kg sans date.
  it('dit ce qui manque au jour promis et pourquoi, sans compter deux fois ce qui est promis ailleurs', async () => {
    await exploitation()
    const demain = new Date(`${jourDans(1)}T12:00:00Z`)
    await lotDe(0.64, { datePeremption: demain }); await lotDe(0.64, { datePeremption: demain })
    const sansDate = await lotDe(1.15)
    const id = await confirmee({ dateLivraison: jourDans(2), lignes: [{ especeId, produit: '', quantite: 2, unite: 'kg' }] })
    expect((await tableau()).semaines[0].besoins).toMatchObject([{ jour: jourDans(2), confirme: 2, sansDate: 1.15, manque: 0.85, perime: { quantite: 1.28, jusquAu: jourDans(1) }, physique: 2.43, ailleurs: [], verdict: 'manque' }])
    // Un bon sans commande a promis 1 kg du même lot.
    const libre = await creerDocument(userId, randomUUID(), bonDuLot(1, sansDate.id))
    await agirSurDocument(userId, libre.id, 'emettre')
    expect((await tableau()).semaines[0].besoins).toMatchObject([{ sansDate: 0.15, manque: 1.85, ailleurs: [{ canal: 'bon', reference: expect.stringMatching(/^BL-/), quantite: 1 }] }])
    await patch(id, { statut: 'annulee' })
    expect((await tableau()).semaines).toEqual([])
    expect(await reste(sansDate.id)).toBe(1.15)
  })

  const preparation = async (q = ''): Promise<FeuillePreparation> => (await (await feuille(new NextRequest(`${API}/preparation${q}`))).json()).data
  const mettreDeCote = async (id: string, lots: object[], plus: object = {}) => {
    const r = await preparer(appel('PUT', { preparation: 'en_cours', responsable: 'Équipe du matin', lots, ...plus }), de(id))
    return { status: r.status, error: (await r.json()).error as string | undefined }
  }

  // Fiche du 2027-01-01 : deux caisses d'un même lot, la seconde part en premier. Le bon ne retenait que le lot :
  // la feuille demandait de livrer à nouveau la caisse partie, et celle qui restait avait disparu.
  describe('deux caisses du même lot', () => {
    const caissesDe = async (id: string) => (await preparation()).commandes.find((c) => c.id === id)!.lots.map(({ caisse, quantite, aPorter }) => ({ caisse, quantite, aPorter }))
    const deuxCaisses = async (poids: [number, number] = [1.375, 4.625]) => {
      await exploitation()
      const lot = await lotDe(8)
      const id = await confirmee({ lignes: [{ especeId, produit: '', quantite: poids[0] + poids[1], unite: 'kg' }] })
      const caisses = [{ recolteId: lot.id, quantite: poids[0], caisse: 'QA 1' }, { recolteId: lot.id, quantite: poids[1], caisse: 'QA 2' }]
      expect((await mettreDeCote(id, caisses, { preparation: 'prete' })).status).toBe(200)
      return { lot, id }
    }
    const bonDe = (lot: number, quantite: number, caisse: string | null): ContenuDocument => ({ ...bonLibre(quantite), lignes: [{ ...bonLibre(quantite).lignes[0], articleStockType: 'recolte', articleStockId: String(lot), caisse }] })

    it('la seconde livrée, la première reste seule à livrer, sous son nom et avec son poids', async () => {
      const { lot, id } = await deuxCaisses()
      const bon = await creerDocument(userId, randomUUID(), bonDe(lot.id, 4.625, 'QA 2'), { id })
      // Dès le brouillon, c'est la caisse QA 2 qui est portée.
      expect(await caissesDe(id)).toEqual([{ caisse: 'QA 1', quantite: 1.375, aPorter: 1.375 }, { caisse: 'QA 2', quantite: 4.625, aPorter: 0 }])
      // Rouvert puis enregistré, le brouillon garde sa caisse.
      expect((await modifierDocument(userId, bon.id, bonDe(lot.id, 4.625, 'QA 2'), bon.version)).lignes).toMatchObject([{ caisse: 'QA 2' }])
      await agirSurDocument(userId, bon.id, 'emettre')
      await agirSurDocument(userId, bon.id, 'livrer', jourDans(0))
      expect(await caissesDe(id)).toEqual([{ caisse: 'QA 1', quantite: 1.375, aPorter: 1.375 }])
      expect(await reste(lot.id)).toBe(3.375)

      // Feuille enregistrée à nouveau, puis bon retourné : les deux caisses reviennent, chacune la sienne.
      expect((await mettreDeCote(id, [{ recolteId: lot.id, quantite: 1.375, caisse: 'QA 1' }], { preparation: 'prete' })).status).toBe(200)
      expect(await caissesDe(id)).toEqual([{ caisse: 'QA 1', quantite: 1.375, aPorter: 1.375 }])
      await agirSurDocument(userId, bon.id, 'retourner', undefined, { dateRetour: jourDans(0) })
      expect(await caissesDe(id)).toEqual(expect.arrayContaining([{ caisse: 'QA 1', quantite: 1.375, aPorter: 1.375 }, { caisse: 'QA 2', quantite: 4.625, aPorter: 4.625 }]))
    })

    it('de même poids, seul leur nom les distingue ; sans lui, la caisse de ce poids est servie', async () => {
      const { lot, id } = await deuxCaisses([3, 3])
      const bon = await creerDocument(userId, randomUUID(), bonDe(lot.id, 3, 'QA 2'), { id })
      await agirSurDocument(userId, bon.id, 'emettre')
      await agirSurDocument(userId, bon.id, 'livrer', jourDans(0))
      expect(await caissesDe(id)).toEqual([{ caisse: 'QA 1', quantite: 3, aPorter: 3 }])
      // Bon d'avant ce lien : la quantité le rapproche de sa caisse.
      await prisma.ligneDocumentCommercial.updateMany({ where: { documentId: bon.id }, data: { caisse: null } })
      await prisma.affectationCommande.updateMany({ where: { commandeId: id, caisse: 'QA 1' }, data: { quantite: 2 } })
      expect(await caissesDe(id)).toEqual([{ caisse: 'QA 1', quantite: 2, aPorter: 2 }])
    })

    it('commande réduite à ce que porte son bon : la caisse du bon est gardée, l’autre est rendue', async () => {
      const { lot, id } = await deuxCaisses()
      await creerDocument(userId, randomUUID(), bonDe(lot.id, 4.625, 'QA 2'), { id })
      const { version } = await prisma.commandeClient.findUniqueOrThrow({ where: { id } })
      const r = await modifier(appel('PUT', { ...contenu({ dateLivraison: jourDans(0), lignes: [{ especeId, produit: '', quantite: 4.625, unite: 'kg' }] }), versionLue: version }), de(id))
      expect(r.status).toBe(200)
      expect((await r.json()).data.liberes).toMatchObject([{ quantite: 1.375, unite: 'kg' }])
      expect(await prisma.affectationCommande.findMany({ where: { commandeId: id }, select: { caisse: true, quantite: true } })).toEqual([{ caisse: 'QA 2', quantite: 4.625 }])
    })
  })

  // Voisine de la fiche du 2027-01-01 : choisi sous « Navet », le lot rangé ailleurs en poireaux partait dans la caisse
  // de poireaux de la même commande, sans un mot.
  it('un lot rangé sous une autre espèce pendant la préparation n’est pas mis de côté pour un autre produit', async () => {
    await exploitation()
    const poireau = `Poireau-${userId}`
    await prisma.espece.create({ data: { id: poireau, nom: 'Poireau', userId, type: 'legume' } })
    const lot = await lotDe(2)
    const id = await confirmee({ lignes: [{ especeId, produit: '', quantite: 2, unite: 'kg' }, { especeId: poireau, produit: '', quantite: 2, unite: 'kg' }] })
    await prisma.recolte.update({ where: { id: lot.id }, data: { especeId: poireau, version: { increment: 1 } } })
    const refus = await mettreDeCote(id, [{ recolteId: lot.id, quantite: 2, caisse: '', especeLue: especeId }], { preparation: 'prete' })
    expect(refus).toMatchObject({ status: 409, error: expect.stringContaining('rangé sous une autre espèce') })
    expect(await prisma.affectationCommande.count({ where: { commandeId: id } })).toBe(0)
    expect(await prisma.commandeClient.findUniqueOrThrow({ where: { id } })).toMatchObject({ preparation: 'a_preparer' })
    // Relu à sa place, il sert le produit qu'il est devenu.
    expect((await mettreDeCote(id, [{ recolteId: lot.id, quantite: 2, caisse: '', especeLue: poireau }])).status).toBe(200)
  })

  // Recette du 2026-12-27 : 3 et 5 kg le même jour, un troisième client le lendemain.
  it('prépare un jour : 8 kg dont 2 mis de côté, 6 à cueillir, sans vente ni double sortie', async () => {
    await exploitation()
    const lot = await lotDe(2)
    const autre = (await prisma.client.create({ data: { userId, nom: 'Épicerie fictive' } })).id
    const de3 = await confirmee({ lignes: [{ especeId, produit: '', quantite: 3, unite: 'kg' }], tournee: 'Bourg' })
    const de5 = await confirmee({ clientId: autre, lignes: [{ especeId, produit: '', quantite: 5, unite: 'kg' }] })
    await confirmee({ dateLivraison: jourDans(1), lignes: [{ especeId, produit: '', quantite: 9, unite: 'kg' }] })
    await commander({ dateLivraison: jourDans(0), lignes: [{ especeId, produit: '', quantite: 50, unite: 'kg' }] })
    let f = await preparation()
    expect(f).toMatchObject({ jour: jourDans(0), jours: [{ commandes: 2 }, { commandes: 1 }], tournees: ['Bourg'], produits: [{ nom: 'Navet', total: 8, enStock: 0, aChoisir: 2, aCueillir: 6, introuvable: 6 }] })
    expect(f.commandes.map((c) => c.id)).toEqual([de3, de5])
    expect((await preparation('?tournee=Bourg')).produits).toMatchObject([{ total: 3, manqueJour: 6 }])

    expect(await mettreDeCote(de3, [{ recolteId: lot.id, quantite: 2, caisse: 'C1' }])).toEqual({ status: 200, error: undefined })
    f = await preparation()
    expect(f.produits).toMatchObject([{ total: 8, enStock: 2, aCueillir: 6, introuvable: 6 }])
    expect(f.commandes[0]).toMatchObject({ preparation: 'en_cours', responsable: 'Équipe du matin', lots: [{ recolteId: lot.id, quantite: 2, caisse: 'C1' }] })
    expect(await reste(lot.id)).toBe(2)
    // Le même lot ne se promet pas deux fois ; ni trop, ni ailleurs, ni périmé.
    expect(await mettreDeCote(de5, [{ recolteId: lot.id, quantite: 1 }])).toMatchObject({ status: 409, error: expect.stringContaining('2 kg pour Restaurant fictif') })
    const [gros, perime] = [await lotDe(20), await lotDe(9, { datePeremption: new Date(`${jourDans(0)}T12:00:00Z`) })]
    expect(await mettreDeCote(de5, [{ recolteId: gros.id, quantite: 6 }])).toMatchObject({ status: 400, error: expect.stringContaining('6 kg') })
    expect(await mettreDeCote(de5, [{ recolteId: 999_999_999, quantite: 1 }])).toMatchObject({ status: 409 })
    const [demain] = (await tableau()).semaines.flatMap((s) => s.commandes).filter((c) => c.dateLivraison === jourDans(1))
    expect(await mettreDeCote(demain.id, [{ recolteId: perime.id, quantite: 1 }])).toMatchObject({ status: 409, error: expect.stringContaining('avant cette livraison') })

    // Le bon sort le lot une fois ; ce qui était de côté est parti.
    await livrer(bonDuLot(2, lot.id), de3)
    expect(await reste(lot.id)).toBe(0)
    f = await preparation()
    expect(f.commandes[0]).toMatchObject({ id: de3, lots: [], suivi: [{ livre: 2, reste: 1 }] })
    expect(f.produits).toMatchObject([{ total: 6, enStock: 0, aChoisir: 6, aCueillir: 0 }])
    // Enregistrer de nouveau la feuille ne recrée ni ne perd rien.
    expect(await mettreDeCote(de3, [{ recolteId: gros.id, quantite: 1 }], { preparation: 'prete' })).toMatchObject({ status: 200 })
    expect((await preparation()).commandes[0]).toMatchObject({ preparation: 'prete', lots: [{ recolteId: gros.id, quantite: 1 }] })
  })

  // Fiches du 2026-12-31 (préparation des livraisons).
  describe('réservations qui dépassaient le besoin ou le stock libre', () => {
    const kg = (quantite: number) => [{ especeId, produit: '', quantite, unite: 'kg' }]
    const caisses = async (id: string) => (await prisma.affectationCommande.findMany({ where: { commandeId: id }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] })).map((a) => [a.quantite, a.caisse])
    const vue = async (id: string): Promise<CommandeVue> => (await (await lire(appel('GET'), de(id))).json()).data

    it('réduite de 8 à 2 kg, la commande libère le surplus de ses caisses et le dit ; la suivante se prépare', async () => {
      await exploitation()
      const lot = await lotDe(10)
      const premiere = await confirmee({ lignes: kg(8) })
      expect((await mettreDeCote(premiere, [{ recolteId: lot.id, quantite: 5, caisse: 'C1' }, { recolteId: lot.id, quantite: 3, caisse: 'C2' }], { preparation: 'prete' })).status).toBe(200)
      const avant = await vue(premiere)
      const reponse = await modifier(appel('PUT', { ...contenu({ dateLivraison: jourDans(0), lignes: kg(2) }), versionLue: avant.version }), de(premiere))
      expect(reponse.status).toBe(200)
      expect((await reponse.json()).data.liberes).toEqual([{ produit: 'Navet', unite: 'kg', quantite: 6 }])
      // La première caisse est gardée à hauteur du besoin, la seconde est rendue ; la commande se prépare de nouveau.
      expect(await caisses(premiere)).toEqual([[2, 'C1']])
      expect(await vue(premiere)).toMatchObject({ preparation: 'a_preparer', lots: [{ recolteId: lot.id, quantite: 2 }], retenus: [{ id: lot.id, quantite: 2 }] })
      // L'autre départ du même jour n'est plus bloqué par 8 kg fantômes.
      const autre = (await prisma.client.create({ data: { userId, nom: 'Épicerie fictive' } })).id
      const seconde = await confirmee({ clientId: autre, lignes: kg(6) })
      expect(await mettreDeCote(seconde, [{ recolteId: lot.id, quantite: 6, caisse: 'C3' }])).toEqual({ status: 200, error: undefined })
      // Relevée, elle ne reprend rien toute seule ; une modification sans effet sur les lignes ne libère rien.
      const stable = await modifier(appel('PUT', { ...contenu({ dateLivraison: jourDans(0), lignes: kg(2), notes: 'Sonner au portail fictif' }), versionLue: (await vue(premiere)).version }), de(premiere))
      expect((await stable.json()).data.liberes).toEqual([])
      expect(await caisses(premiere)).toEqual([[2, 'C1']])
    })

    it('une quantité de caisse plus fine que le gramme est refusée, et la préparation enregistrée reste', async () => {
      await exploitation()
      const lot = await lotDe(10)
      const id = await confirmee({ lignes: kg(2) })
      expect((await mettreDeCote(id, [{ recolteId: lot.id, quantite: 2, caisse: 'Caisse bleue' }], { preparation: 'prete' })).status).toBe(200)
      const avant = await vue(id)
      for (const quantite of [0.0004, 1.2345]) {
        const refus = await mettreDeCote(id, [{ recolteId: lot.id, quantite, caisse: 'Caisse bleue' }], { preparation: 'prete' })
        expect(refus).toEqual({ status: 400, error: '« Navet » : un poids se note au gramme près, soit trois chiffres après la virgule. Corrigez la quantité de la caisse.' })
      }
      expect(await vue(id)).toMatchObject({ version: avant.version, preparation: 'prete', lots: [{ recolteId: lot.id, quantite: 2, caisse: 'Caisse bleue' }] })
      expect((await mettreDeCote(id, [{ recolteId: lot.id, quantite: 1.25, caisse: 'Caisse bleue' }])).status).toBe(200)
    })

    it('rouverte, une commande ne reprend de ses anciennes caisses que ce que le lot a encore de libre', async () => {
      await exploitation()
      const lot = await lotDe(10)
      const autre = (await prisma.client.create({ data: { userId, nom: 'Épicerie fictive' } })).id
      const b = await confirmee({ clientId: autre, lignes: kg(6) })
      expect((await mettreDeCote(b, [{ recolteId: lot.id, quantite: 6, caisse: 'B1' }])).status).toBe(200)
      expect((await patch(b, { statut: 'annulee' })).status).toBe(200)
      const a = await confirmee({ lignes: kg(8) })
      expect((await mettreDeCote(a, [{ recolteId: lot.id, quantite: 8, caisse: 'A1' }])).status).toBe(200)

      const rouverte = await changer(appel('PATCH', { statut: 'a_confirmer' }), de(b))
      expect(rouverte.status).toBe(200)
      expect((await rouverte.json()).data.aReaffecter).toEqual([{ produit: 'Navet', unite: 'kg', quantite: 4 }])
      expect((await patch(b, { statut: 'confirmee' })).status).toBe(200)
      // A garde ses 8 kg, B les 2 kg restés libres : jamais 14 kg sur un lot de 10.
      expect([await caisses(a), await caisses(b)]).toEqual([[[8, 'A1']], [[2, 'B1']]])
      const f = await preparation()
      expect(f.commandes.flatMap((c) => c.retenus.map((r) => r.quantite)).reduce((x, y) => x + y, 0)).toBe(10)
      expect(await vue(b)).toMatchObject({ preparation: 'a_preparer', suivi: [{ reste: 6 }] })
    })

    // Contre-relecture du 2027-01-01 : trois chemins rendaient actives d'anciennes caisses sans recalage.
    it('rouverte par le retour de son bon, une commande ne reprend que ce que le lot a encore de libre', async () => {
      await exploitation()
      const [lot, autreLot] = [await lotDe(10), await lotDe(6)]
      const autre = (await prisma.client.create({ data: { userId, nom: 'Épicerie fictive' } })).id
      const a = await confirmee({ lignes: kg(6) })
      expect((await mettreDeCote(a, [{ recolteId: lot.id, quantite: 6, caisse: 'A1' }])).status).toBe(200)
      // Livrée avec un autre lot : la commande est close, ses 6 kg mis de côté restent en base, inactifs.
      const bon = await livrer(bonDuLot(6, autreLot.id), a)
      expect((await prisma.commandeClient.findUniqueOrThrow({ where: { id: a } })).statut).toBe('livree')
      const b = await confirmee({ clientId: autre, lignes: kg(10) })
      expect((await mettreDeCote(b, [{ recolteId: lot.id, quantite: 10, caisse: 'B1' }])).status).toBe(200)

      await agirSurDocument(userId, bon, 'retourner')
      expect(await prisma.commandeClient.findUniqueOrThrow({ where: { id: a } })).toMatchObject({ statut: 'confirmee', preparation: 'a_preparer' })
      // B garde ses 10 kg ; A, rouverte, n'en reprend aucun : jamais 16 kg sur un lot de 10.
      expect([await caisses(a), await caisses(b)]).toEqual([[], [[10, 'B1']]])
      const f = await preparation()
      expect(f.commandes.flatMap((c) => c.retenus.filter((r) => r.id === lot.id).map((r) => r.quantite)).reduce((x, y) => x + y, 0)).toBe(10)
    })

    // Contre-relecture du 2027-01-01 : la commande n'avait jamais été close, un autre produit restait dû.
    it('restée ouverte, une commande dont le bon revient ne reprend pas non plus un lot réservé depuis', async () => {
      await exploitation()
      const carotte = `Carotte-${userId}`
      await prisma.espece.create({ data: { id: carotte, nom: 'Carotte', userId, type: 'legume', rendement: 2, uniteRendement: 'kg_m2' } })
      const [lot, autreLot] = [await lotDe(10), await lotDe(6)]
      const autre = (await prisma.client.create({ data: { userId, nom: 'Épicerie fictive' } })).id
      const a = await confirmee({ lignes: [...kg(6), { especeId: carotte, produit: '', quantite: 5, unite: 'kg' }] })
      expect((await mettreDeCote(a, [{ recolteId: lot.id, quantite: 6, caisse: 'A1' }])).status).toBe(200)
      // Les navets partent avec un autre lot : la commande reste ouverte (carottes dues), sa caisse de navets ne compte plus.
      const bon = await livrer(bonDuLot(6, autreLot.id), a)
      expect((await prisma.commandeClient.findUniqueOrThrow({ where: { id: a } })).statut).toBe('confirmee')
      const b = await confirmee({ clientId: autre, lignes: kg(10) })
      expect((await mettreDeCote(b, [{ recolteId: lot.id, quantite: 10, caisse: 'B1' }])).status).toBe(200)

      await agirSurDocument(userId, bon, 'retourner')
      expect(await prisma.commandeClient.findUniqueOrThrow({ where: { id: a } })).toMatchObject({ statut: 'confirmee', preparation: 'a_preparer' })
      // Les navets sont de nouveau dus, mais le lot est à B : jamais 16 kg sur un lot de 10.
      expect([await caisses(a), await caisses(b)]).toEqual([[], [[10, 'B1']]])
      const f = await preparation()
      expect(f.commandes.flatMap((c) => c.retenus.filter((r) => r.id === lot.id).map((r) => r.quantite)).reduce((x, y) => x + y, 0)).toBe(10)
    })

    it('reportée au-delà de la garde de son lot : elle rend ses caisses, le dit, et ne les reprend pas une fois ramenée', async () => {
      await exploitation()
      const lot = await lotDe(10, { datePeremption: new Date(`${jourDans(3)}T00:00:00Z`) })
      const autre = (await prisma.client.create({ data: { userId, nom: 'Épicerie fictive' } })).id
      const a = await confirmee({ dateLivraison: jourDans(2), lignes: kg(6) })
      expect((await mettreDeCote(a, [{ recolteId: lot.id, quantite: 6, caisse: 'A1' }], { preparation: 'prete' })).status).toBe(200)
      // Encore dans la garde du lot, rien ne change.
      expect(((await patch(a, { dateLivraison: jourDans(3) })) as { data?: { aReaffecter?: unknown[] } }).data?.aReaffecter ?? []).toEqual([])
      expect((await prisma.commandeClient.findUniqueOrThrow({ where: { id: a } })).preparation).toBe('prete')
      // Reportée après la date limite du lot : elle restait « Prête » avec un lot invendable ce jour-là (fiche
      // du 2027-01-01). Elle le rend, l'écran le dit, et une autre commande le prend en entier.
      expect(await patch(a, { dateLivraison: jourDans(8) })).toMatchObject({ status: 200, data: { aReaffecter: [{ produit: 'Navet', unite: 'kg', quantite: 6 }] } })
      expect((await prisma.commandeClient.findUniqueOrThrow({ where: { id: a } })).preparation).toBe('a_preparer')
      const b = await confirmee({ clientId: autre, dateLivraison: jourDans(1), lignes: kg(10) })
      expect((await mettreDeCote(b, [{ recolteId: lot.id, quantite: 10, caisse: 'B1' }])).status).toBe(200)

      expect((await patch(a, { dateLivraison: jourDans(2) })).status).toBe(200)
      expect([await caisses(a), await caisses(b)]).toEqual([[], [[10, 'B1']]])
      expect((await prisma.commandeClient.findUniqueOrThrow({ where: { id: a } })).preparation).toBe('a_preparer')
    })

    it('réduite alors qu’un bon attend sur un de ses lots : c’est ce lot qu’elle garde', async () => {
      await exploitation()
      const [lotA, lotB] = [await lotDe(10), await lotDe(10)]
      const id = await confirmee({ lignes: kg(8) })
      expect((await mettreDeCote(id, [{ recolteId: lotA.id, quantite: 5, caisse: 'A1' }, { recolteId: lotB.id, quantite: 3, caisse: 'B1' }])).status).toBe(200)
      await creerDocument(userId, randomUUID(), bonDuLot(3, lotB.id), { id })
      const avant = await vue(id)
      const reponse = await modifier(appel('PUT', { ...contenu({ dateLivraison: jourDans(0), lignes: kg(3) }), versionLue: avant.version }), de(id))
      expect(reponse.status).toBe(200)
      expect((await reponse.json()).data.liberes).toEqual([{ produit: 'Navet', unite: 'kg', quantite: 5 }])
      // Le lot du bon en attente reste, l'autre caisse est rendue : 3 kg retenus pour 3 kg demandés.
      expect(await caisses(id)).toEqual([[3, 'B1']])
      expect((await vue(id)).retenus.map((r) => [r.id, r.quantite])).toEqual([[lotB.id, 3]])
    })

    it('une pesée mise de côté ne s’annule ni depuis Tâches ni avec sa culture ; libérée, elle s’annule', async () => {
      await exploitation()
      const cultureId = await culturePassee()
      await prisma.culture.update({ where: { id: cultureId }, data: { recolteFaite: true } })
      const lot = await lotDe(10, { cultureId })
      const id = await confirmee({ lignes: kg(6) })
      expect((await mettreDeCote(id, [{ recolteId: lot.id, quantite: 6, caisse: 'C1' }], { preparation: 'prete' })).status).toBe(200)
      const annuler = () => annulerRecolte(new NextRequest(`http://localhost/api/cultures/${cultureId}/annuler-recolte`, { method: 'POST' }), { params: Promise.resolve({ id: String(cultureId) }) })
      const refus = await annuler()
      expect([refus.status, (await refus.json()).error]).toEqual([409, 'Une pesée de cette récolte est mise de côté pour la commande de Restaurant fictif. Retirez-la d’abord de la feuille « Préparer les livraisons ».'])
      expect(await supprimerCulture(userId, cultureId)).toMatchObject({ ok: false, status: 409, error: expect.stringContaining('mise de côté pour la commande de Restaurant fictif') })
      // Rien n'a bougé : le lot, sa réservation et la commande prête.
      expect([await reste(lot.id), await caisses(id)]).toEqual([10, [[6, 'C1']]])
      expect((await vue(id)).preparation).toBe('prete')
      // La réservation retirée dans la feuille, l'annulation passe.
      expect((await mettreDeCote(id, [])).status).toBe(200)
      expect((await annuler()).status).toBe(200)
      expect(await prisma.recolte.count({ where: { id: lot.id } })).toBe(0)
    })
  })

  it('un lot livré en partie garde ce qui reste de côté, quand la feuille est enregistrée de nouveau', async () => {
    await exploitation()
    const lot = await lotDe(10)
    const id = await confirmee()
    await mettreDeCote(id, [{ recolteId: lot.id, quantite: 8 }])
    await livrer(bonDuLot(3, lot.id), id)
    for (let i = 0; i < 2; i++) {
      expect((await preparation()).commandes[0].lots).toMatchObject([{ recolteId: lot.id, quantite: 5 }])
      expect(await mettreDeCote(id, [{ recolteId: lot.id, quantite: 5 }])).toMatchObject({ status: 200 })
    }
    identite.userId = randomUUID()
    expect(await mettreDeCote(id, [])).toMatchObject({ status: 404 })
  })

  // Contre-revue du 2026-12-28.
  /** Culture finie depuis un mois : elle ne promet plus rien. */
  const culturePassee = async () => {
    const planche = await prisma.planche.create({ data: { userId, nom: 'P9', largeur: 1, longueur: 4 } })
    const recolte = new Date(`${jourDans(-40)}T12:00:00Z`)
    return (await prisma.culture.create({ data: { userId, especeId, plancheId: planche.id, longueur: 4, annee: recolte.getUTCFullYear(), datePlantation: new Date(`${jourDans(-90)}T12:00:00Z`), dateRecolte: recolte } })).id
  }
  it('le reste d’un lot publié en partie dans la boutique sert encore les commandes', async () => {
    const lot = await lotDe(30)
    const boutique = await prisma.boutique.create({ data: { userId, slug: randomUUID(), nom: 'Boutique fictive' } })
    await prisma.produitBoutique.create({ data: { userId, boutiqueId: boutique.id, nom: 'Navet en ligne', prix: 3, unite: 'kg', recolteId: lot.id, stockDispo: 10 } })
    await confirmee({ lignes: [{ especeId, produit: '', quantite: 15, unite: 'kg' }] })
    const [besoin] = (await tableau()).semaines[0].besoins
    // La version publique garde l'ancien lien exclusif : tout le lot y vit en boutique.
    const suivie = (await chargerIdsRecoltesHorsStock(userId)).length === 0
    expect(besoin).toMatchObject({ ailleurs: [{ canal: 'boutique', quantite: 10 }], ...(suivie ? { stock: 15, manque: 0, physique: 20 } : { manque: 15 }) })
  })

  it('un lot vendu en partie laisse son reste de côté ; parti en entier, il ne bloque plus la feuille', async () => {
    const lot = await lotDe(10, { cultureId: await culturePassee() })
    const id = await confirmee({ lignes: [{ especeId, produit: '', quantite: 5, unite: 'kg' }] })
    await mettreDeCote(id, [{ recolteId: lot.id, quantite: 5 }])
    const jeter = (recolteId: number, quantite: number, plus: object = {}) => corrigerRecolte(new NextRequest('http://localhost/api/recoltes/1', { method: 'PATCH', body: JSON.stringify({ statut: 'perte', quantiteSortie: quantite, dateSortie: jourDans(0), ...plus }) }), { params: Promise.resolve({ id: String(recolteId) }) })
    expect((await jeter(lot.id, 4)).status).toBe(200)
    let [c] = (await preparation()).commandes
    expect(c.lots).toMatchObject([{ quantite: 5 }])
    expect(c.lots[0].recolteId).not.toBe(lot.id)
    expect((await preparation()).lots).toMatchObject([{ id: c.lots[0].recolteId, libre: 6 }])
    const effacer = await supprimerRecolte(new NextRequest('http://localhost/api/recoltes/1', { method: 'DELETE' }), { params: Promise.resolve({ id: String(c.lots[0].recolteId) }) })
    expect({ status: effacer.status, ...(await effacer.json()) }).toMatchObject({ status: 409, error: expect.stringContaining('commande de Restaurant fictif') })
    // Jeter le reste prend les 5 kg gardés : la sortie le demande, comme une livraison (fiche du 2026-12-31).
    const question = await jeter(c.lots[0].recolteId, 6)
    expect({ status: question.status, ...(await question.json()) }).toMatchObject({ status: 422, code: 'STOCK_MIS_DE_COTE', error: expect.stringContaining('mis de côté 5 kg pour Restaurant fictif') })
    expect((await jeter(c.lots[0].recolteId, 6, { confirmerMisDeCote: true })).status).toBe(200)
    const f = await preparation()
    expect(f.lots).toEqual([])
    expect(f.produits).toMatchObject([{ enStock: 0, aCueillir: 5 }])
    ;[c] = f.commandes
    expect(await mettreDeCote(id, [], { preparation: 'prete', versionLue: c.version })).toMatchObject({ status: 200 })
  })

  // Fiche du 2027-01-01 : 10 kg pesés, 6 kg en caisse pour une commande prête, la pesée corrigée à 5 kg. La
  // correction passait, et la commande restait « Prête » avec 6 kg sur un lot de 5.
  describe('pesée corrigée sous ce qui est mis de côté', () => {
    const fiche = async (recolteId: number, corps: object) => {
      const r = await rectifierRecolte(new NextRequest('http://localhost/api/recoltes/1', { method: 'PUT', body: JSON.stringify(corps) }), { params: Promise.resolve({ id: String(recolteId) }) })
      return { status: r.status, ...(await r.json()) as { code?: string; error?: string; quantite?: number; caissesARefaire?: string[] } }
    }
    const etat = async (id: string) => { const c = await prisma.commandeClient.findUniqueOrThrow({ where: { id } }); return [c.preparation, c.version] as const }
    const poids = async (id: number) => (await prisma.recolte.findUniqueOrThrow({ where: { id } })).quantite
    /** Commande prête de `quantite` kg sur ce lot, à livrer ce jour-là. */
    const prete = async (lot: number, quantite: number, jour = 0) => {
      const id = await confirmee({ dateLivraison: jourDans(jour), lignes: [{ especeId, produit: '', quantite, unite: 'kg' }] })
      const vue = (await preparation(`?jour=${jourDans(jour)}`)).commandes.find((c) => c.id === id)!
      expect(await mettreDeCote(id, [{ recolteId: lot, quantite }], { preparation: 'prete', versionLue: vue.version })).toMatchObject({ status: 200 })
      return id
    }

    it('à 5 kg : une question, rien d’écrit ; décidée, la commande repasse à préparer ; à 6 kg, aucune question', async () => {
      const lot = await lotDe(10, { cultureId: await culturePassee() })
      const id = await prete(lot.id, 6), avant = await etat(id)
      const question = await fiche(lot.id, { quantite: 5 })
      expect(question).toMatchObject({ status: 422, code: 'STOCK_MIS_DE_COTE' })
      expect(question.error).toMatch(/mis de côté 6 kg pour Restaurant fictif\. Après cette correction, il n’y resterait que 5 kg\. Si vous confirmez, cette commande sera à préparer de nouveau\.$/)
      expect([await poids(lot.id), await etat(id)]).toEqual([10, avant])
      // Exactement ce qui est gardé : la caisse est servie.
      expect(await fiche(lot.id, { quantite: 6 })).toMatchObject({ status: 200, quantite: 6 })
      expect((await etat(id))[0]).toBe('prete')
      expect(await fiche(lot.id, { quantite: 5, confirmerMisDeCote: true })).toMatchObject({ status: 200, quantite: 5, caissesARefaire: ['Restaurant fictif'] })
      expect((await etat(id))[0]).toBe('a_preparer')
      // Déjà trop juste, la fiche reste corrigeable sur ses autres champs, et vers le haut.
      expect((await fiche(lot.id, { quantite: 5, notes: 'Repesé au quai' })).status).toBe(200)
      expect((await fiche(lot.id, { quantite: 10 })).status).toBe(200)
    })

    it('additionne toutes les commandes du lot, et les nomme', async () => {
      const lot = await lotDe(10, { cultureId: await culturePassee() })
      await prete(lot.id, 4)
      await prete(lot.id, 3, 1)
      expect((await fiche(lot.id, { quantite: 7 })).status).toBe(200)
      const question = await fiche(lot.id, { quantite: 6.5 })
      expect(question).toMatchObject({ status: 422, error: expect.stringContaining('4 kg pour Restaurant fictif, 3 kg pour Restaurant fictif') })
      expect(question.error).toMatch(/Si vous confirmez, ces commandes seront à préparer de nouveau\.$/)
    })

    it('confirmée mais refusée pour une autre raison, la correction ne touche pas à la commande', async () => {
      const lot = await lotDe(10, { cultureId: await culturePassee() })
      const id = await prete(lot.id, 6), avant = await etat(id)
      expect((await fiche(lot.id, { quantite: 5, date: `${jourDans(-120)}T12:00:00.000Z`, confirmerMisDeCote: true })).status).toBe(400)
      expect([await poids(lot.id), await etat(id)]).toEqual([10, avant])
    })

    it('une péremption ramenée avant la livraison se demande aussi ; une autre espèce se refuse', async () => {
      const lot = await lotDe(10, { cultureId: await culturePassee() })
      const id = await prete(lot.id, 6, 2)
      const question = await fiche(lot.id, { datePeremption: `${jourDans(1)}T00:00:00.000Z` })
      expect(question).toMatchObject({ status: 422, code: 'STOCK_MIS_DE_COTE', error: expect.stringContaining('Avec ces dates, il ne pourra plus servir cette livraison et en sera retiré.') })
      expect((await etat(id))[0]).toBe('prete')
      // Commande en retard d'un jour : périmé hier, le lot ne la livrera pas non plus aujourd'hui.
      const retard = await lotDe(10, { cultureId: lot.cultureId, date: new Date(`${jourDans(-3)}T12:00:00Z`) })
      await prete(retard.id, 2)
      await prisma.commandeClient.updateMany({ where: { userId, dateLivraison: new Date(`${jourDans(0)}T00:00:00.000Z`) }, data: { dateLivraison: new Date(`${jourDans(-2)}T00:00:00.000Z`) } })
      expect(await fiche(retard.id, { datePeremption: `${jourDans(-1)}T00:00:00.000Z` })).toMatchObject({ status: 422, code: 'STOCK_MIS_DE_COTE' })
      // Déjà porté sur un bon qui attend : la péremption qui l'exclut de la livraison se demande tout autant.
      await exploitation()
      const surBon = await lotDe(10, { cultureId: lot.cultureId })
      const porte = await prete(surBon.id, 4, 3)
      const bon = await creerDocument(userId, randomUUID(), bonDuLot(4, surBon.id), { id: porte })
      await agirSurDocument(userId, bon.id, 'emettre')
      const portee = await fiche(surBon.id, { datePeremption: `${jourDans(1)}T00:00:00.000Z` })
      expect(portee).toMatchObject({ status: 422, code: 'STOCK_MIS_DE_COTE', error: expect.stringContaining('bon de livraison en attente pour Restaurant fictif : annulez ce bon') })
      expect(question.error).not.toContain('bon de livraison')
      const autre = await prisma.espece.create({ data: { id: `Radis-${userId}`, nom: 'Radis', userId } })
      const planche = await prisma.planche.create({ data: { userId, nom: 'P10', largeur: 1, longueur: 4 } })
      const semis = new Date(`${jourDans(-90)}T12:00:00Z`)
      const cultureId = (await prisma.culture.create({ data: { userId, especeId: autre.id, plancheId: planche.id, annee: semis.getUTCFullYear(), datePlantation: semis } })).id
      expect(await fiche(lot.id, { especeId: autre.id, cultureId, confirmerMisDeCote: true })).toMatchObject({ status: 409, error: expect.stringContaining('mise de côté pour la commande de Restaurant fictif') })
    })

    // Contre-relecture du 2027-01-01 : 3 kg frais gardés, 2 kg hors date libres ; « les lots à date ne suffisent pas » était faux.
    it('un don qui prendrait du hors date parce que le frais est gardé le dit, et nomme la commande comme cause', async () => {
      await prisma.destination.upsert({ where: { id: 'Don' }, create: { id: 'Don' }, update: {} })
      const cultureId = await culturePassee()
      const frais = await lotDe(3, { cultureId, datePeremption: new Date(`${jourDans(3)}T00:00:00Z`) })
      const perime = await lotDe(2, { cultureId, datePeremption: new Date(`${jourDans(-1)}T00:00:00Z`) })
      const id = await prete(frais.id, 3, 1)
      const don = await enregistrerSortieConsommation(userId, { especeId, quantite: 2, unite: 'kg', destinationId: 'Don' })
      expect(don).toMatchObject({ ok: false, status: 422, code: 'RECOLTE_PERIMEE' })
      if (don.ok) return
      expect(don.error).toContain('3 kg encore à date sont gardés pour une commande : cette sortie prendrait 2 kg du lot récolté')
      expect(don.error).toContain('retirez-les d’abord de sa préparation')
      expect(await enregistrerSortieConsommation(userId, { especeId, quantite: 2, unite: 'kg', destinationId: 'Don', confirmerPeremption: true, peremptionVue: don.peremptionVue })).toMatchObject({ ok: true, lots: [{ id: perime.id, quantite: 2 }] })
      expect((await etat(id))[0]).toBe('prete')
    })

    // Fiche du 2027-01-01 (QA-142) : 2 kg prêts pour le 2, la limite du lot ramenée au 1er ; la feuille disait « prête » et « 2 kg introuvables ».
    it('la limite ramenée avant la livraison, par la fiche ou par la liste : décidée, la commande repasse à préparer', async () => {
      const partielle = async (id: number, corps: object) => {
        const r = await corrigerRecolte(new NextRequest('http://localhost/api/recoltes/1', { method: 'PATCH', body: JSON.stringify(corps) }), { params: Promise.resolve({ id: String(id) }) })
        return { status: r.status, ...(await r.json()) as { code?: string; error?: string; caissesARefaire?: string[] } }
      }
      const cultureId = await culturePassee()
      for (const corriger of [fiche, partielle]) {
        const lot = await lotDe(3, { cultureId, datePeremption: new Date(`${jourDans(2)}T00:00:00Z`) })
        const id = await prete(lot.id, 2, 1)
        // Encore bonne le jour promis : rien à demander.
        expect(await corriger(lot.id, { datePeremption: `${jourDans(1)}T00:00:00.000Z` })).toMatchObject({ status: 200 })
        expect((await etat(id))[0]).toBe('prete')
        const limite = { datePeremption: `${jourDans(0)}T00:00:00.000Z` }
        expect(await corriger(lot.id, limite)).toMatchObject({ status: 422, code: 'STOCK_MIS_DE_COTE', error: expect.stringContaining('mis de côté 2 kg pour Restaurant fictif') })
        expect([(await etat(id))[0], (await prisma.recolte.findUniqueOrThrow({ where: { id: lot.id } })).datePeremption?.toISOString().slice(0, 10)]).toEqual(['prete', jourDans(1)])
        expect(await corriger(lot.id, { ...limite, confirmerMisDeCote: true })).toMatchObject({ status: 200, caissesARefaire: ['Restaurant fictif'] })
        const feuille = await preparation(`?jour=${jourDans(1)}`)
        // Le lot hors date quitte la caisse : « 2 kg à porter » et « 2 kg introuvables » se contredisaient.
        expect(feuille.commandes.find((c) => c.id === id)).toMatchObject({ preparation: 'a_preparer', lots: [] })
        expect(feuille.lots.find((l) => l.id === lot.id)?.reserves ?? []).toEqual([])
      }
    })

    it('le lot hors date quitte la caisse, l’autre lot y reste ; déjà à préparer, la commande change quand même de version', async () => {
      const cultureId = await culturePassee()
      const [perd, garde] = [await lotDe(3, { cultureId, datePeremption: new Date(`${jourDans(2)}T00:00:00Z`) }), await lotDe(5, { cultureId })]
      const id = await confirmee({ dateLivraison: jourDans(1), lignes: [{ especeId, produit: '', quantite: 4, unite: 'kg' }] })
      expect(await mettreDeCote(id, [{ recolteId: perd.id, quantite: 1.5 }, { recolteId: garde.id, quantite: 2.5 }], { preparation: 'a_preparer', versionLue: (await etat(id))[1] })).toMatchObject({ status: 200 })
      const [, version] = await etat(id)
      expect(await fiche(perd.id, { datePeremption: `${jourDans(0)}T00:00:00.000Z`, confirmerMisDeCote: true })).toMatchObject({ status: 200, caissesARefaire: ['Restaurant fictif'] })
      expect(await prisma.affectationCommande.findMany({ where: { commandeId: id }, select: { recolteId: true, quantite: true } })).toEqual([{ recolteId: garde.id, quantite: 2.5 }])
      expect(await etat(id)).toEqual(['a_preparer', version + 1])
    })
  })

  // Fiche du 2026-12-31 : 10 kg pesés, 6 kg mis de côté pour une commande prête ; la vente des 10 kg au marché
  // depuis Récoltes passait d'un clic, et la commande restait « prête » sur un lot vendu en entier.
  it('la vente depuis Récoltes ne prend un lot mis de côté que sur décision, et rend la commande à préparer', async () => {
    const cultureId = await culturePassee()
    const lot = await lotDe(10, { cultureId })
    const id = await confirmee({ lignes: [{ especeId, produit: '', quantite: 6, unite: 'kg' }] })
    await mettreDeCote(id, [{ recolteId: lot.id, quantite: 6 }])
    const [vue] = (await preparation()).commandes
    expect(await mettreDeCote(id, [{ recolteId: lot.id, quantite: 6 }], { preparation: 'prete', versionLue: vue.version })).toMatchObject({ status: 200 })
    const vendre = async (recolteId: number, quantite: number, plus: object = {}) => {
      const r = await corrigerRecolte(new NextRequest('http://localhost/api/recoltes/1', { method: 'PATCH', body: JSON.stringify({ statut: 'vendu', quantiteVendue: quantite, prixKg: 3, prixTotal: 3 * quantite, dateVente: jourDans(0), clientNom: 'Marché', ...plus }) }), { params: Promise.resolve({ id: String(recolteId) }) })
      return { status: r.status, ...(await r.json()) as { code?: string; error?: string; caissesARefaire?: string[] } }
    }
    // Les 10 kg : la vente prendrait les 6 kg gardés. Rien n'est vendu, la question nomme la commande.
    const question = await vendre(lot.id, 10)
    expect(question).toMatchObject({ status: 422, code: 'STOCK_MIS_DE_COTE', error: expect.stringContaining('mis de côté 6 kg pour Restaurant fictif') })
    expect(await prisma.recolte.findUniqueOrThrow({ where: { id: lot.id } })).toMatchObject({ statut: 'en_stock', quantite: 10 })
    expect((await prisma.commandeClient.findUniqueOrThrow({ where: { id } })).preparation).toBe('prete')
    // Décidée, mais refusée pour une autre raison (datée dans le futur) : rien n'est vendu, et la commande
    // ne repasse pas à préparer pour une vente qui n'a pas eu lieu (contre-relecture du 2027-01-01).
    const avant = await prisma.commandeClient.findUniqueOrThrow({ where: { id } })
    expect(await vendre(lot.id, 10, { confirmerMisDeCote: true, dateVente: jourDans(3) })).toMatchObject({ status: 400 })
    expect(await prisma.commandeClient.findUniqueOrThrow({ where: { id } })).toMatchObject({ preparation: 'prete', version: avant.version })
    expect((await prisma.recolte.findUniqueOrThrow({ where: { id: lot.id } })).statut).toBe('en_stock')
    // Décidée : la vente passe, et la commande entamée repasse à préparer, sa caisse est à refaire.
    const decidee = await vendre(lot.id, 10, { confirmerMisDeCote: true })
    expect(decidee).toMatchObject({ status: 200, caissesARefaire: ['Restaurant fictif'] })
    expect((await prisma.commandeClient.findUniqueOrThrow({ where: { id } })).preparation).toBe('a_preparer')
    expect((await preparation()).produits).toMatchObject([{ enStock: 0 }])
    // Ce qui n'est gardé pour personne se vend sans question : 4 kg d'un autre lot de 10 kg dont 6 kg gardés.
    const autre = await lotDe(10, { cultureId })
    const seconde = await confirmee({ lignes: [{ especeId, produit: '', quantite: 6, unite: 'kg' }] })
    await mettreDeCote(seconde, [{ recolteId: autre.id, quantite: 6 }])
    const libre = await vendre(autre.id, 4)
    expect(libre).toMatchObject({ status: 200 })
    expect(libre).not.toHaveProperty('caissesARefaire')
    expect((await prisma.commandeClient.findUniqueOrThrow({ where: { id: seconde } })).preparation).toBe('en_cours')
    // Une vente partielle qui entame ce qui est gardé le demande aussi : 5 kg des 6 kg restants, dont 6 kg gardés.
    const reliquat = await prisma.recolte.findFirstOrThrow({ where: { userId, statut: 'en_stock', quantite: 6 } })
    expect(await vendre(reliquat.id, 5)).toMatchObject({ status: 422, code: 'STOCK_MIS_DE_COTE' })
  })

  // Fiche du 2026-12-31 : le lundi était « Couvert » par 6 kg dont la seule récolte était prévue le vendredi.
  it('une récolte prévue plus tard dans la semaine ne couvre pas une livraison d’avant son jour', async () => {
    // Un jour de récolte dont la veille tombe dans la même semaine.
    const n = [14, 15].find((k) => lundiDe(jourDans(k)) === lundiDe(jourDans(k - 1)))!
    const planche = await prisma.planche.create({ data: { userId, nom: 'P2', largeur: 1, longueur: 4 } })
    const recolte = new Date(`${jourDans(n)}T12:00:00Z`)
    await prisma.culture.create({ data: { userId, especeId, plancheId: planche.id, longueur: 4, annee: recolte.getUTCFullYear(), datePlantation: new Date(`${jourDans(-30)}T12:00:00Z`), dateRecolte: recolte } })
    const six = { confirmee: true, lignes: [{ especeId, produit: '', quantite: 6, unite: 'kg' }] }
    await commander({ ...six, dateLivraison: jourDans(n - 1) })
    await commander({ ...six, dateLivraison: jourDans(n) })
    // 8 kg prévus le jour n : la veille, rien ne couvre ; le jour prévu, la quantité suffit.
    expect((await tableau()).semaines.flatMap((x) => x.besoins)).toMatchObject([
      { jour: jourDans(n - 1), recolte: 0, manque: 6, verdict: 'manque' },
      { jour: jourDans(n), recolte: 6, manque: 0, verdict: 'couvert' },
    ])
  })

  // Fiche du 2026-12-31 : six kilos pesés pour le lendemain rendaient « Couverte » et « Prête » une livraison
  // d'aujourd'hui, alors qu'ils sont invendables ce jour-là.
  it('un lot daté du lendemain ne couvre pas une livraison d’aujourd’hui, ne se propose pas et ne se met pas de côté pour elle', async () => {
    const demain = await lotDe(6, { date: new Date(`${jourDans(1)}T12:00:00Z`) })
    const id = await confirmee({ lignes: [{ especeId, produit: '', quantite: 6, unite: 'kg' }] })
    expect((await tableau()).semaines.flatMap((x) => x.besoins)).toMatchObject([{ jour: jourDans(0), stock: 0, sansDate: 0, manque: 6, verdict: 'manque' }])
    const f = await preparation()
    expect(f.produits).toMatchObject([{ enStock: 0, aChoisir: 0 }])
    expect(f.lots).toMatchObject([{ id: demain.id, recolteLe: jourDans(1) }])
    const refus = await mettreDeCote(id, [{ recolteId: demain.id, quantite: 6 }])
    expect(refus.status).toBe(409)
    expect(refus.error).toMatch(/Un lot de « Navet » est daté du .*, après cette livraison\. Choisissez-en un autre, ou corrigez la date de la récolte\./)
    expect(await prisma.affectationCommande.count({ where: { commandeId: id } })).toBe(0)
    // Pour une livraison de demain, le même lot sert.
    const pourDemain = await confirmee({ dateLivraison: jourDans(1), lignes: [{ especeId, produit: '', quantite: 6, unite: 'kg' }] })
    expect(await mettreDeCote(pourDemain, [{ recolteId: demain.id, quantite: 6 }])).toMatchObject({ status: 200 })
    const [prete] = (await preparation(`?jour=${jourDans(1)}`)).commandes
    expect(await mettreDeCote(pourDemain, [{ recolteId: demain.id, quantite: 6 }], { preparation: 'prete', versionLue: prete.version })).toMatchObject({ status: 200 })
    // Avancée à aujourd'hui, elle ne reste pas « Prête » sur ce lot : la caisse est rendue, la commande à préparer.
    const avancee = await modifier(appel('PUT', { ...contenu({ confirmee: true, dateLivraison: jourDans(0), lignes: [{ especeId, produit: '', quantite: 6, unite: 'kg' }] }) }), de(pourDemain))
    expect(avancee.status).toBe(200)
    expect(await prisma.commandeClient.findUniqueOrThrow({ where: { id: pourDemain } })).toMatchObject({ preparation: 'a_preparer' })
    expect(await prisma.affectationCommande.count({ where: { commandeId: pourDemain } })).toBe(0)
    // Une mise de côté d'avant cette règle (écrite ici en base) ne compte plus « en stock » pour aujourd'hui.
    await prisma.affectationCommande.create({ data: { commandeId: id, recolteId: demain.id, quantite: 6 } })
    expect((await preparation()).produits).toMatchObject([{ enStock: 0, aChoisir: 0 }])
    expect((await tableau()).semaines.flatMap((x) => x.besoins)).toMatchObject([{ jour: jourDans(0), stock: 0, manque: 12, verdict: 'manque' }])
  })

  it('un bon préparé avant un autre est refusé, et la copie d’un bon rendu ne livre pas deux fois', async () => {
    await exploitation()
    const lot = await lotDe(60)
    const id = await confirmee({ lignes: [{ especeId, produit: '', quantite: 30, unite: 'kg' }] })
    const { version } = (await tableau()).semaines[0].commandes[0]
    const tout = await livrer(bonDuLot(30, lot.id), id)
    await agirSurDocument(userId, tout, 'retourner')
    await expect(creerDocument(userId, randomUUID(), bonDuLot(30, lot.id), { id, version })).rejects.toThrow(/a changé/)
    const relue = (await tableau()).semaines[0].commandes[0]
    await creerDocument(userId, randomUUID(), bonDuLot(3, lot.id), { id, version: relue.version })
    await expect(creerDocument(userId, randomUUID(), bonDuLot(27, lot.id), { id, version: relue.version })).rejects.toThrow(/a changé/)
    await expect(creerDocument(userId, randomUUID(), bonDuLot(30, lot.id), { id })).rejects.toThrow(/Il reste 27 kg/)
    expect(await creerDocument(userId, randomUUID(), bonDuLot(27, lot.id), { id })).toMatchObject({ commandeId: id })
    // La version précédente retrouve un bon à cette commande.
    expect((await prisma.commandeClient.findUniqueOrThrow({ where: { id } })).bonId).not.toBeNull()
  })

  it('un lot déjà sur un bon ne se reporte pas sur le suivant', async () => {
    await exploitation()
    const lot = await lotDe(3)
    const id = await confirmee()
    await mettreDeCote(id, [{ recolteId: lot.id, quantite: 3 }], { preparation: 'prete' })
    expect((await preparation()).commandes[0].lots).toMatchObject([{ quantite: 3, aPorter: 3 }])
    const bon = await creerDocument(userId, randomUUID(), bonDuLot(3, lot.id), { id })
    expect((await preparation()).commandes[0].lots).toMatchObject([{ quantite: 3, aPorter: 0 }])
    await agirSurDocument(userId, bon.id, 'emettre')
    await agirSurDocument(userId, bon.id, 'livrer', jourDans(0))
    expect((await preparation()).commandes[0]).toMatchObject({ lots: [], preparation: 'a_preparer', suivi: [{ reste: 9 }] })
  })

  it('reportée après la date de son lot, la commande le rend aux autres', async () => {
    const lot = await lotDe(5, { datePeremption: new Date(`${jourDans(1)}T12:00:00Z`) })
    const id = await confirmee({ lignes: [{ especeId, produit: '', quantite: 5, unite: 'kg' }] })
    await mettreDeCote(id, [{ recolteId: lot.id, quantite: 5 }])
    await patch(id, { dateLivraison: jourDans(3) })
    const autre = await confirmee({ lignes: [{ especeId, produit: '', quantite: 5, unite: 'kg' }] })
    // Ce qui manque d'abord, que les deux jours tombent la même semaine ou non.
    const besoins = (await tableau()).semaines.flatMap((s) => s.besoins).sort((a, b) => b.manque - a.manque)
    expect(besoins).toMatchObject([{ jour: jourDans(3), manque: 5, stock: 0 }, { jour: jourDans(0), manque: 0, stock: 5 }])
    expect((await preparation(`?jour=${jourDans(3)}`)).produits).toMatchObject([{ enStock: 0, aCueillir: 5, introuvable: 5 }])
    expect(await mettreDeCote(autre, [{ recolteId: lot.id, quantite: 5 }])).toMatchObject({ status: 200 })
  })

  it('un bon dans une autre unité se solde avec son motif, un lot étranger ne sert personne d’autre', async () => {
    await exploitation()
    const pommes = `Pomme-${userId}`
    await prisma.espece.create({ data: { id: pommes, nom: 'Pomme de terre', userId, type: 'legume' } })
    const lot = await lotDe(20, { especeId: pommes })
    const navets = await confirmee()
    await confirmee({ lignes: [{ especeId: pommes, produit: '', quantite: 15, unite: 'kg' }] })
    const bon = bonDuLot(12, lot.id)
    const etranger = await creerDocument(userId, randomUUID(), { ...bon, lignes: [{ ...bon.lignes[0], description: 'Pomme de terre' }] }, { id: navets })
    const t = await tableau()
    expect(t.semaines[0].commandes[0]).toMatchObject({ suivi: [{ enBon: 0, aPreparer: 12 }], nonComparees: [{ unite: 'kg', quantite: 12 }] })
    expect(t.semaines[0].besoins.find((b) => b.especeId === pommes)).toMatchObject({ stock: 8, manque: 7 })
    await agirSurDocument(userId, etranger.id, 'emettre')
    await agirSurDocument(userId, etranger.id, 'livrer', jourDans(0))
    expect(await patch(navets, { statut: 'annulee' })).toMatchObject({ status: 409 })
    expect(await patch(navets, { statut: 'livree', motif: 'Accepté à la place' })).toMatchObject({ status: 200 })
    expect(await passees()).toMatchObject([{ soldeMotif: 'Accepté à la place' }])
  })

  it('un lot sous délai avant récolte ne se promet pas', async () => {
    const lot = await lotDe(8, { cultureId: await culturePassee() })
    await prisma.intervention.create({ data: { userId, type: 'traitement_phyto', fait: true, date: new Date(`${jourDans(-1)}T12:00:00Z`), produitPhyto: 'Produit fictif', dar: 14, cultureId: lot.cultureId } })
    const id = await confirmee()
    expect((await tableau()).semaines[0].besoins).toMatchObject([{ manque: 12, physique: 8, ailleurs: [{ canal: 'delai', quantite: 8 }] }])
    // Promis sur un bon avant le traitement : ces 3 kg ne se comptent qu'une fois.
    await prisma.documentCommercial.create({ data: { userId, cleCreation: randomUUID(), numero: 'BL-ESSAI', type: 'livraison', statut: 'emis', clientId, clientNom: 'Restaurant fictif', date: new Date(), objet: 'Essai', categorieOperation: 'biens', emetteurSnapshot: {}, totalHT: 0, totalTVA: 0, totalTTC: 0,
      lignes: { create: [{ ordre: 0, description: 'Navet', quantite: 3, unite: 'kg', prixUnitaire: 0, tauxTVA: 0, montantHT: 0, montantTVA: 0, montantTTC: 0, articleStockType: 'recolte', articleStockId: String(lot.id) }] } } })
    const [b] = (await tableau()).semaines[0].besoins
    expect([b.physique, b.ailleurs.map((a) => [a.canal, a.quantite]).sort()]).toEqual([8, [['bon', 3], ['delai', 5]]])
    expect(await mettreDeCote(id, [{ recolteId: lot.id, quantite: 5 }])).toMatchObject({ status: 409 })
  })

  // Fiche du 2027-01-02 : la feuille de tournée faisait porter la caisse d'un lot bloqué, la commande restait « prête ».
  it('un lot bloqué met sa caisse à l’écart : commande à refaire, motif affiché, et rien ne se promet dessus jusqu’à la levée', async () => {
    const [suspect, bon] = [await lotDe(10), await lotDe(10)]
    const id = await confirmee({ dateLivraison: jourDans(0), lignes: [{ especeId, produit: '', quantite: 5, unite: 'kg' }] })
    const caisses = [{ recolteId: suspect.id, quantite: 2.375, caisse: 'Caisse 1' }, { recolteId: bon.id, quantite: 2.625, caisse: 'Caisse 2' }]
    expect(await mettreDeCote(id, caisses, { preparation: 'prete' })).toMatchObject({ status: 200 })
    const vue = async () => (await (await lire(appel('GET'), de(id))).json()).data as CommandeVue
    const avant = await vue()
    expect(avant).toMatchObject({ preparation: 'prete', bloques: [] })
    const { id: blocage } = await bloquerLot(userId, null, { type: 'recolte', id: String(suspect.id) }, { date: jourDans(0), motif: 'Odeur suspecte.', avecDerives: true })

    const apres = await vue()
    expect(apres).toMatchObject({
      preparation: 'a_preparer', version: avant.version + 1, retenus: [{ id: bon.id, quantite: 2.625 }], lots: [{ recolteId: bon.id, caisse: 'Caisse 2' }],
      bloques: [{ recolteId: suspect.id, quantite: 2.375, caisse: 'Caisse 1', surBon: false, motif: expect.stringMatching(/^Lot bloqué depuis le .+ : Odeur suspecte$/) }],
    })
    expect((await preparation()).produits).toMatchObject([{ total: 5, enStock: 2.625 }])
    expect((await preparation()).lots.map((l) => l.id)).toEqual([bon.id])
    // L'écran resté ouvert avant le blocage, puis l'écran relu : le lot ne se reprend pas, et le refus dit pourquoi.
    expect((await mettreDeCote(id, caisses, { preparation: 'prete', versionLue: avant.version })).status).toBe(409)
    expect(await mettreDeCote(id, caisses, { preparation: 'prete' })).toMatchObject({ status: 409, error: expect.stringMatching(/Lot bloqué depuis le .+ : Odeur suspecte\. Mettez sa caisse à l’écart/) })
    expect(await vue()).toEqual(apres)

    // Levé avant toute nouvelle préparation : la caisse revient à son nom, mais reste à refaire.
    await leverBlocage(userId, null, blocage, { date: jourDans(0), motif: 'Contrôle terminé' })
    expect(await vue()).toMatchObject({ preparation: 'a_preparer', version: apres.version + 1, bloques: [], lots: [{ recolteId: suspect.id, quantite: 2.375 }, { recolteId: bon.id, quantite: 2.625 }] })

    // Bloqué de nouveau et remplacé : la caisse écartée quitte la commande, la levée ne la ramène pas.
    const second = await bloquerLot(userId, null, { type: 'recolte', id: String(suspect.id) }, { date: jourDans(0), motif: 'Deuxième doute', avecDerives: true })
    expect((await mettreDeCote(id, [{ recolteId: bon.id, quantite: 5, caisse: 'Caisse 2' }], { preparation: 'prete' })).status).toBe(200)
    expect(await vue()).toMatchObject({ preparation: 'prete', bloques: [], lots: [{ recolteId: bon.id, quantite: 5 }] })
    await leverBlocage(userId, null, second.id, { date: jourDans(0), motif: 'Contrôle terminé' })
    expect(await vue()).toMatchObject({ preparation: 'prete', retenus: [{ id: bon.id, quantite: 5 }] })
  })

  // Contre-relecture du 2027-01-02 : réduite, la commande gardait la caisse bloquée et rendait la bonne.
  it('réduite, la commande garde d’abord la caisse saine ; un lot bloqué porté par le seul bon se dit aussi', async () => {
    await exploitation()
    const [suspect, sain] = [await lotDe(10), await lotDe(10)]
    const ligne = (quantite: number) => [{ especeId, produit: '', quantite, unite: 'kg' }]
    const id = await confirmee({ dateLivraison: jourDans(0), lignes: ligne(5) })
    expect(await mettreDeCote(id, [{ recolteId: suspect.id, quantite: 2.375, caisse: 'Caisse 1' }, { recolteId: sain.id, quantite: 2.625, caisse: 'Caisse 2' }], { preparation: 'prete' })).toMatchObject({ status: 200 })
    const autre = await confirmee({ dateLivraison: jourDans(0), lignes: ligne(3) })
    const bon = await creerDocument(userId, randomUUID(), bonDuLot(3, suspect.id), { id: autre })
    await prisma.commandeClient.update({ where: { id: autre }, data: { preparation: 'prete' } })
    const { id: blocage } = await bloquerLot(userId, null, { type: 'recolte', id: String(suspect.id) }, { date: jourDans(0), motif: 'Odeur suspecte', avecDerives: true })
    const vue = async (c: string) => (await (await lire(appel('GET'), de(c))).json()).data as CommandeVue

    const v = await vue(id)
    expect((await modifier(appel('PUT', { ...contenu({ dateLivraison: jourDans(0), lignes: ligne(3) }), versionLue: v.version }), de(id))).status).toBe(200)
    expect(await vue(id)).toMatchObject({ lots: [{ recolteId: sain.id, quantite: 2.625 }], bloques: [{ recolteId: suspect.id, quantite: 2.375 }] })

    expect(await vue(autre)).toMatchObject({ preparation: 'a_preparer', lots: [], bloques: [{ recolteId: suspect.id, quantite: 3, surBon: true }] })
    await modifierDocument(userId, bon.id, bonDuLot(3, sain.id), bon.version)
    expect((await vue(autre)).bloques).toEqual([])
    // Levé, le lot ne sert plus que ce que la caisse saine laisse à livrer : 3 kg en tout, pas 5.
    // L'écran nomme le client dont la caisse a fondu.
    expect(await leverBlocage(userId, null, blocage, { date: jourDans(0), motif: 'Contrôle terminé' })).toEqual({ caissesReduites: ['Restaurant fictif'] })
    expect(await vue(id)).toMatchObject({ bloques: [], lots: [{ recolteId: suspect.id, quantite: 0.375 }, { recolteId: sain.id, quantite: 2.625 }] })
  })

  // Contre-relecture du 2027-01-02 : la caisse saine passait devant celle du bon, et 5 kg restaient retenus pour 3.
  it('levé, un lot déjà porté par un bon en attente passe avant la caisse saine ; les autres commandes ne bougent pas', async () => {
    await exploitation()
    const [suspect, sain] = [await lotDe(10), await lotDe(10)]
    const ligne = (quantite: number) => [{ especeId, produit: '', quantite, unite: 'kg' }]
    const id = await confirmee({ dateLivraison: jourDans(0), lignes: ligne(5) }), autre = await confirmee({ dateLivraison: jourDans(0), lignes: ligne(5) })
    expect(await mettreDeCote(id, [{ recolteId: suspect.id, quantite: 2, caisse: 'Caisse 1' }, { recolteId: sain.id, quantite: 3, caisse: 'Caisse 2' }])).toMatchObject({ status: 200 })
    expect(await mettreDeCote(autre, [{ recolteId: suspect.id, quantite: 5 }])).toMatchObject({ status: 200 })
    await creerDocument(userId, randomUUID(), bonDuLot(2, suspect.id), { id })
    const { id: blocage } = await bloquerLot(userId, null, { type: 'recolte', id: String(suspect.id) }, { date: jourDans(0), motif: 'Odeur suspecte', avecDerives: true })
    const vue = async (c: string) => (await (await lire(appel('GET'), de(c))).json()).data as CommandeVue
    expect((await modifier(appel('PUT', { ...contenu({ dateLivraison: jourDans(0), lignes: ligne(3) }), versionLue: (await vue(id)).version }), de(id))).status).toBe(200)
    // Une partie du lot est jetée pendant le blocage : la levée ne départage pas les commandes, la feuille le signale.
    await prisma.recolte.update({ where: { id: suspect.id }, data: { quantite: 6 } })
    await leverBlocage(userId, null, blocage, { date: jourDans(0), motif: 'Contrôle terminé' })
    const rangs = (commandeId: string) => prisma.affectationCommande.findMany({ where: { commandeId }, orderBy: { createdAt: 'asc' }, select: { recolteId: true, quantite: true } })
    expect(await rangs(id)).toEqual([{ recolteId: suspect.id, quantite: 2 }, { recolteId: sain.id, quantite: 1 }])
    expect(await rangs(autre)).toEqual([{ recolteId: suspect.id, quantite: 5 }])
  })

  it('un délai avant récolte découvert après la mise de côté écarte aussi la caisse, sans blocage posé', async () => {
    const lot = await lotDe(8, { cultureId: await culturePassee() })
    const id = await confirmee({ dateLivraison: jourDans(0), lignes: [{ especeId, produit: '', quantite: 5, unite: 'kg' }] })
    expect(await mettreDeCote(id, [{ recolteId: lot.id, quantite: 5 }], { preparation: 'prete' })).toMatchObject({ status: 200 })
    await prisma.intervention.create({ data: { userId, type: 'traitement_phyto', fait: true, date: new Date(`${jourDans(-1)}T12:00:00Z`), produitPhyto: 'Produit fictif', dar: 14, cultureId: lot.cultureId } })
    expect((await preparation()).commandes).toMatchObject([{ preparation: 'a_preparer', lots: [], retenus: [], bloques: [{ recolteId: lot.id, motif: 'Récolté avant la fin d’un délai avant récolte' }] }])

    // Réduite, la commande garde la caisse saine en entier : rien ne lèvera ce délai, sa caisse à lui cède la place.
    const sain = await lotDe(8)
    await prisma.affectationCommande.updateMany({ where: { commandeId: id }, data: { quantite: 2.375 } })
    await prisma.affectationCommande.create({ data: { commandeId: id, recolteId: sain.id, quantite: 2.625, caisse: 'Caisse 2' } })
    const { version } = await prisma.commandeClient.findUniqueOrThrow({ where: { id } })
    expect((await modifier(appel('PUT', { ...contenu({ dateLivraison: jourDans(0), lignes: [{ especeId, produit: '', quantite: 3, unite: 'kg' }] }), versionLue: version }), de(id))).status).toBe(200)
    expect(await prisma.affectationCommande.findMany({ where: { commandeId: id }, orderBy: { createdAt: 'asc' }, select: { recolteId: true, quantite: true } })).toEqual([{ recolteId: lot.id, quantite: 0.375 }, { recolteId: sain.id, quantite: 2.625 }])
  })

  // Revue du 2026-12-28 : le retour par la facture laissait ses commandes « Livrée ».
  it('« Retour en stock » d’une facture groupée rouvre chaque commande, sauf celle soldée à la main', async () => {
    await exploitation()
    const lot = await lotDe(40)
    const [a, b, soldee] = [await confirmee(), await confirmee(), await confirmee()]
    const bons = [await livrer(bonDuLot(12, lot.id), a), await livrer(bonDuLot(12, lot.id), b), await livrer(bonDuLot(5, lot.id), soldee)]
    await patch(soldee, { statut: 'livree', motif: 'Suffisant' })
    const facture = await facturerDocuments(userId, bons, jourDans(30))
    const retour = await actionFacture(new NextRequest('http://localhost/api/comptabilite/factures/1/stock', { method: 'POST', body: JSON.stringify({ action: 'retourner' }) }), { params: Promise.resolve({ id: String(facture.id) }) })
    expect(retour.status).toBe(200)
    expect((await tableau()).semaines[0].commandes.map((c) => [c.id, c.statut, c.suivi[0].reste]).sort()).toEqual([[a, 'confirmee', 12], [b, 'confirmee', 12]].sort())
    expect(await passees()).toMatchObject([{ id: soldee, statut: 'livree', soldeMotif: 'Suffisant' }])
    expect(await reste(lot.id)).toBe(40)
  })

  it('un lot jeté en partie depuis ne compte que ce qu’il en reste, une seule fois entre deux clients', async () => {
    const lot = await lotDe(10)
    const [a, b] = [await confirmee({ lignes: [{ especeId, produit: '', quantite: 5, unite: 'kg' }] }), await confirmee({ lignes: [{ especeId, produit: '', quantite: 5, unite: 'kg' }] })]
    await mettreDeCote(a, [{ recolteId: lot.id, quantite: 5 }]); await mettreDeCote(b, [{ recolteId: lot.id, quantite: 5 }])
    expect((await preparation()).produits).toMatchObject([{ enStock: 10, aCueillir: 0 }])
    await prisma.recolte.update({ where: { id: lot.id }, data: { quantite: 7 } })
    expect((await preparation()).produits).toMatchObject([{ total: 10, enStock: 7, aChoisir: 0, aCueillir: 3, introuvable: 3 }])
  })

  it('un lot gardé pour une commande se dit au choix du stock, et ne part ailleurs que sur confirmation', async () => {
    await exploitation()
    const lot = await lotDe(10)
    const id = await confirmee({ lignes: [{ especeId, produit: '', quantite: 8, unite: 'kg' }] })
    await mettreDeCote(id, [{ recolteId: lot.id, quantite: 8 }])
    const avis = async (q = '') => ((await (await stockAChoisir(new NextRequest(`http://localhost/api/comptabilite/documents/stock${q}`))).json()).data as { type: string; id: string; avertissements?: string[] }[]).find((a) => a.type === 'recolte' && a.id === String(lot.id))?.avertissements ?? []
    expect(await avis()).toEqual(['Mis de côté dans ce lot : 8 kg pour Restaurant fictif.'])
    expect(await avis(`?commande=${id}`)).toEqual([])

    const bonPour = async (quantite: number) => { const d = await creerDocument(userId, randomUUID(), bonDuLot(quantite, lot.id)); await agirSurDocument(userId, d.id, 'emettre'); return d.id }
    const livrerRoute = async (bon: string, plus: object = {}) => { const r = await agirRoute(new NextRequest('http://localhost/api/comptabilite/documents/1', { method: 'PATCH', body: JSON.stringify({ action: 'livrer', dateLivraison: jourDans(0), ...plus }) }), de(bon)); return { status: r.status, ...(await r.json()) as { code?: string; error?: string } } }
    // Les 2 kg libres partent sans question.
    expect((await livrerRoute(await bonPour(2))).status).toBe(200)
    const entame = await bonPour(3)
    expect(await livrerRoute(entame)).toMatchObject({ status: 422, code: 'STOCK_MIS_DE_COTE', error: expect.stringContaining('8 kg pour Restaurant fictif') })
    expect(await reste(lot.id)).toBe(8)
    expect((await livrerRoute(entame, { confirmerMisDeCote: true })).status).toBe(200)
    // La commande elle-même se sert de son lot sans question.
    await livrer(bonDuLot(5, lot.id), id)
    expect(await reste(lot.id)).toBe(0)
  })

  it('corriger un bon pendant qu’on en livre un autre de la même commande ne se bloque pas', async () => {
    await exploitation()
    const lot = await lotDe(100)
    const id = await confirmee({ lignes: [{ especeId, produit: '', quantite: 90, unite: 'kg' }] })
    for (let i = 0; i < 6; i++) {
      const [aLivrer, brouillon] = [await creerDocument(userId, randomUUID(), bonDuLot(5, lot.id), { id }), await creerDocument(userId, randomUUID(), bonDuLot(4, lot.id), { id })]
      await agirSurDocument(userId, aLivrer.id, 'emettre')
      await expect(Promise.all([agirSurDocument(userId, aLivrer.id, 'livrer', jourDans(0)), modifierDocument(userId, brouillon.id, bonDuLot(3, lot.id))])).resolves.toHaveLength(2)
      await supprimerBrouillon(userId, brouillon.id)
    }
    expect((await tableau()).semaines[0].commandes).toMatchObject([{ suivi: [{ livre: 30, reste: 60 }] }])
  })

  it('une sauvegarde d’avant les livraisons partielles garde le bon à sa commande', async () => {
    await exploitation()
    const id = await confirmee()
    const bon = await livrer(bonLibre(5), id)
    const sauvegarde = JSON.parse(JSON.stringify(await exportAccount(userId))) as Awaited<ReturnType<typeof exportAccount>>
    for (const d of sauvegarde.data.DocumentCommercial as Record<string, unknown>[]) delete d.commandeId
    expect((await prisma.documentCommercial.findUniqueOrThrow({ where: { id: bon } })).commandeId).toBe(id)
    const cible = randomUUID()
    await prisma.user.create({ data: { id: cible, email: `${cible}@example.invalid` } })
    // Reprise sur une autre instance : l'original n'y est pas.
    await prisma.user.delete({ where: { id: userId } })
    await importAccount(cible, sauvegarde)
    identite.userId = cible
    expect((await tableau()).semaines[0].commandes).toMatchObject([{ suivi: [{ livre: 5, reste: 7 }], bons: [{ statut: 'livre' }] }])
  })

  it('le bon livré clôt la commande en sortant le stock', async () => {
    await prisma.exploitation.create({ data: { userId, raisonSociale: 'Ferme fictive', formeJuridique: 'EI', regimeFiscal: 'micro-BA', regimeTva: 'reel-normal', territoire: 'METROPOLE', devise: 'EUR', adresseSiege: '1 rue fictive', codePostal: '64000', ville: 'Essai', emailContact: 'qa@example.invalid' } })
    const lot = await prisma.recolte.create({ data: { userId, especeId, date: new Date(`${jourDans(-1)}T12:00:00Z`), unite: 'kg', statut: 'en_stock', quantite: 20 } })
    const id = await commander({ dateLivraison: jourDans(0) })
    await changer(appel('PATCH', { statut: 'confirmee', versionLue: 0 }), de(id))
    const bon: ContenuDocument = {
      type: 'livraison', clientId, date: jourDans(0), dateValidite: null, dateLivraison: jourDans(0), objet: 'Navets', notes: '', adresseLivraison: '', categorieOperation: 'biens',
      lignes: [{ description: 'Navet', quantite: 12, unite: 'kg', articleStockType: 'recolte', articleStockId: String(lot.id), prixUnitaire: 2, tauxTVA: 5.5 }],
    }
    const premier = await creerDocument(userId, randomUUID(), bon, { id })
    expect((await tableau()).semaines[0].commandes[0].bons).toMatchObject([{ id: premier.id, statut: 'brouillon' }])
    await expect(creerDocument(userId, randomUUID(), bon, { id })).rejects.toThrow(/déjà livré ou sur un bon/)
    // Brouillon supprimé : la commande peut en préparer un autre.
    await supprimerBrouillon(userId, premier.id)
    expect((await tableau()).semaines[0].commandes[0].bons).toEqual([])
    const second = await creerDocument(userId, randomUUID(), bon, { id })
    await agirSurDocument(userId, second.id, 'emettre')
    await agirSurDocument(userId, second.id, 'livrer', jourDans(0))
    expect((await tableau()).semaines).toEqual([])
    expect(await passees()).toMatchObject([{ id, statut: 'livree', bons: [{ id: second.id, statut: 'livre' }] }])
    expect((await prisma.recolte.findUniqueOrThrow({ where: { id: lot.id } })).stockDisponibleCommercial).toBe(8)
    // La commande d'une autre exploitation ne se rattache pas.
    await expect(creerDocument(randomUUID(), randomUUID(), bon, { id })).rejects.toThrow(/introuvable/)
  })

  it('refuse une saisie incomplète et tout ce qui vient d’une autre exploitation', async () => {
    expect((await (await creer(appel('POST', contenu({ clientId: undefined })))).json()).error).toBe('Choisissez un client')
    for (const faux of [{ lignes: [{ especeId, produit: '', unite: 'kg' }] }, { dateLivraison: '2027-02-30' }, { lignes: [] }, { lignes: [{ especeId, produit: '', quantite: 0, unite: 'kg' }] }, { lignes: [{ especeId: null, produit: ' ', quantite: 1, unite: 'kg' }] }]) {
      const r = await creer(appel('POST', contenu(faux)))
      expect(r.status).toBe(400)
      expect((await r.json()).error).toMatch(/^[A-ZÀ-Ý]/)
    }
    const id = await commander()
    const voisin = randomUUID()
    await prisma.user.create({ data: { id: voisin, email: `${voisin}@example.invalid` } })
    identite.userId = voisin
    expect((await lire(appel('GET'), de(id))).status).toBe(404)
    expect((await changer(appel('PATCH', { statut: 'annulee' }), de(id))).status).toBe(404)
    expect((await creer(appel('POST', contenu()))).status).toBe(400)
    const sien = (await prisma.client.create({ data: { userId: voisin, nom: 'Autre' } })).id
    // Espèce privée d'un autre compte : traitée comme inexistante.
    expect((await creer(appel('POST', contenu({ clientId: sien })))).status).toBe(400)
    expect(await prisma.commandeClient.count({ where: { userId: voisin } })).toBe(0)
  })

  it('garde le nom du client supprimé, et suit la sauvegarde du compte', async () => {
    await exploitation()
    const id = await commander()
    const lot = await lotDe(5)
    await mettreDeCote(id, [{ recolteId: lot.id, quantite: 4, caisse: 'C2' }])
    await creerDocument(userId, randomUUID(), bonDuLot(2, lot.id), { id })
    const sauvegarde = await exportAccount(userId)
    await prisma.client.delete({ where: { id: clientId } })
    expect((await (await lire(appel('GET'), de(id))).json()).data).toMatchObject({ clientId: null, clientNom: 'Restaurant fictif' })

    // Reprise sur une autre instance : l'original n'y est pas.
    await prisma.user.delete({ where: { id: userId } })
    await prisma.espece.deleteMany({ where: { id: especeId } })
    const copie = randomUUID()
    await prisma.user.create({ data: { id: copie, email: `${copie}@example.invalid` } })
    await importAccount(copie, JSON.parse(JSON.stringify(sauvegarde)))
    const reprise = await prisma.commandeClient.findFirstOrThrow({ where: { userId: copie }, include: { lignes: true, client: true, bons: { include: { lignes: true } }, affectations: { include: { recolte: true } } } })
    expect(reprise.client).toMatchObject({ userId: copie, nom: 'Restaurant fictif' })
    expect(reprise.lignes).toMatchObject([{ produit: 'Navet', quantite: 12, unite: 'kg' }])
    // Le bon et le lot mis de côté suivent, vers le lot repris.
    expect(reprise.affectations).toMatchObject([{ quantite: 4, caisse: 'C2', recolte: { userId: copie, quantite: 5 } }])
    expect(reprise.bons).toMatchObject([{ userId: copie, lignes: [{ articleStockId: String(reprise.affectations[0].recolteId) }] }])
  })
})
