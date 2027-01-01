/**
 * Historique d'une planche : les fertilisations saisies au journal y figurent
 * avec les lignes importées, en kilos d'éléments.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  requireAuthApi: vi.fn(),
  plancheFindUnique: vi.fn(),
  plancheFindMany: vi.fn(),
  cultureFindMany: vi.fn(),
  cultureAggregate: vi.fn(),
  interventionFindMany: vi.fn(),
  fertilisationFindMany: vi.fn(),
  chargerBilansDePlanche: vi.fn(),
}))

vi.mock('@/lib/auth-utils', () => ({ requireAuthApi: mocks.requireAuthApi }))
vi.mock('@/lib/planches/resolution', () => ({ resoudreIdPlanche: vi.fn(async (_p: unknown, ref: string) => (ref === 'inconnue' ? null : ref)) }))
vi.mock('@/lib/prisma', () => ({
  default: {
    planche: { findUnique: mocks.plancheFindUnique, findMany: mocks.plancheFindMany },
    culture: { findMany: mocks.cultureFindMany, aggregate: mocks.cultureAggregate },
    intervention: { findMany: mocks.interventionFindMany },
    fertilisation: { findMany: mocks.fertilisationFindMany },
  },
}))

// Le bilan de fumure se lit en base ailleurs (`charger-bilan.ts`, prouvé sur PostgreSQL).
vi.mock('@/lib/fertilisation/charger-bilan', () => ({ chargerBilansDePlanche: mocks.chargerBilansDePlanche }))

import { GET } from './route'

const compost = { id: 'Compost maison', type: 'Organique', n: 1.5, p: 0.8, k: 1.2, densite: null }
const lire = async (id = 'p1') => {
  const res = await GET(new NextRequest(`http://localhost/api/planches/${id}/history`), { params: Promise.resolve({ id }) })
  return { status: res.status, corps: await res.json() }
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-31T10:00:00.000Z') })
  mocks.requireAuthApi.mockResolvedValue({ error: null, session: { user: { id: 'u1' } } })
  mocks.chargerBilansDePlanche.mockImplementation(async (_db: unknown, _userId: string, _plancheId: string, annees: number[]) => annees.map((annee) => ({ annee })))
  mocks.plancheFindUnique.mockResolvedValue({ id: 'p1', nom: 'Nord 1', largeur: 1, longueur: 10, surface: null })
  mocks.plancheFindMany.mockResolvedValue([{ id: 'p1', nom: 'Nord 1' }, { id: 'p2', nom: 'Nord 2' }])
  // Premier appel : les cultures de la planche ; second : la planche des cultures citées par une intervention.
  mocks.cultureFindMany.mockImplementation(async (args: { select?: unknown }) => (args.select ? [{ id: 7, plancheId: 'p1' }] : []))
  // Aucune fiche de culture plus ancienne que les apports.
  mocks.cultureAggregate.mockResolvedValue({ _min: { annee: null } })
  mocks.interventionFindMany.mockResolvedValue([
    { id: 1, date: new Date('2026-03-10T10:00:00.000Z'), plancheId: 'p1', cultureId: null, intrantNom: 'Compost maison', intrantQuantite: 20, intrantUnite: 'kg', fertilisant: compost },
    { id: 2, date: new Date('2025-04-02T10:00:00.000Z'), plancheId: 'Nord 1', cultureId: null, intrantNom: 'Compost du voisin', intrantQuantite: 10, intrantUnite: 'kg', fertilisant: null },
    { id: 3, date: new Date('2026-05-01T10:00:00.000Z'), plancheId: null, cultureId: 7, intrantNom: 'Compost maison', intrantQuantite: 2, intrantUnite: 'm3', fertilisant: compost },
    { id: 4, date: new Date('2026-05-02T10:00:00.000Z'), plancheId: 'p2', cultureId: null, intrantNom: 'Compost maison', intrantQuantite: 50, intrantUnite: 'kg', fertilisant: compost },
  ])
  mocks.fertilisationFindMany.mockResolvedValue([
    { id: 1, date: new Date('2024-02-01T10:00:00.000Z'), plancheId: 'p1', quantite: 100, fertilisant: compost },
  ])
})

describe('GET /api/planches/[id]/history', () => {
  it('liste les fertilisations saisies et importées de la planche, sans celles d’une autre', async () => {
    const { status, corps } = await lire()
    expect(status).toBe(200)
    expect(corps.fertilisations.map((f: { cle: string }) => f.cle)).toEqual(['intervention:3', 'intervention:1', 'intervention:2', 'import:1'])
    expect(corps.fertilisations[1]).toMatchObject({
      source: 'intervention', fertilisantId: 'Compost maison', fertilisantNom: 'Compost maison', quantite: 20, unite: 'kg', kg: 20, nonCalcule: null,
    })
    expect(corps.fertilisations[1].n).toBeCloseTo(0.3, 10)
    expect(corps.fertilisations[1].p2o5).toBeCloseTo(0.16, 10)
    expect(corps.fertilisations[1].k2o).toBeCloseTo(0.24, 10)
  })

  it('dit pourquoi un apport n’est pas compté au lieu de l’afficher à zéro', async () => {
    const { corps } = await lire()
    expect(corps.fertilisations[0]).toMatchObject({ quantite: 2, unite: 'm3', kg: null, n: null, nonCalcule: 'densite' })
    expect(corps.fertilisations[2]).toMatchObject({ fertilisantId: null, fertilisantNom: 'Compost du voisin', kg: 10, n: null, nonCalcule: 'sans_fertilisant' })
  })

  it('propose les années des apports et donne la surface de la planche', async () => {
    const { corps } = await lire()
    expect(corps.yearsAvailable).toEqual([2026, 2025, 2024])
    // Le bilan de fumure est demandé pour ces mêmes années, pour la planche et la ferme de la session.
    expect(mocks.chargerBilansDePlanche).toHaveBeenCalledWith(expect.anything(), 'u1', 'p1', [2026, 2025, 2024])
    expect(corps.bilans).toEqual([{ annee: 2026 }, { annee: 2025 }, { annee: 2024 }])
    expect(corps.surfaceM2).toBe(10)
  })

  it('demande un bilan pour chaque campagne de la fenêtre quand une fiche est plus ancienne qu’elle (une aspergeraie de douze ans)', async () => {
    mocks.cultureAggregate.mockResolvedValue({ _min: { annee: 2014 } })
    // Seules les campagnes qui ont une culture ou un apport se choisissent : ici celles de 2019 à 2026.
    mocks.chargerBilansDePlanche.mockImplementation(async (_db: unknown, _userId: string, _plancheId: string, annees: number[]) =>
      annees.map((annee) => ({ annee, cultures: annee >= 2019 ? [{ id: 1 }] : [], apports: 0 })))
    const { corps } = await lire()
    // La fenêtre lue est de dix ans : les fiches d'avant 2016 ne sont pas chargées, leurs années non plus.
    expect(mocks.chargerBilansDePlanche).toHaveBeenCalledWith(expect.anything(), 'u1', 'p1', [2026, 2025, 2024, 2023, 2022, 2021, 2020, 2019, 2018, 2017, 2016])
    expect(corps.yearsAvailable).toEqual([2026, 2025, 2024, 2023, 2022, 2021, 2020, 2019])
    expect(mocks.cultureAggregate.mock.calls[0][0].where).toEqual({ plancheId: 'p1', userId: 'u1' })
  })

  it('ne lit que les interventions faites de la ferme connectée', async () => {
    await lire()
    expect(mocks.interventionFindMany.mock.calls[0][0].where).toMatchObject({ userId: 'u1', fait: true, type: { equals: 'fertilisation', mode: 'insensitive' } })
    expect(mocks.fertilisationFindMany.mock.calls[0][0].where).toMatchObject({ userId: 'u1', plancheId: { in: ['p1'] } })
  })

  it('répond 404 pour une planche inconnue', async () => {
    expect((await lire('inconnue')).status).toBe(404)
  })
})
