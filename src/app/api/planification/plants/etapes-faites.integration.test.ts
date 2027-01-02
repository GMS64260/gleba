/** QA-184, QA-185 : ce qui est semé ou planté ne se commande plus, le besoin de la saison reste affiché. PostgreSQL, par les routes. Données inventées. */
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
import { GET as PLANTS } from './route'
import { GET as SEMENCES } from '../semences/route'
import { GET as STOCKS, PATCH as STOCKS_PATCH } from '@/app/api/stocks/route'

describe.runIf(!!process.env.TEST_DATABASE_URL)('besoins une fois le semis ou la plantation faits', () => {
  const p = `etapes-${randomUUID()}`, userId = `${p}-a`
  const jour = (j: string) => new Date(`${j}T00:00:00Z`)
  let db: PrismaClient
  /** Tomate repiquée à 2,5 graines par plant, radis semé en place, ail planté en caïeux. */
  const especes = {
    tomate: { modeSemis: 'plant_repique', uniteDose: 'graines_plant', doseSemis: 2.5, margeSecuritePct: 16 },
    radis: { modeSemis: 'graine_directe', uniteDose: 'g_m2', doseSemis: 2, margeSecuritePct: 0 },
    ail: { modeSemis: 'bulbe_caieu', uniteDose: 'caieux_m2', doseSemis: 20, margeSecuritePct: 0 },
    fraisier: { modeSemis: 'graine_directe', uniteDose: 'pieces_m2', doseSemis: 4, margeSecuritePct: 0 },
    cardere: { modeSemis: 'plant_repique', uniteDose: 'graines_plant', doseSemis: 2, margeSecuritePct: 0 },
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
  afterEach(() => { vi.useRealTimers() })
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-06-01T10:00:00Z') })
    await db.culture.deleteMany({ where: { userId } }); await db.userStockVariete.deleteMany({ where: { userId } }); await db.planche.deleteMany({ where: { userId } })
  })

  const cultiver = (e: Espece, plus: object) => db.culture.create({ data: { userId, especeId: `${p}-${e}`, varieteId: `${p}-${e}-v`, annee: 2027, updatedAt: new Date(), ...plus } })
  const compter = (e: Espece, le: string | null, quantite: object) => {
    const data = { ...quantite, dateStock: le && jour(le) }
    return db.userStockVariete.upsert({ where: { userId_varieteId: { userId, varieteId: `${p}-${e}-v` } }, create: { userId, varieteId: `${p}-${e}-v`, ...data }, update: data })
  }
  // L'horloge de la base n'est pas celle de l'essai : la date d'écriture se donne.
  const faire = (id: number, data: { semisFait?: boolean; plantationFaite?: boolean; recolteFaite?: boolean; terminee?: string; datePlantation?: Date; dateSemis?: Date | null; quantite?: number }) => db.culture.update({ where: { id }, data: { ...data, updatedAt: new Date() } })
  const lire = async (GET: typeof PLANTS, annee: number) => {
    const r = await GET(new NextRequest(`http://localhost/api/planification/x?annee=${annee}`))
    expect(r.status).toBe(200)
    return await r.json() as { data: Record<string, unknown>[]; stats: Record<string, unknown> }
  }
  const plants = async (annee = 2027) => (await lire(PLANTS, annee)).data.map((b) => [b.semainePlantation, b.nbPlants, b.dejaPlantes ?? 0, b.stockActuel, b.aCommander])

  it('QA-184 : les deux plants restants après le repiquage ne font rien recommander', async () => {
    await compter('tomate', '2027-01-01', { stockPlants: 22 })
    const { id } = await cultiver('tomate', { quantite: 20, dateSemis: jour('2026-11-18'), datePlantation: jour('2027-01-02') })
    expect(await plants(2026)).toEqual([[53, 20, 0, 22, 0]])
    await faire(id, { semisFait: true })
    expect(await plants(2026)).toEqual([[53, 20, 0, 22, 0]])
    await faire(id, { plantationFaite: true }); await compter('tomate', '2027-01-02', { stockPlants: 2 })
    const fini = await lire(PLANTS, 2026)
    expect(fini.data).toMatchObject([{ semainePlantation: 53, nbPlants: 20, dejaPlantes: 20, aCommander: 0 }])
    expect(fini.stats).toMatchObject({ totalPlants: 20, totalACommander: 0, especesSansStock: 0, especesACompleter: 0 })

    // Les deux plants restent à la plantation suivante, dans l'une et l'autre vue de la jonction.
    await cultiver('tomate', { quantite: 10, datePlantation: jour('2027-03-15') })
    expect(await plants()).toEqual([[11, 10, 0, 2, 9]])
    await faire(id, { plantationFaite: false })
    expect(await plants()).toEqual([[11, 10, 0, 0, 11]])
  })

  it('un stock compté avant la plantation n’a plus ses plants : la suivante n’en reçoit que le reste', async () => {
    const { id } = await cultiver('tomate', { quantite: 20, datePlantation: jour('2027-01-02'), plantationFaite: true })
    await cultiver('tomate', { quantite: 10, datePlantation: jour('2027-03-15') })
    for (const veille of ['2027-01-01', null]) {
      await compter('tomate', veille, { stockPlants: 22 })
      expect((await lire(PLANTS, 2026)).data).toMatchObject([{ semainePlantation: 53, dejaPlantes: 20, stockActuel: 20, stockPlante: 20, aCommander: 0 }])
      expect((await lire(PLANTS, 2027)).data).toMatchObject([{ semainePlantation: 11, stockActuel: 2, stockPrisAvant: 20, aCommander: 9 }])
    }
    // Une semaine plus tard, dans la même vue, rien ne change.
    await compter('tomate', '2027-01-01', { stockPlants: 22 })
    await faire(id, { datePlantation: jour('2027-01-05') })
    expect(await plants()).toEqual([[1, 20, 20, 20, 0], [11, 10, 0, 2, 9]])
    // Tout ce qui avait été compté est en terre : il n'y a plus de stock, pas un stock insuffisant.
    for (const [compte, sansStock, aCompleter] of [[22, 0, 1], [20, 1, 0]]) {
      await compter('tomate', '2027-01-01', { stockPlants: compte })
      expect((await lire(PLANTS, 2027)).stats).toMatchObject({ especesSansStock: sansStock, especesACompleter: aCompleter })
    }
    await compter('tomate', '2027-01-01', { stockPlants: 22 })
    // Cochée en avance sur sa date : faite au plus tard aujourd'hui, et le comptage du jour vient après elle.
    await faire(id, { datePlantation: jour('2027-06-20') })
    expect(await plants()).toEqual([[11, 10, 0, 2, 9], [24, 20, 20, 20, 0]])
    await compter('tomate', '2027-06-01', { stockPlants: 2 })
    expect(await plants()).toEqual([[11, 10, 0, 2, 9], [24, 20, 20, 0, 0]])
    // Le lendemain non plus : la case était cochée avant le comptage.
    vi.setSystemTime(new Date('2027-06-02T10:00:00Z'))
    expect(await plants()).toEqual([[11, 10, 0, 2, 9], [24, 20, 20, 0, 0]])
  })

  it('récoltée, terminée ou d’un autre millésime, une culture plantée depuis le comptage ne rend pas ses plants', async () => {
    const { id } = await cultiver('tomate', { quantite: 20, dateSemis: jour('2027-02-20'), datePlantation: jour('2027-04-10'), semisFait: true, plantationFaite: true })
    await cultiver('tomate', { quantite: 10, datePlantation: jour('2027-08-16') })
    await compter('tomate', '2027-02-01', { stockPlants: 22, stockNbGraines: 78 })
    expect(await plants()).toEqual([[14, 20, 20, 20, 0], [33, 10, 0, 2, 9]])
    const graines = { grainesACommander: 9, stockDejaSeme: { avecMarge: { graines: 58 }, sansMarge: { graines: 50 } } }
    expect((await lire(SEMENCES, 2027)).data).toMatchObject([{ ...graines, nbPlants: 30, reste: { cultures: 1 } }])
    for (const suite of [{ recolteFaite: true }, { terminee: 'x' }]) {
      await db.culture.update({ where: { id }, data: { recolteFaite: false, terminee: null, ...suite, updatedAt: new Date() } })
      const { data } = await lire(SEMENCES, 2027)
      expect(data).toMatchObject([{ ...graines, nbPlants: 10 }])
      expect(data[0].reste).toBeUndefined()
      expect((await lire(PLANTS, 2027)).data).toMatchObject([{ semainePlantation: 33, nbPlants: 10, stockActuel: 22, stockPlante: 20, aCommander: 9 }])
    }
    // Compté depuis, le stock est ce qui reste.
    await compter('tomate', '2027-05-01', { stockPlants: 2, stockNbGraines: 20 })
    const { data } = await lire(SEMENCES, 2027)
    expect(data).toMatchObject([{ grainesACommander: 9 }])
    expect(data[0].stockDejaSeme).toBeUndefined()
    expect(await plants()).toEqual([[33, 10, 0, 2, 9]])
  })

  it('une plantation de l’automne précédent, faite depuis le comptage, garde ses plants', async () => {
    await cultiver('tomate', { annee: 2026, quantite: 20, dateSemis: jour('2026-09-20'), datePlantation: jour('2026-11-10'), semisFait: true, plantationFaite: true })
    await cultiver('tomate', { quantite: 10, datePlantation: jour('2027-03-15') })
    await compter('tomate', '2026-09-01', { stockPlants: 22, stockNbGraines: 78 })
    expect((await lire(PLANTS, 2027)).data).toMatchObject([{ semainePlantation: 11, stockActuel: 22, stockPlante: 20, aCommander: 9 }])
    expect((await lire(SEMENCES, 2027)).data).toMatchObject([{ nbPlants: 10, grainesACommander: 9, stockDejaSeme: { avecMarge: { graines: 58 } } }])
    await compter('tomate', '2026-11-10', { stockPlants: 2 })
    expect(await plants()).toEqual([[11, 10, 0, 2, 9]])
    // Jamais daté, il ne dit pas s'il a servi cette plantation passée : rien ne lui est retiré.
    await compter('tomate', null, { stockPlants: 22 })
    expect(await plants()).toEqual([[11, 10, 0, 11, 0]])
  })

  it('une semaine plantée en partie ne commande que le reste ; un semis fait laisse ses plants à prévoir', async () => {
    await compter('tomate', '2027-04-12', { stockPlants: 5 })
    await cultiver('tomate', { quantite: 30, datePlantation: jour('2027-04-12'), semisFait: true, plantationFaite: true })
    const { id } = await cultiver('tomate', { quantite: 20, dateSemis: jour('2027-02-20'), datePlantation: jour('2027-04-14') })
    await cultiver('tomate', { quantite: 10, datePlantation: jour('2027-05-10') })
    expect(await plants()).toEqual([[15, 50, 30, 5, 17], [19, 10, 0, 0, 11]])
    await faire(id, { semisFait: true })
    expect(await plants()).toEqual([[15, 50, 30, 5, 17], [19, 10, 0, 0, 11]])
    await compter('tomate', '2027-04-01', { stockPlants: 35 })
    expect(await plants()).toEqual([[15, 50, 30, 35, 17], [19, 10, 0, 0, 11]])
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

    // Une seconde culture à semer : elle seule se compare au stock, compté après le premier semis…
    await faire(id, { semisFait: true }); await compter('tomate', '2026-11-20', { stockNbGraines: 20 })
    await cultiver('tomate', { quantite: 10, dateSemis: jour('2027-02-20'), datePlantation: jour('2027-04-14') })
    const suite = { nbPlants: 30, besoinGraines: 87, grainesACommander: 9, statut: 'LOW', reste: { cultures: 1, avecMarge: { graines: 29 }, sansMarge: { graines: 25 } } }
    expect((await lire(SEMENCES, 2027)).data).toMatchObject([{ ...suite, grainesACommanderSansMarge: 5 }])
    // … ou avant lui : les 58 graines semées n'y sont plus (50 sans la marge).
    await compter('tomate', '2026-11-01', { stockNbGraines: 78 })
    expect((await lire(SEMENCES, 2027)).data).toMatchObject([{ ...suite, stockNbGraines: 78, grainesACommanderSansMarge: 0, statutSansMarge: 'OK', stockDejaSeme: { avecMarge: { graines: 58 }, sansMarge: { graines: 50 } } }])
    // En poids mesuré, la même chose ; des plants achetés, sans semis coché, n'ont pris aucune graine.
    await compter('tomate', '2026-11-01', { stockNbGraines: null, stockGraines: 0.312 })
    expect((await lire(SEMENCES, 2027)).data).toMatchObject([{ grainesACommander: 9, aCommander: 0.036, statut: 'LOW', stockDejaSeme: { avecMarge: { grammes: 0.232, graines: null } } }])
    await faire(id, { semisFait: false, plantationFaite: true })
    const achetes = (await lire(SEMENCES, 2027)).data
    expect(achetes).toMatchObject([{ grainesACommander: 0, statut: 'OK', reste: { cultures: 1 } }])
    expect(achetes[0].stockDejaSeme).toBeUndefined()
    // Un lot compté en graines et tout semé est vide, quel que soit l'arrondi de son poids.
    await db.variete.update({ where: { id: `${p}-tomate-v` }, data: { nbGrainesG: 800 } })
    await faire(id, { semisFait: true, quantite: 1002 })
    await compter('tomate', '2026-11-01', { stockNbGraines: 2906, stockGraines: null })
    const epuise = (await lire(SEMENCES, 2027)).data
    expect(epuise).toMatchObject([{ grainesACommander: 29, statut: 'MISSING', stockDejaSeme: { avecMarge: { graines: 2906 } } }])
    await db.variete.update({ where: { id: `${p}-tomate-v` }, data: { nbGrainesG: 250 } })
  })

  it('semis direct et caïeux suivent la même règle, y compris à la surface', async () => {
    const planche = (nom: string, longueur: number) => db.planche.create({ data: { userId, nom: `${p}-${nom}`, longueur, largeur: 1, surface: longueur } })
    const [a, b, c, d] = [await planche('a', 10), await planche('b', 5), await planche('c', 4), await planche('d', 3)]
    const radis = await cultiver('radis', { plancheId: a.id, dateSemis: jour('2027-03-01') })
    await cultiver('radis', { plancheId: b.id, dateSemis: jour('2027-05-01') })
    const ail = await cultiver('ail', { plancheId: c.id, datePlantation: jour('2027-02-01') })
    await cultiver('ail', { plancheId: d.id, datePlantation: jour('2027-02-15') })
    await compter('radis', '2027-03-01', { stockGraines: 4 }); await compter('ail', '2027-02-01', { stockPlants: 15 })
    const de = async (e: Espece) => (await lire(SEMENCES, 2027)).data.find((l) => l.especeId === `${p}-${e}`)
    expect(await de('radis')).toMatchObject({ grainesNecessaires: 30, aCommander: 26, statut: 'LOW' })
    expect(await de('ail')).toMatchObject({ besoinCaieux: 140, caieuxACommander: 125, statut: 'LOW' })
    await faire(radis.id, { semisFait: true }); await faire(ail.id, { plantationFaite: true })
    expect(await de('radis')).toMatchObject({ surfaceTotale: 15, grainesNecessaires: 30, aCommander: 6, statut: 'LOW', reste: { cultures: 1, avecMarge: { grammes: 10 } } })
    expect(await de('ail')).toMatchObject({ besoinCaieux: 140, caieuxACommander: 45, statut: 'LOW', reste: { cultures: 1, avecMarge: { unites: 60 } } })
    // Comptés avant, les stocks ont perdu 20 g et 80 caïeux : la commande est la même.
    await compter('radis', '2027-02-01', { stockGraines: 24 }); await compter('ail', '2027-01-20', { stockPlants: 95 })
    expect(await de('radis')).toMatchObject({ stockActuel: 24, aCommander: 6, statut: 'LOW', stockDejaSeme: { avecMarge: { grammes: 20 } } })
    expect(await de('ail')).toMatchObject({ stockUnites: 95, caieuxACommander: 45, statut: 'LOW', stockDejaSeme: { avecMarge: { unites: 80 } } })
    // La marge est une réserve : les 80 caïeux en terre en laissent 8 sur 88, avec ou sans elle.
    await db.espece.update({ where: { id: `${p}-ail` }, data: { margeSecuritePct: 10 } })
    await compter('ail', '2027-01-20', { stockPlants: 88 })
    expect(await de('ail')).toMatchObject({ caieuxACommander: 58, caieuxACommanderSansMarge: 52, stockDejaSeme: { avecMarge: { unites: 80 }, sansMarge: { unites: 80 } } })
    await db.espece.update({ where: { id: `${p}-ail` }, data: { margeSecuritePct: 0 } })
    // Compté trop court, il est vide, pas négatif.
    await compter('radis', '2027-02-01', { stockGraines: 12 })
    expect(await de('radis')).toMatchObject({ aCommander: 10, statut: 'MISSING', stockDejaSeme: { avecMarge: { grammes: 12 } } })
  })

  it('une culture sans planche encore à semer reste signalée, même à côté d’une planche semée', async () => {
    const a = await db.planche.create({ data: { userId, nom: `${p}-a`, longueur: 10, largeur: 1, surface: 10 } })
    await cultiver('radis', { plancheId: a.id, dateSemis: jour('2027-03-01'), semisFait: true })
    await cultiver('radis', { dateSemis: jour('2027-05-01') })
    expect((await lire(SEMENCES, 2027)).data).toMatchObject([{ grainesNecessaires: 20, aCommander: 0, statut: 'SURFACE_MANQUANTE', reste: { cultures: 1 } }])
    // Tout semé : plus rien à compléter pour commander.
    await db.culture.updateMany({ where: { userId }, data: { semisFait: true, updatedAt: new Date() } })
    const fini = await lire(SEMENCES, 2027)
    expect(fini.data).toMatchObject([{ statut: 'OK', aCommander: 0, reste: { cultures: 0 } }])
    expect(fini.stats).toMatchObject({ nbSurfaceManquante: 0, nbMissing: 0 })
  })

  // Fiche QA-189 : graines et plants partageaient leur date, et un plant compté la veille passait pour recompté.
  it('QA-189 : peser les graines ne recompte ni leur nombre ni les plants', async () => {
    const varieteId = `${p}-tomate-v`, noter = (corps: object) => STOCKS_PATCH(new NextRequest('http://localhost/api/stocks', { method: 'PATCH', body: JSON.stringify({ id: varieteId, ...corps }) }))
    const dates = async () => {
      const lu = await (await STOCKS(new NextRequest('http://localhost/api/stocks'))).json() as Record<'graines' | 'plants', { id: string; dateStock: string | null; dateStockGraines?: string | null; dateStockNbGraines?: string | null }[]>
      const de = (liste: 'graines' | 'plants') => lu[liste].find((v) => v.id === varieteId)!
      return { graines: de('graines').dateStockGraines?.slice(0, 10) ?? null, nombre: de('graines').dateStockNbGraines?.slice(0, 10) ?? null, plants: de('plants').dateStock?.slice(0, 10) ?? null }
    }
    vi.setSystemTime(new Date('2027-01-01T16:17:00Z'))
    expect((await noter({ type: 'plants', stock: 70 })).status).toBe(200)
    expect((await noter({ type: 'nbGraines', stock: 78 })).status).toBe(200)
    // Semée et plantée entre les deux comptages : 20 plants et 58 graines sont partis.
    vi.setSystemTime(new Date('2027-01-02T12:00:00Z'))
    await cultiver('tomate', { quantite: 20, dateSemis: jour('2027-01-02'), datePlantation: jour('2027-01-02'), semisFait: true, plantationFaite: true })
    await cultiver('tomate', { quantite: 60, dateSemis: jour('2027-03-01'), datePlantation: jour('2027-04-12') })
    const avant = await plants()
    vi.setSystemTime(new Date('2027-01-03T08:25:00Z'))
    expect((await noter({ type: 'graines', stock: 4 })).status).toBe(200)
    expect(await dates()).toEqual({ graines: '2027-01-03', nombre: '2027-01-01', plants: '2027-01-01' })
    // 70 plants comptés, 20 en terre depuis : il en reste 50 pour les 60 du printemps, pesée des graines ou pas.
    expect(await plants()).toEqual(avant)
    expect(avant).toEqual([[15, 60, 0, 50, expect.any(Number)]])
    expect(avant[0][4]).toBeGreaterThanOrEqual(10)
    // Les 4 g, eux, ont été pesés après le semis : rien n'en a été pris.
    const semences = (await lire(SEMENCES, 2027)).data
    expect(semences).toHaveLength(1)
    expect(semences[0]).toMatchObject({ stockActuel: 4, stockDateMaj: '2027-01-03T08:25:00.000Z' })
    expect(semences[0].stockDejaSeme).toBeUndefined()
    // Le poids effacé, le nombre compté la veille du semis reprend la main, moins ce semis.
    expect((await noter({ type: 'graines', stock: null })).status).toBe(200)
    expect((await lire(SEMENCES, 2027)).data[0]).toMatchObject({ stockDateMaj: '2027-01-01T16:17:00.000Z', stockDejaSeme: { avecMarge: { graines: 58 }, sansMarge: { graines: 50 } } })
  })

  // Chaque besoin se juge sur la quantité qu'il consomme, à la date où elle a été comptée.
  it('une espèce dosée en pièces au m² se juge sur ses plants, comptés ou non après le semis', async () => {
    const fait = { dateSemis: jour('2027-01-05'), semisFait: true }
    const planche = await db.planche.create({ data: { userId, nom: `${p}-fraises`, longueur: 5, largeur: 1, surface: 5 } })
    await cultiver('fraisier', { plancheId: planche.id, longueur: 5, ...fait })
    await cultiver('fraisier', { plancheId: planche.id, longueur: 5, dateSemis: jour('2027-06-20') })
    const besoin = async () => (await lire(SEMENCES, 2027)).data[0] as Record<string, unknown> & { stockDejaSeme?: unknown }
    await db.userStockVariete.create({ data: { userId, varieteId: `${p}-fraisier-v`, stockPlants: 10, dateStockPlants: jour('2027-01-10') } })
    const apres = await besoin()
    expect(apres.stockDateMaj).toBe('2027-01-10T00:00:00.000Z')
    expect(apres.stockDejaSeme).toBeUndefined()
    await db.userStockVariete.updateMany({ where: { userId }, data: { dateStockPlants: jour('2027-01-02') } })
    expect((await besoin()).stockDejaSeme).toMatchObject({ avecMarge: { unites: 10 } })
  })

  it('sans graines par gramme, le nombre compté fait foi : la pesée plus ancienne ne le date pas', async () => {
    await cultiver('cardere', { quantite: 20, dateSemis: jour('2027-01-05'), semisFait: true })
    await cultiver('cardere', { quantite: 30, dateSemis: jour('2027-06-20') })
    await db.userStockVariete.create({ data: { userId, varieteId: `${p}-cardere-v`, stockGraines: 3, dateStock: jour('2027-01-01'), stockNbGraines: 100, dateStockNbGraines: jour('2027-01-10') } })
    const [besoin] = (await lire(SEMENCES, 2027)).data
    expect(besoin.stockDateMaj).toBe('2027-01-10T00:00:00.000Z')
    expect(besoin.stockDejaSeme).toBeUndefined()
  })

  it('un poids tombé à zéro reste daté de sa pesée', async () => {
    await cultiver('tomate', { quantite: 10, dateSemis: jour('2027-06-20') })
    await compter('tomate', '2027-05-30', { stockGraines: 0 })
    expect((await lire(SEMENCES, 2027)).data[0].stockDateMaj).toBe('2027-05-30T00:00:00.000Z')
  })
})
