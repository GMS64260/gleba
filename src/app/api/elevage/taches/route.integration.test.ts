/**
 * Semaine d'une injection faite un autre jour que prévu, sur PostgreSQL (la
 * période se lit dans une requête SQL). Base jetable uniquement : DATABASE_URL
 * doit valoir TEST_DATABASE_URL (`gleba_tests`), sinon la suite est ignorée.
 */
import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { afterAll, describe, expect, it, vi } from 'vitest'

const identite = vi.hoisted(() => ({ userId: '' }))
vi.mock('@/lib/auth-utils', () => ({
  requireAuthApi: async () => ({ error: null, session: { user: { id: identite.userId } } }),
}))

import prisma from '@/lib/prisma'
import { GET } from './route'

const url = process.env.DATABASE_URL
const active = !!url && url === process.env.TEST_DATABASE_URL && new URL(url).pathname === '/gleba_tests'

const semaine = async (debut: string, fin: string) => {
  const reponse = await GET(new NextRequest(`http://localhost/api/elevage/taches?start=${debut}T00:00:00.000Z&end=${fin}T23:59:59.000Z`))
  expect(reponse.status).toBe(200)
  const { soins } = await reponse.json() as { soins: Array<{ numeroInjection: number | null; date: string; fait: boolean }> }
  return soins.map((s) => [s.numeroInjection, s.date.slice(0, 10), s.fait])
}

describe.skipIf(!active)('injections du calendrier d\'élevage', () => {
  afterAll(async () => { await prisma.$disconnect() })

  it('range une injection faite en retard au jour où elle a été faite', async () => {
    const userId = randomUUID()
    identite.userId = userId
    await prisma.user.create({ data: { id: userId, email: `${userId}@example.invalid` } })
    const espece = await prisma.especeAnimale.create({
      data: { id: `chevre_test_${userId.slice(0, 8)}`, nom: 'Chèvre de test', type: 'mammifere_petit', production: 'lait' },
    })
    const animal = await prisma.animal.create({ data: { userId, especeAnimaleId: espece.id, nom: 'Chèvre fictive' } })
    // Deux injections : la seconde, prévue le vendredi 5 juin, est faite le mardi 9.
    await prisma.soinAnimal.create({
      data: {
        userId, animalId: animal.id, type: 'Traitement vétérinaire', produit: 'Antibiotique fictif',
        fait: true, date: new Date('2026-06-04T08:00:00Z'), nbInjections: 2, intervalleInjectionsHeures: 24,
        injections: { create: [
          { userId, numero: 1, datePrevue: new Date('2026-06-04T08:00:00Z'), dateRealisee: new Date('2026-06-04T08:00:00Z'), statut: 'realisee' },
          { userId, numero: 2, datePrevue: new Date('2026-06-05T08:00:00Z'), dateRealisee: new Date('2026-06-09T08:00:00Z'), statut: 'realisee' },
        ] },
      },
    })
    expect(await semaine('2026-06-01', '2026-06-07')).toEqual([[1, '2026-06-04', true]])
    expect(await semaine('2026-06-08', '2026-06-14')).toEqual([[2, '2026-06-09', true]])
  })
})
