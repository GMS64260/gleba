/**
 * Sortie antidatée d'un stock d'élevage après un retour (fiche du 2027-01-02) : douze œufs cassés « le 1er » en
 * prenaient trois revenus du marché le 2, et le lot passait à −1 entre les deux dates. Même règle pour le miel et la
 * cave, en sortie directe, en vente et sur un bon. Rejoué par les routes et les services des écrans, sur PostgreSQL.
 * Base jetable uniquement : DATABASE_URL = TEST_DATABASE_URL (base `gleba_tests`).
 */
import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { afterAll, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth-utils', async () => (await import('@/lib/comptabilite/__tests__/fixtures/ferme-comptable')).authFictive)
vi.mock('@/lib/abonnement/serveur', () => ({ serviceAutorise: async () => true }))

import prisma from '@/lib/prisma'
import { BASE_JETABLE, creerFerme } from '@/lib/comptabilite/__tests__/fixtures/ferme-comptable'
import { chargerCatalogueStock } from '@/lib/commercial/catalogue-stock'
import { contenuDocumentSchema } from '@/lib/commercial/regles'
import { agirSurDocument, creerDocument } from '@/lib/commercial/service'
import { PATCH as agirSurBon } from '../comptabilite/documents/[id]/route'
import { POST as facturer } from '../comptabilite/factures/route'
import { POST as sortirFromage } from './mouvements-fromage/route'
import { POST as sortirOeufs } from './stock-oeufs/route'
import { POST as sortirRuche } from './stock-ruche/route'
import { PATCH as corrigerVente, POST as vendre } from './ventes/route'

const iso = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)
const midi = (n: number) => new Date(`${iso(n)}T12:00:00.000Z`)
const env = (route: unknown, methode: string, corps: object) =>
  (route as (r: NextRequest) => Promise<Response>)(new NextRequest('http://localhost/api/elevage/x', { method: methode, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corps) }))
async function lire(r: Response, statut: number) {
  const json = await r.json()
  expect(r.status, JSON.stringify(json)).toBe(statut)
  return json
}
type Quantites = Partial<Record<'oeufs' | 'ruche' | 'fromage', number>>
const REFUS = /revenu en stock après cette date ne compte pas : indiquez la date réelle/

