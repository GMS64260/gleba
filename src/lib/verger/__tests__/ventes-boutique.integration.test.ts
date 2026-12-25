/**
 * Fruits du verger et boutique en ligne, sur PostgreSQL : une commande servie
 * se lit dans Productions, et vendre ou transformer des fruits promis à une
 * commande en cours demande d'abord confirmation.
 *
 * Base jetable uniquement : DATABASE_URL = TEST_DATABASE_URL (base
 * `gleba_tests`), sinon la suite est ignorée.
 */
import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

const identite = vi.hoisted(() => ({ userId: '' }))
vi.mock('@/lib/auth-utils', () => ({
  requireAuthApi: async () => ({ error: null, session: { user: { id: identite.userId, acteurId: identite.userId } } }),
}))
import prisma from '@/lib/prisma'
import { GET as lister } from '@/app/api/arbres/recoltes/route'
import { PATCH as vendreRoute } from '@/app/api/arbres/recoltes/[id]/route'
import { POST as transformerRoute } from '@/app/api/arbres/transformations/route'
import type { VenteCommercialeVerger } from '../suivi-commercial-types'

const url = process.env.DATABASE_URL
const active = !!url && url === process.env.TEST_DATABASE_URL && new URL(url).pathname === '/gleba_tests'
const jours = (n: number) => new Date(Date.now() + n * 86_400_000)
const json = (chemin: string, method: string, corps: object) =>
  new NextRequest(`http://localhost${chemin}`, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corps) })

