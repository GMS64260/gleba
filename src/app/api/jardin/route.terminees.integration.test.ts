/** Cultures terminées lues sur PostgreSQL réel, données inventées ; session simulée, sans preuve HTTP d'autorisation. */
import { randomUUID } from 'node:crypto'
import { Prisma, PrismaClient } from '@prisma/client'
import { NextRequest } from 'next/server'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

const contexte = vi.hoisted(() => ({ db: undefined as unknown, userId: '', modules: undefined as string[] | undefined }))
vi.mock('@/lib/prisma', () => ({ get default() { return contexte.db } }))
vi.mock('@/lib/auth-utils', () => ({
  requireAuthApi: async () => ({ error: null, session: { user: { id: contexte.userId, modulesExploitation: contexte.modules } } }),
}))
import type { Culture3D } from '@/components/garden/garden3d/types'
import { GET } from './route'

const minuit = (jour: string) => new Date(`${jour}T00:00:00.000Z`)

describe.runIf(!!process.env.TEST_DATABASE_URL)('GET /api/jardin?terminees=1 — cultures terminées sur PostgreSQL', () => {
  const prefixe = `jardin-passe-${randomUUID()}`
  const [ferme, voisine] = [`${prefixe}-a`, `${prefixe}-b`]
  const annuelle = `${prefixe}-annuelle`
  const autreAnnuelle = `${prefixe}-autre-annuelle`
  const vivace = `${prefixe}-vivace`
  const planches = { ferme: `${prefixe}-planche-a`, voisine: `${prefixe}-planche-b` }
  const cles = new Map<number, string>()
  let db: PrismaClient
  let avantClotures: string

  /** Plantée le 10 avril 2026, étapes cochées, close le 1er décembre. */
  async function creer(cle: string, c: Partial<Prisma.CultureUncheckedCreateInput> = {}, pesees: string[] = [], userId = ferme) {
    const culture = await db.culture.create({ data: {
      userId, plancheId: userId === ferme ? planches.ferme : planches.voisine, especeId: annuelle, annee: 2026, terminee: 'x',
      semisFait: true, plantationFaite: true, recolteFaite: pesees.length > 0, datePlantation: minuit('2026-04-10'),
      updatedAt: new Date('2026-12-01T10:00:00Z'), ...c,
    } })
    cles.set(culture.id, cle)
    await db.recolte.createMany({ data: pesees.map(jour => ({ userId, especeId: culture.especeId, cultureId: culture.id, date: minuit(jour), quantite: 2 })) })
    return culture.id
  }

  beforeAll(async () => {
    const url = process.env.TEST_DATABASE_URL
    if (!url || !new URL(url).pathname.startsWith('/gleba_tests') || !['localhost', '127.0.0.1'].includes(new URL(url).hostname)) {
      throw new Error('Base locale jetable gleba_tests obligatoire')
    }
    vi.useFakeTimers({ now: new Date(2026, 11, 25, 12), toFake: ['Date'] })
    db = new PrismaClient({ datasources: { db: { url } } })
    contexte.db = db
    contexte.userId = ferme
    await db.user.createMany({ data: [ferme, voisine].map(id => ({ id, email: `${id}@example.invalid` })) })
    await db.espece.createMany({ data: [
      { id: annuelle, nom: 'Annuelle fictive' }, { id: autreAnnuelle, nom: 'Autre annuelle fictive' }, { id: vivace, nom: 'Vivace fictive', vivace: true },
    ] })
    await db.planche.createMany({ data: [{ id: planches.ferme, nom: 'A1', userId: ferme }, { id: planches.voisine, nom: 'B1', userId: voisine }] })

    await creer('en cours', { terminee: null, plantationFaite: false }, ['2026-06-01'])
    avantClotures = await texte('?annee=2026')

    await creer('fin enregistrée', { finRecolte: minuit('2026-06-30') }, ['2026-06-10'])
    const pesee = await creer('récolte pesée', { semisFait: false }, ['2026-06-01', '2026-06-12'])
    await creer('pesée après la fin', { finRecolte: minuit('2026-06-30') }, ['2026-07-08'])
    await creer('pesée du jour', { plantationFaite: false }, ['2026-12-25'])
    await creer('ni fin ni pesée', { terminee: 'NS' })
    await creer('abandonnée', { finRecolte: minuit('2026-10-15'), updatedAt: new Date('2026-07-10T09:00:00Z') })
    await creer('sans date', { datePlantation: null })
    await creer('jamais en place', { semisFait: false, plantationFaite: false })
    await creer('restée en pépinière', { plantationFaite: false, updatedAt: new Date('2026-04-02T09:00:00Z') })
    await creer('plantation jamais cochée', { dateSemis: minuit('2026-03-10'), plantationFaite: false })
    const avant = { annee: 2025, datePlantation: minuit('2025-04-10') }
    await creer('close un an après', { ...avant, updatedAt: new Date('2026-03-05T09:00:00Z') })
    await creer('jamais close', { ...avant, terminee: null })
    const hiver = { annee: 2025, datePlantation: null, dateSemis: minuit('2025-09-20') }
    await creer('hiver', hiver, ['2025-12-10', '2026-01-25'])
    await creer('finie en décembre', hiver, ['2025-12-31'])
    const plantee = { especeId: vivace, annee: 2023, datePlantation: minuit('2022-09-15') }
    await creer('vivace arrachée', { ...plantee, updatedAt: new Date('2025-10-01T09:00:00Z') }, ['2023-06-01'])
    await creer('vivace continue', { ...plantee, terminee: 'v' })
    await creer('annuelle continue', { especeId: autreAnnuelle, annee: 2023, datePlantation: minuit('2023-04-10'), terminee: 'v' })

    await creer('chez la voisine', { datePlantation: minuit('2026-05-01') }, ['2026-08-01'], voisine)
    // Une ligne de la voisine ne date pas une culture de la ferme.
    await db.recolte.create({ data: { userId: voisine, especeId: annuelle, cultureId: pesee, date: minuit('2026-11-11'), quantite: 1 } })
  }, 30000)

  afterAll(async () => {
    vi.useRealTimers()
    if (!db) return
    await db.recolte.deleteMany({ where: { userId: { in: [ferme, voisine] } } })
    await db.culture.deleteMany({ where: { userId: { in: [ferme, voisine] } } })
    await db.planche.deleteMany({ where: { userId: { in: [ferme, voisine] } } })
    await db.espece.deleteMany({ where: { id: { in: [annuelle, autreAnnuelle, vivace] } } })
    await db.user.deleteMany({ where: { id: { in: [ferme, voisine] } } })
    await db.$disconnect()
  }, 30000)

  async function texte(requete: string) {
    const res = await GET(new NextRequest(`http://localhost/api/jardin${requete}`))
    expect(res.status).toBe(200)
    return res.text()
  }
  /** Sortie de chaque culture lue, puis, si elle n'est pas sûre, le dernier jour possible (« ? » : encore là) ; la culture en cours n'en a pas. */
  async function sorties(requete: string): Promise<Record<string, string | undefined>> {
    const lues = JSON.parse(await texte(requete)) as { cultures: Pick<Culture3D, 'id' | 'terminee' | 'sortie' | 'sortieEstimee' | 'jusque'>[] }[]
    return Object.fromEntries(lues.flatMap(p => p.cultures).map(c => [cles.get(c.id), c.terminee
      ? `${c.sortie}${c.sortieEstimee ? ` … ${c.jusque ?? '?'}` : ''}` : undefined]))
  }

  it('date chaque sortie et écarte ce qui n’a jamais occupé la planche', async () => {
    expect(await sorties('?annee=2026&terminees=1')).toEqual({
      'en cours': undefined,
      'fin enregistrée': '2026-06-30',
      'récolte pesée': '2026-06-12',
      'pesée après la fin': '2026-07-08',
      'pesée du jour': '2026-12-24',
      'ni fin ni pesée': '2026-08-20 … 2026-12-01',
      'abandonnée': '2026-07-10 … 2026-07-10',
      'sans date': 'null … 2026-12-01',
      'plantation jamais cochée': 'null … 2026-12-01',
      'hiver': '2026-01-25',
      'close un an après': '2025-08-20 … 2026-03-05',
      'jamais close': '2025-08-20 … 2026-12-24',
      'vivace continue': '2026-12-24 … ?',
      'annuelle continue': '2026-12-24 … ?',
    })
  })

  it('suit les campagnes voisines : hiver et vivaces selon leur présence réelle', async () => {
    expect(await sorties('?annee=2025&terminees=1')).toEqual({
      'hiver': '2026-01-25', 'finie en décembre': '2025-12-31', 'vivace arrachée': '2025-10-01 … 2025-10-01',
      'close un an après': '2025-08-20 … 2026-03-05', 'jamais close': undefined,
      'vivace continue': '2026-12-24 … ?', 'annuelle continue': '2026-12-24 … ?',
    })
    expect(await sorties('?annee=2021&terminees=1')).toEqual({})
    expect(await sorties('?annee=2027&terminees=1')).toEqual({ 'vivace continue': '2026-12-24 … ?', 'annuelle continue': '2026-12-24 … ?' })
  })

  it('sans la demande, répond au caractère près comme avant les clôtures', async () => {
    expect(await texte('?annee=2026')).toBe(avantClotures)
    const [enCours, ...autres] = JSON.parse(avantClotures)[0].cultures
    expect(autres).toEqual([])
    expect(avantClotures).not.toMatch(/terminee|sortie|jusque|Fait/)
    expect(enCours.espece).not.toHaveProperty('type')
    expect(JSON.parse(await texte('?annee=2026&terminees=1'))[0].cultures[0].espece).toMatchObject({ type: 'legume' })
  })

  it('ne lit que sa ferme, et rien sans accès au maraîchage', async () => {
    expect(JSON.parse(await texte('?annee=2026&terminees=1')).map((p: { id: string }) => p.id)).toEqual([planches.ferme])
    contexte.userId = voisine
    expect(await sorties('?annee=2026&terminees=1')).toEqual({ 'chez la voisine': '2026-08-01' })
    contexte.modules = ['elevage']
    expect(await texte('?annee=2026&terminees=1')).toBe('[]')
    contexte.modules = undefined
    contexte.userId = ferme
  })
})
