import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  requireAuthApi: vi.fn(),
  intervention: { findMany: vi.fn() },
  culture: { findMany: vi.fn() },
  irrigationPlanifiee: { findMany: vi.fn() },
  fertilisation: { findMany: vi.fn() },
  operationArbre: { findMany: vi.fn() },
  soinAnimal: { findMany: vi.fn() },
}))

vi.mock('@/lib/auth-utils', () => ({ requireAuthApi: mocks.requireAuthApi }))
vi.mock('@/lib/prisma', () => ({ default: mocks }))
vi.mock('@/lib/kpi', () => ({ invalidateKpi: vi.fn() }))
vi.mock('@/lib/auto-compta', () => ({
  createDepenseFromIntervention: vi.fn(),
  deleteAutoEntry: vi.fn(),
}))

import { GET } from './route'

const planifiee = {
  id: 1,
  date: new Date('2026-11-14T12:00:00Z'),
  type: 'desherbage',
  cultureId: null,
  plancheId: null,
  arbreId: null,
  fait: false,
  dureeMinutes: 135,
  nbPersonnes: 3,
  coutTotal: 42,
}

async function lireStats() {
  const response = await GET(new NextRequest('http://localhost/api/interventions?annee=2026'))
  expect(response.status).toBe(200)
  return response.json()
}

