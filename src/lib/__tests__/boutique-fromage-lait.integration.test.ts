/**
 * Boutique reliée au fromage de la cave et au lait cru (revue du 2026-12-19),
 * sur PostgreSQL : sortie des lots du plus ancien au plus récent, lot au lait
 * écarté jamais servi, retour à l'annulation, une seule recette, reprise dans
 * Économie du lait et dans le bilan du lait sans seconde vente.
 *
 * Base jetable uniquement : DATABASE_URL = TEST_DATABASE_URL (base
 * `gleba_tests`), sinon la suite est ignorée.
 */
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/abonnement/serveur', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/lib/abonnement/serveur')>(), serviceAutorise: async () => true,
}))
vi.mock('@/lib/mail', () => ({
  sendMail: vi.fn(),
  statutNotifiableClient: () => true,
  commandeStatutClientEmail: () => ({ subject: 'Synthétique', html: '' }),
  commandeBoutiqueEmail: () => ({ subject: 'Synthétique', html: '' }),
  commandeClientConfirmationEmail: () => ({ subject: 'Synthétique', html: '' }),
}))
import prisma from '@/lib/prisma'
import { annulerCommandeBoutique, confirmCommandeBoutique, ErreurCommandeBoutique, livrerCommandeBoutique } from '@/lib/commande-boutique'
import { ErreurStockLie } from '@/lib/boutique/stock-lie'
import { chargerStocksLies, listerStocksLiables, relierProduitAuStock } from '@/lib/boutique/stock-lie-disponible'
import { declarerLaitCruProduit } from '@/lib/boutique/lait-cru'
import { chargerVentesFromage } from '@/lib/elevage/ventes-fromage'
import { chargerBilanLait, jourParis } from '@/lib/elevage/bilan-lait'

const url = process.env.DATABASE_URL
const active = !!url && url === process.env.TEST_DATABASE_URL && new URL(url).pathname === '/gleba_tests'
const ilYa = (jours: number) => new Date(Date.now() - jours * 24 * 3600 * 1000)

