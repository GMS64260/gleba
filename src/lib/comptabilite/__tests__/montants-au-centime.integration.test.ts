/**
 * FB-88N2JL : le TTC d'une écriture est au centime. Deux ventes à 10,075 €
 * donnaient 20,15 € de revenus, 20,14 € de créances et 20,16 € au FEC.
 * Une écriture d'avant la règle garde son montant en base : c'est sa lecture
 * qui l'arrondit, partout de la même façon.
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth-utils', async () => (await import('./fixtures/ferme-comptable')).authFictive)
vi.mock('@/lib/abonnement/serveur', () => ({ serviceAutorise: async () => true }))

import prisma from '@/lib/prisma'
import { GET as bilanRoute } from '@/app/api/comptabilite/bilan/route'
import { GET as depensesRoute } from '@/app/api/comptabilite/depenses/route'
import { GET as depensesManuellesRoute, POST as creerDepense } from '@/app/api/comptabilite/depenses-manuelles/route'
import { GET as revenusRoute } from '@/app/api/comptabilite/revenus/route'
import { GET as sourcesRoute } from '@/app/api/comptabilite/sources/route'
import { GET as ventesManuellesRoute, POST as creerVente } from '@/app/api/comptabilite/ventes-manuelles/route'
import { chargerEncoursCompta } from '@/lib/comptabilite/encours'
import { calculerStatsExercice } from '@/lib/comptabilite/stats-exercice'
import { computeTvaPeriode } from '@/lib/kpi/tva'
import { appeler, BASE_JETABLE, creerFerme, soldesFec, total } from './fixtures/ferme-comptable'

const JOUR = new Date('2026-12-10T00:00:00.000Z')

describe.skipIf(!BASE_JETABLE)('FB-88N2JL : montants d’écriture au centime', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-24T10:00:00.000Z') }) })
  afterEach(() => { vi.useRealTimers() })
  afterAll(async () => { await prisma.$disconnect() })

  /** Tous les écrans qui montrent les recettes, puis les dépenses, de l'exercice 2026. */
  async function lire(userId: string) {
    const s = await calculerStatsExercice(userId, 2026)
    const revenus = await appeler(revenusRoute, 'comptabilite/revenus?year=2026&limit=5000')
    const sources = await appeler(sourcesRoute, 'comptabilite/sources?year=2026')
    const ventes = await appeler(ventesManuellesRoute, 'comptabilite/ventes-manuelles?limit=5000')
    const depenses = await appeler(depensesRoute, 'comptabilite/depenses?year=2026&limit=5000')
    const saisies = await appeler(depensesManuellesRoute, 'comptabilite/depenses-manuelles?limit=5000')
    const bilan = await appeler(bilanRoute, 'comptabilite/bilan?year=2026')
    const encours = await chargerEncoursCompta(userId, null, new Date('2026-12-31T22:59:59.999Z'), 'EUR')
    const tva = await computeTvaPeriode(userId, new Date(2026, 0, 1), new Date(2026, 11, 31, 23, 59, 59, 999))
    const fec = await soldesFec()
    return {
      recettes: {
        tableauDeBord: s.stats.revenus, impayes: s.stats.revenusNonPayes, mois: total(s.charts.mensuel.map((m) => m.revenus)),
        categories: total(s.charts.revenusParCategorie.map((c) => c.montant)), transactions: revenus.stats.total, ateliers: total(Object.values(revenus.stats.parModule)),
        lignes: total(revenus.data.map((l: { montant: number }) => l.montant)), sources: sources.parDevise[0]?.total ?? 0,
        ventesSaisies: ventes.stats.total, creances: encours.creances.total, bilan: bilan.actif.creances, fec411: fec['411000'],
        tva: total([tva.collectee.baseTotal, tva.collectee.total]),
      },
      charges: {
        tableauDeBord: s.stats.depenses, impayees: s.stats.depensesNonPayees, mois: total(s.charts.mensuel.map((m) => m.depenses)),
        categories: total(s.charts.depensesParCategorie.map((c) => c.montant)), transactions: total([depenses.stats.total]), ateliers: total(Object.values(depenses.stats.parModule)),
        lignes: total(depenses.data.map((l: { montant: number }) => l.montant)), depensesSaisies: saisies.stats.total,
        dettes: encours.dettes.total, bilan: bilan.passif.dettesFournisseurs, fec401: total([-(fec['401000'] ?? 0)]),
        tva: total([tva.deductible.baseTotal, tva.deductible.total]),
      },
    }
  }
  const partout = (montants: Record<string, number>, attendu: number) =>
    expect(montants).toEqual(Object.fromEntries(Object.keys(montants).map((k) => [k, attendu])))

  /** Corps envoyé par Transactions > Nouvelle opération. */
  const saisie = (categorie: string, module: string, tauxTVA: number, journal: string) =>
    ({ date: '2026-12-10', categorie, description: 'Saisie fictive', montant: 10.075, module, paye: false, tauxTVA, journal, modeReglement: null, numeroPiece: null, pjUrl: null })

  it('deux ventes et deux achats saisis à 10,075 € : 20,16 € partout', async () => {
    const userId = await creerFerme()
    for (let i = 0; i < 2; i++) {
      await appeler(creerVente, 'comptabilite/ventes-manuelles', 'POST', { ...saisie('oeufs', 'elevage', 5.5, 'VE'), quantite: 32.5, unite: 'douzaine', prixUnitaire: 0.31, clientNom: null })
      await appeler(creerDepense, 'comptabilite/depenses-manuelles', 'POST', { ...saisie('semences', 'potager', 20, 'AC'), fournisseurNom: null })
    }
    // La quantité et le prix unitaire gardent leur précision.
    expect(await prisma.venteManuelle.findFirst({ where: { userId }, select: { montant: true, montantHT: true, montantTVA: true, quantite: true, prixUnitaire: true } }))
      .toEqual({ montant: 10.08, montantHT: 9.55, montantTVA: 0.53, quantite: 32.5, prixUnitaire: 0.31 })
    expect(await prisma.depenseManuelle.findFirst({ where: { userId }, select: { montant: true, montantHT: true, montantTVA: true } }))
      .toEqual({ montant: 10.08, montantHT: 8.4, montantTVA: 1.68 })
    const { recettes, charges } = await lire(userId)
    partout(recettes, 20.16)
    partout(charges, 20.16)
  })

  it('les mêmes écritures d’avant, gardées à 10,075 € en base, se lisent aussi 20,16 €', async () => {
    const userId = await creerFerme()
    const commun = { userId, date: JOUR, description: 'Écriture ancienne', montant: 10.075, paye: false }
    await prisma.venteManuelle.createMany({ data: [0, 1].map(() => ({ ...commun, categorie: 'oeufs', module: 'elevage', tauxTVA: 5.5, montantHT: 9.55, montantTVA: 0.53, journal: 'VE' })) })
    await prisma.depenseManuelle.createMany({ data: [0, 1].map(() => ({ ...commun, categorie: 'semences', module: 'potager', tauxTVA: 20, montantHT: 8.4, montantTVA: 1.68, journal: 'AC' })) })
    const { recettes, charges } = await lire(userId)
    partout(recettes, 20.16)
    partout(charges, 20.16)
    // Rien n'est réécrit.
    expect((await prisma.venteManuelle.findMany({ where: { userId }, select: { montant: true } })).map((v) => v.montant)).toEqual([10.075, 10.075])
  })

  it('trois interventions d’avant à 10,675 € : 32,04 € partout', async () => {
    const userId = await creerFerme()
    for (let i = 0; i < 3; i++) {
      const { id } = await prisma.intervention.create({ data: { userId, type: 'irrigation', date: JOUR, fait: true, intrantCout: 10.675, coutTotal: 10.675 } })
      await prisma.depenseManuelle.create({ data: { userId, date: JOUR, categorie: 'intrants', description: 'Intervention', module: 'potager', montant: 10.675, tauxTVA: 20, montantHT: 10.675 / 1.2, montantTVA: 10.675 - 10.675 / 1.2, paye: false, auto: true, sourceType: 'intervention', sourceId: id } })
    }
    partout((await lire(userId)).charges, 32.04)
  })
})
