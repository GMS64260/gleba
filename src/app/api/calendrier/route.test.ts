import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * 2026-10-20 — le dialogue de récolte du calendrier (EventDialog) affichait
 * « kg » en dur. La route sert l'unité de saisie de chaque récolte, surcharge
 * de la ferme comprise, comme `POST /api/recoltes` la figera.
 */

const mocks = vi.hoisted(() => ({
  requireAuthApi: vi.fn(),
  cultureFindMany: vi.fn(),
  irrigationFindMany: vi.fn(),
  userStockEspeceFindMany: vi.fn(),
  interventionFindMany: vi.fn(),
  plancheFindMany: vi.fn(),
}))

vi.mock('@/lib/auth-utils', () => ({
  requireAuthApi: mocks.requireAuthApi,
  getUserId: (session: { user: { id: string } }) => session.user.id,
}))
vi.mock('@/lib/prisma', () => ({
  default: {
    culture: { findMany: mocks.cultureFindMany },
    irrigationPlanifiee: { findMany: mocks.irrigationFindMany },
    userStockEspece: { findMany: mocks.userStockEspeceFindMany },
    intervention: { findMany: mocks.interventionFindMany },
    planche: { findMany: mocks.plancheFindMany },
  },
}))

import { GET } from './route'

const recolte = (id: number, especeId: string, uniteRendement: string | null) => ({
  id,
  especeId,
  varieteId: null,
  dateRecolte: new Date('2026-10-20T10:00:00.000Z'),
  recolteFaite: false,
  version: id + 10,
  espece: { couleur: null, nom: especeId, rendement: 5, uniteRendement },
  variete: null,
  planche: { nom: 'P1', ilot: null },
})

describe('GET /api/calendrier — unité des récoltes', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireAuthApi.mockResolvedValue({ error: null, session: { user: { id: 'u1' } } })
    mocks.irrigationFindMany.mockResolvedValue([])
    mocks.interventionFindMany.mockResolvedValue([])
    mocks.plancheFindMany.mockResolvedValue([])
    mocks.cultureFindMany.mockImplementation(async ({ where }: { where: Record<string, unknown> }) =>
      'dateRecolte' in where
        ? [recolte(1, 'Dahlia', 'kg_m2'), recolte(2, 'Carotte', 'kg_m2'), recolte(3, 'Zinnia', 'tiges_m2')]
        : [],
    )
    // La ferme compte ses dahlias en tiges (carte « Chez moi »).
    mocks.userStockEspeceFindMany.mockResolvedValue([
      { especeId: 'Dahlia', rendement: 40, uniteRendement: 'tiges_m2' },
    ])
  })

  it('sert l’unité effective de chaque récolte, surcharge de la ferme comprise', async () => {
    const res = await GET(
      new NextRequest('http://localhost/api/calendrier?start=2026-10-01T00:00:00.000Z&end=2026-10-31T23:59:59.000Z'),
    )
    expect(res.status).toBe(200)
    const { events } = await res.json()
    const unites = Object.fromEntries(
      events.filter((e: { type: string }) => e.type === 'recolte').map((e: { especeId: string; unite: string }) => [e.especeId, e.unite]),
    )
    expect(unites).toEqual({ Dahlia: 'tige', Carotte: 'kg', Zinnia: 'tige' })
    // La fenêtre du mois coche la culture affichée, et pas celle qui l'a remplacée.
    expect(events.map((e: { version: number }) => e.version).sort()).toEqual([11, 12, 13])
    // Surcharges lues dans le seul compte, pour les espèces récoltées.
    const filtre = mocks.userStockEspeceFindMany.mock.calls[0][0].where
    expect(filtre.userId).toBe('u1')
    expect([...filtre.especeId.in].sort()).toEqual(['Carotte', 'Dahlia', 'Zinnia'])
  })
})

