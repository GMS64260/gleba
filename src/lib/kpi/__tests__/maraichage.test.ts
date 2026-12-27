import { describe, it, expect, vi, beforeEach } from 'vitest'
import { clearKpiCache } from '../cache'

// On mock le client Prisma au niveau du module pour exercer la logique du
// helper sans toucher la BDD.
vi.mock('@/lib/prisma', () => {
  return {
    default: {
      culture: {
        findMany: vi.fn(),
        count: vi.fn(),
      },
      recolte: {
        // groupBy et non aggregate depuis le 2026-08-20 : les récoltes sont
        // ventilées par unité (kg, tiges, pièces, bottes).
        groupBy: vi.fn(),
      },
      planche: {
        // Ticket #4 — passé de aggregate à findMany pour fallback surface
        findMany: vi.fn(),
      },
    },
  }
})

import prisma from '@/lib/prisma'
import { getKpiMaraichage } from '../maraichage'

type AnyMock = ReturnType<typeof vi.fn>

const mocked = prisma as unknown as {
  culture: { findMany: AnyMock; count: AnyMock }
  recolte: { groupBy: AnyMock }
  planche: { findMany: AnyMock }
}

function setupDefaults() {
  mocked.culture.findMany.mockResolvedValue([])
  mocked.culture.count.mockResolvedValue(0)
  mocked.recolte.groupBy.mockResolvedValue([])
  mocked.planche.findMany.mockResolvedValue([])
}

/** Deux lectures de cultures : celles de l'année, puis celles des années passées non closes. */
function cultures(annee: unknown[], passees: unknown[] = []) {
  mocked.culture.findMany.mockImplementation(async ({ where }: { where: { annee: unknown } }) =>
    typeof where.annee === 'number' ? annee : passees)
}

