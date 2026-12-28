/**
 * Marge par atelier de l'élevage : chaque recette revient à l'espèce ou au lot
 * d'où elle vient, quel que soit le canal ; ce qui reste incertain est isolé, et le
 * total reste celui de la comptabilité, avoir compris.
 *
 * Base jetable uniquement : DATABASE_URL = TEST_DATABASE_URL (base
 * `gleba_tests`), sinon la suite est ignorée.
 */
import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const identite = vi.hoisted(() => ({ userId: '' }))
vi.mock('@/lib/auth-utils', () => ({
  requireAuthApi: async () => ({ error: null, session: { user: { id: identite.userId, acteurId: identite.userId, name: 'Personne fictive', email: 'qa@example.invalid', peutEcrireExploitation: true, estProprietaireExploitation: true } } }),
}))

import prisma from '@/lib/prisma'
import { POST as creerFacture } from '@/app/api/comptabilite/factures/route'
import { GET as lireAnalyse } from '@/app/api/elevage/analyse-couts/route'
import { GET as lireLignes, PUT as rattacher } from '@/app/api/elevage/economie/route'
import { PATCH as modifierVente, POST as vendre } from '@/app/api/elevage/ventes/route'
import { computeCoutsProduction } from '@/lib/comptabilite/couts-production'
import type { GroupeARattacher, LigneElevage } from '@/lib/elevage/marge-atelier'
import { invalidateKpi } from '@/lib/kpi/cache'

const url = process.env.DATABASE_URL
const active = !!url && url === process.env.TEST_DATABASE_URL && new URL(url).pathname === '/gleba_tests'
type Route = (requete: NextRequest) => Promise<Response>
type Atelier = { code: string; libelle: string; revenus: { total: number }; couts: { autres: number; total: number }; aValider: number }

