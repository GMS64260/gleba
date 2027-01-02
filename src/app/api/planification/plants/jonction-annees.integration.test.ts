/** QA-134 : un seul stock de plants de part et d'autre de la semaine 1, sur PostgreSQL et par la route. Données inventées. */
import { randomUUID } from 'node:crypto'
import { PrismaClient } from '@prisma/client'
import { NextRequest } from 'next/server'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const contexte = vi.hoisted(() => ({ db: undefined as unknown, userId: '' }))
vi.mock('@/lib/prisma', () => ({ get default() { return contexte.db } }))
vi.mock('@/lib/auth-utils', () => ({
  requireAuthApi: async () => ({ error: null, session: { user: { id: contexte.userId } } }),
  getUserId: () => contexte.userId,
}))
import { GET } from './route'

describe.runIf(!!process.env.TEST_DATABASE_URL)('stock de plants à la jonction des semaines 53 et 1', () => {
  const p = `jonction-${randomUUID()}`, userId = `${p}-a`, especeId = `${p}-laitue`, varieteId = `${p}-v`
  const jour = (j: string) => new Date(`${j}T00:00:00Z`)
  let db: PrismaClient

  beforeAll(async () => {
    const url = process.env.TEST_DATABASE_URL!
    if (!new URL(url).pathname.startsWith('/gleba_tests') || !['localhost', '127.0.0.1'].includes(new URL(url).hostname)) throw new Error('Base locale jetable gleba_tests obligatoire')
    db = new PrismaClient({ datasources: { db: { url } } }); contexte.db = db; contexte.userId = userId
    await db.user.create({ data: { id: userId, email: `${userId}@example.invalid` } })
    await db.espece.create({ data: { id: especeId, nom: 'Laitue fictive', modeSemis: 'plant_repique' } })
    await db.variete.create({ data: { id: varieteId, nomNormalise: varieteId, especeId } })
    await db.userStockVariete.create({ data: { userId, varieteId, stockPlants: 70 } })
  }, 30_000)
  afterAll(async () => {
    if (!db) return
    await db.culture.deleteMany({ where: { userId } }); await db.userStockVariete.deleteMany({ where: { userId } })
    await db.variete.deleteMany({ where: { id: varieteId } }); await db.espece.deleteMany({ where: { id: especeId } })
    await db.user.deleteMany({ where: { id: userId } }); await db.$disconnect()
  }, 30_000)
  const le = (date: string) => vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${date}T10:00:00Z`) })
  beforeEach(async () => {
    le('2027-01-01')
    await db.culture.deleteMany({ where: { userId } })
    await db.userStockVariete.updateMany({ where: { userId }, data: { stockPlants: 70, dateStock: null } })
  })
  afterEach(() => { vi.useRealTimers() })

  const planter = (date: string, quantite: number, plus: object = {}) =>
    db.culture.create({ data: { userId, especeId, varieteId, annee: 2027, datePlantation: jour(date), quantite, ...plus } })
  const lire = async (annee: number) => {
    const r = await GET(new NextRequest(`http://localhost/api/planification/plants?annee=${annee}`))
    expect(r.status).toBe(200)
    const { data, stats } = await r.json()
    return { stats, lignes: (data as { semainePlantation: number; nbPlants: number; stockActuel: number; aCommander: number; stockPrisAvant?: number }[])
      .map((b) => [b.semainePlantation, b.nbPlants, b.stockActuel, b.aCommander, b.stockPrisAvant ?? 0]) }
  }

  it('le premier repiquage du dimanche ou du lundi laisse les mêmes 62 plants à commander', async () => {
    const premier = await planter('2027-01-04', 20)
    await planter('2027-03-15', 50); await planter('2027-04-05', 50)
    expect((await lire(2027)).lignes).toEqual([[1, 20, 22, 0, 0], [11, 50, 48, 7, 0], [14, 50, 0, 55, 0]])

    for (const dimanche of ['2027-01-02', '2027-01-03']) {
      await db.culture.update({ where: { id: premier.id }, data: { datePlantation: jour(dimanche) } })
      // Le rangement ISO reste : la ligne est en semaine 53 de 2026, avec ses 22 plants.
      expect((await lire(2026)).lignes).toEqual([[53, 20, 22, 0, 0]])
      const vue = await lire(2027)
      expect(vue.lignes).toEqual([[11, 50, 48, 7, 22], [14, 50, 0, 55, 0]])
      expect(vue.stats.totalACommander).toBe(62)
    }
    // Une semaine plus tard, à besoin et stock inchangés, rien ne bouge.
    le('2027-01-10')
    expect((await lire(2027)).stats.totalACommander).toBe(62)
    // Cochée faite, elle ne prend plus rien au stock compté après elle, comme le lundi (QA-184).
    await db.userStockVariete.updateMany({ where: { userId }, data: { stockPlants: 48, dateStock: new Date('2027-01-10T09:00:00Z') } })
    for (const date of ['2027-01-03', '2027-01-04']) {
      await db.culture.update({ where: { id: premier.id }, data: { datePlantation: jour(date), plantationFaite: true } })
      expect((await lire(2027)).stats.totalACommander).toBe(62)
    }
  })

  it('un repiquage encore à venir de la campagne précédente se sert aussi avant, pas une plantation faite', async () => {
    le('2026-12-20')
    const decembre = await planter('2026-12-28', 20, { annee: 2026 })
    await planter('2027-03-15', 50)
    expect((await lire(2026)).lignes).toEqual([[53, 20, 22, 0, 0]])
    expect((await lire(2027)).lignes).toEqual([[11, 50, 48, 7, 22]])
    await db.culture.update({ where: { id: decembre.id }, data: { plantationFaite: true } })
    expect((await lire(2027)).lignes).toEqual([[11, 50, 55, 0, 0]])
    // Passée sans être cochée : ses plants ne sont plus attendus.
    await db.culture.update({ where: { id: decembre.id }, data: { plantationFaite: false } })
    le('2027-01-10')
    expect((await lire(2027)).lignes).toEqual([[11, 50, 55, 0, 0]])
  })

  it('une culture de la campagne plantée l’été d’avant ne reprend pas de plants', async () => {
    await planter('2026-08-20', 40, { plantationFaite: true })
    await planter('2027-03-15', 50)
    expect((await lire(2027)).lignes).toEqual([[11, 50, 55, 0, 0]])
  })

  it('un stock tout entier pris avant la semaine 1 n’est pas « sans stock »', async () => {
    await db.userStockVariete.updateMany({ where: { userId }, data: { stockPlants: 10 } })
    await planter('2027-01-03', 20); await planter('2027-03-15', 50)
    const vue = await lire(2027)
    expect(vue.lignes).toEqual([[11, 50, 0, 55, 10]])
    expect(vue.stats).toMatchObject({ especesSansStock: 0, especesACompleter: 1 })
  })
})