describe.skipIf(!active)('verger : fruits vendus ou promis par la boutique', () => {
  let userId: string, boutiqueId: string, arbreId: number
  let n = 0
  beforeEach(async () => {
    userId = randomUUID(); identite.userId = userId
    await prisma.user.create({ data: { id: userId, email: `${userId}@example.invalid` } })
    await prisma.exploitation.create({ data: { userId, raisonSociale: 'Ferme fictive', formeJuridique: 'EI', regimeFiscal: 'micro-BA', regimeTva: 'franchise-293b', territoire: 'METROPOLE', devise: 'EUR', adresseSiege: '1 rue fictive', codePostal: '64000', ville: 'Essai', emailContact: 'qa@example.invalid' } })
    boutiqueId = (await prisma.boutique.create({ data: { userId, slug: randomUUID(), nom: 'Boutique fictive', active: true } })).id
    arbreId = (await prisma.arbre.create({ data: { userId, nom: 'Golden du fond', type: 'fruitier', espece: 'Pommier', variete: 'Golden', posX: 0, posY: 0 } })).id
  })
  afterAll(() => prisma.$disconnect())

  const cueillir = (quantite: number, jour: number) => prisma.recolteArbre.create({ data: { userId, arbreId, quantite, date: jours(jour), prixKg: 3 } })
  const commander = (quantite: number, total: number, plus: object = {}) => prisma.commandeBoutique.create({
    data: { userId, boutiqueId, numero: `CMD-V-${++n}`, clientNom: 'Client fictif', clientEmail: 'client@example.invalid', total, ...plus,
      lignes: { create: [{ nom: 'Pommes Golden', prixUnitaire: total / quantite, unite: 'kg', quantite, total, stockLieType: 'fruit', stockLieRef: 'pommier · golden', stockLieConditionnement: 1, stockLieMode: 'stock' }] } },
    include: { lignes: true },
  })
  /** Ce qu'écrit la sortie de stock d'une commande : le mouvement et le reliquat du lot. */
  const servir = async (c: Awaited<ReturnType<typeof commander>>, lot: { id: number; quantite: number }, quantite: number) => {
    const m = await prisma.mouvementStockCommercial.create({ data: { userId, commandeBoutiqueId: c.id, ligneCommandeBoutiqueId: c.lignes[0].id, fruitId: lot.id,
      articleStockType: 'fruit', articleStockId: String(lot.id), sourceNom: 'Pommes', unite: 'kg', quantite } })
    await prisma.recolteArbre.update({ where: { id: lot.id }, data: { stockDisponibleCommercial: lot.quantite - quantite } })
    return m
  }
  const encaisser = async (c: { id: number; total: number }) => {
    const v = await prisma.venteManuelle.create({ data: { userId, categorie: 'fruits', description: 'Commande fictive', montant: c.total, auto: true, sourceType: 'commande_boutique', sourceId: c.id } })
    await prisma.commandeBoutique.update({ where: { id: c.id }, data: { venteManuelleId: v.id, statut: 'livree' } })
  }
  const ventes = async () => {
    const r = await lister(new NextRequest('http://localhost/api/arbres/recoltes'))
    expect(r.status).toBe(200)
    const lots = await r.json() as Array<{ id: number; ventesCommerciales: VenteCommercialeVerger[] }>
    return new Map(lots.map(l => [l.id, l.ventesCommerciales]))
  }

  it('une commande payée servie sur deux lots se lit sur chacun, au centime', async () => {
    const ancien = await cueillir(4, -10), recent = await cueillir(8, -3)
    const c = await commander(5, 14.99)
    await servir(c, ancien, 4); await servir(c, recent, 1)
    expect((await ventes()).get(ancien.id)).toMatchObject([{ quantiteNette: 4, revenuTTC: 0, montantLivre: 11.99, boutique: { numero: c.numero } }])
    await encaisser(c)
    const lu = await ventes()
    expect(lu.get(ancien.id)).toMatchObject([{ quantiteNette: 4, unite: 'kg', devise: 'EUR', revenuTTC: 11.99, clientNom: 'Client fictif', facture: null, boutique: { numero: c.numero } }])
    expect(lu.get(recent.id)).toMatchObject([{ quantiteNette: 1, revenuTTC: 3 }])
  })

  it('une commande annulée, fruits rendus, ne laisse aucune vente', async () => {
    const lot = await cueillir(10, -5), c = await commander(4, 12)
    const sortie = await servir(c, lot, 4)
    await prisma.mouvementStockCommercial.create({ data: { userId, origineRetourId: sortie.id, commandeBoutiqueId: c.id, ligneCommandeBoutiqueId: c.lignes[0].id, fruitId: lot.id,
      articleStockType: 'fruit', articleStockId: String(lot.id), sourceNom: 'Pommes', unite: 'kg', quantite: -4 } })
    await prisma.commandeBoutique.update({ where: { id: c.id }, data: { statut: 'annulee' } })
    expect((await ventes()).get(lot.id)).toEqual([])
  })

  // Corps envoyé par « Valider la vente » (ProductionsTab).
  const vendre = (id: number, plus: object = {}) => vendreRoute(json(`/api/arbres/recoltes/${id}`, 'PATCH', {
    statut: 'vendu', prixKg: 3, prixTotal: 30, clientId: null, clientNom: null, creerFacture: false, paye: false, modeReglement: null, ...plus,
  }), { params: Promise.resolve({ id: String(id) }) })
  // Corps envoyé par « Transformer des fruits » (ProduitsTransformes).
  const transformer = (id: number, quantite: number, plus: object = {}) => transformerRoute(json('/api/arbres/transformations', 'POST', {
    produit: 'Jus de pomme', quantite: 6, unite: 'bouteille', date: jours(0).toISOString().slice(0, 10), datePeremption: null, prixUnitaire: null, tauxTVA: 5.5, numLot: null, notes: null,
    cleIdempotence: randomUUID(), sources: [{ fruitId: id, quantite }], ...plus,
  }))

  it('vendre le lot promis à une commande demande confirmation, sans rien écrire avant', async () => {
    const lot = await cueillir(10, -5), c = await commander(4, 12)
    const refus = await vendre(lot.id)
    expect(refus.status).toBe(422)
    expect(await refus.json()).toMatchObject({ code: 'STOCK_PROMIS_BOUTIQUE', error: expect.stringContaining(c.numero) })
    expect(await prisma.recolteArbre.findUniqueOrThrow({ where: { id: lot.id } })).toMatchObject({ statut: 'en_stock' })
    expect(await prisma.venteManuelle.count({ where: { userId } })).toBe(0)
    expect((await vendre(lot.id, { confirmerStockPromis: true })).status).toBe(200)
  })

  it('transformer les fruits promis demande la même confirmation', async () => {
    const lot = await cueillir(10, -5); await commander(4, 12)
    expect((await transformer(lot.id, 6)).status).toBe(201)
    const refus = await transformer(lot.id, 1)
    expect(refus.status).toBe(422)
    expect(await refus.json()).toMatchObject({ code: 'STOCK_PROMIS_BOUTIQUE' })
    expect(await prisma.lotTransforme.count({ where: { userId } })).toBe(1)
    expect((await transformer(lot.id, 1, { confirmerStockPromis: true })).status).toBe(201)
  })

  it('aucune question quand un autre lot suffit à servir la commande', async () => {
    const lot = await cueillir(10, -5); await cueillir(6, -2); await commander(4, 12)
    expect((await vendre(lot.id)).status).toBe(200)
  })
})
