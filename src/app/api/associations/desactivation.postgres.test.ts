/**
 * PostgreSQL réel, données fictives ; l'authentification est simulée (aucune
 * preuve de garde HTTP ici).
 *
 * Décision du 2026-11-15 (PR #73) : une règle d'association n'est plus
 * supprimée mais désactivée. Elle garde ses détails et son historique, n'alerte
 * plus, n'est plus listée, et se réactive par PUT { active: true }.
 *
 * La migration du référentiel est testée dans migration-desactivation.postgres.test.ts.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import type { User } from '@prisma/client'
const auth = vi.hoisted(() => ({ userId: '' }))
vi.mock('@/lib/auth-utils', () => ({
  requireAuthApi: async () => ({ error: null, session: { user: { id: auth.userId } } }),
  requireAdminApi: async () => ({ error: null, session: { user: { id: auth.userId } } }),
}))
import db from '@/lib/prisma'
import { GET } from './route'
import { PUT } from './[id]/route'
import { alertesAssociations } from '@/lib/associations-alertes'

const put = (id: string, body: object) => PUT(
  new NextRequest(`http://localhost/api/associations/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
  { params: Promise.resolve({ id }) })

// Même activation que les autres suites PostgreSQL : base jetable `gleba_tests`
// désignée à la fois par DATABASE_URL et TEST_DATABASE_URL (node scripts/tests-integration.mjs).
const urlBase = process.env.DATABASE_URL
const active = !!urlBase && urlBase === process.env.TEST_DATABASE_URL && new URL(urlBase).pathname === '/gleba_tests'

describe.skipIf(!active)('associations désactivées : conservées, exclues, réactivables', () => {
  let user: User
  const suffixe = randomUUID().slice(0, 8)
  const pivot = `Pivot fictif PR73 ${suffixe}`
  const partenaire = `Partenaire fictif PR73 ${suffixe}`
  const associationId = `asso-pr73-desactivation-${suffixe}`

  beforeAll(async () => {
    user = await db.user.create({ data: { email: `pr73-associations-${randomUUID()}@example.invalid`, emailVerified: true } })
    auth.userId = user.id
    await db.espece.createMany({ data: [{ id: pivot, nom: pivot }, { id: partenaire, nom: partenaire }] })
    await db.association.create({ data: { id: associationId, nom: `Règle fictive PR73 ${suffixe}`, type: 'incompatible',
      details: { create: [{ especeId: pivot, requise: true }, { especeId: partenaire, requise: false }] } } })
  })
  afterAll(async () => {
    await db.association.deleteMany({ where: { id: associationId } })
    await db.espece.deleteMany({ where: { id: { in: [pivot, partenaire] } } })
    if (user) await db.user.delete({ where: { id: user.id } })
    await db.$disconnect()
  })

  const alertes = () => alertesAssociations(db, [pivot, partenaire], user.id)
  const liste = async () => {
    const res = await GET(new NextRequest(`http://localhost/api/associations?especeId=${encodeURIComponent(pivot)}`))
    return ((await res.json()) as { id: string }[]).map((a) => a.id)
  }
  const details = async () => (await db.associationDetail.findMany({ where: { associationId }, orderBy: { id: 'asc' } }))
    .map((d) => ({ id: d.id, especeId: d.especeId, requise: d.requise }))

  it('désactivée : détails conservés, plus d’alerte ni de liste ; réactivée : tout revient', async () => {
    const lignes = await details()
    expect(lignes).toHaveLength(2)
    expect((await alertes()).length).toBeGreaterThan(0)
    expect(await liste()).toContain(associationId)

    const desactivation = await put(associationId, { active: false, motifDesactivation: 'Motif fictif PR73' })
    expect(desactivation.status).toBe(200)
    const desactivee = await db.association.findUniqueOrThrow({ where: { id: associationId } })
    expect(desactivee.desactiveeLe).toBeInstanceOf(Date)
    expect(desactivee.motifDesactivation).toBe('Motif fictif PR73')
    expect(await details()).toEqual(lignes)
    expect(await alertes()).toEqual([])
    expect(await liste()).not.toContain(associationId)

    // Désactiver de nouveau garde la date d'origine.
    expect((await put(associationId, { active: false })).status).toBe(200)
    expect((await db.association.findUniqueOrThrow({ where: { id: associationId } })).desactiveeLe)
      .toEqual(desactivee.desactiveeLe)

    const reactivation = await put(associationId, { active: true })
    expect(reactivation.status).toBe(200)
    const reactivee = await db.association.findUniqueOrThrow({ where: { id: associationId } })
    expect(reactivee.desactiveeLe).toBeNull()
    expect(reactivee.motifDesactivation).toBeNull()
    expect(await details()).toEqual(lignes)
    expect((await alertes()).length).toBeGreaterThan(0)
    expect(await liste()).toContain(associationId)
  })
})
