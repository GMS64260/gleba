/**
 * Une facture se partage entre les ateliers qui l'ont produite, sur PostgreSQL :
 * - FB-T6US3I : 20 € de pommes et 10 € de carottes prises dans la boutique
 *   allaient entières en « Autre » ; chaque ligne revient à son atelier, la
 *   pièce et son encours restent uniques ;
 * - FB-UT1F3P : l'atelier se garde à l'émission, comme le compte. Changer la
 *   catégorie d'un produit ne déplace plus une facture émise.
 *
 * Base jetable uniquement : DATABASE_URL = TEST_DATABASE_URL (base
 * `gleba_tests`), sinon la suite est ignorée.
 */
import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { afterAll, describe, expect, it, vi } from 'vitest'

const identite = vi.hoisted(() => ({ userId: '' }))
vi.mock('@/lib/auth-utils', () => ({
  requireAuthApi: async () => ({ error: null, session: { user: { id: identite.userId, acteurId: identite.userId, email: 'qa@example.invalid', peutEcrireExploitation: true, estProprietaireExploitation: true } } }),
}))
vi.mock('@/lib/abonnement/serveur', () => ({ serviceAutorise: async () => true }))

import prisma from '@/lib/prisma'
import { PATCH, POST } from '@/app/api/comptabilite/factures/route'
import { GET as revenusRoute } from '@/app/api/comptabilite/revenus/route'
import { GET as sourcesRoute } from '@/app/api/comptabilite/sources/route'
import { contenuDocumentSchema } from '@/lib/commercial/regles'
import { agirSurDocument, creerDocument, facturerDocuments } from '@/lib/commercial/service'
import { dateIsoFacture } from '@/lib/facture-regles'
import { getKpiCompta } from '@/lib/kpi/compta'

const url = process.env.DATABASE_URL
const active = !!url && url === process.env.TEST_DATABASE_URL && new URL(url).pathname === '/gleba_tests'
const annee = new Date().getFullYear()
const cents = (n: number) => Math.round(n * 100) / 100
/** Ligne du formulaire « Nouvelle facture » : montants calculés du HT saisi. */
const ligne = (description: string, montantHT: number, tauxTVA = 5.5, produitId?: number) => {
  const montantTVA = cents((montantHT * tauxTVA) / 100)
  return { description, quantite: 1, unite: 'kg', prixUnitaire: montantHT, tauxTVA, montantHT, montantTVA, montantTTC: cents(montantHT + montantTVA),
    ...(produitId ? { articleStockType: 'boutique', articleStockId: String(produitId) } : {}) }
}