describe.skipIf(!active)('boutique : fromage de la cave et lait cru', () => {
  beforeAll(() => { process.env.GLEBA_ABONNEMENTS_ACTIFS = 'false' })
  afterAll(async () => { await prisma.$disconnect() })

  async function ferme() {
    const userId = randomUUID()
    await prisma.user.create({ data: { id: userId, email: `${userId}@example.invalid` } })
    await prisma.exploitation.create({ data: { userId, raisonSociale: 'Ferme synthétique fromage', formeJuridique: 'EI', regimeFiscal: 'micro-BA', regimeTva: 'franchise-293b', territoire: 'METROPOLE', devise: 'EUR', adresseSiege: '1 rue de test', codePostal: '64000', ville: 'Ville test', emailContact: 'qa@example.invalid' } })
    const boutique = await prisma.boutique.create({ data: { userId, slug: randomUUID(), nom: 'Boutique synthétique', active: true } })
    const tomme = await prisma.produitBoutique.create({ data: { userId, boutiqueId: boutique.id, nom: 'Tomme synthétique', prix: 10, tauxTVA: 5.5, unite: 'pièce', categorie: 'transformations' } })
    const lait = await prisma.produitBoutique.create({ data: { userId, boutiqueId: boutique.id, nom: 'Bouteille synthétique', prix: 2, tauxTVA: 5.5, unite: 'bouteille', categorie: 'autre', stockDispo: 10 } })
    const lot = (nbPieces: number, jours: number) => prisma.lotFromage.create({ data: { userId, numeroLot: randomUUID(), dateFabrication: ilYa(jours), typeFromage: 'Tomme', volumeLaitUtiliseL: 6, nbPieces, poidsTotalKg: nbPieces * 0.3, etat: 'pret' } })
    let n = 0
    const commande = async (produitId: number, quantite: number) => {
      const p = await prisma.produitBoutique.findUniqueOrThrow({ where: { id: produitId } })
      return prisma.commandeBoutique.create({ data: {
        userId, boutiqueId: boutique.id, numero: `CMD-F-${++n}`, clientNom: 'Client synthétique', clientEmail: 'client@example.invalid', total: p.prix * quantite,
        lignes: { create: [{ produitId: p.id, nom: p.nom, prixUnitaire: p.prix, unite: p.unite, quantite, total: p.prix * quantite,
          stockLieType: p.stockLieType, stockLieRef: p.stockLieRef, stockLieConditionnement: p.stockLieConditionnement, stockLieMode: p.stockLieType ? p.stockLieMode : null, laitCruLitres: p.stockLieType ? null : p.laitCruLitres }] },
      } })
    }
    const pieces = async (lotId: string) => {
      const l = await prisma.lotFromage.findUniqueOrThrow({ where: { id: lotId }, select: { nbPieces: true, etat: true, mouvements: { select: { nbPieces: true } } } })
      return { restant: l.nbPieces - l.mouvements.reduce((s, m) => s + m.nbPieces, 0), etat: l.etat }
    }
    // Une traite se rattache à un animal ou à un lot (contrainte de la base).
    const traite = async (o: { date: Date; quantiteLitres: number; ecarteAttente?: boolean; lotFromageId?: string }) => {
      const especeAnimaleId = `fictive-${userId}`
      await prisma.especeAnimale.upsert({ where: { id: especeAnimaleId }, update: {}, create: { id: especeAnimaleId, nom: `Espèce laitière fictive ${userId}`, type: 'ruminant', production: 'lait', userId } })
      const troupeau = await prisma.lotAnimaux.create({ data: { userId, especeAnimaleId, nom: 'Troupeau fictif', quantiteInitiale: 5, quantiteActuelle: 5 } })
      return prisma.collecteLait.create({ data: { userId, traite: 'Matin', lotId: troupeau.id, ...o } })
    }
    const relier = (brut: unknown, produitId = tomme.id) => prisma.$transaction((tx) => relierProduitAuStock(tx, userId, produitId, brut), { timeout: 30000 })
    return { userId, boutique, tomme, lait, lot, commande, pieces, relier, traite }
  }

  it('sort les lots du plus ancien au plus récent, une seule recette, et rend tout à l’annulation', async () => {
    const f = await ferme()
    const ancien = await f.lot(1, 10), recent = await f.lot(4, 5)
    expect((await listerStocksLiables(prisma, f.userId)).find((s) => s.type === 'fromage')).toMatchObject({ ref: 'Tomme', unite: 'pièce', disponible: 5 })
    await f.relier({ type: 'fromage', ref: 'Tomme', conditionnement: 1 })
    const c = await f.commande(f.tomme.id, 2)
    expect((await chargerStocksLies(prisma, f.userId)).get('fromage:Tomme')).toMatchObject({ disponible: 5, retenu: 2 })

    await confirmCommandeBoutique(c.id, { modeReglement: 'Espèces' })
    await confirmCommandeBoutique(c.id, { modeReglement: 'Espèces' })
    expect(await f.pieces(ancien.id)).toMatchObject({ restant: 0 })
    expect(await f.pieces(recent.id)).toMatchObject({ restant: 3 })
    expect(await prisma.venteManuelle.count({ where: { userId: f.userId, sourceType: 'commande_boutique' } })).toBe(1)
    expect(await prisma.mouvementStockCommercial.count({ where: { userId: f.userId, commandeBoutiqueId: c.id } })).toBe(2)
    expect((await chargerStocksLies(prisma, f.userId)).get('fromage:Tomme')).toMatchObject({ disponible: 3, retenu: 0 })

    const ventes = await chargerVentesFromage(f.userId)
    expect(ventes.reduce((s, v) => s + v.prixTotal, 0)).toBe(20)
    expect(ventes.reduce((s, v) => s + v.quantite, 0)).toBe(2)
    // La cave ne charge que les lots qui ont encore des pièces : le lot récent
    // ne reçoit que SA part de la ligne, pas celle du lot ancien, vidé.
    const cave = await chargerVentesFromage(f.userId, undefined, { lotIds: [recent.id] })
    expect(cave.reduce((s, v) => s + v.prixTotal, 0)).toBe(10)
    expect(cave.reduce((s, v) => s + v.quantite, 0)).toBe(1)

    await livrerCommandeBoutique(c.id)
    expect(await f.pieces(recent.id)).toMatchObject({ restant: 3 })
    expect(await prisma.mouvementStockCommercial.count({ where: { userId: f.userId, commandeBoutiqueId: c.id } })).toBe(2)

    await annulerCommandeBoutique(c.id)
    expect(await f.pieces(ancien.id)).toMatchObject({ restant: 1 })
    expect(await f.pieces(recent.id)).toMatchObject({ restant: 4 })
    const apres = await chargerVentesFromage(f.userId)
    expect(apres.reduce((s, v) => s + v.prixTotal, 0)).toBe(0)
    expect(apres.reduce((s, v) => s + v.quantite, 0)).toBe(0)
  })

  it('ne sert jamais un lot au lait écarté et refuse la livraison que le reste ne couvre pas', async () => {
    const f = await ferme()
    const sain = await f.lot(1, 10), douteux = await f.lot(4, 5)
    await f.traite({ date: ilYa(6), quantiteLitres: 10, ecarteAttente: true, lotFromageId: douteux.id })
    await f.relier({ type: 'fromage', ref: 'Tomme', conditionnement: 1 })
    expect((await chargerStocksLies(prisma, f.userId)).get('fromage:Tomme')).toMatchObject({ disponible: 1 })
    const c = await f.commande(f.tomme.id, 2)
    // Le paiement n'est jamais refusé pour une question de stock : la ligne reste à sortir, entière.
    await confirmCommandeBoutique(c.id, { modeReglement: 'Espèces' })
    expect(await f.pieces(sain.id)).toMatchObject({ restant: 1 })
    expect(await f.pieces(douteux.id)).toMatchObject({ restant: 4 })
    await expect(livrerCommandeBoutique(c.id)).rejects.toBeInstanceOf(ErreurCommandeBoutique)
    expect(await prisma.mouvementStockCommercial.count({ where: { userId: f.userId, commandeBoutiqueId: c.id } })).toBe(0)
  })

  it('refuse un conditionnement fractionné et un produit vendu au poids', async () => {
    const f = await ferme()
    await f.lot(4, 5)
    await expect(f.relier({ type: 'fromage', ref: 'Tomme', conditionnement: 0.5 })).rejects.toBeInstanceOf(ErreurStockLie)
    await expect(f.relier({ type: 'fromage', ref: 'Tomme', conditionnement: 1, mode: 'a_produire' })).rejects.toBeInstanceOf(ErreurStockLie)
    await prisma.produitBoutique.update({ where: { id: f.tomme.id }, data: { unite: 'kg' } })
    await expect(f.relier({ type: 'fromage', ref: 'Tomme', conditionnement: 1 })).rejects.toBeInstanceOf(ErreurStockLie)
  })

  it('compte le lait cru commandé dans le bilan du lait, sans seconde vente, et le retire à l’annulation', async () => {
    const f = await ferme()
    await f.traite({ date: new Date(), quantiteLitres: 10 })
    await prisma.$transaction((tx) => declarerLaitCruProduit(tx, f.userId, f.lait.id, 1))
    await expect(f.relier({ type: 'oeufs', conditionnement: 12 }, f.lait.id)).rejects.toBeInstanceOf(ErreurStockLie)
    const c = await f.commande(f.lait.id, 3)
    const jour = jourParis(new Date())
    expect(await chargerBilanLait(prisma, f.userId, jour, jour)).toMatchObject({ collecte: 10, venduCru: 0 })
    await confirmCommandeBoutique(c.id, { modeReglement: 'Espèces' })
    expect(await chargerBilanLait(prisma, f.userId, jour, jour)).toMatchObject({ collecte: 10, venduCru: 3, nonAffecte: 7 })
    expect(await prisma.venteManuelle.count({ where: { userId: f.userId } })).toBe(1)
    expect(await prisma.venteProduit.count({ where: { userId: f.userId } })).toBe(0)
    await annulerCommandeBoutique(c.id)
    expect(await chargerBilanLait(prisma, f.userId, jour, jour)).toMatchObject({ venduCru: 0, nonAffecte: 10 })
  })
})