describe.skipIf(!BASE_JETABLE)('sortie antidatée après un retour', () => {
  afterAll(async () => { await prisma.$disconnect() })

  // 14 œufs, 1 kg de miel, 3 fromages ; 3 œufs, 250 g et 1 fromage livrés il y a trois jours, rendus il y a deux jours.
  async function ferme() {
    const userId = await creerFerme('franchise-293b')
    const client = await prisma.client.create({ data: { userId, nom: 'Cantine fictive', adresse: '2 rue fictive', codePostal: '64000', ville: 'Essai' } })
    const ponte = await prisma.productionOeuf.create({ data: { userId, date: midi(-5), quantite: 14 } })
    const miel = await prisma.productionRuche.create({ data: { userId, date: midi(-5), produit: 'miel', quantite: 1, unite: 'kg' } })
    const cave = await prisma.lotFromage.create({ data: { userId, numeroLot: `QA-${randomUUID()}`, dateFabrication: midi(-9), typeFromage: 'Tomme', volumeLaitUtiliseL: 10, poidsTotalKg: 1.5, nbPieces: 3, etat: 'pret' } })
    const catalogue = await chargerCatalogueStock(userId, prisma)
    const lignesDe = (quantites: Quantites) => Object.entries(quantites).map(([type, quantite]) => {
      const a = catalogue.find((x) => x.type === type)!
      return { description: type, quantite, unite: a.unite, prixUnitaire: 1, tauxTVA: 0, articleStockType: type, articleStockId: a.id }
    })
    const preparer = async (jour: number, quantites: Quantites) => {
      const lignes = lignesDe(quantites)
      const { id } = await creerDocument(userId, randomUUID(), contenuDocumentSchema.parse({ type: 'livraison', clientId: client.id, date: iso(jour), dateValidite: null, dateLivraison: null, objet: 'Panier', categorieOperation: 'biens', lignes }))
      await agirSurDocument(userId, id, 'emettre')
      return id
    }
    const livrer = async (jour: number, quantites: Quantites) => {
      const id = await preparer(jour, quantites)
      await agirSurDocument(userId, id, 'livrer', iso(jour))
      return id
    }
    const premier = await livrer(-3, { oeufs: 3, ruche: 0.25, fromage: 1 })
    await agirSurDocument(userId, premier, 'retourner', undefined, { dateRetour: iso(-2) })
    /** Plus petit solde de chaque lot, jour après jour. */
    const soldes = async () => {
      const plusBas = (initial: number, lignes: Array<{ date: Date; q: number }>) => {
        const jours = [...new Set(lignes.map((l) => l.date.toISOString().slice(0, 10)))]
        return Math.round(Math.min(initial, ...jours.map((j) => initial - lignes.filter((l) => l.date.toISOString().slice(0, 10) <= j).reduce((s, l) => s + l.q, 0))) * 1000) / 1000
      }
      const par = (l: Array<{ date: Date; quantite: number }>) => l.map((m) => ({ date: m.date, q: m.quantite }))
      return [
        plusBas(14, par(await prisma.mouvementStockOeuf.findMany({ where: { productionId: ponte.id } }))),
        plusBas(1, par(await prisma.mouvementStockRuche.findMany({ where: { productionId: miel.id } }))),
        plusBas(3, (await prisma.mouvementFromage.findMany({ where: { lotFromageId: cave.id } })).map((m) => ({ date: m.date, q: m.nbPieces }))),
      ]
    }
    return { userId, client, ponte, miel, cave, lignesDe, preparer, livrer, soldes }
  }

  it('sortie directe : refusée la veille du retour, acceptée à ce que le lot avait, ou au jour du retour', async () => {
    const f = await ferme()
    const casse = (date: number, quantite: number) => env(sortirOeufs, 'POST', { productionId: f.ponte.id, type: 'casse', date: iso(date), quantite })
    const miel = (date: number, quantite: number) => env(sortirRuche, 'POST', { produit: 'miel', unite: 'kg', type: 'don', date: iso(date), quantite })
    const perte = (date: number, nbPieces: number) => env(sortirFromage, 'POST', { lotFromageId: f.cave.id, type: 'sortie_perte', date: iso(date), nbPieces })
    const refus = await lire(await casse(-3, 12), 422)
    expect(refus).toMatchObject({ champ: 'date', error: expect.stringMatching(REFUS) })
    expect(refus.error).toContain('n’avait que 11 œuf(s) ce jour-là, pour 14 aujourd’hui')
    // Avant la livraison même, le lot doit encore couvrir celle-ci.
    expect((await lire(await casse(-4, 12), 422)).error).toMatch(/n’avait que 11 œuf\(s\) le \d\d/)
    expect((await lire(await miel(-3, 0.8), 409)).error).toMatch(REFUS)
    expect((await lire(await perte(-3, 3), 409)).error).toMatch(REFUS)
    expect(await f.soldes()).toEqual([11, 0.75, 2])
    await lire(await casse(-3, 11), 201)
    await lire(await miel(-3, 0.75), 201)
    await lire(await perte(-3, 2), 201)
    expect(await f.soldes()).toEqual([0, 0, 0])
    // Le reste, revenu le lendemain, sort à partir de ce jour-là.
    await lire(await casse(-2, 3), 201)
    await lire(await miel(-2, 0.25), 201)
    await lire(await perte(-2, 1), 201)
    expect(await f.soldes()).toEqual([0, 0, 0])
  })

  it('vente : même règle, à la saisie comme à la date corrigée ; une note corrigée ne rejoue rien', async () => {
    const f = await ferme()
    const ventes = [
      { type: 'oeufs', unite: 'unité', trop: 12, possible: 11 },
      { type: 'miel', unite: 'kg', trop: 0.8, possible: 0.75 },
      { type: 'fromage', unite: 'pièce', trop: 3, possible: 2, lotFromageId: f.cave.id },
    ]
    for (const { trop, possible, ...v } of ventes) {
      const vente = (date: number, quantite: number) => env(vendre, 'POST', { ...v, date: iso(date), quantite, prixUnitaire: 1, prixTotal: quantite, paye: false })
      expect((await lire(await vente(-3, trop), 409)).error, v.type).toMatch(REFUS)
      // Plus que le stock d'aujourd'hui : aucune autre date n'y changerait rien, le refus n'en demande pas.
      expect((await lire(await vente(-3, 50), 409)).error, v.type).not.toMatch(REFUS)
      const { data } = await lire(await vente(-2, trop), 201)
      const corriger = (corps: object) => env(corrigerVente, 'PATCH', { id: data.id, ...corps })
      expect((await lire(await corriger({ date: iso(-3) }), 409)).error, v.type).toMatch(REFUS)
      await lire(await corriger({ notes: 'Remis en main propre' }), 200)
      await prisma.$transaction([prisma.mouvementStockOeuf.deleteMany({ where: { userId: f.userId, notes: { startsWith: `[vente-produit:${data.id}]` } } }), prisma.mouvementStockRuche.deleteMany({ where: { venteProduitId: data.id } }), prisma.mouvementFromage.deleteMany({ where: { venteProduitId: data.id } })])
      await lire(await vente(-3, possible), 201)
    }
    expect(await f.soldes()).toEqual([0, 0, 0])
  })

  it('bon antidaté : ne prend pas ce qui n’était pas revenu, et passe au lot voisin qui l’avait', async () => {
    const f = await ferme()
    // Par les écrans : le motif est rendu, pas une erreur générique.
    await expect(f.livrer(-3, { oeufs: 50 })).rejects.toThrow(/14 pièce disponible\(s\), 50 demandé\(s\)\.$/)
    for (const trop of [{ oeufs: 12 }, { ruche: 0.8 }, { fromage: 3 }]) {
      const id = await f.preparer(-3, trop)
      const livraison = (agirSurBon as unknown as (r: NextRequest, c: { params: Promise<{ id: string }> }) => Promise<Response>)(
        new NextRequest(`http://localhost/api/comptabilite/documents/${id}`, { method: 'PATCH', body: JSON.stringify({ action: 'livrer', dateLivraison: iso(-3) }) }), { params: Promise.resolve({ id }) })
      expect((await lire(await livraison, 409)).error).toMatch(REFUS)
      const [ligne] = f.lignesDe(trop), ttc = Math.round(ligne.quantite * 100) / 100
      const facture = await env(facturer, 'POST', { type: 'facture', cleCreationStock: randomUUID(), statut: 'emise', clientId: f.client.id, clientNom: 'Cantine fictive', clientAdresse: '2 rue fictive', date: iso(-3), dateLivraison: iso(-3), objet: 'Panier', totalHT: ttc, totalTVA: 0, totalTTC: ttc, lignes: [{ ...ligne, montantHT: ttc, montantTVA: 0, montantTTC: ttc }] })
      expect((await lire(facture, 409)).error).toMatch(REFUS)
    }
    expect([await prisma.facture.count({ where: { userId: f.userId } }), await f.soldes()]).toEqual([0, [11, 0.75, 2]])
    const voisine = await prisma.productionOeuf.create({ data: { userId: f.userId, date: midi(-4), quantite: 6 } })
    await f.livrer(-3, { oeufs: 12, ruche: 0.75, fromage: 2 })
    expect(await f.soldes()).toEqual([0, 0, 0])
    expect((await prisma.mouvementStockOeuf.findMany({ where: { productionId: voisine.id } })).map((m) => m.quantite)).toEqual([1])
  })
})
