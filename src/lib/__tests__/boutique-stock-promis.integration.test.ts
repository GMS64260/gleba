/**
 * Stock promis à une commande en cours de la boutique, pris par une autre
 * sortie (FB-YZENNB) : bon de livraison, facture directe et vente directe
 * demandent à l'éleveur de trancher, sans rien écrire avant sa réponse.
 *
 * Base jetable uniquement : DATABASE_URL = TEST_DATABASE_URL (base
 * `gleba_tests`), sinon la suite est ignorée.
 */
import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

const compte = vi.hoisted(() => ({ userId: '' }))
vi.mock('@/lib/auth-utils', () => ({ requireAuthApi: async () => ({ error: null, session: { user: { id: compte.userId } } }) }))
import prisma from '@/lib/prisma'
import { GET as stocksRoute } from '@/app/api/comptabilite/documents/stock/route'
import { PATCH as agirRoute } from '@/app/api/comptabilite/documents/[id]/route'
import { POST as facturerRoute } from '@/app/api/comptabilite/factures/route'
import { PATCH as corrigerVenteElevage, POST as vendreRoute } from '@/app/api/elevage/ventes/route'
import { agirSurDocument, creerDocument } from '@/lib/commercial/service'
import { jourParis } from '@/lib/elevage/bilan-lait'

const url = process.env.DATABASE_URL
const active = !!url && url === process.env.TEST_DATABASE_URL && new URL(url).pathname === '/gleba_tests'
const ilYa = (jours: number) => new Date(Date.now() - jours * 24 * 3600 * 1000)

