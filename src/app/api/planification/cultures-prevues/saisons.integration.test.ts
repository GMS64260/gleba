/** Une planche encore prise par la saison précédente, sur PostgreSQL et par les routes. Données inventées. */
import { randomUUID } from 'node:crypto'
import { PrismaClient } from '@prisma/client'
import { NextRequest } from 'next/server'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

const contexte = vi.hoisted(() => ({ db: undefined as unknown, userId: '' }))
vi.mock('@/lib/prisma', () => ({ get default() { return contexte.db } }))
vi.mock('@/lib/auth-utils', () => ({
  requireAuthApi: async () => ({ error: null, session: { user: { id: contexte.userId } } }),
  getUserId: () => contexte.userId,
}))
import { GET as culturesPrevues } from './route'
import { GET as associations } from '../associations/route'

type Ligne = { especeId: string; plancheId: string; existante: boolean; chevauche: { especeNom: string; saison: number }[] }
type Voisinage = { cultureEspeceId: string; culturesVoisines: { especeId: string; saison?: number; eval: string; memePlanche?: boolean }[]; scoreAssociation: string }

describe.runIf(!!process.env.TEST_DATABASE_URL)('occupation des planches à cheval sur deux saisons', () => {
  const p = `saisons-${randomUUID()}`, userId = `${p}-a`, ail = `${p}-ail`, haricot = `${p}-haricot`, fraisier = `${p}-fraisier`
  const jour = (j: string) => new Date(`${j}T00:00:00Z`)
  let db: PrismaClient, idAil = 0

  beforeAll(async () => {
    const url = process.env.TEST_DATABASE_URL!
    if (!new URL(url).pathname.startsWith('/gleba_tests') || !['localhost', '127.0.0.1'].includes(new URL(url).hostname)) throw new Error('Base locale jetable gleba_tests obligatoire')
    db = new PrismaClient({ datasources: { db: { url } } }); contexte.db = db; contexte.userId = userId
    await db.user.create({ data: { id: userId, email: `${userId}@example.invalid` } })
    await db.espece.createMany({ data: [{ id: ail, nom: 'Ail fictif' }, { id: haricot, nom: 'Haricot fictif' }, { id: fraisier, nom: 'Fraisier fictif', vivace: true }] })
    await db.association.create({ data: { id: `${p}-regle`, nom: 'Ail et haricot fictifs', type: 'incompatible', details: { create: [{ especeId: ail }, { especeId: haricot }] } } })
    const planche = (nom: string, posX: number) => db.planche.create({ data: { id: `${p}-${nom}`, nom, userId, largeur: 1.2, longueur: 12.75, posX, posY: 0 } })
    await planche('D12', 0); await planche('D13', 2); await planche('D30', 60)
    const poser = (nom: string, especeId: string, annee: number, dates: object, longueur: number | null = null) =>
      db.culture.create({ data: { userId, plancheId: `${p}-${nom}`, especeId, annee, longueur, ...dates } })
    idAil = (await poser('D12', ail, 2026, { datePlantation: jour('2026-11-09'), dateRecolte: jour('2027-08-02'), finRecolte: jour('2027-09-06') }, 9.75)).id
    const semis = { dateSemis: jour('2027-04-26'), dateRecolte: jour('2027-07-05') }
    await poser('D12', haricot, 2027, semis, 12.75)
    await poser('D13', haricot, 2027, semis)
    // Une vivace de 2024 jamais arrachée, et un ail de 2026 oublié mais fini depuis longtemps.
    await poser('D30', fraisier, 2024, { datePlantation: jour('2024-09-02'), dateRecolte: jour('2025-05-15'), finRecolte: jour('2025-06-30') })
    await poser('D30', ail, 2026, { datePlantation: jour('2026-02-02'), dateRecolte: jour('2026-06-15'), finRecolte: jour('2026-07-01') })
    await poser('D30', haricot, 2027, semis)
  }, 30_000)

  afterAll(async () => {
    if (!db) return
    await db.culture.deleteMany({ where: { userId } }); await db.planche.deleteMany({ where: { userId } })
    await db.association.deleteMany({ where: { id: `${p}-regle` } }); await db.espece.deleteMany({ where: { id: { in: [ail, haricot, fraisier] } } })
    await db.user.deleteMany({ where: { id: userId } }); await db.$disconnect()
  }, 30_000)

  const lire = async <T,>(route: (r: NextRequest) => Promise<Response>, chemin: string) => {
    const r = await route(new NextRequest(`http://localhost/api/planification/${chemin}`))
    expect(r.status).toBe(200)
    return (await r.json()).data as T[]
  }
  const genees = async (annee: number) => Object.fromEntries((await lire<Ligne>(culturesPrevues, `cultures-prevues?annee=${annee}&groupBy=planche`))
    .map((l) => [`${l.plancheId} ${l.especeId === ail ? 'ail' : 'haricot'}`, l.chevauche.map((c) => `${c.especeNom} ${c.saison}`)]))

  it('la vue par planches signale le conflit dans les deux saisons, avec la culture en cause (QA cmy7tbq7l)', async () => {
    expect(await genees(2027)).toEqual({ 'D12 haricot': ['Ail fictif 2026'], 'D13 haricot': [], 'D30 haricot': ['Fraisier fictif 2024'] })
    expect(await genees(2026)).toEqual({ 'D12 ail': ['Haricot fictif 2027'], 'D30 ail': ['Fraisier fictif 2024'] })
  })

  it("les associations voient l'ail de la saison précédente, sur la planche et à côté", async () => {
    const lignes = await lire<Voisinage>(associations, 'associations?annee=2027')
    // Aucune ligne pour une culture d'une autre saison : elle n'est que voisine.
    expect(lignes.map((l) => l.cultureEspeceId)).toEqual([haricot, haricot, haricot])
    const vues = lignes.map((l) => l.culturesVoisines.filter((v) => v.saison !== undefined).map((v) => [v.especeId, v.saison, v.eval, !!v.memePlanche]))
    expect(vues).toContainEqual([[ail, 2026, 'defavorable', true]])
    expect(vues).toContainEqual([[ail, 2026, 'defavorable', false]])
    expect(vues).toContainEqual([[fraisier, 2024, 'neutre', true]])
  })

  it('une culture terminée a rendu sa planche', async () => {
    await db.culture.update({ where: { id: idAil }, data: { terminee: 'x' } })
    expect((await genees(2027))['D12 haricot']).toEqual([])
    expect((await lire<Voisinage>(associations, 'associations?annee=2027')).flatMap((l) => l.culturesVoisines.filter((v) => v.especeId === ail))).toEqual([])
  })
})