describe('GET /api/calendrier — arrosages mesurés (D391)', () => {
  const url = 'http://localhost/api/calendrier?start=2026-12-01T00:00:00.000Z&end=2026-12-31T23:59:59.000Z'
  const culture = { id: 7, especeId: 'Carotte', espece: { couleur: '#f80', nom: 'Carotte' }, planche: { nom: 'P1', ilot: 'A' } }

  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireAuthApi.mockResolvedValue({ error: null, session: { user: { id: 'u1' } } })
    mocks.irrigationFindMany.mockResolvedValue([])
    mocks.userStockEspeceFindMany.mockResolvedValue([])
    mocks.plancheFindMany.mockResolvedValue([{ id: 'pl-2', nom: 'P2', ilot: null }])
    mocks.cultureFindMany.mockImplementation(async ({ where }: { where: Record<string, unknown> }) => ('id' in where ? [culture] : []))
  })

  const irrigations = async () => {
    const res = await GET(new NextRequest(url))
    expect(res.status).toBe(200)
    return ((await res.json()).events as { type: string }[]).filter((e) => e.type === 'irrigation') as unknown as Record<string, unknown>[]
  }

  it('affiche un arrosage noté avec une quantité, à la date du passage', async () => {
    mocks.interventionFindMany.mockResolvedValue([{ id: 41, date: new Date('2026-12-02T09:00:00.000Z'), cultureId: 7, plancheId: 'pl-1' }])
    const evenements = await irrigations()
    expect(evenements).toHaveLength(1)
    expect(evenements[0]).toMatchObject({ id: -41, fait: true, plancheName: 'P1', especeNom: 'Carotte', cultureId: 7, cultureIds: [7], date: '2026-12-02T09:00:00.000Z' })
    // Seuls les arrosages réalisés du compte et de la période sont lus.
    expect(mocks.interventionFindMany.mock.calls[0][0].where).toMatchObject({ userId: 'u1', fait: true })
  })

  // Fiche du 2027-01-01 : les radis arrosés au levant, puis déplacés, faisaient croire le couchant arrosé.
  it('garde la planche arrosée quand la culture a changé de place depuis', async () => {
    mocks.plancheFindMany.mockResolvedValue([{ id: 'pl-levant', nom: 'Levant', ilot: 'Serres' }])
    mocks.interventionFindMany.mockResolvedValue([{ id: 43, date: new Date('2026-12-04T09:00:00.000Z'), cultureId: 7, plancheId: 'pl-levant' }])
    expect(await irrigations()).toMatchObject([{ id: -43, plancheName: 'Levant', ilot: 'Serres', cultureId: 7, especeNom: 'Carotte' }])
    expect(mocks.plancheFindMany.mock.calls[0][0].where).toMatchObject({ userId: 'u1' })
  })

  it('une planche supprimée depuis se dit, sans passer à celle de la culture ; sans lieu enregistré, c’est la sienne', async () => {
    mocks.interventionFindMany.mockResolvedValue([
      { id: 44, date: new Date('2026-12-04T09:00:00.000Z'), cultureId: 7, plancheId: 'cmv2987co0000abcdefghijkl' },
      { id: 45, date: new Date('2026-12-05T09:00:00.000Z'), cultureId: 7, plancheId: null },
    ])
    expect((await irrigations()).map((e) => [e.id, e.plancheName])).toEqual([[-44, 'Planche supprimée'], [-45, 'P1']])
  })

  it('garde un arrosage noté sur la planche seule, sans culture à ouvrir', async () => {
    mocks.interventionFindMany.mockResolvedValue([{ id: 42, date: new Date('2026-12-03T09:00:00.000Z'), cultureId: null, plancheId: 'pl-2' }])
    const evenements = await irrigations()
    expect(evenements).toHaveLength(1)
    expect(evenements[0]).toMatchObject({ id: -42, plancheName: 'P2', cultureId: null, cultureIds: [], especeNom: 'Arrosage' })
  })

  it('ne double pas le passage déjà tracé le même jour sur la même planche', async () => {
    mocks.irrigationFindMany.mockResolvedValue([{ id: 9, datePrevue: new Date('2026-12-02T07:00:00.000Z'), dateEffective: new Date('2026-12-02T07:00:00.000Z'), culture: { ...culture, varieteId: null, variete: null } }])
    mocks.interventionFindMany.mockResolvedValue([{ id: 41, date: new Date('2026-12-02T09:00:00.000Z'), cultureId: 7, plancheId: 'pl-1' }])
    const evenements = await irrigations()
    expect(evenements).toHaveLength(1)
    expect(evenements[0]).toMatchObject({ id: 9, cultureId: 7, cultureIds: [7] })
  })
})
