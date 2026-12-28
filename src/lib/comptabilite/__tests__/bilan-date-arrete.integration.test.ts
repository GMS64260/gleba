/**
 * Bilan et statistiques d'un exercice, sur PostgreSQL :
 * - FB-VY5BVE : le résultat du bilan comptait la TVA, ajoutée une seconde fois au passif ;
 * - FB-FPG4WB : le matériel était à l'actif TTC et déduit en entier du résultat ;
 * - FB-02YDYI : une vente à venir entrait dans les créances et les catégories,
 *   pas dans le résultat ni dans le total des revenus ;
 * - l'argent reçu de trop, à rendre au client, n'était nulle part.
 */
import { randomUUID } from 'node:crypto'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth-utils', async () => (await import('./fixtures/ferme-comptable')).authFictive)
vi.mock('@/lib/abonnement/serveur', () => ({ serviceAutorise: async () => true }))

import prisma from '@/lib/prisma'
import { GET as bilanRoute } from '@/app/api/comptabilite/bilan/route'
import { GET as revenusRoute } from '@/app/api/comptabilite/revenus/route'
import { POST as creerDepense } from '@/app/api/comptabilite/depenses-manuelles/route'
import { POST as creerFacture } from '@/app/api/comptabilite/factures/route'
import { POST as creerVente } from '@/app/api/comptabilite/ventes-manuelles/route'
import { PATCH as modifierVenteElevage, POST as vendreElevage } from '@/app/api/elevage/ventes/route'
import { createVenteFromProductionBois, createVenteFromRecolte, createVenteFromRecolteArbre, createVenteFromVenteProduit } from '@/lib/auto-compta'
import { enregistrerReglement } from '@/lib/comptabilite/reglements'
import { calculerStatsExercice } from '@/lib/comptabilite/stats-exercice'
import { getKpiCompta } from '@/lib/kpi'
import { appeler, BASE_JETABLE, creerFerme, soldesFec } from './fixtures/ferme-comptable'

const vendre = (corps: object = {}) => appeler(creerVente, 'comptabilite/ventes-manuelles', 'POST', {
  date: '2026-12-10', categorie: 'oeufs', description: 'Œufs', quantite: null, unite: null, prixUnitaire: null, montant: 105.5, clientNom: null,
  module: 'elevage', paye: false, tauxTVA: 5.5, journal: 'VE', modeReglement: null, numeroPiece: null, pjUrl: null, ...corps,
})
const acheter = (corps: object = {}) => appeler(creerDepense, 'comptabilite/depenses-manuelles', 'POST', {
  date: '2026-12-10', categorie: 'materiel', description: 'Matériel fictif', montant: 1200, fournisseurNom: null,
  module: 'autre', paye: false, tauxTVA: 20, journal: 'AC', modeReglement: null, numeroPiece: null, pjUrl: null, ...corps,
})
const lireBilan = (annee = 2026) => appeler(bilanRoute, `comptabilite/bilan?year=${annee}`)

