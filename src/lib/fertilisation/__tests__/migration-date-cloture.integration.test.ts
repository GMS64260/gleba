/**
 * Date de clôture d'une culture (`cultures.terminee_le`), tenue par un
 * déclencheur de la base : ce que la migration `20261231130000` promet, sur
 * PostgreSQL jetable.
 *
 * Base jetable uniquement : DATABASE_URL = TEST_DATABASE_URL (base
 * `gleba_tests`), sinon la suite est ignorée.
 */
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import prisma from '@/lib/prisma'

const url = process.env.DATABASE_URL
const active = !!url && url === process.env.TEST_DATABASE_URL && new URL(url).pathname === '/gleba_tests'
const MIGRATION = readFileSync(join(process.cwd(), 'prisma/migrations/20261231130000_cultures_date_cloture/migration.sql'), 'utf8')

describe.skipIf(!active)('date de clôture d’une culture, PostgreSQL', () => {
  const ferme = randomUUID()
  let espece = ''
  const creer = (extra: Record<string, unknown> = {}) => prisma.culture.create({ data: { userId: ferme, especeId: espece, annee: 2024, ...extra } as never })
  const lue = async (id: number) => (await prisma.culture.findUniqueOrThrow({ where: { id }, select: { termineeLe: true } })).termineeLe
  const recente = (d: Date | null) => d !== null && Math.abs(Date.now() - d.getTime()) < 120_000

  beforeAll(async () => {
    await prisma.user.create({ data: { id: ferme, email: `${ferme}@example.invalid` } })
    espece = (await prisma.espece.create({ data: { userId: ferme, nom: `Fraisier ${ferme.slice(0, 8)}`, vivace: true } })).id
  })
  afterAll(async () => { try { await prisma.user.deleteMany({ where: { id: ferme } }) } finally { await prisma.$disconnect() } })

  it('une fiche ouverte n’a pas de date ; la clore la date de l’instant, la rouvrir l’efface', async () => {
    const c = await creer()
    expect(await lue(c.id)).toBeNull()
    await prisma.culture.update({ where: { id: c.id }, data: { terminee: 'x' } })
    expect(recente(await lue(c.id))).toBe(true)
    await prisma.culture.update({ where: { id: c.id }, data: { terminee: null } })
    expect(await lue(c.id)).toBeNull()
  })

  it('corriger une note d’une fiche close ne déplace pas sa clôture', async () => {
    const c = await creer({ terminee: 'x', termineeLe: new Date('2024-10-01T08:00:00.000Z') })
    await prisma.culture.update({ where: { id: c.id }, data: { notes: 'Arraché à l’automne, plants donnés.' } })
    await prisma.culture.updateMany({ where: { id: c.id }, data: { aIrriguer: false } })
    // Le formulaire renvoie la marque avec le reste : inchangée, elle ne redate rien.
    await prisma.culture.update({ where: { id: c.id }, data: { terminee: 'x', notes: 'Relu.' } })
    expect(await lue(c.id)).toEqual(new Date('2024-10-01T08:00:00.000Z'))
  })

  it('une « vivace continue » qu’on arrache prend la date de l’arrachage', async () => {
    const c = await creer({ terminee: 'v', termineeLe: new Date('2024-11-15T08:00:00.000Z') })
    await prisma.culture.update({ where: { id: c.id }, data: { terminee: 'x' } })
    expect(recente(await lue(c.id))).toBe(true)
  })

  it('une fiche créée déjà close garde la date fournie ; sans date, sa dernière écriture', async () => {
    const datee = await creer({ terminee: 'x', termineeLe: new Date('2023-09-30T08:00:00.000Z') })
    expect(await lue(datee.id)).toEqual(new Date('2023-09-30T08:00:00.000Z'))
    // Restauration d'une sauvegarde d'avant la colonne : la dernière écriture suit, la clôture avec.
    const restauree = await creer({ terminee: 'x', updatedAt: new Date('2022-10-05T08:00:00.000Z') })
    expect(await lue(restauree.id)).toEqual(new Date('2022-10-05T08:00:00.000Z'))
    // Une date de clôture posée sur une fiche ouverte ne tient pas.
    const ouverte = await creer({ termineeLe: new Date('2023-09-30T08:00:00.000Z') })
    expect(await lue(ouverte.id)).toBeNull()
  })

  it('la reprise de la migration date une fiche déjà close de sa dernière écriture, et laisse les fiches ouvertes', async () => {
    const close = await creer({ terminee: 'x' })
    const ouverte = await creer()
    await prisma.$executeRaw`ALTER TABLE cultures DISABLE TRIGGER cultures_dater_cloture`
    try {
      await prisma.$executeRaw`UPDATE cultures SET terminee_le = NULL, updated_at = '2025-10-01T08:00:00Z' WHERE id IN (${close.id}, ${ouverte.id})`
      const reprise = MIGRATION.split('\n').filter((l) => l.startsWith('UPDATE "cultures"'))
      expect(reprise).toHaveLength(1)
      await prisma.$executeRawUnsafe(reprise[0].replace(/;$/, ''))
    } finally {
      await prisma.$executeRaw`ALTER TABLE cultures ENABLE TRIGGER cultures_dater_cloture`
    }
    expect(await lue(close.id)).toEqual(new Date('2025-10-01T08:00:00.000Z'))
    expect(await lue(ouverte.id)).toBeNull()
  })
})
