/**
 * Première configuration sur une base neuve (FB-3XVMZ7) : migrations seules,
 * aucun seed. Chaque espèce proposée doit exister, et une création refusée ne
 * doit rien laisser derrière elle.
 *
 * Base jetable uniquement : DATABASE_URL = TEST_DATABASE_URL (base
 * `gleba_tests`), sinon la suite est ignorée.
 */
import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

const identite = vi.hoisted(() => ({ userId: '' }))
vi.mock('@/lib/auth-utils', () => ({
  requireAuthApi: async () => ({ error: null, session: { user: { id: identite.userId, acteurId: identite.userId, peutEcrireExploitation: true, estProprietaireExploitation: true } } }),
}))

import prisma from '@/lib/prisma'
import { CHEPTEL_ONBOARDING } from '@/lib/onboarding-config'
import { POST } from './route'

const url = process.env.DATABASE_URL
const active = !!url && url === process.env.TEST_DATABASE_URL && new URL(url).pathname === '/gleba_tests'

const configurer = async (corps: object) => {
  const r = await POST(new NextRequest('http://localhost/api/onboarding/configurer', {
    method: 'POST', body: JSON.stringify(corps), headers: { 'content-type': 'application/json' },
  }))
  return { status: r.status, corps: await r.json() }
}
const SAISIE = {
  etape: 'production',
  planche: { nom: 'Planche fictive', longueur: 10, largeur: 0.75, typeSol: 'Limoneux' },
  arbre: { espece: 'Pommier', nom: null },
}
const crees = async (userId: string) => ({
  planches: await prisma.planche.count({ where: { userId } }),
  arbres: await prisma.arbre.count({ where: { userId } }),
  lots: await prisma.lotAnimaux.count({ where: { userId } }),
})

describe.skipIf(!active)('première configuration sur PostgreSQL', () => {
  beforeEach(async () => {
    identite.userId = randomUUID()
    await prisma.user.create({ data: { id: identite.userId, email: `${identite.userId}@example.invalid` } })
  })
  afterAll(async () => { await prisma.$disconnect() })

  it('crée un lot pour chacune des espèces proposées', async () => {
    const cheptel = CHEPTEL_ONBOARDING.map((c, i) => ({ especeAnimaleId: c.especeAnimaleId, effectif: i + 1 }))
    const { status, corps } = await configurer({ ...SAISIE, cheptel })
    expect(status, JSON.stringify(corps)).toBe(200)
    expect(corps.lots.map((l: { nom: string }) => l.nom)).toEqual(CHEPTEL_ONBOARDING.map((c) => c.libelle))
    expect(await crees(identite.userId)).toEqual({ planches: 1, arbres: 1, lots: CHEPTEL_ONBOARDING.length })
  })

  it('un cheptel refusé par la base ne laisse ni planche ni arbre', async () => {
    // Refus posé dans la base : il tombe après l'écriture de la planche et de l'arbre.
    await prisma.$executeRawUnsafe(`CREATE OR REPLACE FUNCTION refus_lot_fictif() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.user_id = '${identite.userId}' THEN RAISE EXCEPTION 'refus fictif'; END IF; RETURN NEW; END $$`)
    await prisma.$executeRawUnsafe('CREATE TRIGGER refus_lot_fictif BEFORE INSERT ON lots_animaux FOR EACH ROW EXECUTE FUNCTION refus_lot_fictif()')
    const silence = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const { status } = await configurer({ ...SAISIE, cheptel: [{ especeAnimaleId: 'poule_pondeuse', effectif: 12 }] })
      expect(status).toBe(500)
      expect(await crees(identite.userId)).toEqual({ planches: 0, arbres: 0, lots: 0 })
    } finally {
      silence.mockRestore()
      await prisma.$executeRawUnsafe('DROP TRIGGER refus_lot_fictif ON lots_animaux')
      await prisma.$executeRawUnsafe('DROP FUNCTION refus_lot_fictif()')
    }
  })

  it('deux envois rapprochés ne créent pas de doublon', async () => {
    const corps = { ...SAISIE, cheptel: [{ especeAnimaleId: 'chevre_laitiere', effectif: 3 }] }
    const reponses = await Promise.all([configurer(corps), configurer(corps)])
    expect(reponses.map((r) => r.status)).toEqual([200, 200])
    expect(await crees(identite.userId)).toEqual({ planches: 1, arbres: 1, lots: 1 })
  })
})
