/**
 * BUG-14 — tests : `getStatsPlanification` compte les variétés DISTINCT
 * et n'inclut pas les ITPs comme cultures.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'

const terroirMocks = vi.hoisted(() => ({
  zoneEffectiveUser: vi.fn(),
}))

vi.mock('@/lib/prisma', () => ({
  default: {
    planche: { findMany: vi.fn().mockResolvedValue([]) },
    espece: { findMany: vi.fn().mockResolvedValue([]) },
    userStockEspece: { findMany: vi.fn().mockResolvedValue([]) },
    culture: { findMany: vi.fn() },
  },
}))
// Mock partiel : `calendrier-climat` dérive ZONES_METROPOLE de ZONES_CLIMAT au
// chargement, et `itp-acces` s'en sert. Un mock qui ne rend que
// `zoneEffectiveUser` cassait l'import de tout le module.
vi.mock('@/lib/terroir', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/terroir')>()),
  zoneEffectiveUser: terroirMocks.zoneEffectiveUser,
}))

import prisma from '@/lib/prisma'
import { getCulturesPrevues, getCulturesPrevuesEtEtapesNonSuivies, getStatsPlanification } from '../planification'

// Les instants se lisent au jour local du processus (`jourCivilStocke`).
// Le fuseau est fixé au démarrage de Vitest (Paris et UTC dans les contrôles).

const mocked = prisma as unknown as {
  planche: { findMany: ReturnType<typeof vi.fn> }
  espece: { findMany: ReturnType<typeof vi.fn> }
  culture: { findMany: ReturnType<typeof vi.fn> }
}

const itpRotation = {
  especeId: 'courge',
  espece: { couleur: '#f59e0b' },
  semaineSemis: 16,
  semainePlantation: 20,
  semaineRecolte: 36,
  dureeCulture: 120,
  nbRangs: 2,
  espacement: 80,
  zoneClimat: null as string | null,
}

function plancheAvecCulture(culture: {
  id: number
  recolteFaite?: boolean
  terminee?: string | null
}) {
  return {
    id: 'planche-cuid-a2',
    nom: 'A2',
    longueur: 10,
    largeur: 1.2,
    surface: 12,
    ilot: 'A',
    rotationId: 'rotation-courges',
    annee: 2027,
    rotation: {
      nbAnnees: 1,
      details: [{
        annee: 1,
        itpId: 'itp-courge',
        itp: itpRotation,
      }],
    },
    cultures: [{
      id: culture.id,
      especeId: 'courge',
      varieteId: 'butternut',
      itpId: 'itp-courge',
      dateSemis: null,
      datePlantation: null,
      dateRecolte: null,
      recolteFaite: culture.recolteFaite ?? false,
      terminee: culture.terminee ?? null,
    }],
  }
}

function cultureDirecte(id: number) {
  return {
    id,
    plancheId: 'planche-cuid-a2',
    itpId: 'itp-courge',
    especeId: 'courge',
    varieteId: 'butternut',
    annee: 2027,
    dateSemis: null,
    datePlantation: null,
    dateRecolte: null,
    longueur: null,
    nbRangs: 2,
    espacement: 80,
    espece: { couleur: '#f59e0b', rendement: 3 },
    itp: itpRotation,
    planche: {
      id: 'planche-cuid-a2',
      nom: 'A2',
      longueur: 10,
      largeur: 1.2,
      surface: 12,
      ilot: 'A',
      rotationId: 'rotation-courges',
    },
    variete: { id: 'butternut' },
  }
}

describe('getCulturesPrevues (inventaire annuel)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocked.planche.findMany.mockResolvedValue([])
    mocked.espece.findMany.mockResolvedValue([])
    mocked.culture.findMany.mockResolvedValue([])
    terroirMocks.zoneEffectiveUser.mockResolvedValue(null)
  })

  it('dédoublonne une culture créée depuis une rotation malgré les deux formats de plancheId', async () => {
    mocked.planche.findMany.mockResolvedValue([plancheAvecCulture({ id: 856 })])
    mocked.culture.findMany.mockResolvedValue([cultureDirecte(856)])

    const cultures = await getCulturesPrevues('u1', 2027, {
      includeAllCultures: true,
    })

    expect(cultures).toHaveLength(1)
    expect(cultures[0]).toMatchObject({
      cultureId: 856,
      plancheId: 'A2',
      existante: true,
    })
  })

  it('conserve une culture en récolte dans l’inventaire mais pas dans les projections restantes', async () => {
    mocked.planche.findMany.mockResolvedValue([
      plancheAvecCulture({ id: 460, recolteFaite: true }),
    ])
    // Revue du 2026-12-19 : une culture créée sur une planche en rotation sort
    // du mode 2, qui applique lui-même le filtre des projections restantes.
    mocked.culture.findMany.mockImplementation(async ({ where }: { where: { recolteFaite?: boolean } }) =>
      where?.recolteFaite === false ? [] : [{ ...cultureDirecte(460), annee: 2026, recolteFaite: true, terminee: null }])

    const inventaire = await getCulturesPrevues('u1', 2026, {
      includeAllCultures: true,
    })
    const projectionsRestantes = await getCulturesPrevues('u1', 2026)

    expect(inventaire).toHaveLength(1)
    expect(inventaire[0].cultureId).toBe(460)
    expect(projectionsRestantes).toHaveLength(0)
  })

  it('sur demande, reprend une culture de l’année précédente récoltée dans l’année, avec ses seules dates réelles', async () => {
    // Ail planté en octobre 2026, récolté en juin 2027 : culture de 2026.
    const ail = { ...cultureDirecte(700), annee: 2026, datePlantation: new Date('2026-10-12T00:00:00Z'), dateRecolte: new Date('2027-06-14T00:00:00Z') }
    mocked.culture.findMany.mockResolvedValue([ail])

    const sansOption = await getCulturesPrevues('u1', 2027)
    expect(mocked.culture.findMany.mock.calls.at(-1)![0].where.annee).toBe(2027)
    expect(sansOption).toHaveLength(1) // la base simulée ne filtre pas ; la requête, elle, ne demande que 2027

    const avecOption = await getCulturesPrevues('u1', 2027, { inclureReportees: true })
    const where = mocked.culture.findMany.mock.calls.at(-1)![0].where
    expect(where.annee).toBeUndefined()
    expect(where.OR[0]).toEqual({ annee: 2027 })
    // Toute année antérieure (relecture du 2026-11-12), pas la seule précédente.
    expect(where.OR[1].annee).toEqual({ lt: 2027 })
    expect(avecOption).toHaveLength(1)
    // Récolte lue dans l'année ; plantation de 2026 hors année ; aucun repli sur
    // les semaines de l'itinéraire (qui décrivent 2026).
    expect(avecOption[0].semaineRecolte).toBe(24)
    expect(avecOption[0].semainePlantation).toBeNull()
    expect(avecOption[0].semaineSemis).toBeNull()
  })

  it('recalibre les semaines théoriques du climat source vers la ferme', async () => {
    terroirMocks.zoneEffectiveUser.mockResolvedValue('semi_continental')
    const planche = plancheAvecCulture({ id: 900 })
    planche.cultures = []
    planche.rotation.details[0].itp = {
      ...itpRotation,
      zoneClimat: 'oceanique',
    }
    mocked.planche.findMany.mockResolvedValue([planche])

    const cultures = await getCulturesPrevues('u1', 2027)

    expect(cultures[0]).toMatchObject({
      semaineSemis: 18,
      semainePlantation: 22,
      semaineRecolte: 38,
    })
  })

  it('utilise les semaines ISO des dates réelles et la portion cultivée', async () => {
    const culture = cultureDirecte(862)
    culture.longueur = 10
    culture.nbRangs = 3
    culture.espacement = 11
    culture.dateSemis = new Date(2027, 2, 22)
    culture.dateRecolte = new Date(2027, 4, 17)
    culture.planche.longueur = 15
    culture.planche.surface = 18
    mocked.culture.findMany.mockResolvedValue([culture])

    const [prevue] = await getCulturesPrevues('u1', 2027)

    expect(prevue).toMatchObject({
      semaineSemis: 12,
      semaineRecolte: 20,
      surface: 12,
      cultureLongueur: 10,
    })
  })
})

describe('étapes de rotation non suivies (QA cmv2r2rl8)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocked.planche.findMany.mockResolvedValue([])
    mocked.espece.findMany.mockResolvedValue([])
    mocked.culture.findMany.mockResolvedValue([])
    terroirMocks.zoneEffectiveUser.mockResolvedValue(null)
  })

  /** Planche dont l'étape de l'année prévoit un oignon, occupée par radis et zinnia. */
  function plancheOccupeeParDautresEspeces() {
    const planche = plancheAvecCulture({ id: 1173 })
    planche.rotation.details[0] = {
      annee: 1,
      itpId: 'Oignon-printemps',
      itp: { ...itpRotation, especeId: 'Oignon', espece: { couleur: '#a855f7' } },
    }
    planche.cultures = [
      { ...planche.cultures[0], id: 1173, especeId: 'Radis', itpId: 'INRAE-MESCLUN-0441', espece: { nom: 'Radis' } },
      { ...planche.cultures[0], id: 1174, especeId: 'Zinnia', itpId: 'Zinnia — plein champ', espece: { nom: 'Zinnia' } },
    ] as unknown as typeof planche.cultures
    return planche
  }

  it("nomme l'étape au lieu de la compter comme satisfaite par d'autres espèces", async () => {
    mocked.planche.findMany.mockResolvedValue([plancheOccupeeParDautresEspeces()])

    const { cultures, etapesNonSuivies } = await getCulturesPrevuesEtEtapesNonSuivies('u1', 2027, {
      includeAllCultures: true,
    })

    // La règle R3/B tient : pas de culture « à créer » fantôme dans l'inventaire.
    expect(cultures.filter((c) => !c.existante)).toHaveLength(0)
    expect(etapesNonSuivies).toEqual([
      expect.objectContaining({
        plancheId: 'A2',
        itpId: 'Oignon-printemps',
        especeId: 'Oignon',
        rotationAnnee: 1,
        rotationNbAnnees: 1,
        annee: 2027,
        especesPresentes: ['Radis', 'Zinnia'],
        etapeEntamee: false,
      }),
    ])
  })

  it("une succession de la même étape n'est pas présentée comme une autre espèce", async () => {
    const planche = plancheOccupeeParDautresEspeces()
    planche.rotation.details.push({
      annee: 1,
      itpId: 'Zinnia — plein champ',
      itp: { ...itpRotation, especeId: 'Zinnia', espece: { couleur: '#ec4899' } },
    })
    mocked.planche.findMany.mockResolvedValue([planche])

    const { etapesNonSuivies } = await getCulturesPrevuesEtEtapesNonSuivies('u1', 2027, {
      includeAllCultures: true,
    })

    expect(etapesNonSuivies).toEqual([
      expect.objectContaining({ especeId: 'Oignon', especesPresentes: ['Radis'], etapeEntamee: true }),
    ])
  })

  it("une étape suivie (même espèce en place) n'est pas signalée", async () => {
    mocked.planche.findMany.mockResolvedValue([plancheAvecCulture({ id: 856 })])

    const { etapesNonSuivies } = await getCulturesPrevuesEtEtapesNonSuivies('u1', 2027, {
      includeAllCultures: true,
    })

    expect(etapesNonSuivies).toHaveLength(0)
  })

  it('le hub ne dit plus « plan prêt » sur une étape non suivie', async () => {
    mocked.planche.findMany.mockResolvedValue([plancheOccupeeParDautresEspeces()])

    const stats = await getStatsPlanification('u1', 2027)

    expect(stats.culturesACreer).toBe(0)
    expect(stats.etapesRotationNonSuivies).toBe(1)
  })
})

