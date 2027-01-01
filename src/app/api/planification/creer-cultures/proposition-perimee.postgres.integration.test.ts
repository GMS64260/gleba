/**
 * Créer les cultures depuis le plan de rotation : une proposition affichée avant un changement du
 * plan ne crée plus sa culture (fiche du 2026-12-31). Cochée sur le téléphone pendant que le bureau
 * changeait l'année de départ de la planche, la proposition de haricot créait une culture alors que
 * l'étape prévoyait désormais la betterave.
 * PostgreSQL réel, données fictives sur `gleba_tests` ; seule l'identité est simulée.
 */
import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const auth = vi.hoisted(() => ({ userId: '' }))
vi.mock('@/lib/auth-utils', () => ({
  requireAuthApi: async () => ({ error: null, session: { user: { id: auth.userId } } }),
  getUserId: () => auth.userId,
}))
vi.mock('@/lib/kpi', () => ({ invalidateKpi: vi.fn() }))

import db from '@/lib/prisma'
import { GET as propositions } from '../cultures-prevues/route'
import { POST as creer } from './route'

const url = process.env.DATABASE_URL
const active = !!url && url === process.env.TEST_DATABASE_URL && new URL(url).pathname === '/gleba_tests'

type Proposition = { plancheId: string; plancheRef?: string | null; itpId: string | null; especeId: string | null; annee: number; existante?: boolean; vue?: string }

describe.skipIf(!active)('proposition de rotation affichée avant un changement du plan', () => {
  let userId: string, plancheId: string, itpHaricot: string, itpBetterave: string, haricot: string, betterave: string
  const rotationId = `Rotation fictive ${randomUUID()}`

  beforeAll(async () => {
    userId = (await db.user.create({ data: { email: `rotation-${randomUUID()}@example.invalid`, emailVerified: true } })).id
    auth.userId = userId
    haricot = (await db.espece.create({ data: { userId, nom: 'Haricot fictif', vivace: false } })).id
    betterave = (await db.espece.create({ data: { userId, nom: 'Betterave fictive', vivace: false } })).id
    itpHaricot = (await db.iTP.create({ data: { userId, especeId: haricot, nom: 'Haricot fictif de printemps', nbRangs: 2, espacementRangs: 30, semaineSemis: 15, semaineRecolte: 27 } })).id
    itpBetterave = (await db.iTP.create({ data: { userId, especeId: betterave, nom: 'Betterave fictive de printemps', nbRangs: 2, espacementRangs: 30, semaineSemis: 14, semaineRecolte: 30 } })).id
    // Cycle de quatre ans : haricot la première année, betterave la quatrième.
    await db.rotation.create({ data: { id: rotationId, nbAnnees: 4, details: { create: [{ annee: 1, itpId: itpHaricot }, { annee: 4, itpId: itpBetterave }] } } })
    plancheId = (await db.planche.create({ data: { userId, nom: 'Planche fictive rotation', largeur: 1.2, longueur: 10, rotationId, annee: 2027 } })).id
  })
  beforeEach(async () => {
    await db.culture.deleteMany({ where: { userId } })
    await db.planche.update({ where: { id: plancheId }, data: { annee: 2027 } })
  })
  afterAll(async () => {
    if (userId) await db.user.delete({ where: { id: userId } })
    await db.rotation.deleteMany({ where: { id: rotationId } })
    await db.$disconnect()
  })

  const lire = async (): Promise<Proposition[]> => {
    const corps = await (await propositions(new NextRequest('http://localhost/api/planification/cultures-prevues?annee=2027'))).json()
    return [...(corps.data as Proposition[]).filter((p) => !p.existante), ...(corps.etapesNonSuivies as Proposition[])]
  }
  const creerLot = async (lignes: object[]) => {
    const r = await creer(new NextRequest('http://localhost/api/planification/creer-cultures', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ cultures: lignes }) }))
    return { status: r.status, ...(await r.json()) as { created?: number; ignorees?: { plancheId: string; itpId: string; motif: string }[] } }
  }
  const ligne = (p: Proposition) => ({ plancheId: p.plancheId, plancheRef: p.plancheRef ?? undefined, itpId: p.itpId!, annee: p.annee, vue: p.vue })
  const especesCreees = async () => (await db.culture.findMany({ where: { userId }, select: { especeId: true } })).map((c) => c.especeId)

  it('le haricot coché avant le changement d’année de départ n’est pas créé ; la betterave relue l’est', async () => {
    const [avant] = await lire()
    expect(avant).toMatchObject({ itpId: itpHaricot, especeId: haricot, vue: expect.any(String) })
    // Au bureau : l'année de départ passe à 2024, l'étape de 2027 devient la quatrième.
    await db.planche.update({ where: { id: plancheId }, data: { annee: 2024 } })

    const perime = await creerLot([ligne(avant)])
    expect(perime.created ?? 0).toBe(0)
    expect(perime.ignorees).toEqual([{ plancheId: avant.plancheId, itpId: itpHaricot, motif: expect.stringContaining('le plan de rotation de cette planche a changé depuis l’affichage') }])
    expect(await especesCreees()).toEqual([])

    const [apres] = await lire()
    expect(apres).toMatchObject({ itpId: itpBetterave, especeId: betterave })
    expect(apres.vue).not.toBe(avant.vue)
    expect((await creerLot([ligne(apres)])).created).toBe(1)
    expect(await especesCreees()).toEqual([betterave])
  })

  it('une proposition inchangée se crée ; sans empreinte (écran d’avant la mise à jour), comme avant', async () => {
    const [proposee] = await lire()
    expect((await creerLot([ligne(proposee)])).created).toBe(1)
    expect(await especesCreees()).toEqual([haricot])
    await db.culture.deleteMany({ where: { userId } })
    await db.planche.update({ where: { id: plancheId }, data: { annee: 2024 } })
    const { vue: _vue, ...sansVue } = ligne(proposee)
    void _vue
    expect((await creerLot([sansVue])).created).toBe(1)
    expect(await especesCreees()).toEqual([haricot])
  })
})
