/**
 * Une vente en ligne revient à ses ateliers et à ses cultures (revue du
 * 2026-12-24, FB-K0MBA3), sur PostgreSQL : un panier qui mêle deux cultures,
 * des pommes, des œufs et un produit libre n'a qu'une écriture ; coûts de
 * production, Transactions et détail par source la répartissent pareil, et son
 * annulation les débite à sa date.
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
import { POST as reglerRoute } from '@/app/api/comptabilite/reglements/route'
import { GET as revenusRoute } from '@/app/api/comptabilite/revenus/route'
import { GET as sourcesRoute } from '@/app/api/comptabilite/sources/route'
import { PATCH as corrigerVente } from '@/app/api/comptabilite/ventes-manuelles/route'
import { annulerCommandeBoutique, livrerCommandeBoutique } from '@/lib/commande-boutique'
import { computeCoutsProduction } from '@/lib/comptabilite/couts-production'
import { chargerRevenusCultures } from '@/lib/comptabilite/revenus-cultures'
import { invalidateKpi } from '@/lib/kpi/cache'
import { tauxFiges } from './helpers/taux-figes'

const url = process.env.DATABASE_URL
const active = !!url && url === process.env.TEST_DATABASE_URL && new URL(url).pathname === '/gleba_tests'
const annee = (a: number) => [new Date(a, 0, 1), new Date(a, 11, 31, 23, 59, 59, 999)] as const
type Article = { produit: { id: number; nom: string; unite: string; prix: number; categorie: string | null }; quantite: number }

describe.skipIf(!active)('vente en ligne : ateliers et cultures', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-24T10:00:00.000Z') }) })
  afterEach(() => { vi.useRealTimers() })
  afterAll(async () => { await prisma.$disconnect() })

  async function ferme() {
    const userId = randomUUID(); identite.userId = userId
    await prisma.user.create({ data: { id: userId, email: `${userId}@example.invalid` } })
    await prisma.exploitation.create({ data: { userId, raisonSociale: 'Ferme fictive', formeJuridique: 'EI', regimeFiscal: 'micro-BA', regimeTva: 'franchise-293b', territoire: 'METROPOLE', devise: 'EUR', adresseSiege: '1 rue fictive', codePostal: '64000', ville: 'Essai', emailContact: 'qa@example.invalid' } })
    const boutique = await prisma.boutique.create({ data: { userId, slug: `ferme-${userId}`, nom: 'Ferme fictive', active: true } })
    const culture = async (nom: string, unite: 'kg' | 'piece') => {
      const espece = await prisma.espece.create({ data: { id: `${nom}-${userId}`, nom, type: 'legume', rendement: 2, uniteRendement: unite === 'kg' ? 'kg_m2' : 'pieces_m2', userId } })
      const c = await prisma.culture.create({ data: { userId, especeId: espece.id, annee: 2026 } })
      const recolte = await prisma.recolte.create({ data: { userId, especeId: espece.id, cultureId: c.id, date: new Date('2026-12-20T00:00:00Z'), quantite: 10, unite, statut: 'en_stock' } })
      return { id: c.id, recolteId: recolte.id }
    }
    const produit = (nom: string, prix: number, unite: string, categorie: string, extra: object = {}) =>
      prisma.produitBoutique.create({ data: { userId, boutiqueId: boutique.id, nom, prix, unite, categorie, stockDispo: 5, ...extra } })
    let n = 0
    const livrer = async (articles: Article[]) => {
      const lignes = articles.map(({ produit: p, quantite }) => ({ produitId: p.id, nom: p.nom, unite: p.unite, quantite, prixUnitaire: p.prix, total: Math.round(p.prix * quantite * 100) / 100 }))
      const { id } = await prisma.commandeBoutique.create({ data: { userId, boutiqueId: boutique.id, numero: `CMD-${++n}`, clientNom: 'Client fictif', clientEmail: 'client@example.invalid', statut: 'confirmee', createdAt: new Date(),
        total: Math.round(lignes.reduce((s, l) => s + l.total, 0) * 100) / 100, lignes: { create: lignes },
        ...tauxFiges(lignes.map((l, i) => ({ ...l, categorie: articles[i].produit.categorie })), 'franchise-293b', 0) } })
      await prisma.$transaction((tx) => livrerCommandeBoutique(id, tx), { timeout: 30_000 })
      return id
    }
    const lire = async (route: typeof revenusRoute, chemin: string) => {
      const r = await route(new NextRequest(`http://localhost/api/comptabilite/${chemin}`))
      const corps = await r.json()
      expect(r.status, JSON.stringify(corps)).toBe(200)
      return corps
    }
    return { userId, culture, produit, livrer, lire }
  }

  /** Radis 2 kg (8 €) et laitues 3 pièces (4,50 €) récoltés ici, pommes 2 kg (7 €), œufs (2,40 €), tablier (10 €) : 31,90 €. */
  async function panierMixte() {
    const f = await ferme()
    const radis = await f.culture('Radis', 'kg'), laitue = await f.culture('Laitue', 'piece')
    const commandeId = await f.livrer([
      { produit: await f.produit('Radis', 4, 'kg', 'legumes', { recolteId: radis.recolteId }), quantite: 2 },
      // Rangée en « Fruits » par le vendeur : la récolte publiée la garde au maraîchage.
      { produit: await f.produit('Laitue', 1.5, 'pièce', 'fruits', { recolteId: laitue.recolteId }), quantite: 3 },
      { produit: await f.produit('Pommes', 3.5, 'kg', 'fruits'), quantite: 2 },
      { produit: await f.produit('Œufs x6', 2.4, 'boîte', 'oeufs'), quantite: 1 },
      { produit: await f.produit('Tablier', 10, 'pièce', 'autre'), quantite: 1 },
    ])
    invalidateKpi(f.userId)
    return { ...f, radis, laitue, commandeId }
  }

  it('crédite chaque culture de ses lignes, sans changer le total de la ferme', async () => {
    const f = await panierMixte()
    expect([...await chargerRevenusCultures(f.userId, ...annee(2026))]).toEqual(expect.arrayContaining([
      [f.radis.id, { revenus: 8, quantiteVendueParUnite: { kg: 2 } }],
      [f.laitue.id, { revenus: 4.5, quantiteVendueParUnite: { piece: 3 } }],
    ]))
    const couts = await computeCoutsProduction(f.userId, 2026)
    expect(couts.totaux.revenus).toBe(31.9)
    expect([couts.parModule.potager.revenus, couts.parModule.verger.revenus, couts.parModule.elevage.revenus]).toEqual([12.5, 7, 2.4])
    expect(couts.parCulture.find((c) => c.cultureId === f.radis.id)).toMatchObject({ revenus: 8, quantiteVendue: 2, prixMoyenUnitaire: 4 })
    expect(couts.totauxEspeces.revenus).toBe(12.5)
  })

  it('Transactions : une seule ligne, la part de chaque atelier, et des totaux filtrés qui s’additionnent', async () => {
    const f = await panierMixte()
    const tous = await f.lire(revenusRoute, 'revenus?year=2026')
    expect(tous.data).toHaveLength(1)
    expect(tous.data[0]).toMatchObject({ montant: 31.9, module: 'potager', ateliers: [
      { module: 'potager', montant: 12.5 }, { module: 'verger', montant: 7 }, { module: 'elevage', montant: 2.4 }, { module: 'autre', montant: 10 }] })
    expect(tous.data[0]).not.toHaveProperty('montantAtelier')
    expect(tous.stats).toMatchObject({ total: 31.9, count: 1, parModule: { potager: 12.5, verger: 7, elevage: 2.4, autre: 10 } })
    expect(tous.stats.parDevise[0].boutique).toBe(31.9)

    const verger = await f.lire(revenusRoute, 'revenus?year=2026&module=verger')
    expect(verger.data).toEqual([expect.objectContaining({ montant: 31.9, montantAtelier: 7, module: 'verger' })])
    expect(verger.stats).toMatchObject({ total: 7, count: 1, parModule: { potager: 0, verger: 7, elevage: 0, autre: 0 } })
    expect(verger.stats.parCategorie.reduce((s: number, c: { montant: number }) => s + c.montant, 0)).toBe(7)

    const sources = await f.lire(sourcesRoute, 'sources?year=2026')
    expect(sources.sources.map((s: { module: string; source: string; montant: number }) => [s.module, s.source, s.montant])).toEqual([
      ['potager', 'commande_boutique', 12.5], ['autre', 'commande_boutique', 10], ['verger', 'commande_boutique', 7], ['elevage', 'commande_boutique', 2.4]])
    expect(sources.parDevise).toEqual([{ monnaie: 'EUR', total: 31.9 }])
    expect((await f.lire(sourcesRoute, 'sources?year=2026&module=verger')).parDevise).toEqual([{ monnaie: 'EUR', total: 7 }])
  })

  it('annulée l’année suivante : chaque culture et chaque atelier rendent leur part à cette date', async () => {
    const f = await panierMixte()
    vi.setSystemTime(new Date('2027-01-05T10:00:00.000Z'))
    await prisma.$transaction((tx) => annulerCommandeBoutique(f.commandeId, 'Annulé', tx), { timeout: 30_000 })
    invalidateKpi(f.userId)
    const [vendu, rendu] = await Promise.all([chargerRevenusCultures(f.userId, ...annee(2026)), chargerRevenusCultures(f.userId, ...annee(2027))])
    expect(vendu.get(f.radis.id)).toEqual({ revenus: 8, quantiteVendueParUnite: { kg: 2 } })
    expect(rendu.get(f.radis.id)).toEqual({ revenus: -8, quantiteVendueParUnite: { kg: -2 } })
    expect((await f.lire(revenusRoute, 'revenus?year=2027')).stats.parModule).toEqual({ potager: -12.5, verger: -7, elevage: -2.4, autre: -10 })
  })

  it('commande réglée : son mode suit le versement, que lisent la caisse et le FEC', async () => {
    const f = await ferme()
    await f.livrer([{ produit: await f.produit('Pommes', 3.5, 'kg', 'fruits'), quantite: 2 }])
    const { id } = await prisma.venteManuelle.findFirstOrThrow({ where: { userId: f.userId } })
    const envoyer = async (route: unknown, method: string, corps: object) => {
      const r = await (route as (r: NextRequest) => Promise<Response>)(new NextRequest('http://localhost/api/comptabilite/essai', { method, body: JSON.stringify(corps) }))
      return [r.status, (await r.json()).error] as const
    }
    const versement = { type: 'VenteManuelle', id, montant: '7', date: '2026-12-24', modeReglement: 'Espèces', reference: '', notes: '', remboursement: false, regularisationHistorique: false, cleIdempotence: randomUUID() }
    expect((await envoyer(reglerRoute, 'POST', versement))[0]).toBe(201)
    expect(await envoyer(corrigerVente, 'PATCH', { id, modeReglement: 'Chèque' })).toEqual([409, expect.stringMatching(/^Ce paiement est détaillé dans Règlements, avec son mode\./)])
    expect((await envoyer(corrigerVente, 'PATCH', { id, modeReglement: 'Espèces', notes: 'Remis au stand' }))[0]).toBe(200)
    expect(await prisma.venteManuelle.findUniqueOrThrow({ where: { id } })).toMatchObject({ paye: true, modeReglement: 'Espèces', notes: 'Remis au stand' })
  })

  it('un seul atelier : pommes au verger, œufs à l’élevage, sans détail de répartition', async () => {
    const f = await ferme()
    await f.livrer([{ produit: await f.produit('Pommes', 3.5, 'kg', 'fruits'), quantite: 2 }])
    await f.livrer([{ produit: await f.produit('Œufs x6', 2.4, 'boîte', 'oeufs'), quantite: 1 }])
    const tous = await f.lire(revenusRoute, 'revenus?year=2026')
    expect(tous.stats.parModule).toEqual({ potager: 0, verger: 7, elevage: 2.4, autre: 0 })
    expect(tous.data.map((l: { module: string }) => l.module).sort()).toEqual(['elevage', 'verger'])
    for (const l of tous.data) expect(l).not.toHaveProperty('ateliers')
    expect((await f.lire(revenusRoute, 'revenus?year=2026&module=autre')).data).toEqual([])
  })

  it('une récolte épuisée par la boutique ne compte qu’une fois, même marquée « vendue » par une ancienne version', async () => {
    const f = await ferme()
    const radis = await f.culture('Radis', 'kg')
    await f.livrer([{ produit: await f.produit('Radis', 4, 'kg', 'legumes', { recolteId: radis.recolteId }), quantite: 5 }])
    // État des données antérieures au 2026-11-12, qu'un déclencheur interdit
    // désormais : reconstitué dans une transaction, déclencheurs suspendus.
    await prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe('SET LOCAL session_replication_role = replica')
      await tx.recolte.update({ where: { id: radis.recolteId }, data: { statut: 'vendu', dateVente: new Date(), prixKg: 4, prixTotal: 40 } })
    })
    expect((await chargerRevenusCultures(f.userId, ...annee(2026))).get(radis.id)).toEqual({ revenus: 20, quantiteVendueParUnite: { kg: 5 } })
  })

  it('facture prise dans le stock de la boutique : la culture et l’atelier de chaque produit', async () => {
    const f = await ferme()
    const radis = await f.culture('Radis', 'kg')
    const produits = [await f.produit('Radis', 4, 'kg', 'legumes', { recolteId: radis.recolteId }), await f.produit('Pommes', 3.5, 'kg', 'fruits')]
    const facturer = (numero: string, articles: Array<{ id: number; ttc: number }>) => prisma.facture.create({ data: { userId: f.userId, numero, type: 'facture', statut: 'emise', date: new Date(), clientNom: 'Client fictif', totalHT: articles.reduce((s, a) => s + a.ttc, 0), totalTVA: 0, totalTTC: articles.reduce((s, a) => s + a.ttc, 0),
      lignes: { create: articles.map((a, ordre) => ({ ordre, description: 'Produit', quantite: 2, unite: 'kg', prixUnitaire: a.ttc / 2, tauxTVA: 0, montantHT: a.ttc, montantTVA: 0, montantTTC: a.ttc, articleStockType: 'boutique', articleStockId: String(a.id) })) } } })
    await facturer('F-1', [{ id: produits[0].id, ttc: 8 }])
    await facturer('F-2', [{ id: produits[1].id, ttc: 7 }])
    expect((await chargerRevenusCultures(f.userId, ...annee(2026))).get(radis.id)).toEqual({ revenus: 8, quantiteVendueParUnite: { kg: 2 } })
    expect((await f.lire(revenusRoute, 'revenus?year=2026')).stats.parModule).toEqual({ potager: 8, verger: 7, elevage: 0, autre: 0 })
  })
})