describe.skipIf(!BASE_JETABLE)('bilan et statistiques à une même date', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-24T10:00:00.000Z') }) })
  afterEach(() => { vi.useRealTimers() })
  afterAll(async () => { await prisma.$disconnect() })

  it('FB-VY5BVE : vente à crédit de 105,50 €, résultat hors taxe et aucun écart', async () => {
    await creerFerme()
    await vendre()
    const b = await lireBilan()
    expect(b.arreteAu).toBe('2026-12-24')
    expect(b.actif).toMatchObject({ immobilisations: 0, creances: 105.5, creditTVA: 0 })
    expect(b.passif).toMatchObject({ resultatExercice: 100, tvaAPayer: 5.5, dettesFournisseurs: 0, ecartEquilibrage: 0 })
    expect([b.totalActif, b.totalPassif]).toEqual([105.5, 105.5])
    expect(await soldesFec()).toEqual({ '411000': 105.5, '445700': -5.5, '701300': -100 })
  })

  it('FB-FPG4WB : matériel de 1 200 € au réel, 1 000 € d’immobilisation et 200 € de crédit de TVA', async () => {
    await creerFerme()
    await acheter()
    const b = await lireBilan()
    expect(b.actif).toMatchObject({ immobilisations: 1000, creditTVA: 200, creances: 0 })
    expect(b.passif).toMatchObject({ resultatExercice: 0, dettesFournisseurs: 1200, tvaAPayer: 0, ecartEquilibrage: 0 })
    expect([b.totalActif, b.totalPassif]).toEqual([1200, 1200])
  })

  it('FB-FPG4WB : le même achat en franchise s’immobilise au prix payé', async () => {
    await creerFerme('franchise-293b')
    await acheter()
    const b = await lireBilan()
    expect(b.actif).toMatchObject({ immobilisations: 1200, creditTVA: 0 })
    expect(b.passif).toMatchObject({ resultatExercice: 0, dettesFournisseurs: 1200, tvaAPayer: 0, ecartEquilibrage: 0 })
  })

  it('l’écart est ce qui a été réglé : créances − dettes − bénéfice TTC', async () => {
    const userId = await creerFerme()
    await vendre()
    await vendre({ montant: 21.1, paye: true, modeReglement: 'Espèces' })
    await acheter()
    await acheter({ categorie: 'carburant', montant: 60, paye: true, modeReglement: 'CB' })
    await acheter({ categorie: 'semences', montant: 24.99 })
    const b = await lireBilan()
    const { beneficeYtd } = await getKpiCompta(userId, 2026)
    // Encaissé 21,10 €, payé 60 € : 38,90 € de trésorerie que Gleba ne suit pas.
    expect(b.passif.ecartEquilibrage).toBe(38.9)
    expect(Math.round((b.actif.creances - b.passif.dettesFournisseurs - beneficeYtd) * 100) / 100).toBe(38.9)
    // Résultat des classes 6 et 7 du FEC : 100 + 20 − 50 − 20,83.
    const fec = await soldesFec()
    const classes6et7 = -Object.entries(fec).filter(([c]) => /^[67]/.test(c)).reduce((s, [, solde]) => s + solde, 0)
    expect(b.passif.resultatExercice).toBe(Math.round(classes6et7 * 100) / 100)
    expect(b.actif.immobilisations).toBe(fec['215400'])
  })

  it('facture de 120 € payée puis avoir de 24 € : 24 € à rendre au client, jusqu’au remboursement', async () => {
    const userId = await creerFerme()
    const piece = async (type: string, montantHT: number, extra: object = {}) => {
      const ligne = { description: 'Panier fictif', quantite: 1, unite: 'unité', prixUnitaire: montantHT, tauxTVA: 20, montantHT, montantTVA: montantHT * 0.2, montantTTC: montantHT * 1.2 }
      return (await appeler(creerFacture, 'comptabilite/factures', 'POST', { type, date: '2026-12-10', clientNom: 'Client fictif', objet: 'Produits', statut: 'emise',
        lignes: [ligne], totalHT: ligne.montantHT, totalTVA: ligne.montantTVA, totalTTC: ligne.montantTTC, ...extra })).data.id as number
    }
    const verser = (id: number, montant: number, remboursement: boolean) => enregistrerReglement(userId, userId,
      { type: 'Facture', id, montant, date: new Date('2026-12-12T09:00:00.000Z'), modeReglement: 'Virement', cleIdempotence: randomUUID(), remboursement })
    const etat = async () => {
      const b = await lireBilan()
      expect(Math.round((b.actif.creances - b.passif.clientsARembourser - b.passif.dettesFournisseurs - (await getKpiCompta(userId, 2026)).beneficeYtd) * 100) / 100).toBe(b.passif.ecartEquilibrage)
      return { creances: b.actif.creances, aRendre: b.passif.clientsARembourser, fec: (await soldesFec())['411000'] }
    }
    const facture = await piece('facture', 100)
    expect(await etat()).toEqual({ creances: 120, aRendre: 0, fec: 120 })
    await verser(facture, 120, false)
    expect(await etat()).toEqual({ creances: 0, aRendre: 0, fec: 0 })
    await piece('avoir', 20, { factureOrigineId: facture })
    expect(await etat()).toEqual({ creances: 0, aRendre: 24, fec: -24 })
    await verser(facture, 24, true)
    expect(await etat()).toEqual({ creances: 0, aRendre: 0, fec: 0 })
  })

  it('payée à la vente en 2025, corrigée par un avoir en 2026 : à rendre au client, comme au FEC ; rien pour un avoir de la même année', async () => {
    const userId = await creerFerme()
    vi.setSystemTime(new Date('2025-12-10T10:00:00.000Z'))
    await prisma.productionOeuf.create({ data: { userId, date: new Date('2025-12-08T00:00:00.000Z'), quantite: 200 } })
    await appeler(vendreElevage, 'elevage/ventes', 'POST', { date: '2025-12-10', type: 'oeufs', description: 'Œufs', quantite: 10, unite: 'douzaine', prixUnitaire: 6, client: 'Client fictif', tauxTVA: 5.5, paye: true, modeReglement: 'Espèces' })
    const vente = await prisma.venteProduit.findFirstOrThrow({ where: { userId } })
    await appeler(modifierVenteElevage, 'elevage/ventes', 'PATCH', { id: vente.id, creerFacture: true })
    const facture = await prisma.facture.findFirstOrThrow({ where: { userId } })
    expect([facture.statut, facture.modePaiement, facture.totalTTC]).toEqual(['payee', 'especes', 60])
    const crediter = (date: string, montantHT: number, montantTVA: number) => {
      const montantTTC = Math.round((montantHT + montantTVA) * 100) / 100
      return appeler(creerFacture, 'comptabilite/factures', 'POST', { type: 'avoir', date, clientNom: 'Client fictif', objet: 'Avoir', statut: 'emise', factureOrigineId: facture.id,
        lignes: [{ description: 'Œufs', quantite: 1, unite: 'lot', prixUnitaire: montantHT, tauxTVA: 5.5, montantHT, montantTVA, montantTTC }], totalHT: montantHT, totalTVA: montantTVA, totalTTC: montantTTC })
    }
    // Avoir de la même année : le FEC ne retient que le net, rien à rendre.
    await crediter('2025-12-10', 5.69, 0.31)
    expect([(await lireBilan(2025)).passif.clientsARembourser, (await soldesFec(2025))['411000']]).toEqual([0, 0])
    vi.setSystemTime(new Date('2026-01-15T10:00:00.000Z'))
    await crediter('2026-01-15', 22.75, 1.25)
    expect((await soldesFec(2026))['411000']).toBe(-24)
    expect((await lireBilan(2026)).passif.clientsARembourser).toBe(24)
    // Le bilan de 2025 ne change pas.
    expect((await lireBilan(2025)).passif.clientsARembourser).toBe(0)
  })

  it('FB-02YDYI : une vente du 29/12 n’entre nulle part le 24, puis partout le jour même', async () => {
    const userId = await creerFerme()
    await vendre({ date: '2026-12-29' })
    const etat = async () => {
      const b = await lireBilan()
      const s = await calculerStatsExercice(userId, 2026)
      return {
        arreteAu: b.arreteAu, creances: b.actif.creances, tva: b.passif.tvaAPayer, resultat: b.passif.resultatExercice, ecart: b.passif.ecartEquilibrage,
        revenus: s.stats.revenus, categories: s.charts.revenusParCategorie.map((c) => [c.categorie, c.montant]),
      }
    }
    expect(await etat()).toEqual({ arreteAu: '2026-12-24', creances: 0, tva: 0, resultat: 0, ecart: 0, revenus: 0, categories: [] })
    // Transactions garde l'exercice entier.
    expect((await appeler(revenusRoute, 'comptabilite/revenus?year=2026')).stats.total).toBe(105.5)

    for (const jour of ['2026-12-29', '2026-12-30']) {
      vi.setSystemTime(new Date(`${jour}T06:00:00.000Z`))
      expect(await etat()).toEqual({ arreteAu: jour, creances: 105.5, tva: 5.5, resultat: 100, ecart: 0, revenus: 105.5, categories: [['Oeufs', 105.5]] })
    }
    // Un an plus tard, l'exercice clos s'arrête au 31 décembre.
    vi.setSystemTime(new Date('2027-02-01T10:00:00.000Z'))
    expect(await etat()).toMatchObject({ arreteAu: '2026-12-31', creances: 105.5, tva: 5.5, resultat: 100, ecart: 0, revenus: 105.5 })
  })

  it('FB-02YDYI : chaque source d’atelier datée après aujourd’hui attend son jour', async () => {
    const userId = await creerFerme()
    const date = new Date('2026-12-29T09:00:00.000Z')
    const espece = await prisma.espece.create({ data: { id: `Radis-${userId}`, nom: 'Radis', type: 'legume', rendement: 2, uniteRendement: 'kg_m2', userId } })
    const arbre = await prisma.arbre.create({ data: { userId, nom: 'Noyer fictif', type: 'fruitier', posX: 0, posY: 0 } })
    // Chaque vente avec l'écriture que sa route lui crée : le graphique lit les pièces du total (revue du 2026-12-27).
    await createVenteFromVenteProduit(userId, await prisma.venteProduit.create({ data: { userId, date, type: 'miel', quantite: 1, unite: 'kg', prixUnitaire: 10, prixTotal: 10 } }))
    await createVenteFromRecolte(userId, await prisma.recolte.create({ data: { userId, especeId: espece.id, date, dateVente: date, quantite: 1, unite: 'kg', statut: 'vendu', prixTotal: 11 } }))
    await createVenteFromRecolteArbre(userId, await prisma.recolteArbre.create({ data: { userId, arbreId: arbre.id, date, dateVente: date, quantite: 1, statut: 'vendu', prixTotal: 12 } }))
    await createVenteFromProductionBois(userId, await prisma.productionBois.create({ data: { userId, arbreId: arbre.id, date, dateVente: date, type: 'elagage', statut: 'vendu', prixVente: 13 } }))
    await prisma.operationArbre.create({ data: { userId, arbreId: arbre.id, date, type: 'taille', cout: 14, fait: true } })
    await prisma.intervention.create({ data: { userId, date, type: 'irrigation', fait: true, intrantCout: 15, coutTotal: 15 } })
    const lire = async () => {
      const { charts, stats } = await calculerStatsExercice(userId, 2026)
      return { categories: charts.revenusParCategorie.map((c) => c.montant).sort(), depenses: stats.depensesParModule }
    }
    expect(await lire()).toEqual({ categories: [], depenses: { elevage: 0, verger: 0, potager: 0, autre: 0 } })
    vi.setSystemTime(new Date('2026-12-29T18:00:00.000Z'))
    expect(await lire()).toEqual({ categories: [10, 11, 12, 13], depenses: { elevage: 0, verger: 14, potager: 15, autre: 0 } })
  })

  it('une vente de plusieurs produits se partage entre ses catégories', async () => {
    const userId = await creerFerme()
    const ligne = (ordre: number, categorie: string, atelier: string, montantTTC: number) => ({ ordre, libelle: categorie, atelier, categorie, quantite: 1, unite: 'kg', tauxTVA: 0, montantHT: montantTTC, montantTVA: 0, montantTTC })
    await prisma.venteManuelle.create({ data: { userId, date: new Date('2026-12-10T00:00:00.000Z'), categorie: 'legumes', description: 'Panier fictif', module: 'boutique', montant: 10.55, montantHT: 10.55, montantTVA: 0, tauxTVA: 0,
      auto: true, sourceType: 'commande_boutique', sourceId: 1, lignes: { create: [ligne(0, 'legumes', 'potager', 6.33), ligne(1, 'fruits', 'verger', 4.22)] } } })
    const { charts } = await calculerStatsExercice(userId, 2026)
    expect(charts.revenusParCategorie.map((c) => [c.categorie, c.montant])).toEqual([['Légumes', 6.33], ['Fruits', 4.22]])
  })

  it('une intervention détachée de son arbre supprimé reste dans l’atelier de son écriture', async () => {
    const userId = await creerFerme()
    const { id } = await prisma.intervention.create({ data: { userId, date: new Date('2026-12-10T00:00:00.000Z'), type: 'traitement', fait: true, intrantCout: 40, coutTotal: 40 } })
    await prisma.depenseManuelle.create({ data: { userId, date: new Date('2026-12-10T00:00:00.000Z'), categorie: 'intrants', description: 'Traitement', module: 'verger', montant: 40, montantHT: 33.33, montantTVA: 6.67, tauxTVA: 20, auto: true, sourceType: 'intervention', sourceId: id } })
    const { stats } = await calculerStatsExercice(userId, 2026)
    expect(stats.depensesParModule).toEqual({ elevage: 0, verger: 40, potager: 0, autre: 0 })
  })
})
