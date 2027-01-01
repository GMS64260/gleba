/**
 * Total attendu par semaines : le réalisé se compte sur l'année ISO, comme la
 * projection (fiche du 2027-01-01). Par la route, sur PostgreSQL.
 */
import { randomUUID } from 'node:crypto'
import { afterAll, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth-utils', async () => ({
  ...(await import('@/lib/comptabilite/__tests__/fixtures/ferme-comptable')).authFictive,
  getUserId: (s: { user: { id: string } }) => s.user.id,
}))

import prisma from '@/lib/prisma'
import { appeler, BASE_JETABLE, creerFerme } from '@/lib/comptabilite/__tests__/fixtures/ferme-comptable'
import { GET } from './route'

describe.skipIf(!BASE_JETABLE)('récoltes prévues : réalisé de l’année ISO', () => {
  afterAll(async () => { await prisma.$disconnect() })

  it('une pesée du 1er janvier 2027 reste en 2026 par semaines, en 2027 par mois', async () => {
    const userId = await creerFerme()
    const especeId = (await prisma.espece.create({ data: { id: `Radis-${randomUUID().slice(0, 8)}`, nom: 'Radis', userId, rendement: 1.5 } as never })).id
    const culture = await prisma.culture.create({ data: { userId, especeId, annee: 2026, dateSemis: new Date('2026-11-12T12:00:00Z'), semisFait: true, dateRecolte: new Date('2027-01-02T12:00:00Z'), recolteFaite: true } as never })
    const peser = (date: string, quantite: number, plus: object = {}) => prisma.recolte.create({ data: { userId, especeId, cultureId: culture.id, date: new Date(`${date}T12:00:00Z`), quantite, unite: 'kg', ...plus } })
    await peser('2027-01-01', 1.5); await peser('2027-01-03', 13.5) // dernier jour de la semaine 53
    await peser('2027-01-04', 100) // lundi de la semaine 1 de 2027
    await peser('2025-12-29', 7) // lundi de la semaine 1 de 2026
    await peser('2025-12-28', 1000) // dimanche, encore 2025
    await peser('2026-12-30', 40, { unite: 'botte' })
    // Cueillette sans culture : hors du réalisé, comme pour l'année civile.
    await peser('2026-06-01', 50, { cultureId: null })

    const stats = async (annee: number, groupBy: string) => {
      const { stats: s } = await appeler(GET, `planification/recoltes-prevues?annee=${annee}&groupBy=${groupBy}`)
      return [s.realiseesKg, s.realiseesParUnite, s.totalAttenduKg - s.projectionKg]
    }
    expect(await stats(2026, 'semaine')).toEqual([22, { kg: 22, botte: 40 }, 22])
    expect(await stats(2027, 'semaine')).toEqual([100, { kg: 100 }, 100])
    expect(await stats(2026, 'mois')).toEqual([0, { botte: 40 }, 0])
    expect(await stats(2027, 'mois')).toEqual([115, { kg: 115 }, 115])
  })
})
