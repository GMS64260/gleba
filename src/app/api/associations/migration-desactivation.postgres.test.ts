/** La migration touche le référentiel global, exclusivement sur la base dédiée des associations. */
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { NextRequest } from 'next/server'
import { afterAll, describe, expect, it, vi } from 'vitest'
import db from '@/lib/prisma'
import { PUT } from './[id]/route'

vi.mock('@/lib/auth-utils', () => ({ requireAdminApi: async () => ({ error: null }) }))

const put = (id: string, body: object) => PUT(
  new NextRequest(`http://localhost/api/associations/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
  { params: Promise.resolve({ id }) })

const REFERENTIEL = {
  'cml1gbd2q00422vbmgnu2yzu8': 6, // Romarin !
  'cml1gbcxi003o2vbmhxl2zvnm': 2, // Poivron piment !
  'cml1gbbum00032vbm1wd9zeyz': 6, // Ail !
}

const url = process.env.DATABASE_URL
const active = !!url && url === process.env.GLEBA_ASSOCIATIONS_QA_DATABASE_URL
  && new URL(url).pathname === '/gleba_jetable_associations_ci'

describe.skipIf(!active)('migration de désactivation des associations', () => {
  afterAll(async () => { await db.$disconnect() })

  it('désactive seulement les trois règles visées, préserve leurs détails et permet la réactivation', async () => {
    const temoin = randomUUID()
    const ids = [...Object.keys(REFERENTIEL), temoin]
    const lire = () => db.association.findMany({
      where: { id: { in: ids } }, orderBy: { id: 'asc' }, include: { details: { orderBy: { id: 'asc' } } },
    })
    await db.$transaction(Object.entries({ ...REFERENTIEL, [temoin]: 2 }).map(([id, n]) =>
      db.association.create({ data: {
        id, nom: `Règle fictive ${id}`, type: 'incompatible',
        details: { create: Array.from({ length: n }, (_, i) => ({ groupe: `groupe-${i}` })) },
      } }),
    ))
    try {
      const avant = await lire()
      const sql = readFileSync('prisma/migrations/20261113133000_associations_desactivation/migration.sql', 'utf8')
      const instructions = sql.replace(/--[^\n]*/g, '').split(';').filter(s => s.trim())
      const migrer = () => db.$transaction(instructions.map(s => db.$executeRawUnsafe(s)))
      await migrer()
      const apres = await lire()
      expect(apres).toEqual(avant.map(r => r.id === temoin ? r : {
        ...r, desactiveeLe: expect.any(Date), motifDesactivation: expect.stringMatching(/désactivée/),
      }))
      await migrer()
      expect(await lire()).toEqual(apres)

      const romarin = 'cml1gbd2q00422vbmgnu2yzu8'
      const details = avant.find(r => r.id === romarin)!.details
      expect(details).toHaveLength(6)
      expect((await put(romarin, { active: true })).status).toBe(200)
      expect((await lire()).find(r => r.id === romarin)).toMatchObject({ desactiveeLe: null, details })
      expect((await put(romarin, { active: false, motifDesactivation: 'Retour à la décision initiale' })).status).toBe(200)
      expect((await lire()).find(r => r.id === romarin)).toMatchObject({ desactiveeLe: expect.any(Date), details })
    } finally {
      await db.association.deleteMany({ where: { id: { in: ids } } })
    }
  })
})