describe('getKpiMaraichage', () => {
  beforeEach(() => {
    clearKpiCache()
    vi.clearAllMocks()
    setupDefaults()
  })

  it('expose des surfaces cultivée < planifiée quand des cultures sont seulement planifiées', async () => {
    cultures([
      // P1 : culture active (semée) → comptée des deux côtés
      {
        id: 1,
        plancheId: 'p1',
        semisFait: true,
        plantationFaite: false,
        recolteFaite: false,
        terminee: null,
        planche: { surface: 100 },
      },
      // P2 : culture planifiée non semée → comptée en "planifiée" seulement
      {
        id: 2,
        plancheId: 'p2',
        semisFait: false,
        plantationFaite: false,
        recolteFaite: false,
        terminee: null,
        planche: { surface: 50 },
      },
      // P3 : culture terminée → ni cultivée ni encore "active"
      {
        id: 3,
        plancheId: 'p3',
        semisFait: true,
        plantationFaite: true,
        recolteFaite: true,
        terminee: 'x',
        planche: { surface: 20 },
      },
    ])
    mocked.culture.count.mockResolvedValue(1) // P1 seule

    const kpi = await getKpiMaraichage('user-1', 2026, new Date('2026-05-14'))

    expect(kpi.surfaceCultiveeM2).toBe(100)
    expect(kpi.surfacePlanifieeM2).toBe(170) // 100 + 50 + 20
    expect(kpi.culturesActives).toBe(1)
    expect(kpi.culturesPlanifiees).toBe(3)
    // P3 terminée : ni active, ni « non démarrée » (seule P2 l'est).
    expect(kpi.culturesTerminees).toBe(1)
  })

  it('compare les récoltes YTD vs YTD N-1 (pas vs année N-1 complète)', async () => {
    // Un groupBy par appel : YTD, N1 YTD, N1 total.
    mocked.recolte.groupBy
      .mockResolvedValueOnce([{ unite: null, _sum: { quantite: 58.5 } }])   // YTD 2026
      .mockResolvedValueOnce([{ unite: 'kg', _sum: { quantite: 120.0 } }])  // YTD 2025 à mi-mai
      .mockResolvedValueOnce([{ unite: null, _sum: { quantite: 600.0 } }])  // 2025 total

    const kpi = await getKpiMaraichage('user-1', 2026, new Date('2026-05-14'))

    expect(kpi.recoltesKgYtd).toBe(58.5)
    expect(kpi.recoltesKgN1Ytd).toBe(120.0)
    expect(kpi.recoltesKgN1Total).toBe(600.0)
    // La ventilation accompagne les kilos : `unite: null` compte comme des kg.
    expect(kpi.recoltesParUniteYtd).toEqual({ kg: 58.5 })
    // La variation calculée par l'UI doit utiliser recoltesKgN1Ytd, jamais
    // recoltesKgN1Total — on s'assure que la couche ne supprime PAS l'info
    // brute mais expose les deux explicitement.
  })

  it('reste robuste sur année charnière (asOf en début janvier)', async () => {
    mocked.recolte.groupBy
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ unite: null, _sum: { quantite: 500.0 } }])

    const kpi = await getKpiMaraichage('user-2', 2026, new Date('2026-01-01'))

    expect(kpi.recoltesKgYtd).toBe(0)
    expect(kpi.recoltesKgN1Ytd).toBe(0) // pas de "année dernière complète"
    expect(kpi.recoltesKgN1Total).toBe(500)
  })

  it("dédoublonne la surface si une même planche porte plusieurs cultures dans l'année", async () => {
    // Succession sur la même planche → la surface ne doit pas être comptée 2x.
    cultures([
      {
        id: 1,
        plancheId: 'p1',
        semisFait: true,
        plantationFaite: false,
        recolteFaite: false,
        terminee: 'x',
        planche: { surface: 50 },
      },
      {
        id: 2,
        plancheId: 'p1',
        semisFait: true,
        plantationFaite: true,
        recolteFaite: false,
        terminee: null,
        planche: { surface: 50 },
      },
    ])
    mocked.culture.count.mockResolvedValue(1)

    const kpi = await getKpiMaraichage('user-3', 2026, new Date('2026-06-01'))

    expect(kpi.surfacePlanifieeM2).toBe(50)
    expect(kpi.surfaceCultiveeM2).toBe(50)
  })

  it('compte la portion de planche réellement allouée à une culture', async () => {
    cultures([
      {
        id: 862,
        plancheId: 'p-radis',
        longueur: 10,
        semisFait: false,
        plantationFaite: false,
        recolteFaite: false,
        terminee: null,
        planche: { surface: 18, largeur: 1.2, longueur: 15 },
      },
    ])

    const kpi = await getKpiMaraichage('user-radis', 2027, new Date('2026-07-29'))

    expect(kpi.surfacePlanifieeM2).toBe(12)
  })

  describe("cultures d'une année passée encore en place", () => {
    const ail = {
      plancheId: 'p-ail', longueur: 10, annee: 2026, terminee: null,
      semisFait: false, plantationFaite: true, recolteFaite: false,
      dateSemis: null, datePlantation: new Date('2026-10-20'),
      dateRecolte: new Date('2027-06-25'), finRecolte: new Date('2027-07-10'),
      espece: { vivace: false },
      planche: { id: 'p-ail', surface: 12, largeur: 1.2, longueur: 10 },
    }

    it('restent comptées le 4 janvier : l\'ail planté en octobre est toujours en terre', async () => {
      cultures([], [ail])
      const kpi = await getKpiMaraichage('user-hiver', 2027, new Date('2027-01-04T10:00:00'))
      expect(kpi.culturesActives).toBe(1)
      expect(kpi.culturesReportees).toBe(1)
      expect(kpi.culturesPlanifiees).toBe(0) // aucune culture créée pour 2027
      expect(kpi.surfaceCultiveeM2).toBe(12)
      expect(kpi.planchesCount).toBe(1)
      expect(kpi.planchesSurfaceM2).toBe(12)
    })

    it('ne reviennent pas une fois leur récolte finie depuis longtemps', async () => {
      cultures([], [{ ...ail, plantationFaite: true, recolteFaite: true, datePlantation: new Date('2026-05-10'), dateRecolte: new Date('2026-07-15'), finRecolte: new Date('2026-08-30') }])
      const kpi = await getKpiMaraichage('user-ete', 2027, new Date('2027-01-04T10:00:00'))
      expect(kpi.culturesActives).toBe(0)
      expect(kpi.surfaceCultiveeM2).toBe(0)
    })

    it('ne comptent pas deux fois la planche qu\'elles partagent avec une culture de l\'année', async () => {
      cultures([{ id: 7, plancheId: 'p-ail', longueur: 10, semisFait: true, plantationFaite: false, recolteFaite: false, terminee: null, planche: ail.planche }], [ail])
      mocked.culture.count.mockResolvedValue(1)
      mocked.planche.findMany.mockResolvedValue([ail.planche])
      const kpi = await getKpiMaraichage('user-partage', 2027, new Date('2027-03-01T10:00:00'))
      expect(kpi.culturesActives).toBe(2)
      expect(kpi.surfaceCultiveeM2).toBe(12)
      expect(kpi.planchesCount).toBe(1)
    })

    it('ne se mêlent pas au bilan d\'une année passée ni à une année à venir', async () => {
      cultures([], [ail])
      const passee = await getKpiMaraichage('user-bilan', 2026, new Date('2027-01-04T10:00:00'))
      const aVenir = await getKpiMaraichage('user-bilan', 2028, new Date('2027-01-04T10:00:00'))
      expect([passee.culturesReportees, aVenir.culturesReportees]).toEqual([0, 0])
      expect([passee.culturesActives, aVenir.culturesActives]).toEqual([0, 0])
    })
  })

  it('mémoïse le calcul (deuxième appel = 0 requête supplémentaire)', async () => {
    await getKpiMaraichage('user-mem', 2026, new Date('2026-05-14'))
    const callsAfterFirst = mocked.recolte.groupBy.mock.calls.length

    await getKpiMaraichage('user-mem', 2026, new Date('2026-05-14'))
    expect(mocked.recolte.groupBy.mock.calls.length).toBe(callsAfterFirst)
  })
})