describe.skipIf(!active)('marge par atelier de l’élevage', () => {
  let userId: string
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-24T10:00:00.000Z') })
    userId = identite.userId = randomUUID()
    await prisma.user.create({ data: { id: userId, email: `${userId}@example.invalid` } })
    await prisma.exploitation.create({ data: { userId, raisonSociale: 'Ferme fictive', formeJuridique: 'EI', regimeFiscal: 'micro-BA', regimeTva: 'franchise-293b', territoire: 'METROPOLE', devise: 'EUR', siren: '000000000', adresseSiege: '1 voie fictive', codePostal: '64000', ville: 'Essai', emailContact: 'qa@example.invalid' } })
  })
  afterEach(() => { vi.useRealTimers() })
  afterAll(async () => { await prisma.$disconnect() })

  const envoyer = async (route: Route, corps: object, methode = 'POST') => {
    const r = await route(new NextRequest('http://localhost/api/essai', { method: methode, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corps) })), json = await r.json()
    expect(r.ok, JSON.stringify(json)).toBe(true)
    return json
  }
  const espece = async (nom: string, production = 'oeufs') => (await prisma.especeAnimale.create({ data: { id: `${nom}-${userId}`, nom, type: 'volaille', production } })).id
  const lot = async (especeAnimaleId: string, nom: string) => (await prisma.lotAnimaux.create({ data: { userId, especeAnimaleId, nom, quantiteInitiale: 10, quantiteActuelle: 10 } })).id
  const pondre = (lotId: number, quantite: number, date = '2026-06-01') => prisma.productionOeuf.create({ data: { userId, lotId, quantite, date: new Date(date) } })
  const vente = (type: string, prix: number, plus: object = {}) => envoyer(vendre, { date: '2026-06-10', type, description: `Vente ${type}`, quantite: 1, unite: 'unite', prixUnitaire: prix, paye: true, ...plus })
  const panier = (source: object, articles: [string, string, number][]) => {
    const montant = articles.reduce((s, a) => s + a[2], 0)
    return prisma.venteManuelle.create({ data: { userId, date: new Date('2026-06-12'), categorie: 'autre', description: 'Panier', montant, montantHT: montant, montantTVA: 0, tauxTVA: 0, module: 'autre', auto: true, ...source,
      lignes: { create: articles.map(([libelle, categorie, montantTTC], ordre) => ({ ordre, libelle, atelier: 'elevage', categorie, quantite: Math.sign(montantTTC), unite: 'pièce', tauxTVA: 0, montantHT: montantTTC, montantTVA: 0, montantTTC })) } } })
  }
  const analyse = async () => {
    const r = await lireAnalyse(new NextRequest('http://localhost/api/elevage/analyse-couts?annee=2026')), json = await r.json()
    expect(r.status, JSON.stringify(json)).toBe(200)
    invalidateKpi(userId)
    // Quoi qu'on rattache, le total est celui de la carte Élevage de la comptabilité.
    expect(json.stats.totalRevenus).toBe((await computeCoutsProduction(userId, 2026)).parModule.elevage.revenus)
    return json as { ateliers: Atelier[]; aRattacher: GroupeARattacher[]; stats: { totalRevenus: number }; data: { lotId: number; revenus: { ventes: number } }[] }
  }
  const revenus = (a: { ateliers: Atelier[] }) => Object.fromEntries(a.ateliers.flatMap((x) => (x.revenus.total ? [[x.libelle, x.revenus.total]] : [])))
  const affecter = async (corps: object) => { const r = await rattacher(new NextRequest('http://localhost/api/elevage/economie', { method: 'PUT', body: JSON.stringify({ annee: 2026, ...corps }) })); return { statut: r.status, corps: await r.json() } }
  const lignes = async (atelier: string) => (await (await lireLignes(new NextRequest(`http://localhost/api/elevage/economie?annee=2026&atelier=${encodeURIComponent(atelier)}`))).json()).data as (LigneElevage & { part: number })[]

  it('réunit les œufs vendus à la ferme, en ligne et au marché sur la ligne des pondeuses', async () => {
    const poule = await espece('Poule'), pondeuses = await lot(poule, 'Pondeuses')
    await pondre(pondeuses, 300)
    await vente('oeufs', 30)
    await panier({ sourceType: 'commande_boutique', sourceId: 900_001 }, [['Œufs', 'oeufs', 12]])
    await panier({ sourceType: 'caisse', sourceRef: 'ticket-1' }, [['Œufs', 'oeufs', 8]])
    await panier({ sourceType: 'caisse_avoir', sourceRef: 'remboursement-1' }, [['Œufs', 'oeufs', -2]])
    const a = await analyse()
    expect([revenus(a), a.aRattacher, a.data[0].revenus.ventes]).toEqual([{ Poule: 48 }, [], 48])
    expect((await lignes(poule)).map((l) => [l.canal, l.part, l.rattachement.lien]).sort()).toEqual([['Boutique', 12, 'deduit'], ['Marché', 8, 'deduit'], ['Retour au marché', -2, 'deduit'], ['Vente directe', 30, 'deduit']])
  })

  it('isole une vente que deux espèces peuvent avoir produite, puis suit le choix validé', async () => {
    const poule = await espece('Poule'), cane = await espece('Cane')
    await pondre(await lot(poule, 'Pondeuses'), 300)
    const canes = await lot(cane, 'Canes')
    await pondre(canes, 100)
    await vente('oeufs', 40)
    const avant = await analyse()
    expect([revenus(avant), avant.ateliers.map((x) => [x.libelle, x.aValider]).filter((x) => x[1])]).toEqual([{ 'À répartir': 40 }, [['Poule', 30], ['Cane', 10]]])
    const [groupe] = avant.aRattacher
    expect(groupe).toMatchObject({ famille: 'Œufs', nb: 1, montant: 40, rattachement: { lien: 'propose' } })

    expect((await affecter({ cles: groupe.cles })).statut).toBe(200)
    expect(revenus(await analyse())).toEqual({ Poule: 30, Cane: 10 })
    // Un autre choix remplace le premier, sans s'y ajouter.
    expect((await affecter({ cles: groupe.cles, parts: [{ especeId: cane, lotId: canes, part: 100 }] })).statut).toBe(200)
    const choisi = await analyse()
    expect([revenus(choisi), choisi.data.find((l) => l.lotId === canes)!.revenus.ventes]).toEqual([{ Cane: 40 }, 40])
    expect((await lignes(cane))[0]).toMatchObject({ rattachement: { lien: 'valide' }, valide: { par: 'Personne fictive' } })
    expect((await affecter({ cles: groupe.cles, parts: null })).statut).toBe(200)
    expect(revenus(await analyse())).toEqual({ 'À répartir': 40 })
  })

  it('garde le choix quand la vente est facturée, et le total après un avoir', async () => {
    const poule = await espece('Poule'), cane = await espece('Cane')
    for (const [e, n] of [[poule, 300], [cane, 100]] as const) await pondre(await lot(e, 'Lot'), n)
    const { data: { id } } = await vente('oeufs', 40)
    await affecter({ cles: [`vente_produit:${id}`], parts: [{ especeId: poule, lotId: null, part: 60 }, { especeId: cane, lotId: null, part: 40 }] })
    await envoyer(modifierVente, { id, creerFacture: true }, 'PATCH')
    expect(revenus(await analyse())).toEqual({ Poule: 24, Cane: 16 })
    const { factureId } = await prisma.venteProduit.findUniqueOrThrow({ where: { id } })
    await envoyer(creerFacture, { type: 'avoir', clientNom: 'Client fictif', objet: 'Rabais', date: '2026-12-24', totalHT: 10, totalTVA: 0, totalTTC: 10, statut: 'emise', factureOrigineId: factureId,
      lignes: [{ description: 'Rabais', quantite: 1, unite: 'unité', prixUnitaire: 10, tauxTVA: 0, montantHT: 10, montantTVA: 0, montantTTC: 10 }] })
    const a = await analyse()
    expect([revenus(a), a.stats.totalRevenus]).toEqual([{ Poule: 18, Cane: 12 }, 30])
    expect((await lignes(poule)).map((l) => [l.canal.split(' ')[0], l.part]).sort()).toEqual([['Avoir', -6], ['Facture', 24]])
  })

  it('remonte d’un fromage au lait dont il est fait', async () => {
    const chevre = await espece('Chèvre', 'lait'), vache = await espece('Vache', 'lait'), chevres = await lot(chevre, 'Chèvres'), vaches = await lot(vache, 'Vaches')
    const fromage = await prisma.lotFromage.create({ data: { userId, numeroLot: 'L-1', dateFabrication: new Date('2026-05-02'), typeFromage: 'Tomme', volumeLaitUtiliseL: 50, nbPieces: 5, poidsTotalKg: 5 } })
    await prisma.collecteLait.create({ data: { userId, date: new Date('2026-05-01'), traite: 'Matin', lotId: chevres, quantiteLitres: 50, lotFromageId: fromage.id } })
    await prisma.collecteLait.create({ data: { userId, date: new Date('2026-05-01'), traite: 'Matin', lotId: vaches, quantiteLitres: 200 } })
    await prisma.venteProduit.create({ data: { userId, date: new Date('2026-06-10'), type: 'fromage', quantite: 1, unite: 'kg', prixUnitaire: 20, prixTotal: 20, lotFromageId: fromage.id } })
      .then((v) => prisma.venteManuelle.create({ data: { userId, date: v.date, categorie: 'produits_transformes', description: 'Tomme', montant: 20, module: 'elevage', auto: true, sourceType: 'vente_produit', sourceId: v.id } }))
    await panier({ sourceType: 'caisse', sourceRef: 'ticket-2' }, [['Tomme', 'produits_transformes', 10]])
    const a = await analyse()
    expect(revenus(a)).toEqual({ 'Chèvre': 20, 'À répartir': 10 })
    expect(a.aRattacher).toMatchObject([{ famille: 'Produits transformés', rattachement: { lien: 'propose', parts: [{ especeId: vache, part: 80 }, { especeId: chevre, part: 20 }] } }])
  })

  it('isole une charge commune, puis la partage, sans recompter un soin', async () => {
    const poule = await espece('Poule'), cane = await espece('Cane'), pondeuses = await lot(poule, 'Pondeuses')
    await lot(cane, 'Canes')
    await prisma.soinAnimal.create({ data: { userId, lotId: pondeuses, type: 'Vermifuge', date: new Date('2026-05-01'), fait: true, cout: 15 } })
    const depenser = (categorie: string, montant: number) => prisma.depenseManuelle.create({ data: { userId, categorie, description: categorie, date: new Date('2026-05-02'), montant, module: 'elevage', comptable: true } })
    await depenser('veterinaire', 15)
    const { id } = await depenser('energie', 100)
    const avant = await analyse()
    expect(avant.ateliers.map((x) => [x.libelle, x.couts.total]).filter((x) => x[1])).toEqual([['Poule', 15], ['À répartir', 100]])
    await affecter({ cles: [`depense:${id}`], parts: [{ especeId: poule, lotId: null, part: 70 }, { especeId: null, lotId: null, part: 30 }] })
    expect((await analyse()).ateliers.map((x) => [x.libelle, x.couts.total]).filter((x) => x[1])).toEqual([['Poule', 85], ['Commun à l’élevage', 30]])
  })

  it('garde ce qui est acheté au-delà des soins et des rations notés', async () => {
    const poule = await espece('Poule'), pondeuses = await lot(poule, 'Pondeuses')
    await lot(await espece('Cane'), 'Canes')
    await prisma.soinAnimal.create({ data: { userId, lotId: pondeuses, type: 'Vermifuge', date: new Date('2026-05-01'), fait: true, cout: 5 } })
    await prisma.depenseManuelle.createMany({ data: [500, 300].map((montant) => ({ userId, categorie: 'veterinaire', description: `Facture ${montant}`, date: new Date('2026-05-02'), montant, module: 'elevage', comptable: true })) })
    const a = await analyse()
    expect(a.ateliers.map((x) => [x.libelle, x.couts.total]).filter((x) => x[1])).toEqual([['Poule', 5], ['À répartir', 795]])
    const detail = (await (await lireLignes(new NextRequest('http://localhost/api/elevage/economie?annee=2026&atelier=non_affecte&soins=5&alimentation=0'))).json()).data as LigneElevage[]
    expect(detail.reduce((s, l) => s + l.montant, 0)).toBe(795)
    invalidateKpi(userId)
    expect((await computeCoutsProduction(userId, 2026)).parModule.elevage.couts).toBe(800)
  })

  it('compte l’achat d’un animal dont la date d’arrivée a été effacée', async () => {
    const poule = await espece('Poule'), id = (await prisma.animal.create({ data: { userId, especeAnimaleId: poule, nom: 'Animal fictif', sexe: 'femelle', statut: 'actif', prixAchat: 300 } })).id
    await prisma.depenseManuelle.create({ data: { userId, categorie: 'achats', description: 'Achat animal', date: new Date('2026-04-01'), montant: 300, module: 'elevage', comptable: true, auto: true, sourceType: 'achat_animal_individuel', sourceId: id } })
    const cout = async () => (await analyse()).ateliers.map((x) => [x.libelle, x.couts.total])
    expect(await cout()).toEqual([['Poule', 300]])
    await prisma.animal.update({ where: { id }, data: { dateArrivee: new Date('2026-04-01') } })
    expect(await cout()).toEqual([['Poule', 300]])
  })

  it('un avoir tardif et une commande annulée reviennent à l’atelier de la vente défaite', async () => {
    const poule = await espece('Poule'), pondeuses = await lot(poule, 'Pondeuses')
    await pondre(pondeuses, 300, '2026-03-01')
    const piece = (type: string, date: string, plus: object = {}) => prisma.facture.create({ data: { userId, numero: `${type}-${date}`, type, statut: 'emise', date: new Date(date), clientNom: 'Client fictif', objet: 'Œufs', totalHT: 100, totalTVA: 0, totalTTC: 100, emetteurSnapshot: { devise: 'EUR' },
      lignes: { create: [{ description: 'Œufs', quantite: 1, prixUnitaire: 100, tauxTVA: 0, montantHT: 100, montantTVA: 0, montantTTC: 100, atelier: 'elevage', categorieComptable: 'oeufs' }] }, ...plus } })
    const f = await piece('facture', '2026-03-05')
    expect(revenus(await analyse())).toEqual({ Poule: 100 })
    await piece('avoir', '2026-06-15', { factureOrigineId: f.id })
    const a = await analyse()
    expect([revenus(a), a.aRattacher]).toEqual([{}, []])
  })

  it('un avoir partiel ne défait que la ligne qu’il nomme', async () => {
    const poule = await espece('Poule'), brebis = await espece('Brebis', 'viande'), agneaux = await lot(brebis, 'Agneaux')
    await pondre(await lot(poule, 'Pondeuses'), 300, '2026-03-01')
    await prisma.abattage.create({ data: { userId, lotId: agneaux, date: new Date('2026-03-01'), quantite: 1, destination: 'vente', poidsCarcasse: 20 } })
    const ligne = (description: string, montant: number, categorieComptable: string | null) => ({ description, quantite: 1, prixUnitaire: montant, tauxTVA: 0, montantHT: montant, montantTVA: 0, montantTTC: montant, ...(categorieComptable ? { atelier: 'elevage', categorieComptable } : {}) })
    const piece = (type: string, date: string, lignes: object[], total: number, plus: object = {}) => prisma.facture.create({ data: { userId, numero: `${type}-${date}`, type, statut: 'emise', date: new Date(date), clientNom: 'Client fictif', objet: 'Produits', totalHT: total, totalTVA: 0, totalTTC: total, emetteurSnapshot: { devise: 'EUR' }, lignes: { create: lignes as never }, ...plus } })
    const f = await piece('facture', '2026-03-05', [ligne('Œufs', 100, 'oeufs'), ligne('Agneau', 200, 'viande')], 300)
    expect(revenus(await analyse())).toEqual({ Poule: 100, Brebis: 200 })
    await piece('avoir', '2026-03-20', [ligne('œufs ', 100, null)], 100, { factureOrigineId: f.id })
    expect(revenus(await analyse())).toEqual({ Brebis: 200 })
  })

  it('refuse une ligne d’ailleurs, une espèce absente de l’élevage et une ligne sans proposition', async () => {
    const poule = await espece('Poule'), autre = await espece('Autruche')
    await lot(poule, 'Pondeuses')
    const { data: { id } } = await vente('autre', 25)
    const cle = `vente_produit:${id}`, entier = (especeId: string | null, lotId: number | null = null) => [{ especeId, lotId, part: 100 }]
    expect((await affecter({ cles: ['vente:1'], parts: entier(poule) })).statut).toBe(409)
    expect((await affecter({ cles: [cle], parts: entier(autre) })).statut).toBe(409)
    expect((await affecter({ cles: [cle] })).statut).toBe(409)
    expect((await affecter({ cles: [cle], parts: [{ especeId: poule, lotId: null, part: 60 }] })).statut).toBe(400)
    expect(await prisma.affectationElevage.count({ where: { userId } })).toBe(0)
  })
})