describe('getStatsPlanification (BUG-14 variétés DISTINCT)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocked.planche.findMany.mockResolvedValue([])
    mocked.espece.findMany.mockResolvedValue([])
    mocked.culture.findMany.mockResolvedValue([])
    terroirMocks.zoneEffectiveUser.mockResolvedValue(null)
  })

  it('renvoie nbVarietes=0 quand aucune culture', async () => {
    const stats = await getStatsPlanification('u1', 2026)
    expect(stats.nbVarietes).toBe(0)
    expect(stats.nbEspecesAvecVariete).toBe(0)
  })

  it('dédoublonne les variétés (DISTINCT, pas COUNT)', async () => {
    // Prisma distinct: ['varieteId'] est mocké → on lui donne directement
    // la liste DISTINCT attendue (le test vérifie la propagation, pas
    // le moteur SQL).
    mocked.culture.findMany.mockResolvedValue([
      { varieteId: 'rouge_de_treves', especeId: 'tomate' },
      { varieteId: 'gariguette', especeId: 'fraisier' },
      { varieteId: 'mara_des_bois', especeId: 'fraisier' },
      { varieteId: 'flageolet', especeId: 'haricot' },
    ])
    const stats = await getStatsPlanification('u1', 2026)
    expect(stats.nbVarietes).toBe(4) // 4 variétés distinctes
    expect(stats.nbEspecesAvecVariete).toBe(3) // 3 espèces qui ont au moins une variété
  })

  it('ne compte pas les variétés null (cultures sans variété choisie)', async () => {
    // Prisma applique `where: { varieteId: { not: null } }` — on mocke
    // donc une liste qui n'a déjà QUE des varieteId non-null.
    mocked.culture.findMany.mockResolvedValue([
      { varieteId: 'gariguette', especeId: 'fraisier' },
    ])
    const stats = await getStatsPlanification('u1', 2026)
    expect(stats.nbVarietes).toBe(1)
  })

  it("appelle prisma.culture.findMany avec distinct=['varieteId'] et varieteId non-null", async () => {
    await getStatsPlanification('u1', 2026)
    // Bug R6 : les variétés placeholder (« Non spécifiée ») sont exclues.
    expect(mocked.culture.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          userId: 'u1',
          annee: 2026,
          varieteId: { not: null },
          variete: { isPlaceholder: false },
        },
        distinct: ['varieteId'],
      })
    )
  })
})