describe('GET /api/interventions — heures et coût réalisés', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireAuthApi.mockResolvedValue({ session: { user: { id: 'ferme-test' } }, error: null })
    for (const source of [mocks.intervention, mocks.culture, mocks.irrigationPlanifiee,
      mocks.fertilisation, mocks.operationArbre, mocks.soinAnimal]) {
      source.findMany.mockResolvedValue([])
    }
  })

  it('compte 2 h 15 à trois personnes uniquement dans les heures planifiées', async () => {
    mocks.intervention.findMany.mockResolvedValue([planifiee])

    const { data, stats } = await lireStats()

    expect(stats).toEqual({
      total: 1, heuresTravaillees: 0, heuresPlanifiees: 6.75, coutTotal: 0, planifiees: 1,
    })
    expect(data).toHaveLength(1)
    expect(data[0].fait).toBe(false)
  })

  it('compte seulement les heures-personnes et le coût de la réalisée dans un registre mixte', async () => {
    mocks.intervention.findMany.mockResolvedValue([
      planifiee,
      { ...planifiee, id: 2, fait: true, dureeMinutes: 90, nbPersonnes: 2, coutTotal: 12 },
    ])

    const { stats } = await lireStats()

    expect(stats).toEqual({
      total: 2, heuresTravaillees: 3, heuresPlanifiees: 6.75, coutTotal: 12, planifiees: 1,
    })
  })

  it('exclut aussi les coûts planifiés des opérations d’arbre et soins fusionnés', async () => {
    mocks.operationArbre.findMany.mockResolvedValue([
      { id: 3, date: planifiee.date, type: 'taille', fait: false, cout: 30 },
      { id: 4, date: planifiee.date, type: 'taille', fait: true, cout: 5 },
    ])
    mocks.soinAnimal.findMany.mockResolvedValue([
      { id: 5, date: planifiee.date, type: 'autre', fait: false, cout: 40 },
      { id: 6, date: planifiee.date, type: 'autre', fait: true, cout: 7 },
    ])

    const { stats } = await lireStats()

    expect(stats).toEqual({
      total: 4, heuresTravaillees: 0, heuresPlanifiees: 0, coutTotal: 12, planifiees: 2,
    })
  })

  /** Lit la base simulée comme PostgreSQL : seules les cultures dont une date entre dans la période. */
  type Bornes = { gte?: Date; lte?: Date }
  type FiltreCultures = { annee?: number; OR?: Record<string, Bornes>[] }
  const lireCultures = (cultures: Record<string, unknown>[]) =>
    mocks.culture.findMany.mockImplementation(async ({ where }: { where: FiltreCultures }) =>
      cultures.filter((c) =>
        (where.annee === undefined || c.annee === where.annee) &&
        (!where.OR || where.OR.some((branche) => Object.entries(branche).some(([champ, b]) => {
          const date = c[champ] as Date | null
          return date !== null && (!b.gte || date >= b.gte) && (!b.lte || date <= b.lte)
        })))))
  const ail = {
    id: 7, annee: 2026, espece: { id: 'Ail', nom: 'Ail' }, variete: null, planche: null, plancheId: null,
    dateSemis: null, datePlantation: new Date('2026-10-19T00:00:00Z'), plantationFaite: true,
    dateRecolte: new Date('2027-07-05T00:00:00Z'), recolteFaite: false, semisFait: false,
  }
  const registre = async (requete: string) => {
    const response = await GET(new NextRequest(`http://localhost/api/interventions?${requete}`))
    const { data } = await response.json()
    return data.map((e: { type: string; date: string }) => `${e.type} ${e.date.slice(0, 10)}`)
  }

  it('range chaque étape d’une culture à cheval dans l’année de sa date', async () => {
    lireCultures([ail])

    expect(await registre('annee=2026')).toEqual(['plantation 2026-10-19'])
    expect(await registre('annee=2027')).toEqual(['recolte 2027-07-05'])
  })

  it('« du… au… » vaut pour toutes les sources, au-delà de l’année affichée', async () => {
    lireCultures([ail])

    expect(await registre('annee=2027&dateFrom=2026-10-01&dateTo=2026-12-31')).toEqual(['plantation 2026-10-19'])
    const { date } = mocks.fertilisation.findMany.mock.calls[0][0].where
    expect(date.gte.getFullYear()).toBe(2026)
    expect(date.lte.getTime()).toBeGreaterThanOrEqual(new Date(2026, 11, 31).getTime())
  })

  it.each(['dateFrom=20266-12-19', 'dateTo=2026-02-31', 'dateFrom=2026-12-19&dateTo=demain'])('refuse une date illisible sans interroger la base (%s)', async (periode) => {
    const reponse = await GET(new NextRequest(`http://localhost/api/interventions?annee=2026&${periode}`))
    expect(reponse.status).toBe(400)
    expect((await reponse.json()).error).toContain('année à quatre chiffres')
    expect(mocks.intervention.findMany).not.toHaveBeenCalled()
  })

  describe('étape de culture et intervention saisie (fiche du 2027-01-02)', () => {
    const cueilli = { ...ail, id: 8, datePlantation: null, dateRecolte: new Date('2026-12-28T00:00:00Z'), recolteFaite: true }
    const saisie = (jour: string, fait: boolean, plus: object = {}) => ({ ...planifiee, id: 20, type: 'recolte', cultureId: 8, date: new Date(`${jour}T12:00:00Z`), fait, ...plus })
    const lignes = async (filtre = '') => {
      const response = await GET(new NextRequest(`http://localhost/api/interventions?annee=2026${filtre}`))
      const { data, stats } = await response.json()
      return { lignes: data.map((e: { source: string; date: string; fait: boolean }) => `${e.source} ${e.date.slice(0, 10)} ${e.fait ? 'faite' : 'prévue'}`).sort(), planifiees: stats.planifiees }
    }

    it('une seconde récolte prévue un autre jour ne masque pas la première, sous aucun filtre', async () => {
      lireCultures([cueilli])
      mocks.intervention.findMany.mockResolvedValue([saisie('2026-12-30', false)])
      expect(await lignes()).toEqual({ lignes: ['culture 2026-12-28 faite', 'intervention 2026-12-30 prévue'], planifiees: 1 })
      expect((await lignes('&fait=true')).lignes).toEqual(['culture 2026-12-28 faite'])
      expect((await lignes('&fait=false')).lignes).toEqual(['intervention 2026-12-30 prévue'])
    })

    it('le même jour, le passage saisi remplace l’étape, sauf s’il n’est que prévu quand elle est faite', async () => {
      lireCultures([cueilli])
      mocks.intervention.findMany.mockResolvedValue([saisie('2026-12-28', true)])
      for (const filtre of ['', '&fait=true']) expect((await lignes(filtre)).lignes).toEqual(['intervention 2026-12-28 faite'])
      mocks.intervention.findMany.mockResolvedValue([saisie('2026-12-28', false)])
      expect((await lignes()).lignes).toEqual(['culture 2026-12-28 faite', 'intervention 2026-12-28 prévue'])
    })

    it('« Planifiées » ne réannonce pas une étape dont le travail est noté fait ce jour-là', async () => {
      lireCultures([{ ...cueilli, recolteFaite: false }])
      mocks.intervention.findMany.mockResolvedValue([saisie('2026-12-28', true)])
      expect((await lignes('&fait=false')).lignes).toEqual([])
    })

    // Contre-relecture : semé le 5 pour le 1er, puis l'étape cochée, le même semis comptait deux fois.
    it('un semis ou une plantation noté un autre jour que prévu reste un seul passage', async () => {
      for (const type of ['semis', 'plantation'] as const) {
        const champ = type === 'semis' ? 'Semis' : 'Plantation', etape = type === 'semis' ? 'semisFait' : 'plantationFaite'
        for (const faite of [true, false]) {
          lireCultures([{ ...cueilli, dateRecolte: null, [`date${champ}`]: new Date('2026-03-01T00:00:00Z'), [etape]: faite }])
          mocks.intervention.findMany.mockResolvedValue([saisie('2026-03-05', true, { type })])
          expect(await lignes()).toEqual({ lignes: ['intervention 2026-03-05 faite'], planifiees: 0 })
        }
        // Semée, puis un second semis seulement prévu : les deux se lisent.
        lireCultures([{ ...cueilli, dateRecolte: null, [`date${champ}`]: new Date('2026-03-01T00:00:00Z'), [etape]: true }])
        mocks.intervention.findMany.mockResolvedValue([saisie('2026-03-20', false, { type })])
        expect((await lignes()).lignes).toEqual(['culture 2026-03-01 faite', 'intervention 2026-03-20 prévue'])
      }
    })

    // La base se lit avec un jour de marge : la saisie de la veille masquait l'étape, puis le filtre la retirait.
    it('une saisie hors de la période demandée n’en efface pas l’étape', async () => {
      lireCultures([{ ...cueilli, dateRecolte: null, dateSemis: new Date('2026-03-01T00:00:00Z'), semisFait: true }])
      mocks.intervention.findMany.mockResolvedValue([saisie('2026-02-28', true, { type: 'semis' })])
      expect((await lignes('&dateFrom=2026-03-01&dateTo=2026-03-31')).lignes).toEqual(['culture 2026-03-01 faite'])
      expect((await lignes('&dateFrom=2026-02-01&dateTo=2026-03-31')).lignes).toEqual(['intervention 2026-02-28 faite'])
    })

    it('ni une autre culture ni un autre travail ne masque l’étape', async () => {
      lireCultures([cueilli])
      for (const plus of [{ cultureId: 9 }, { type: 'desherbage' }]) {
        mocks.intervention.findMany.mockResolvedValue([saisie('2026-12-28', true, plus)])
        expect((await lignes()).lignes).toContain('culture 2026-12-28 faite')
      }
    })
  })

  it('nomme l’espèce personnelle d’un arrosage noté, sans son identifiant', async () => {
    mocks.irrigationPlanifiee.findMany.mockResolvedValue([{
      id: 3, cultureId: 7, datePrevue: new Date('2026-07-02T00:00:00Z'), dateEffective: null, fait: true, notes: null,
      culture: { plancheId: null, planche: null, espece: { id: 'cmx0a1b2c3d4e5f6g7h8i9j0k', nom: 'Maracuja' } },
    }])

    const { data } = await lireStats()

    expect(data[0]).toMatchObject({ description: 'Irrigation Maracuja', cultureNom: 'Maracuja' })
  })
})
