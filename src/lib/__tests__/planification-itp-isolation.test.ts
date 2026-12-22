/**
 * Revue 2026-10-20 — repli nbRangs/espacement des besoins en semences et en
 * plants : l'ITP privé d'un autre compte prêtait ses rangs au calcul. Le repli
 * ne lit plus que les ITP visibles du compte (Gleba, partagés, les siens).
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AUTRE, MOI, correspond, jeuReferentiel } from './fixtures/referentiel-memoire'

vi.mock('@/lib/prisma', () => ({
  default: {
    planche: { findMany: vi.fn().mockResolvedValue([]) },
    espece: { findMany: vi.fn().mockResolvedValue([]) },
    variete: { findMany: vi.fn().mockResolvedValue([]) },
    userStockVariete: { findMany: vi.fn().mockResolvedValue([]) },
    userStockEspece: { findMany: vi.fn().mockResolvedValue([]) },
    culture: { findMany: vi.fn() },
    iTP: { findMany: vi.fn().mockResolvedValue([]) },
  },
}))
vi.mock('@/lib/terroir', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/terroir')>()
  return { ...actual, zoneEffectiveUser: vi.fn().mockResolvedValue(null) }
})

import prisma from '@/lib/prisma'
import { getBesoinsPlants, getBesoinsSemences, getCulturesPrevuesEtEtapesNonSuivies } from '../planification'

const mocked = prisma as unknown as {
  planche: { findMany: ReturnType<typeof vi.fn> }
  culture: { findMany: ReturnType<typeof vi.fn> }
  iTP: { findMany: ReturnType<typeof vi.fn> }
}

/** Culture de tomates plantée, sans rangs ni espacement saisis : le repli s'applique. */
const culture = {
  id: 1,
  plancheId: 'B1',
  planche: { nom: 'B1', longueur: 10, largeur: 1, surface: 10, ilot: null, rotationId: null },
  itpId: null,
  itp: null,
  especeId: 'tomate',
  espece: { id: 'tomate', couleur: null, rendement: null },
  varieteId: null,
  variete: null,
  annee: 2026,
  dateSemis: null,
  datePlantation: new Date(2026, 4, 15),
  dateRecolte: null,
  nbRangs: null,
  espacement: null,
  longueur: null,
  quantite: null,
}

const itps = jeuReferentiel((id, nom) => ({ id: `i-${id}`, nom, especeId: 'tomate', nbRangs: 2, espacement: 40 }))

/** `where` des lectures de repli (celles qui sélectionnent nbRangs/espacement par espèce). */
const wheresRepli = () =>
  mocked.iTP.findMany.mock.calls
    .map(([args]) => args as { where: unknown; select?: Record<string, boolean> })
    .filter((args) => args.select?.especeId && args.select?.nbRangs)
    .map((args) => args.where)

beforeEach(() => {
  vi.clearAllMocks()
  mocked.culture.findMany.mockResolvedValue([culture])
})

describe('repli ITP des besoins — isolation entre comptes', () => {
  it.each([
    ['semences', () => getBesoinsSemences(MOI, 2026)],
    ['plants', () => getBesoinsPlants(MOI, 2026)],
  ])("besoins en %s : l'ITP privé d'un autre compte est exclu, Gleba et le compte restent", async (_nom, calculer) => {
    await calculer()
    const wheres = wheresRepli()
    expect(wheres.length).toBeGreaterThan(0)
    for (const where of wheres) {
      expect(correspond(itps.privee, where)).toBe(false)
      expect(correspond(itps.gleba, where)).toBe(true)
      expect(correspond(itps.moi, where)).toBe(true)
      expect(correspond(itps.partagee, where)).toBe(true)
    }
    expect(JSON.stringify(wheres)).not.toContain(AUTRE)
  })
})

// Revue du 2026-12-22 : l'auteur peut repasser en privé un itinéraire qu'une
// rotation commune cite déjà. L'étape restait proposée, et « Créer » la refusait.
// Sautée en silence, elle faisait dire « Toutes les cultures sont déjà créées ».
describe("étape de rotation dont l'itinéraire, ou son espèce, n'est plus partagé", () => {
  const planche = (itp: { id: unknown }, cultures: object[] = []) => ({
    id: 'p1', nom: 'B1', longueur: 10, largeur: 1, surface: 10, ilot: null, annee: 2026, rotationId: 'r1', cultures,
    rotation: { id: 'r1', nbAnnees: 1, details: [{ id: 1, annee: 1, itpId: itp.id, itp }] },
  })
  const autreCulture = { especeId: 'ail', espece: { nom: 'Ail' }, itpId: null }
  const surEspecePrivee = { ...itps.partagee, espece: { id: 'tomate', couleur: '#aa0000', userId: AUTRE, partageCommunaute: false } }

  it.each([
    ['itinéraire privé, planche sans culture', itps.privee, []],
    ['itinéraire privé, planche déjà cultivée', itps.privee, [autreCulture]],
    ['itinéraire partagé sur une espèce privée', surEspecePrivee, []],
  ])("%s : pas proposée, mais signalée sans rien nommer", async (_nom, itp, cultures) => {
    mocked.culture.findMany.mockResolvedValue([])
    mocked.planche.findMany.mockResolvedValueOnce([planche(itp, cultures)])
    const plan = await getCulturesPrevuesEtEtapesNonSuivies(MOI, 2026)
    expect(plan.cultures).toEqual([])
    expect(plan.etapesNonSuivies).toMatchObject([{
      plancheId: 'B1', rotationAnnee: 1, itineraireIndisponible: true, itpId: null, especeId: null, especeCouleur: null, semaineSemis: null,
    }])
    expect(JSON.stringify(plan)).not.toContain(String(itp.id))
  })

  it.each([
    ['cet itinéraire', { ...autreCulture, itpId: itps.privee.id }],
    ['la même espèce, saisie à la main', { ...autreCulture, especeId: 'tomate', espece: { nom: 'Tomate' } }],
  ])('une culture déjà créée avec %s honore l’étape : rien à signaler', async (_nom, culturePresente) => {
    mocked.culture.findMany.mockResolvedValue([])
    mocked.planche.findMany.mockResolvedValueOnce([planche(itps.privee, [culturePresente])])
    expect((await getCulturesPrevuesEtEtapesNonSuivies(MOI, 2026)).etapesNonSuivies).toEqual([])
  })

  it('un itinéraire partagé reste proposé', async () => {
    mocked.culture.findMany.mockResolvedValue([])
    mocked.planche.findMany.mockResolvedValueOnce([planche(itps.partagee)])
    const { cultures } = await getCulturesPrevuesEtEtapesNonSuivies(MOI, 2026)
    expect(cultures).toMatchObject([{ itpId: itps.partagee.id, especeId: 'tomate' }])
  })
})