describe.skipIf(!active)('facture partagée entre ateliers', () => {
  afterAll(async () => { await prisma.$disconnect() })

  async function ferme() {
    const userId = randomUUID(); identite.userId = userId
    await prisma.user.create({ data: { id: userId, email: `${userId}@example.invalid` } })
    await prisma.exploitation.create({ data: { userId, raisonSociale: 'Ferme fictive', formeJuridique: 'EI', regimeFiscal: 'reel-simplifie', regimeTva: 'reel-normal', territoire: 'METROPOLE', devise: 'EUR', siren: '000000000', adresseSiege: '1 rue fictive', codePostal: '64000', ville: 'Essai', emailContact: 'qa@example.invalid' } })
    const boutique = await prisma.boutique.create({ data: { userId, slug: `ferme-${userId}`, nom: 'Ferme fictive', active: true } })
    const produit = (nom: string, categorie: string | null) => prisma.produitBoutique.create({ data: { userId, boutiqueId: boutique.id, nom, prix: 1, unite: 'kg', categorie, stockDispo: 50 } })
    const pommes = await produit('Pommes', 'fruits'), carottes = await produit('Carottes', 'legumes')
    const appel = async (methode: 'POST' | 'PATCH', corps: object) => {
      const r = await (methode === 'POST' ? POST : PATCH)(new NextRequest('http://localhost/api/comptabilite/factures', { method: methode, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corps) }))
      const json = await r.json()
      expect(r.status, JSON.stringify(json)).toBeLessThan(300)
      return json.data as { id: number }
    }
    const piece = (type: 'facture' | 'avoir', lignes: ReturnType<typeof ligne>[], extra: object = {}) => {
      const somme = (cle: 'montantHT' | 'montantTVA' | 'montantTTC') => cents(lignes.reduce((s, l) => s + l[cle], 0))
      return appel('POST', { type, clientNom: 'Client fictif', objet: 'Produits de la ferme', date: dateIsoFacture(new Date()), totalHT: somme('montantHT'), totalTVA: somme('montantTVA'), totalTTC: somme('montantTTC'),
        ...(type === 'facture' ? { cleCreationStock: randomUUID() } : {}), statut: 'emise', lignes, ...extra })
    }
    const lire = async (route: (requete: NextRequest) => Promise<Response>, chemin: string) => {
      const r = await route(new NextRequest(`http://localhost/api/comptabilite/${chemin}`))
      const json = await r.json()
      expect(r.status, JSON.stringify(json)).toBe(200)
      return json
    }
    const parAtelier = async () => (await lire(revenusRoute, `revenus?year=${annee}`)).stats.parModule
    const classer = (id: number, categorie: string) => prisma.produitBoutique.update({ where: { id }, data: { categorie } })
    return { userId, pommes, carottes, produit, appel, piece, lire, parAtelier, classer }
  }

  /** Pommes 20 € HT et carottes 10 € HT à 5,5 % : 31,65 € TTC, dont 21,10 € au verger et 10,55 € au maraîchage. */
  async function factureMixte() {
    const f = await ferme()
    const facture = await f.piece('facture', [ligne('Pommes', 20, 5.5, f.pommes.id), ligne('Carottes', 10, 5.5, f.carottes.id)])
    return { ...f, facture }
  }

  it('FB-T6US3I : chaque ligne revient à son atelier, une seule pièce et un seul encours', async () => {
    const f = await factureMixte()
    const tous = await f.lire(revenusRoute, `revenus?year=${annee}`)
    expect(tous.stats).toMatchObject({ total: 31.65, count: 1, parModule: { potager: 10.55, verger: 21.1, elevage: 0, autre: 0 } })
    expect(tous.data).toEqual([expect.objectContaining({ id: `facture-${f.facture.id}`, montant: 31.65, module: 'verger',
      ateliers: [{ module: 'potager', montant: 10.55 }, { module: 'verger', montant: 21.1 }] })])
    expect(tous.data[0]).not.toHaveProperty('montantAtelier')

    // Sous un filtre : la même pièce, son montant entier et la part de l'atelier.
    for (const [module, part] of [['potager', 10.55], ['verger', 21.1]] as const) {
      const filtre = await f.lire(revenusRoute, `revenus?year=${annee}&module=${module}`)
      expect(filtre.data).toEqual([expect.objectContaining({ montant: 31.65, montantAtelier: part, module })])
      expect(filtre.stats).toMatchObject({ total: part, count: 1, parModule: { potager: 0, verger: 0, elevage: 0, autre: 0, [module]: part } })
      expect((await f.lire(sourcesRoute, `sources?year=${annee}&module=${module}`)).parDevise).toEqual([{ monnaie: 'EUR', total: part }])
    }
    expect((await f.lire(revenusRoute, `revenus?year=${annee}&module=autre`)).data).toEqual([])
    const sources = await f.lire(sourcesRoute, `sources?year=${annee}`)
    expect(sources.sources.map((s: { module: string; montant: number }) => [s.module, s.montant])).toEqual([['verger', 21.1], ['potager', 10.55]])

    const kpi = await getKpiCompta(f.userId, annee)
    expect(kpi.revenusParModuleYtd).toEqual({ total: 31.65, parModule: { potager: 10.55, verger: 21.1, elevage: 0, autre: 0 }, composition: { ventes: 0, facturesRattachees: 31.65, facturesSansVente: 0, avoirs: 0 } })
    expect([kpi.revenusYtd, kpi.nbRevenusNonPayes, kpi.revenusNonPayesYtd]).toEqual([31.65, 1, 31.65])
  })

  it('FB-T6US3I : un avoir partiel puis total rend à chaque atelier sa part, au centime', async () => {
    const f = await factureMixte()
    await f.piece('avoir', [ligne('Rabais', 9.48)], { factureOrigineId: f.facture.id })
    // 10,00 € répartis à 2/3 et 1/3 : 6,67 € au verger, 3,33 € au maraîchage.
    expect(await f.parAtelier()).toEqual({ potager: 7.22, verger: 14.43, elevage: 0, autre: 0 })
    const verger = await f.lire(revenusRoute, `revenus?year=${annee}&module=verger`)
    expect(verger.stats).toMatchObject({ total: 14.43, count: 2 })
    expect(verger.data.map((l: { montant: number; montantAtelier: number }) => [l.montant, l.montantAtelier]).sort()).toEqual([[-10, -6.67], [31.65, 21.1]])

    await f.piece('avoir', [{ ...ligne('Annulation', 20.52), montantTVA: 1.13, montantTTC: 21.65 }], { factureOrigineId: f.facture.id })
    expect(await f.parAtelier()).toEqual({ potager: 0, verger: 0, elevage: 0, autre: 0 })
  })

  it('FB-T6US3I : une prestation libre mêlée à des produits va seule en « Autre »', async () => {
    const f = await ferme()
    await f.piece('facture', [ligne('Pommes', 20, 5.5, f.pommes.id), ligne('Livraison', 10, 20)], { categorieOperation: 'mixte' })
    expect(await f.parAtelier()).toEqual({ potager: 0, verger: 21.1, elevage: 0, autre: 12 })
    // Sans produit de la ferme, rien ne change : toute la pièce est en « Autre ».
    const g = await ferme()
    await g.piece('facture', [ligne('Conseil', 50, 20)], { categorieOperation: 'services' })
    expect(await g.parAtelier()).toEqual({ potager: 0, verger: 0, elevage: 0, autre: 60 })
  })

  it('FB-T6US3I : des bons regroupés donnent une pièce, partagée entre leurs ateliers', async () => {
    const f = await ferme()
    const client = await prisma.client.create({ data: { userId: f.userId, nom: 'Client fictif' } })
    const jour = dateIsoFacture(new Date())
    const bon = async (description: string, prixUnitaire: number, produitId: number) => {
      const { id } = await creerDocument(f.userId, randomUUID(), contenuDocumentSchema.parse({ type: 'livraison', clientId: client.id, date: jour, dateValidite: null, dateLivraison: jour, objet: description,
        lignes: [{ description, quantite: 2, unite: 'kg', prixUnitaire, tauxTVA: 5.5, articleStockType: 'boutique', articleStockId: String(produitId) }] }))
      await agirSurDocument(f.userId, id, 'emettre')
      await agirSurDocument(f.userId, id, 'livrer', jour)
      return id
    }
    await facturerDocuments(f.userId, [await bon('Pommes', 10, f.pommes.id), await bon('Carottes', 5, f.carottes.id)], jour)
    const tous = await f.lire(revenusRoute, `revenus?year=${annee}`)
    expect(tous.stats).toMatchObject({ total: 31.65, count: 1, parModule: { potager: 10.55, verger: 21.1, elevage: 0, autre: 0 } })
    // Le bon facturé garde l'atelier du jour de l'émission.
    await f.classer(f.pommes.id, 'legumes')
    expect(await f.parAtelier()).toEqual({ potager: 10.55, verger: 21.1, elevage: 0, autre: 0 })
  })

  it('FB-UT1F3P : la catégorie changée après l’émission ne vaut que pour les pièces suivantes', async () => {
    const f = await factureMixte()
    const brouillon = await f.piece('facture', [ligne('Pommes', 20, 5.5, f.pommes.id)], { statut: 'brouillon' })
    await f.classer(f.pommes.id, 'legumes')
    expect(await f.parAtelier()).toEqual({ potager: 10.55, verger: 21.1, elevage: 0, autre: 0 })
    // Le brouillon prend l'atelier du jour de son émission et le garde.
    await f.appel('PATCH', { id: brouillon.id, statut: 'emise' })
    expect(await f.parAtelier()).toEqual({ potager: 31.65, verger: 21.1, elevage: 0, autre: 0 })
    await f.classer(f.pommes.id, 'autre')
    expect(await f.parAtelier()).toEqual({ potager: 31.65, verger: 21.1, elevage: 0, autre: 0 })
    // Un avoir suit la facture qu'il corrige, pas le catalogue du jour.
    await f.piece('avoir', [ligne('Retour', 30)], { factureOrigineId: f.facture.id })
    expect(await f.parAtelier()).toEqual({ potager: 21.1, verger: 0, elevage: 0, autre: 0 })
  })
})
