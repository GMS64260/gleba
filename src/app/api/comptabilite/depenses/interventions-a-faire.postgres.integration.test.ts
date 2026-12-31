/**
 * Transactions > Dépenses : une intervention encore à faire n'est pas une dépense engagée
 * (fiche du 2026-12-31). Sur PostgreSQL, par la route de l'écran ; seule l'identité est simulée.
 */
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth-utils', async () => (await import('@/lib/comptabilite/__tests__/fixtures/ferme-comptable')).authFictive)
vi.mock('@/lib/abonnement/serveur', () => ({ serviceAutorise: async () => true }))

import prisma from '@/lib/prisma'
import { appeler, BASE_JETABLE, creerFerme } from '@/lib/comptabilite/__tests__/fixtures/ferme-comptable'
import { GET as depenses } from './route'

type Ligne = { source: string; sourceId: number; montant: number; comptable?: boolean }
const annee = new Date().getFullYear()

describe.skipIf(!BASE_JETABLE)('interventions dans la liste des dépenses', () => {
  let userId: string
  beforeEach(async () => { userId = await creerFerme('franchise-293b') })
  afterAll(async () => { await prisma.$disconnect() })

  const lignes = async (id: number) => ((await appeler(depenses, `comptabilite/depenses?year=${annee}`)).data as Ligne[]).filter((l) => l.sourceId === id && l.source.startsWith('Intervention'))
  // Binage : 12,50 € de travail et 4,50 € d'intrant.
  const binage = (fait: boolean) => prisma.intervention.create({ data: { userId, date: new Date(), type: 'binage', fait, coutMainOeuvre: 12.5, intrantCout: 4.5, intrantNom: 'Paillage fictif', coutTotal: 17 } })

  it('un binage à faire n’apparaît pas ; réalisé, ses deux charges comptent une fois', async () => {
    const prevu = await binage(false)
    expect(await lignes(prevu.id)).toEqual([])
    await prisma.intervention.update({ where: { id: prevu.id }, data: { fait: true } })
    const faites = await lignes(prevu.id)
    expect(faites.map((l) => [l.source, l.montant]).sort()).toEqual([['Intervention', 4.5], ['InterventionTravail', 12.5]])
    // Remis « à faire » : il sort de nouveau de la liste.
    await prisma.intervention.update({ where: { id: prevu.id }, data: { fait: false } })
    expect(await lignes(prevu.id)).toEqual([])
  })

  it('une intervention réalisée sans écriture comptable reste listée', async () => {
    const fait = await binage(true)
    expect((await lignes(fait.id)).reduce((s, l) => s + l.montant, 0)).toBe(17)
  })
})
