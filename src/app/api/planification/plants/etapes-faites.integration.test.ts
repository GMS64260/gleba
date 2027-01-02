/** QA-184, QA-185 : ce qui est semé ou planté ne se commande plus, le besoin de la saison reste affiché. PostgreSQL, par les routes. Données inventées. */
import { randomUUID } from 'node:crypto'
import { PrismaClient } from '@prisma/client'
import { NextRequest } from 'next/server'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const contexte = vi.hoisted(() => ({ db: undefined as unknown, userId: '' }))
vi.mock('@/lib/prisma', () => ({ get default() { return contexte.db } }))
vi.mock('@/lib/auth-utils', () => ({
  requireAuthApi: async () => ({ error: null, session: { user: { id: contexte.userId } } }),
  getUserId: () => contexte.userId,
}))
import { GET as PLANTS } from './route'
import { GET as SEMENCES } from '../semences/route'

describe.runIf(!!process.env.TEST_DATABASE_URL)('besoins une fois le semis ou la plantation faits', () => {
  const p = `etapes-${randomUUID()}`, userId = `${p}-a`
  const jour = (j: string) => new Date(`${j}T00:00:00Z`)
  let db: PrismaClient
  /** Tomate repiquée à 2,5 graines par plant, radis semé en place, ail planté en caïeux. */
  const especes = {
    tomate: { modeSemis: 'plant_repique', uniteDose: 'graines_plant', doseSemis: 2.5, margeSecuritePct: 16 },
    radis: { modeSemis: 'graine_directe', uniteDose: 'g_m2', doseSemis: 2, margeSecuritePct: 0 },
    ail: { modeSemis: 'bulbe_caieu', uniteDose: 'caieux_m2', doseSemis: 20, margeSecuritePct: 0 },
  } as const
  type Espece = keyof typeof especes

  beforeAll(async () => {
    const url = process.env.TEST_DATABASE_URL!
    if (!new URL(url).pathname.startsWith('/gleba_tests') || !['localhost', '127.0.0.1'].includes(new URL(url).hostname)) throw new Error('Base locale jetable gleba_tests obligatoire')
    db = new PrismaClient({ datasources: { db: { url } } }); contexte.db = db; contexte.userId = userId
    await db.user.create({ data: { id: userId, email: `${userId}@example.invalid` } })
    for (const [nom, e] of Object.entries(especes)) {
      await db.espece.create({ data: { id: `${p}-${nom}`, nom: `${nom} fictif`, ...e } })
      await db.variete.create({ data: { id: `${p}-${nom}-v`, nomNormalise: `${p}-${nom}-v`, especeId: `${p}-${nom}`, nbGrainesG: nom === 'tomate' ? 250 : null } })
    }
  }, 30_000)
  afterAll(async () => {
    if (!db) return
    await db.culture.deleteMany({ where: { userId } }); await db.userStockVariete.deleteMany({ where: { userId } }); await db.planche.deleteMany({ where: { userId } })
    await db.variete.deleteMany({ where: { id: { startsWith: p } } }); await db.espece.deleteMany({ where: { id: { startsWith: p } } })
    await db.user.deleteMany({ where: { id: userId } }); await db.$disconnect()
  }, 30_000)
  beforeEach(async () => {
    await db.culture.deleteMany({ where: { userId } }); await db.userStockVariete.deleteMany({ where: { userId } }); await db.planche.deleteMany({ where: { userId } })
  })

  const cultiver = (e: Espece, plus: object) => db.culture.create({ data: { userId, especeId: `${p}-${e}`, varieteId: `${p}-${e}-v`, annee: 2027, ...plus } })
  const stock = (e: Espece, data: object) => db.userStockVariete.upsert({ where: { userId_varieteId: { userId, varieteId: `${p}-${e}-v` } }, create: { userId, varieteId: `${p}-${e}-v`, ...data }, update: data })
  const faire = (id: number, data: { semisFait?: boolean; plantationFaite?: boolean }) => db.culture.update({ where: { id }, data })
  const lire = async (GET: typeof PLANTS, annee: number) => {
    const r = await GET(new NextRequest(`http://localhost/api/planification/x?annee=${annee}`))
    expect(r.status).toBe(200)
    return await r.json() as { data: Record<string, unknown>[]; stats: Record<string, unknown> }
  }
  const plants = async (annee = 2027) => (await lire(PLANTS, annee)).data.map((b) => [b.semainePlantation, b.nbPlants, b.dejaPlantes ?? 0, b.stockActuel, b.aCommander])

  it('QA-184 : les deux plants restants après le repiquage ne font rien recommander', async () => {
    await stock('tomate', { stockPlants: 22 })
    const { id } = await cultiver('tomate', { quantite: 20, dateSemis: jour('2026-11-18'), datePlantation: jour('2027-01-02') })
    expect(await plants(2026)).toEqual([[53, 20, 0, 22, 0]])
    await faire(id, { semisFait: true })
    expect(await plants(2026)).toEqual([[53, 20, 0, 22, 0]])
    await faire(id, { plantationFaite: true }); await stock('tomate', { stockPlants: 2 })
    const fini = await lire(PLANTS, 2026)
    expect(fini.data).toMatchObject([{ semainePlantation: 53, nbPlants: 20, dejaPlantes: 20, aCommander: 0 }])
    expect(fini.stats).toMatchObject({ totalPlants: 20, totalACommander: 0, especesSansStock: 0, especesACompleter: 0 })

    // Les deux plants restent à la plantation suivante, dans l'une et l'autre vue de la jonction.
    await cultiver('tomate', { quantite: 10, datePlantation: jour('2027-03-15') })
    expect(await plants()).toEqual([[11, 10, 0, 2, 9]])
    await faire(id, { plantationFaite: false })
    expect(await plants()).toEqual([[11, 10, 0, 0, 11]])
  })

  it('une semaine plantée en partie ne commande que le reste ; un semis fait laisse ses plants à prévoir', async () => {
    await stock('tomate', { stockPlants: 5 })
    await cultiver('tomate', { quantite: 30, datePlantation: jour('2027-04-12'), semisFait: true, plantationFaite: true })
    const { id } = await cultiver('tomate', { quantite: 20, dateSemis: jour('2027-02-20'), datePlantation: jour('2027-04-14') })
    await cultiver('tomate', { quantite: 10, datePlantation: jour('2027-05-10') })
    expect(await plants()).toEqual([[15, 50, 30, 5, 17], [19, 10, 0, 0, 11]])
    await faire(id, { semisFait: true })
    expect(await plants()).toEqual([[15, 50, 30, 5, 17], [19, 10, 0, 0, 11]])
  })

  it('une plantation sans quantité reste à préciser, sauf une fois faite', async () => {
    await cultiver('tomate', { quantite: 30, datePlantation: jour('2027-04-12'), plantationFaite: true })
    const { id } = await cultiver('tomate', { datePlantation: jour('2027-04-14') })
    expect((await lire(PLANTS, 2027)).data).toMatchObject([{ nbPlants: 30, dejaPlantes: 30, aPreciser: true, aCommander: 0 }])
    await faire(id, { plantationFaite: true })
    expect((await lire(PLANTS, 2027)).data).toMatchObject([{ aPreciser: false, aCommander: 0 }])
  })

  it('QA-185 : 58 graines, puis plus rien à commander dès le semis, besoin de la saison conservé', async () => {
    const { id } = await cultiver('tomate', { quantite: 20, dateSemis: jour('2026-11-18'), datePlantation: jour('2027-01-02') })
    const avant = await lire(SEMENCES, 2027)
    expect(avant.data).toMatchObject([{ grainesNecessaires: 0.232, besoinGraines: 58, aCommander: 0.232, grainesACommander: 58, aCommanderSansMarge: 0.2, statut: 'MISSING' }])
    expect(avant.data[0].reste).toBeUndefined()

    for (const etape of [{ semisFait: true }, { semisFait: true, plantationFaite: true }, { semisFait: false, plantationFaite: true }]) {
      await faire(id, etape)
      const { data, stats } = await lire(SEMENCES, 2027)
      expect(data).toMatchObject([{ nbPlants: 20, grainesNecessaires: 0.232, besoinGraines: 58, aCommander: 0, aCommanderSansMarge: 0, grainesACommander: 0, statut: 'OK', statutSansMarge: 'OK', reste: { cultures: 0, avecMarge: { grammes: 0, graines: 0 } } }])
      expect(stats).toMatchObject({ totalGraines: 0.232, totalACommander: 0, nbMissing: 0, nbLow: 0 })
    }
    await faire(id, { semisFait: false, plantationFaite: false })
    expect((await lire(SEMENCES, 2027)).data).toMatchObject([{ grainesACommander: 58, statut: 'MISSING' }])

    // Une seconde culture à semer : elle seule se compare au stock.
    await faire(id, { semisFait: true }); await stock('tomate', { stockNbGraines: 20 })
    await cultiver('tomate', { quantite: 10, dateSemis: jour('2027-02-20'), datePlantation: jour('2027-04-14') })
    expect((await lire(SEMENCES, 2027)).data).toMatchObject([{ nbPlants: 30, besoinGraines: 87, grainesACommander: 9, statut: 'LOW', reste: { cultures: 1, avecMarge: { graines: 29 }, sansMarge: { graines: 25 } } }])
  })

  it('semis direct et caïeux suivent la même règle, y compris à la surface', async () => {
    const planche = (nom: string, longueur: number) => db.planche.create({ data: { userId, nom: `${p}-${nom}`, longueur, largeur: 1, surface: longueur } })
    const [a, b, c, d] = [await planche('a', 10), await planche('b', 5), await planche('c', 4), await planche('d', 3)]
    const radis = await cultiver('radis', { plancheId: a.id, dateSemis: jour('2027-03-01') })
    await cultiver('radis', { plancheId: b.id, dateSemis: jour('2027-05-01') })
    const ail = await cultiver('ail', { plancheId: c.id, datePlantation: jour('2027-02-01') })
    await cultiver('ail', { plancheId: d.id, datePlantation: jour('2027-02-15') })
    await stock('radis', { stockGraines: 4 }); await stock('ail', { stockPlants: 15 })
    const de = async (e: Espece) => (await lire(SEMENCES, 2027)).data.find((l) => l.especeId === `${p}-${e}`)
    expect(await de('radis')).toMatchObject({ grainesNecessaires: 30, aCommander: 26, statut: 'LOW' })
    expect(await de('ail')).toMatchObject({ besoinCaieux: 140, caieuxACommander: 125, statut: 'LOW' })
    await faire(radis.id, { semisFait: true }); await faire(ail.id, { plantationFaite: true })
    expect(await de('radis')).toMatchObject({ surfaceTotale: 15, grainesNecessaires: 30, aCommander: 6, statut: 'LOW', reste: { cultures: 1, avecMarge: { grammes: 10 } } })
    expect(await de('ail')).toMatchObject({ besoinCaieux: 140, caieuxACommander: 45, statut: 'LOW', reste: { cultures: 1, avecMarge: { unites: 60 } } })
  })

  it('une culture sans planche encore à semer reste signalée, même à côté d’une planche semée', async () => {
    const a = await db.planche.create({ data: { userId, nom: `${p}-a`, longueur: 10, largeur: 1, surface: 10 } })
    await cultiver('radis', { plancheId: a.id, dateSemis: jour('2027-03-01'), semisFait: true })
    await cultiver('radis', { dateSemis: jour('2027-05-01') })
    expect((await lire(SEMENCES, 2027)).data).toMatchObject([{ grainesNecessaires: 20, aCommander: 0, statut: 'SURFACE_MANQUANTE', reste: { cultures: 1 } }])
  })
})
