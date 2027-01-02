/**
 * BUG-21 — tests : surface allouée au prorata quand plusieurs cultures
 * partagent une même planche (sinon double comptage Carotte 30 m² +
 * Actinidia 30 m² sur B1 alors que B1 fait 30 m² réel).
 *
 * QA cmsob4f5t : `getBesoinsSemences` inclut désormais aussi les cultures
 * suggérées (`existante: false`), comme `getBesoinsPlants` — le double
 * comptage historique du Bug #8 est couvert par les garde-fous de
 * `getCulturesPrevues` (pas de suggestion sur planche occupée, prorata 1/N).
 * Les mocks de ce fichier passent par des cultures directes
 * (prisma.culture.findMany), le prorata testé est indépendant du mode.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/prisma', () => ({
  default: {
    planche: { findMany: vi.fn() },
    espece: { findMany: vi.fn() },
    variete: { findMany: vi.fn() },
    userStockVariete: { findMany: vi.fn() },
    culture: { findMany: vi.fn() },
    iTP: { findMany: vi.fn() },
  },
}))

vi.mock('@/lib/terroir', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/terroir')>()
  return {
    ...actual,
    zoneEffectiveUser: vi.fn().mockResolvedValue(null),
  }
})

import prisma from '@/lib/prisma'
import { getBesoinsPlants, getBesoinsSemences } from '../planification'

const mocked = prisma as unknown as {
  planche: { findMany: ReturnType<typeof vi.fn> }
  espece: { findMany: ReturnType<typeof vi.fn> }
  variete: { findMany: ReturnType<typeof vi.fn> }
  userStockVariete: { findMany: ReturnType<typeof vi.fn> }
  culture: { findMany: ReturnType<typeof vi.fn> }
  iTP: { findMany: ReturnType<typeof vi.fn> }
}

function cultureDirecte(
  id: number,
  especeId: string,
  planche: { nom: string; longueur: number; largeur: number },
  culture?: { longueur?: number | null; nbRangs?: number | null; espacement?: number | null; dates?: [plantation: string, recolte: string, fin: string] },
) {
  const [plantation, recolte, fin] = culture?.dates?.map((d) => new Date(`${d}T00:00:00.000Z`)) ?? []
  return {
    id,
    plancheId: planche.nom,
    planche: {
      nom: planche.nom,
      longueur: planche.longueur,
      largeur: planche.largeur,
      surface: planche.longueur * planche.largeur,
      ilot: null,
      rotationId: null,
    },
    itpId: null,
    itp: null,
    especeId,
    espece: { id: especeId, couleur: null, rendement: null },
    varieteId: null,
    variete: null,
    annee: 2026,
    dateSemis: null,
    datePlantation: plantation ?? null,
    dateRecolte: recolte ?? null,
    finRecolte: fin ?? null,
    nbRangs: culture?.nbRangs ?? null,
    espacement: culture?.espacement ?? null,
    longueur: culture?.longueur ?? null,
  }
}

describe('getBesoinsSemences (BUG-21 prorata multi-cultures)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocked.planche.findMany.mockResolvedValue([])
    mocked.variete.findMany.mockResolvedValue([])
    mocked.userStockVariete.findMany.mockResolvedValue([])
    mocked.iTP.findMany.mockResolvedValue([])
  })

  it("Carotte + Actinidia sur la même planche : surface = surface_planche / 2 (Marc B1)", async () => {
    // Une planche de 30 m² occupée par 2 cultures réelles.
    mocked.culture.findMany.mockResolvedValue([
      cultureDirecte(1, 'carotte', { nom: 'B1', longueur: 10, largeur: 3 }),
      cultureDirecte(2, 'actinidia', { nom: 'B1', longueur: 10, largeur: 3 }),
    ])
    mocked.espece.findMany.mockResolvedValue([
      { id: 'carotte', couleur: null, modeSemis: 'graine_directe', doseSemis: 2, uniteDose: 'g_m2', tauxGermination: 80, margeSecuritePct: 25, famille: null },
      { id: 'actinidia', couleur: null, modeSemis: 'bouture', doseSemis: null, uniteDose: null, tauxGermination: null, margeSecuritePct: 15, famille: null },
    ])

    const besoins = await getBesoinsSemences('u1', 2026)

    const carotte = besoins.find(b => b.especeId === 'carotte')
    expect(carotte).toBeDefined()
    // Surface planche = 30 m² / 2 cultures = 15 m² au prorata pour la carotte.
    expect(carotte?.surfaceTotale).toBe(15)
  })

  it('Carotte seule sur planche : surface entière conservée (pas de division parasite)', async () => {
    mocked.culture.findMany.mockResolvedValue([
      cultureDirecte(1, 'carotte', { nom: 'B1', longueur: 10, largeur: 3 }),
    ])
    mocked.espece.findMany.mockResolvedValue([
      { id: 'carotte', couleur: null, modeSemis: 'graine_directe', doseSemis: 2, uniteDose: 'g_m2', tauxGermination: 80, margeSecuritePct: 25, famille: null },
    ])

    const besoins = await getBesoinsSemences('u1', 2026)
    const carotte = besoins.find(b => b.especeId === 'carotte')
    expect(carotte?.surfaceTotale).toBe(30) // surface complète
  })

  it("Carotte + Actinidia + Poireau sur la même planche : 1/3 chacun", async () => {
    mocked.culture.findMany.mockResolvedValue([
      cultureDirecte(1, 'carotte', { nom: 'B1', longueur: 12, largeur: 2.5 }), // 30 m²
      cultureDirecte(2, 'actinidia', { nom: 'B1', longueur: 12, largeur: 2.5 }),
      cultureDirecte(3, 'poireau', { nom: 'B1', longueur: 12, largeur: 2.5 }),
    ])
    mocked.espece.findMany.mockResolvedValue([
      { id: 'carotte', couleur: null, modeSemis: 'graine_directe', doseSemis: 2, uniteDose: 'g_m2', tauxGermination: 80, margeSecuritePct: 0, famille: null },
      { id: 'actinidia', couleur: null, modeSemis: 'bouture', doseSemis: null, uniteDose: null, tauxGermination: null, margeSecuritePct: 0, famille: null },
      { id: 'poireau', couleur: null, modeSemis: 'plant_repique', doseSemis: 1, uniteDose: 'graines_plant', tauxGermination: 80, margeSecuritePct: 0, famille: null },
    ])

    const besoins = await getBesoinsSemences('u1', 2026)
    const carotte = besoins.find(b => b.especeId === 'carotte')
    // 30 m² / 3 = 10 m² ; pas 30 (le double comptage donnait 30 partout).
    expect(carotte?.surfaceTotale).toBe(10)
  })

  it('cultures sur planches différentes : pas de division (chacune sa planche)', async () => {
    mocked.culture.findMany.mockResolvedValue([
      cultureDirecte(1, 'carotte', { nom: 'B1', longueur: 10, largeur: 3 }),
      cultureDirecte(2, 'carotte', { nom: 'B2', longueur: 5, largeur: 4 }),
    ])
    mocked.espece.findMany.mockResolvedValue([
      { id: 'carotte', couleur: null, modeSemis: 'graine_directe', doseSemis: 2, uniteDose: 'g_m2', tauxGermination: 80, margeSecuritePct: 0, famille: null },
    ])

    const besoins = await getBesoinsSemences('u1', 2026)
    const carotte = besoins.find(b => b.especeId === 'carotte')
    expect(carotte?.surfaceTotale).toBe(50) // 30 + 20
  })

  it('calcule les plants sur la longueur réellement cultivée, pas sur toute la planche', async () => {
    mocked.culture.findMany.mockResolvedValue([
      cultureDirecte(
        862,
        'radis',
        { nom: 'Marc-Test-0729', longueur: 15, largeur: 1.2 },
        { longueur: 10, nbRangs: 3, espacement: 11 },
      ),
    ])
    mocked.espece.findMany.mockResolvedValue([
      {
        id: 'radis',
        couleur: null,
        modeSemis: 'graine_directe',
        doseSemis: 2,
        uniteDose: 'g_m2',
        tauxGermination: 80,
        margeSecuritePct: 0,
        densite: null,
        famille: null,
      },
    ])

    const [radis] = await getBesoinsSemences('u1', 2027)

    expect(radis.surfaceTotale).toBe(12)
    expect(radis.nbPlants).toBe(270)
  })

  describe('deux cycles sur la même planche (revue du 2026-12-24)', () => {
    const planche = { nom: 'B1', longueur: 10, largeur: 1 }
    const mars: [string, string, string] = ['2027-03-01', '2027-04-10', '2027-04-20']
    const juin: [string, string, string] = ['2027-06-01', '2027-07-10', '2027-07-20']
    const radis = { id: 'radis', couleur: null, modeSemis: 'graine_directe', doseSemis: 2, uniteDose: 'g_m2', tauxGermination: 100, margeSecuritePct: 0, densite: null, famille: null }
    const laitue = { id: 'laitue', couleur: null, modeSemis: 'plant_repique', doseSemis: 1, uniteDose: 'graines_plant', tauxGermination: 100, margeSecuritePct: 0, densite: null, famille: null }
    const cycles = (especeId: string, premier: [string, string, string], second: [string, string, string]) =>
      mocked.culture.findMany.mockResolvedValue([premier, second].map((dates, i) =>
        ({ ...cultureDirecte(i + 1, especeId, planche, { nbRangs: 1, espacement: 25, dates }), annee: 2027 })))

    it('successifs : chaque cycle sème la planche entière', async () => {
      cycles('radis', mars, juin)
      mocked.espece.findMany.mockResolvedValue([radis])
      const [besoin] = await getBesoinsSemences('u1', 2027)
      expect([besoin.surfaceTotale, besoin.grainesNecessaires]).toEqual([20, 40])
    })

    it('successifs : les plants des deux cycles sont comptés', async () => {
      cycles('laitue', mars, juin)
      mocked.espece.findMany.mockResolvedValue([laitue])
      const besoins = await getBesoinsPlants('u1', 2027)
      expect(besoins.map((b) => b.nbPlants)).toEqual([40, 40])
    })

    it('simultanés : la planche reste partagée', async () => {
      cycles('radis', mars, ['2027-04-01', '2027-05-10', '2027-05-20'])
      mocked.espece.findMany.mockResolvedValue([radis])
      const [besoin] = await getBesoinsSemences('u1', 2027)
      expect([besoin.surfaceTotale, besoin.grainesNecessaires]).toEqual([10, 20])
    })

    it('deux itinéraires suggérés par la rotation : successifs entiers, simultanés partagés', async () => {
      mocked.culture.findMany.mockResolvedValue([])
      mocked.espece.findMany.mockResolvedValue([radis, { ...radis, id: 'mache' }])
      const itp = (especeId: string, semaineSemis: number, semaineRecolte: number) => ({
        annee: 1, itpId: `itp-${especeId}`,
        itp: { id: `itp-${especeId}`, especeId, espece: { id: especeId, userId: null, communaute: true, vivace: false }, userId: null, semaineSemis, semainePlantation: null, semaineRecolte, dureeRecolte: 2 },
      })
      const rotation = (details: unknown[]) => mocked.planche.findMany.mockResolvedValue([
        { id: 'p1', nom: 'B1', longueur: 10, largeur: 1, surface: 10, ilot: null, rotationId: 'r1', annee: 2027, cultures: [], rotation: { nbAnnees: 1, details } },
      ])
      rotation([itp('radis', 10, 16), itp('mache', 36, 44)])
      expect((await getBesoinsSemences('u1', 2027)).map((b) => b.surfaceTotale)).toEqual([10, 10])
      rotation([itp('radis', 10, 16), itp('mache', 12, 20)])
      expect((await getBesoinsSemences('u1', 2027)).map((b) => b.surfaceTotale)).toEqual([5, 5])
    })
  })
})

describe('champignons : leurs sacs ne sont ni des plants ni des graines', () => {
  it('une culture de 24 ballots de pleurotes ne fait acheter ni graines ni plants', async () => {
    vi.clearAllMocks()
    for (const table of [mocked.planche, mocked.variete, mocked.userStockVariete, mocked.iTP]) table.findMany.mockResolvedValue([])
    const sansPlanche = (id: number, especeId: string) => ({
      ...cultureDirecte(id, especeId, { nom: 'B1', longueur: 10, largeur: 3 }, { dates: ['2026-03-02', '2026-03-20', '2026-05-01'] }),
      plancheId: null, planche: null, quantite: 24, dateSemis: new Date('2026-03-01T00:00:00.000Z'), semisFait: false, plantationFaite: false,
    })
    mocked.culture.findMany.mockResolvedValue([sansPlanche(1, 'pleurote'), sansPlanche(2, 'laitue')])
    mocked.espece.findMany.mockResolvedValue([
      { id: 'pleurote', type: 'champignon', couleur: null, modeSemis: null, famille: null },
      { id: 'laitue', type: 'legume', couleur: null, modeSemis: 'plant_repique', famille: null },
    ])

    expect((await getBesoinsSemences('u1', 2026)).map((b) => b.especeId)).toEqual(['laitue'])
    expect((await getBesoinsPlants('u1', 2026)).map((b) => b.especeId)).toEqual(['laitue'])
  })
})