// Revue du 2026-12-19 : sur une planche en rotation, une culture créée avec un
// autre itinéraire que celui de l'étape prenait la dose, la durée, les
// semaines et les rangs de l'étape ; une étape à deux itinéraires de la même
// espèce la comptait deux fois.
describe('culture créée sur une planche en rotation, avec son propre itinéraire', () => {
  const itpCulture = { ...itpRotation, semaineSemis: 30, semainePlantation: null, semaineRecolte: 40, dureeCulture: 45, nbRangs: 4, espacement: 5 }
  const planche = (details: Array<{ itpId: string; itp: typeof itpRotation }>) => ({
    ...plancheAvecCulture({ id: 900 }),
    rotation: { nbAnnees: 1, details: details.map((d) => ({ annee: 1, ...d })) },
    cultures: [{ especeId: 'courge', espece: { nom: 'Courge' }, itpId: 'itp-courge-tardive' }],
  })
  const culture = { ...cultureDirecte(900), itpId: 'itp-courge-tardive', itp: itpCulture, nbRangs: null, espacement: null, annee: 2027 }

  beforeEach(() => {
    vi.clearAllMocks()
    mocked.espece.findMany.mockResolvedValue([])
    terroirMocks.zoneEffectiveUser.mockResolvedValue(null)
    mocked.culture.findMany.mockResolvedValue([culture])
  })

  it('la ligne de la culture porte son itinéraire, ses semaines, sa durée et ses rangs', async () => {
    mocked.planche.findMany.mockResolvedValue([planche([{ itpId: 'itp-courge', itp: itpRotation }])])
    const lignes = await getCulturesPrevues('u1', 2027, { includeAllCultures: true })
    expect(lignes).toHaveLength(1)
    expect(lignes[0]).toMatchObject({
      cultureId: 900, existante: true, plancheId: 'A2', itpId: 'itp-courge-tardive',
      semaineSemis: 30, semaineRecolte: 40, dureeCulture: 45, nbRangs: 4, espacement: 5,
      rotationAnnee: 1, rotationNbAnnees: 1, rotationAncrage: 2027,
    })
  })

  it('une étape à deux itinéraires de la même espèce ne compte la culture qu’une fois', async () => {
    mocked.planche.findMany.mockResolvedValue([planche([
      { itpId: 'itp-courge', itp: itpRotation },
      { itpId: 'itp-courge-tardive', itp: itpCulture },
    ])])
    const lignes = await getCulturesPrevues('u1', 2027, { includeAllCultures: true })
    expect(lignes.map((l) => l.cultureId)).toEqual([900])
  })

  it('une planche de la même rotation sans culture garde la suggestion de l’étape', async () => {
    mocked.planche.findMany.mockResolvedValue([
      planche([{ itpId: 'itp-courge', itp: itpRotation }]),
      { ...plancheAvecCulture({ id: 0 }), id: 'planche-cuid-a3', nom: 'A3', cultures: [] },
    ])
    const lignes = await getCulturesPrevues('u1', 2027, { includeAllCultures: true })
    expect(lignes.find((l) => l.plancheId === 'A3')).toMatchObject({
      existante: false, cultureId: null, itpId: 'itp-courge', semaineSemis: 16, semaineRecolte: 36, dureeCulture: 120, varieteId: null,
    })
    expect(lignes.find((l) => l.plancheId === 'A2')).toMatchObject({ cultureId: 900, itpId: 'itp-courge-tardive' })
  })
})