describe.skipIf(!active)('stock promis à la boutique, pris par une autre sortie', () => {
  beforeAll(() => { process.env.GLEBA_ABONNEMENTS_ACTIFS = 'false' })
  afterAll(async () => { await prisma.$disconnect() })

  async function ferme() {
    const userId = randomUUID()
    await prisma.user.create({ data: { id: userId, email: `${userId}@example.invalid` } })
    await prisma.exploitation.create({ data: { userId, raisonSociale: 'Ferme synthétique stock promis', formeJuridique: 'EI', regimeFiscal: 'micro-BA', regimeTva: 'franchise-293b', territoire: 'METROPOLE', devise: 'EUR', adresseSiege: '1 rue de test', codePostal: '64000', ville: 'Ville test', emailContact: 'qa@example.invalid' } })
    const boutique = await prisma.boutique.create({ data: { userId, slug: randomUUID(), nom: 'Boutique synthétique', active: true } })
    const client = await prisma.client.create({ data: { userId, nom: 'Second client synthétique', adresse: '2 rue de test', codePostal: '64000', ville: 'Ville test' } })
    const lot = (nbPieces: number, jours: number) => prisma.lotFromage.create({ data: { userId, numeroLot: randomUUID(), dateFabrication: ilYa(jours), typeFromage: 'Tomme', volumeLaitUtiliseL: 6, nbPieces, poidsTotalKg: nbPieces * 0.3, etat: 'pret' } })
    const ponte = (quantite: number) => prisma.productionOeuf.create({ data: { userId, quantite, date: ilYa(1) } })
    let n = 0
    const commande = (stockLieType: 'fromage' | 'oeufs', quantite: number, plus: { statut?: string; mode?: string } = {}) => prisma.commandeBoutique.create({ data: {
      userId, boutiqueId: boutique.id, numero: `CMD-P-${++n}`, clientNom: 'Client synthétique', clientEmail: 'client@example.invalid', total: 10 * quantite, statut: plus.statut ?? 'nouvelle',
      lignes: { create: [{ nom: 'Produit synthétique', prixUnitaire: 10, unite: 'pièce', quantite, total: 10 * quantite, stockLieType, stockLieRef: stockLieType === 'fromage' ? 'Tomme' : 'stock', stockLieConditionnement: stockLieType === 'fromage' ? 1 : 12, stockLieMode: plus.mode ?? 'stock' }] },
    } })
    const ligne = (type: 'fromage' | 'oeufs', id: string, quantite: number) => ({ description: 'Article synthétique', quantite, unite: 'pièce', prixUnitaire: 5, tauxTVA: 0, articleStockType: type, articleStockId: id })
    const bon = async (...lignes: Array<ReturnType<typeof ligne>>) => {
      const brouillon = await creerDocument(userId, randomUUID(), {
        type: 'livraison', clientId: client.id, date: jourParis(new Date()), dateValidite: null, dateLivraison: null,
        objet: 'Bon synthétique', notes: '', categorieOperation: 'biens', adresseLivraison: '', lignes,
      })
      return agirSurDocument(userId, brouillon.id, 'emettre')
    }
    const appeler = async (route: (r: NextRequest) => Promise<Response>, method: string, corps: unknown) => {
      compte.userId = userId
      const r = await route(new NextRequest('http://localhost/api/essai', { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corps) }))
      return { statut: r.status, json: await r.json() }
    }
    const livrer = (id: string, confirmer = false) => appeler((r) => agirRoute(r, { params: Promise.resolve({ id }) }), 'PATCH', { action: 'livrer', dateLivraison: jourParis(new Date()), ...(confirmer ? { confirmerStockPromis: true } : {}) })
    const mouvements = () => Promise.all([prisma.mouvementStockCommercial.count({ where: { userId } }), prisma.mouvementFromage.count({ where: { userId } }), prisma.mouvementStockOeuf.count({ where: { userId } })])
    return { userId, client, lot, ponte, commande, ligne, bon, appeler, livrer, mouvements }
  }

  it('un bon pour un second client ne prend pas la seule tomme promise sans confirmation', async () => {
    const f = await ferme()
    const lot = await f.lot(1, 10)
    const c = await f.commande('fromage', 1)
    const b = await f.bon(f.ligne('fromage', lot.id, 1))
    const refus = await f.livrer(b.id)
    expect(refus.statut).toBe(422)
    expect(refus.json).toMatchObject({ code: 'STOCK_PROMIS_BOUTIQUE', details: { commandes: [c.numero], stocks: [{ cle: 'fromage:Tomme', promis: 1, reste: 0 }] } })
    expect(refus.json.error).toContain(c.numero)
    expect(refus.json.error).toContain('Tomme')
    // Rien n'est écrit avant la réponse de l'éleveur.
    expect(await f.mouvements()).toEqual([0, 0, 0])
    expect((await prisma.documentCommercial.findUniqueOrThrow({ where: { id: b.id } })).statut).toBe('emis')
    const confirme = await f.livrer(b.id, true)
    expect(confirme.statut).toBe(200)
    expect(await f.mouvements()).toEqual([1, 1, 0])
  })

  it('un autre lot qui couvre la commande suffit ; un lot au lait écarté, jamais servi en ligne, ne compte pas', async () => {
    const f = await ferme()
    const ancien = await f.lot(1, 10), recent = await f.lot(1, 5)
    await f.commande('fromage', 1)
    expect((await f.livrer((await f.bon(f.ligne('fromage', ancien.id, 1))).id)).statut).toBe(200)

    const g = await ferme()
    const sain = await g.lot(1, 10), ecarte = await g.lot(1, 5)
    const especeAnimaleId = `fictive-${g.userId}`
    await prisma.especeAnimale.create({ data: { id: especeAnimaleId, nom: `Espèce laitière fictive ${g.userId}`, type: 'ruminant', production: 'lait', userId: g.userId } })
    const troupeau = await prisma.lotAnimaux.create({ data: { userId: g.userId, especeAnimaleId, nom: 'Troupeau fictif', quantiteInitiale: 5, quantiteActuelle: 5 } })
    await prisma.collecteLait.create({ data: { userId: g.userId, traite: 'Matin', lotId: troupeau.id, date: ilYa(6), quantiteLitres: 10, ecarteAttente: true, lotFromageId: ecarte.id } })
    await g.commande('fromage', 1)
    expect(await g.livrer((await g.bon(g.ligne('fromage', sain.id, 1))).id)).toMatchObject({ statut: 422, json: { code: 'STOCK_PROMIS_BOUTIQUE' } })
    expect(recent.id).toBeTruthy()
  })

  it('les œufs non promis se livrent sans question, les autres après confirmation', async () => {
    const f = await ferme()
    await f.ponte(24)
    await f.commande('oeufs', 1)
    expect((await f.livrer((await f.bon(f.ligne('oeufs', 'stock', 12))).id)).statut).toBe(200)
    const second = await f.bon(f.ligne('oeufs', 'stock', 5))
    expect(await f.livrer(second.id)).toMatchObject({ statut: 422, json: { details: { stocks: [{ cle: 'oeufs:stock', promis: 12, reste: 7 }] } } })
    expect((await f.livrer(second.id, true)).statut).toBe(200)
  })

  it('ni une commande à produire, livrée ou annulée, ni un stock déjà vide ne posent de question', async () => {
    const f = await ferme()
    await f.ponte(12)
    await f.commande('oeufs', 1, { mode: 'a_produire' })
    await f.commande('oeufs', 1, { statut: 'livree' })
    await f.commande('oeufs', 1, { statut: 'annulee' })
    await f.commande('fromage', 1)
    expect((await f.livrer((await f.bon(f.ligne('oeufs', 'stock', 12))).id)).statut).toBe(200)
  })

  it('une sortie que le stock ne couvre pas est refusée, sans question préalable', async () => {
    const f = await ferme()
    const lot = await f.lot(1, 10)
    await f.commande('fromage', 1)
    const refus = await f.livrer((await f.bon(f.ligne('fromage', lot.id, 1), f.ligne('fromage', lot.id, 1))).id).catch((e: Error) => ({ statut: 0, json: { error: e.message, code: undefined } }))
    expect(refus.json.code).toBeUndefined()
    expect(refus.json.error).toMatch(/insuffisant/)
  })

  it('une facture directe demande la même confirmation, sans consommer de numéro', async () => {
    const f = await ferme()
    const lot = await f.lot(1, 10)
    await f.commande('fromage', 1)
    const l = { ...f.ligne('fromage', lot.id, 1), montantHT: 5, montantTVA: 0, montantTTC: 5 }
    const facture = { type: 'facture', statut: 'emise', clientId: f.client.id, clientNom: 'Second client synthétique', date: jourParis(new Date()), dateEcheance: jourParis(new Date()), objet: 'Facture synthétique', totalHT: 5, totalTVA: 0, totalTTC: 5, cleCreationStock: randomUUID(), lignes: [l] }
    const refus = await f.appeler(facturerRoute, 'POST', facture)
    expect(refus).toMatchObject({ statut: 422, json: { code: 'STOCK_PROMIS_BOUTIQUE' } })
    expect(await prisma.facture.count({ where: { userId: f.userId } })).toBe(0)
    const confirmee = await f.appeler(facturerRoute, 'POST', { ...facture, confirmerStockPromis: true })
    expect(confirmee.statut).toBe(201)
    expect(confirmee.json.data.numero).toMatch(/0*1$/)
  })

  it('une vente directe de l’élevage demande la même confirmation', async () => {
    const f = await ferme()
    const lot = await f.lot(1, 10)
    await f.commande('fromage', 1)
    const vente = { date: jourParis(new Date()), type: 'fromage', description: 'Tomme synthétique', quantite: 1, unite: 'pièce', prixUnitaire: 5, lotFromageId: lot.id, paye: true, modeReglement: 'Espèces' }
    expect(await f.appeler(vendreRoute, 'POST', vente)).toMatchObject({ statut: 422, json: { code: 'STOCK_PROMIS_BOUTIQUE' } })
    expect(await prisma.venteProduit.count({ where: { userId: f.userId } })).toBe(0)
    expect(await prisma.venteManuelle.count({ where: { userId: f.userId } })).toBe(0)
    expect((await f.appeler(vendreRoute, 'POST', { ...vente, confirmerStockPromis: true })).statut).toBe(201)
  })

  it('augmenter une vente directe déjà saisie demande la même confirmation ; la réduire, jamais', async () => {
    const f = await ferme()
    await f.ponte(24)
    await f.commande('oeufs', 1)
    const creee = await f.appeler(vendreRoute, 'POST', { type: 'oeufs', quantite: 6, unite: 'unité', prixUnitaire: 0.4, date: jourParis(new Date()) })
    expect(creee.statut, JSON.stringify(creee.json)).toBe(201)
    const corriger = (corps: object) => f.appeler(corrigerVenteElevage, 'PATCH', { id: creee.json.data.id, ...corps })
    expect(await corriger({ quantite: 18 })).toMatchObject({ statut: 422, json: { code: 'STOCK_PROMIS_BOUTIQUE', details: { stocks: [{ cle: 'oeufs:stock', promis: 12, reste: 6 }] } } })
    expect((await prisma.venteProduit.findUniqueOrThrow({ where: { id: creee.json.data.id } })).quantite).toBe(6)
    expect((await corriger({ quantite: 18, confirmerStockPromis: true })).statut).toBe(200)
    expect((await corriger({ client: 'Voisin synthétique' })).statut).toBe(200)
    expect((await corriger({ quantite: 12 })).statut).toBe(200)
  })

  it('le choix du stock d’un bon dit ce qui est promis à la boutique', async () => {
    const f = await ferme()
    const lot = await f.lot(3, 10)
    await f.ponte(24)
    await f.commande('fromage', 2)
    compte.userId = f.userId
    const { data } = await (await stocksRoute(new NextRequest('http://localhost/api/comptabilite/documents/stock'))).json() as { data: Array<{ type: string; id: string; avertissements?: string[] }> }
    expect(data.find((a) => a.id === lot.id)?.avertissements).toEqual(['Promis à la boutique : 2 pièces, tous lots de Tomme confondus.'])
    expect(data.find((a) => a.type === 'oeufs')?.avertissements ?? []).toEqual([])
  })
})
