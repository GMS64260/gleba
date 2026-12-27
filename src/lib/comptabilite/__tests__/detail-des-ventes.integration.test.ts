/**
 * Une commande en ligne garde le détail de ce qu'elle a vendu, sur PostgreSQL :
 * - FB-D562BL : chaque produit crédite son compte de vente au FEC, au lieu du
 *   seul compte de la catégorie majoritaire (ou du 708000 à égalité) ;
 * - FB-UT1F3P : changer la catégorie d'un produit ne déplace plus les recettes
 *   passées d'un atelier à l'autre ; elle vaut pour les ventes suivantes.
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
import { GET as fecRoute } from '@/app/api/comptabilite/export/fec/route'
import { GET as revenusRoute } from '@/app/api/comptabilite/revenus/route'
import { tauxFiges } from '@/lib/__tests__/helpers/taux-figes'
import { annulerCommandeBoutique, livrerCommandeBoutique } from '@/lib/commande-boutique'
import { chargerRevenusCultures } from '@/lib/comptabilite/revenus-cultures'

const url = process.env.DATABASE_URL
const active = !!url && url === process.env.TEST_DATABASE_URL && new URL(url).pathname === '/gleba_tests'

describe.skipIf(!active)('détail d’une vente en ligne', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-24T10:00:00.000Z') }) })
  afterEach(() => { vi.useRealTimers() })
  afterAll(async () => { await prisma.$disconnect() })

  async function ferme() {
    const userId = randomUUID(); identite.userId = userId
    await prisma.user.create({ data: { id: userId, email: `${userId}@example.invalid` } })
    await prisma.exploitation.create({ data: { userId, raisonSociale: 'Ferme fictive', formeJuridique: 'EI', regimeFiscal: 'reel-simplifie', regimeTva: 'reel-normal', territoire: 'METROPOLE', devise: 'EUR', siren: '000000000', adresseSiege: '1 rue fictive', codePostal: '64000', ville: 'Essai', emailContact: 'qa@example.invalid' } })
    const boutique = await prisma.boutique.create({ data: { userId, slug: `ferme-${userId}`, nom: 'Ferme fictive', active: true } })
    const produit = (nom: string, categorie: string | null, extra: object = {}) =>
      prisma.produitBoutique.create({ data: { userId, boutiqueId: boutique.id, nom, prix: 1, unite: 'kg', categorie, stockDispo: 50, ...extra } })
    let n = 0
    /** Commande livrée à 5,5 %, une ligne par produit au total donné. */
    const livrer = async (articles: Array<[produitId: number, total: number, quantite?: number]>) => {
      const produits = new Map((await prisma.produitBoutique.findMany({ where: { userId } })).map((p) => [p.id, p]))
      // Comme la vraie commande : les litres de lait cru se figent sur la ligne.
      const lignes = articles.map(([id, total, quantite = 1]) => ({ produitId: id, nom: produits.get(id)!.nom, unite: 'kg', quantite, prixUnitaire: total / quantite, total, laitCruLitres: produits.get(id)!.laitCruLitres }))
      const { id } = await prisma.commandeBoutique.create({ data: { userId, boutiqueId: boutique.id, numero: `CMD-${++n}`, clientNom: 'Client fictif', clientEmail: 'client@example.invalid', statut: 'confirmee', createdAt: new Date(),
        total: Math.round(lignes.reduce((s, l) => s + l.total, 0) * 100) / 100, lignes: { create: lignes },
        ...tauxFiges(lignes.map((l) => ({ ...l, categorie: produits.get(l.produitId)!.categorie })), 'reel-normal', 5.5) } })
      const { venteManuelleId } = await prisma.$transaction((tx) => livrerCommandeBoutique(id, tx), { timeout: 30_000 })
      return { id, venteId: venteManuelleId }
    }
    const annuler = (id: number) => prisma.$transaction((tx) => annulerCommandeBoutique(id, 'Annulé', tx), { timeout: 30_000 })
    const classer = (id: number, categorie: string) => prisma.produitBoutique.update({ where: { id }, data: { categorie } })
    /** Écritures du FEC par compte, en centimes ; crédit positif, débit négatif. */
    const fec = async (annee = 2026, piece?: string) => {
      const r = await fecRoute(new NextRequest(`http://localhost/api/comptabilite/export/fec?exercice=${annee}`))
      const texte = await r.text()
      expect(r.status, texte.slice(0, 300)).toBe(200)
      const [entete, ...lignes] = texte.replace(/^\uFEFF/, '').trim().split(/\r?\n/).map((l) => l.split('\t'))
      const lu = (l: string[], nom: string) => l[entete.indexOf(nom)]
      const centimes = (texteMontant: string) => Math.round(Number(texteMontant.replace(',', '.')) * 100)
      return lignes.filter((l) => !piece || lu(l, 'PieceRef') === piece)
        .map((l) => [lu(l, 'CompteNum'), centimes(lu(l, 'Credit')) - centimes(lu(l, 'Debit'))] as const)
        .sort(([a], [b]) => a.localeCompare(b))
    }
    const parAtelier = async (annee = 2026) => {
      const r = await revenusRoute(new NextRequest(`http://localhost/api/comptabilite/revenus?year=${annee}`))
      const json = await r.json()
      expect(r.status, JSON.stringify(json)).toBe(200)
      return json.stats.parModule as Record<string, number>
    }
    const detail = (venteId: number) => prisma.ligneVenteManuelle.findMany({ where: { venteId }, orderBy: { ordre: 'asc' }, select: { ordre: true, atelier: true, categorie: true, tauxTVA: true, montantHT: true, montantTVA: true, montantTTC: true } })
    return { userId, produit, livrer, annuler, classer, fec, parAtelier, detail }
  }

  /** Carottes 6,33 € et pommes 4,22 €, à 5,5 %, sans stock relié. */
  async function panier() {
    const f = await ferme()
    const carottes = await f.produit('Carottes', 'legumes'), pommes = await f.produit('Pommes', 'fruits')
    return { ...f, carottes, pommes, commande: await f.livrer([[carottes.id, 6.33], [pommes.id, 4.22]]) }
  }

  it('FB-D562BL : chaque produit crédite son compte, une seule créance et la même TVA', async () => {
    const f = await panier()
    expect(await f.fec()).toEqual([['411000', -1055], ['445700', 55], ['701100', 600], ['701200', 400]])
    expect(await f.detail(f.commande.venteId)).toEqual([
      { ordre: 0, atelier: 'potager', categorie: 'legumes', tauxTVA: 5.5, montantHT: 6, montantTVA: 0.33, montantTTC: 6.33 },
      { ordre: 1, atelier: 'verger', categorie: 'fruits', tauxTVA: 5.5, montantHT: 4, montantTVA: 0.22, montantTTC: 4.22 },
    ])
    // La catégorie de la vente, elle, reste celle du produit majoritaire.
    expect(await prisma.venteManuelle.findUnique({ where: { id: f.commande.venteId }, select: { categorie: true, montant: true, montantHT: true, montantTVA: true } }))
      .toEqual({ categorie: 'legumes', montant: 10.55, montantHT: 10, montantTVA: 0.55 })
  })

  it('FB-D562BL : l’annulation, l’année suivante, reprend les mêmes comptes en sens inverse', async () => {
    const f = await panier()
    vi.setSystemTime(new Date('2027-01-05T10:00:00.000Z'))
    await f.annuler(f.commande.id)
    // Le catalogue a changé entre la vente et l'annulation : rien ne bouge.
    await f.classer(f.pommes.id, 'legumes')
    expect(await f.fec(2027)).toEqual([['411000', 1055], ['445700', -55], ['701100', -600], ['701200', -400]])
    expect(await f.fec(2026)).toEqual([['411000', -1055], ['445700', 55], ['701100', 600], ['701200', 400]])
  })

  it('FB-D562BL : un panier à parts égales ne part plus au 708000', async () => {
    const f = await ferme()
    const [carottes, pommes, oeufs] = [await f.produit('Carottes', 'legumes'), await f.produit('Pommes', 'fruits'), await f.produit('Œufs', 'oeufs')]
    await f.livrer([[carottes.id, 2.11], [pommes.id, 2.11], [oeufs.id, 2.11]])
    expect(await f.fec()).toEqual([['411000', -633], ['445700', 33], ['701100', 200], ['701200', 200], ['701300', 200]])
  })

  it('FB-D562BL : récolte publiée et lait cru se classent sans catégorie, le reste au 708000', async () => {
    const f = await ferme()
    const espece = await prisma.espece.create({ data: { id: `Radis-${f.userId}`, nom: 'Radis', type: 'legume', rendement: 2, uniteRendement: 'kg_m2', userId: f.userId } })
    const culture = await prisma.culture.create({ data: { userId: f.userId, especeId: espece.id, annee: 2026 } })
    const recolte = await prisma.recolte.create({ data: { userId: f.userId, especeId: espece.id, cultureId: culture.id, date: new Date('2026-12-20T00:00:00Z'), quantite: 10, unite: 'kg', statut: 'en_stock' } })
    const radis = await f.produit('Radis', null, { recolteId: recolte.id, stockDispo: 5 })
    const lait = await f.produit('Bouteille', 'autre', { laitCruLitres: 1 }), tablier = await f.produit('Tablier', null)
    const { venteId } = await f.livrer([[radis.id, 4.22, 2], [lait.id, 2.11], [tablier.id, 1.06]])
    expect((await f.detail(venteId)).map((l) => [l.atelier, l.categorie])).toEqual([['potager', 'legumes'], ['elevage', 'transformations'], ['autre', 'autre']])
    expect(await f.fec()).toEqual([['411000', -739], ['445700', 39], ['701100', 400], ['701500', 200], ['708000', 100]])
    expect((await chargerRevenusCultures(f.userId, new Date(2026, 0, 1), new Date(2026, 11, 31, 23, 59, 59))).get(culture.id)).toEqual({ revenus: 4.22, quantiteVendueParUnite: { kg: 2 } })
  })

  it('FB-UT1F3P : changer la catégorie ne déplace pas la recette passée, la vente suivante la prend', async () => {
    const f = await panier()
    expect(await f.parAtelier()).toEqual({ potager: 6.33, verger: 4.22, elevage: 0, autre: 0 })
    await f.classer(f.pommes.id, 'legumes')
    expect(await f.parAtelier()).toEqual({ potager: 6.33, verger: 4.22, elevage: 0, autre: 0 })
    expect(await f.fec()).toEqual([['411000', -1055], ['445700', 55], ['701100', 600], ['701200', 400]])
    await f.livrer([[f.pommes.id, 4.22]])
    expect(await f.parAtelier()).toEqual({ potager: 10.55, verger: 4.22, elevage: 0, autre: 0 })

    // L'annulation retire à chaque atelier la part que sa vente lui avait donnée.
    vi.setSystemTime(new Date('2027-01-05T10:00:00.000Z'))
    await f.annuler(f.commande.id)
    expect(await f.parAtelier(2027)).toEqual({ potager: -6.33, verger: -4.22, elevage: 0, autre: 0 })
  })

  it('une vente d’avant le détail se lit comme avant, d’après la commande', async () => {
    const f = await panier()
    await prisma.ligneVenteManuelle.deleteMany({ where: { venteId: f.commande.venteId } })
    expect(await f.parAtelier()).toEqual({ potager: 6.33, verger: 4.22, elevage: 0, autre: 0 })
    expect(await f.fec()).toEqual([['411000', -1055], ['445700', 55], ['701100', 1000]])
  })
})
