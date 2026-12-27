/**
 * Dépenses au FEC et à la TVA, sur PostgreSQL :
 * - FB-ALWWYE : la TVA d'un matériel immobilisé va au 445620, comme en case 19 de l'aide CA3 ;
 * - FB-AGGHEX : corriger la catégorie d'un engrais ne l'envoie plus en charges diverses ;
 * - FB-ZBE3R7 : la dernière seconde d'un trimestre lui appartient jusqu'au bout.
 */
import { NextRequest } from 'next/server'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth-utils', async () => (await import('./fixtures/ferme-comptable')).authFictive)
vi.mock('@/lib/abonnement/serveur', () => ({ serviceAutorise: async () => true }))

import prisma from '@/lib/prisma'
import { GET as ca3Route } from '@/app/api/comptabilite/tva/ca3/route'
import { GET as depensesRoute } from '@/app/api/comptabilite/depenses/route'
import { GET as depensesManuellesRoute, PATCH as corrigerDepense, POST as creerDepense } from '@/app/api/comptabilite/depenses-manuelles/route'
import { GET as tvaRoute } from '@/app/api/comptabilite/tva/route'
import { computeTvaPeriode } from '@/lib/kpi/tva'
import { appeler, BASE_JETABLE, creerFerme, soldesFec } from './fixtures/ferme-comptable'

const depenser = (corps: object) => appeler(creerDepense, 'comptabilite/depenses-manuelles', 'POST', {
  date: '2026-12-10', description: 'Achat fictif', montant: 120, fournisseurNom: null, module: 'potager', paye: false,
  tauxTVA: 20, journal: 'AC', modeReglement: null, numeroPiece: null, pjUrl: null, ...corps,
})

describe.skipIf(!BASE_JETABLE)('dépenses au FEC et à la TVA', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-24T10:00:00.000Z') }) })
  afterEach(() => { vi.useRealTimers() })
  afterAll(async () => { await prisma.$disconnect() })

  it('FB-ALWWYE : la TVA du matériel au 445620, celle des autres achats au 445660, comme l’aide CA3', async () => {
    const userId = await creerFerme()
    await depenser({ categorie: 'materiel', montant: 1200 })
    await depenser({ categorie: 'petit_outillage', montant: 60 })
    expect(await soldesFec()).toEqual({ '215400': 1000, '401000': -1260, '445620': 200, '445660': 10, '606300': 50 })
    const { deductible } = await computeTvaPeriode(userId, new Date(2026, 0, 1), new Date(2026, 11, 31, 23, 59, 59, 999))
    expect([deductible.immobilisations, deductible.total]).toEqual([200, 210])
  })

  it('FB-ALWWYE : en franchise, le matériel entier au 215400 et aucune taxe', async () => {
    await creerFerme('franchise-293b')
    await depenser({ categorie: 'materiel', montant: 1200 })
    expect(await soldesFec()).toEqual({ '215400': 1200, '401000': -1200 })
  })

  it('FB-AGGHEX : un engrais créé, corrigé ou enregistré avant la règle reste au 601400', async () => {
    const userId = await creerFerme()
    const attendu = { '401000': -120, '445660': 20, '601400': 100 }
    const { id } = await depenser({ categorie: 'fertilisants' })
    expect(await soldesFec()).toEqual(attendu)
    // Clé que l'ancien formulaire de correction envoyait, encore en base sur d'anciennes dépenses.
    await appeler(corrigerDepense, 'comptabilite/depenses-manuelles', 'PATCH', { id, categorie: 'engrais' })
    expect(await soldesFec()).toEqual(attendu)

    // Rouverte et corrigée sans toucher à la catégorie, elle garde la sienne.
    await appeler(corrigerDepense, 'comptabilite/depenses-manuelles', 'PATCH', { id, description: 'Engrais fictif' })
    expect((await prisma.depenseManuelle.findFirstOrThrow({ where: { userId } })).categorie).toBe('engrais')
    await depenser({ categorie: 'fertilisants', montant: 60 })
    const liste = await appeler(depensesRoute, 'comptabilite/depenses?year=2026')
    expect(liste.stats.parCategorie).toEqual([{ categorie: 'Engrais et amendements', monnaie: 'EUR', montant: 180 }])
    for (const cle of ['fertilisants', 'engrais'])
      expect((await appeler(depensesManuellesRoute, `comptabilite/depenses-manuelles?categorie=${cle}`)).stats).toEqual({ total: 180, count: 2 })
  })

  /** TVA déductible de la période, à la route TVA et dans l'aide CA3 téléchargée. */
  async function deductible(periode: string) {
    const tva = await appeler(tvaRoute, `comptabilite/tva?${periode}`)
    const csv = await (await ca3Route(new NextRequest(`http://localhost/api/comptabilite/tva/ca3?${periode}&format=csv`))).text()
    return [tva.deductible.total, Number(/"TVA déductible totale";([\d.]+)/.exec(csv)?.[1])]
  }
  // Minuit à Paris : 22 h UTC la veille en heure d'été, 23 h en hiver.
  it.each([
    ['31 mars, heure d’été', '2026-03-31T21:59:59', 1, '2026-03-31T22:00:00.000Z', 'year=2026&trimestre=2'],
    ['30 septembre', '2026-09-30T21:59:59', 3, '2026-09-30T22:00:00.000Z', 'year=2026&trimestre=4'],
    ['31 décembre', '2026-12-31T22:59:59', 4, '2026-12-31T23:00:00.000Z', 'year=2027&trimestre=1'],
  ])('FB-ZBE3R7 : %s, la dernière seconde entière dans son trimestre et son année', async (_jour, seconde, trimestre, minuit, suivant) => {
    const userId = await creerFerme()
    const { id } = await prisma.depenseManuelle.create({ data: { userId, date: new Date(`${seconde}.000Z`), categorie: 'semences', description: 'Achat fictif', montant: 120, montantHT: 100, montantTVA: 20, tauxTVA: 20 } })
    for (const ms of ['000', '500', '999']) {
      await prisma.depenseManuelle.update({ where: { id }, data: { date: new Date(`${seconde}.${ms}Z`) } })
      expect([ms, await deductible(`year=2026&trimestre=${trimestre}`), await deductible('year=2026'), await deductible(suivant)]).toEqual([ms, [20, 20], [20, 20], [0, 0]])
    }
    await prisma.depenseManuelle.update({ where: { id }, data: { date: new Date(minuit) } })
    expect([await deductible(`year=2026&trimestre=${trimestre}`), await deductible(suivant)]).toEqual([[0, 0], [20, 20]])
  })
})
