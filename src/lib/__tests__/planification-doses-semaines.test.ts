import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
type CultureTemoin = Omit<ReturnType<typeof culture>, 'itp' | 'itpId'> & { itp: typeof itps[number] | null | undefined; itpId: string | null | undefined }
const m = vi.hoisted(() => ({ db: {} as Record<string, { findMany: ReturnType<typeof vi.fn> }>, cultures: [] as CultureTemoin[] }))
vi.mock('@/lib/prisma', () => ({ default: m.db }))
vi.mock('@/lib/terroir', async (original) => ({ ...(await original<typeof import('@/lib/terroir')>()), zoneEffectiveUser: vi.fn(async () => null) }))
import { getBesoinsSemences, getRecoltesPrevuesDetail } from '@/lib/planification'
const espece = { id: 'Radis', nom: 'Radis', userId: null, couleur: null, modeSemis: 'graine_directe', doseSemis: 2, uniteDose: 'g_m2', tauxGermination: 100, margeSecuritePct: 0, densite: 100, rendement: 2, uniteRendement: 'kg_m2', famille: null }
const itps = [1, 3].map((dose, i) => ({ id: `itp-${i}`, especeId: 'Radis', userId: null, actif: true, zoneClimat: null, doseSemis: dose, nbGrainesPlant: null, nbRangs: 1, espacement: 10, semaineSemis: 10, semainePlantation: null, semaineRecolte: 20 }))
const culture = (id: number) => ({ id, userId: 'moi', annee: 2026, especeId: 'Radis', espece, varieteId: 'radis-var', variete: null, itpId: itps[id-1]?.id, itp: itps[id-1], plancheId: `p${id}`, planche: { id: `p${id}`, nom: `P${id}`, largeur: 1, longueur: 10, surface: 10, ilot: null, rotationId: null }, longueur: 10, quantite: 100, nbRangs: 1, espacement: 10, dateSemis: new Date('2026-03-01T00:00:00Z'), datePlantation: null, dateRecolte: new Date('2026-05-01T00:00:00Z'), recolteFaite: false, terminee: null })
beforeEach(() => {
  vi.clearAllMocks()
  m.cultures = [culture(1), culture(2)]
  Object.assign(m.db, {
    planche: { findMany: vi.fn(async () => []) },
    culture: { findMany: vi.fn(async () => m.cultures) },
    espece: { findMany: vi.fn(async () => [espece]) },
    variete: { findMany: vi.fn(async () => [{ id: 'radis-var', especeId: 'Radis', nbGrainesG: 100 }]) },
    userStockVariete: { findMany: vi.fn(async () => []) },
    userStockEspece: { findMany: vi.fn(async () => []) },
    iTP: { findMany: vi.fn(async () => itps) },
  })
})
it('cumule les doses ITP de chaque culture sans dependre de leur ordre', async () => {
  const [a] = await getBesoinsSemences('moi', 2026)
  expect(a.surfaceTotale).toBe(20)
  expect(a.grainesNecessaires).toBe(40)
  m.cultures.reverse()
  const [b] = await getBesoinsSemences('moi', 2026)
  expect(b.grainesNecessaires).toBe(40)
})
it('inclut la semaine ISO 53 dans les lignes et dans le total annuel', async () => {
  m.cultures = [{ ...culture(1), dateRecolte: new Date('2026-12-30T00:00:00Z') }]
  const r = await getRecoltesPrevuesDetail('moi', 2026, 'semaine')
  expect(r.projectionCreeesKg).toBe(20)
  expect(r.periodes.reduce((s, p) => s + p.totalKg, 0)).toBe(20)
  expect(r.periodes).toHaveLength(53)
  expect(r.periodes[52].totalKg).toBe(20)
})

it('le stock de la variete est soustrait une seule fois pour plusieurs itineraires', async () => {
  m.db.userStockVariete.findMany.mockResolvedValue([{varieteId:'radis-var',stockGraines:10,stockPlants:0,dateStock:null}])
  const [b] = await getBesoinsSemences('moi',2026)
  expect(b).toMatchObject({grainesNecessaires:40,stockActuel:10,aCommander:30,doseMoyenne:true})
})
it('une culture sans ITP garde la dose de l espece, pas celle de sa voisine', async () => {
  m.cultures[1]={...m.cultures[1],itpId:null,itp:null}
  const [b] = await getBesoinsSemences('moi',2026)
  expect(b.grainesNecessaires).toBe(30)
})
it('les graines par plant sont ponderees par les plants, pas par la surface', async () => {
  const avant={...espece}; const i0={...itps[0]}; const i1={...itps[1]}
  try {
    Object.assign(espece,{modeSemis:'plant_repique',uniteDose:'graines_plant'})
    Object.assign(itps[0],{nbGrainesPlant:1});Object.assign(itps[1],{nbGrainesPlant:3})
    const [b] = await getBesoinsSemences('moi',2026)
    expect(b.grainesNecessaires).toBe(4)
  } finally {Object.assign(espece,avant);Object.assign(itps[0],i0);Object.assign(itps[1],i1)}
})
// Revue du 2026-10-29 — une seule culture sans dose annulait le besoin de tout
// son couple espèce + variété (0 g à commander pour les cultures dosées).
it('une culture sans dose n annule plus le besoin des cultures dosees : besoin partiel signale', async () => {
  const avant = { ...espece }
  try {
    Object.assign(espece, { doseSemis: null })
    m.cultures[1] = { ...m.cultures[1], itpId: null, itp: null }
    m.db.userStockVariete.findMany.mockResolvedValue([{ varieteId: 'radis-var', stockGraines: 50, stockPlants: 0, dateStock: null }])
    const [b] = await getBesoinsSemences('moi', 2026)
    // 1 g/m² sur les 10 m² dosés ; le stock couvrirait ce besoin sous-estimé, pas de « OK ».
    expect(b).toMatchObject({ surfaceTotale: 20, grainesNecessaires: 10, aCommander: 0, besoinPartiel: true, statut: 'DONNEE_MANQUANTE', doseSemis: null })
    m.cultures[0] = { ...m.cultures[0], itpId: null, itp: null }
    const [aucune] = await getBesoinsSemences('moi', 2026)
    expect(aucune).toMatchObject({ grainesNecessaires: 0, besoinPartiel: false, statut: 'DONNEE_MANQUANTE' })
  } finally { Object.assign(espece, avant) }
})

// Revue du 2026-12-19 : sur une planche en rotation, la commande de semences
// prenait la dose de l'itinéraire de l'étape (1 g/m²) au lieu de celle de
// l'itinéraire de la culture créée (3 g/m²).
it('une culture créée sur une planche en rotation garde la dose de SON itinéraire', async () => {
  const cultureRotation = { ...culture(2), plancheId: 'p1', planche: { ...culture(1).planche, rotationId: 'rot' }, dateSemis: null, dateRecolte: null }
  m.cultures = [cultureRotation]
  m.db.planche.findMany.mockResolvedValue([{
    id: 'p1', nom: 'P1', largeur: 1, longueur: 10, surface: 10, ilot: null, rotationId: 'rot', annee: 2026,
    rotation: { nbAnnees: 1, details: [{ annee: 1, itpId: 'itp-0', itp: { ...itps[0], dureeCulture: 60, espece: { couleur: null } } }] },
    cultures: [{ especeId: 'Radis', espece: { nom: 'Radis' }, itpId: 'itp-1' }],
  }])
  const [b] = await getBesoinsSemences('moi', 2026)
  expect(b).toMatchObject({ surfaceTotale: 10, doseSemis: 3, doseMoyenne: false, grainesNecessaires: 30 })
})

const surfaceSeule = (id: number, surface: number) => ({
  ...culture(id), itpId: null, itp: null, longueur: null, quantite: null, nbRangs: null, espacement: null,
  planche: { ...culture(id).planche, largeur: null, longueur: null, surface },
}) as unknown as CultureTemoin
const avecQuantite = (id: number, surface: number, quantite: number) => ({ ...surfaceSeule(id, surface), quantite }) as CultureTemoin

// Revue du 2026-12-19 : dix caïeux saisis sur une planche
// effaçaient les cent calculés à la surface d'une autre planche.
describe('caïeux d une variété mêlant planches avec et sans quantité', () => {
  const avant = { ...espece }
  beforeEach(() => {
    Object.assign(espece, { modeSemis: 'bulbe_caieu', uniteDose: 'caieux_m2', doseSemis: 10, densite: null })
    m.db.iTP.findMany.mockResolvedValue([])
    m.db.userStockVariete.findMany.mockResolvedValue([{ varieteId: 'radis-var', stockGraines: 0, stockPlants: 10, dateStock: null }])
  })
  afterEach(() => { Object.assign(espece, avant) })

  it('cumule les caïeux comptés à la surface et ceux saisis, dans les deux ordres', async () => {
    m.cultures = [surfaceSeule(1, 10)]
    expect((await getBesoinsSemences('moi', 2026))[0]).toMatchObject({ besoinCaieux: 100, caieuxACommander: 90, statut: 'LOW' })
    m.cultures = [surfaceSeule(1, 10), avecQuantite(2, 1, 10)]
    for (const ordre of [0, 1]) {
      if (ordre) m.cultures.reverse()
      expect((await getBesoinsSemences('moi', 2026))[0]).toMatchObject({
        surfaceTotale: 11, besoinCaieux: 110, caieuxACommander: 100, besoinCaieuxSansMarge: 110, statut: 'LOW', besoinPartiel: false,
      })
    }
  })

  it('applique la marge au cumul, une seule fois', async () => {
    Object.assign(espece, { margeSecuritePct: 10 })
    m.cultures = [surfaceSeule(1, 10), avecQuantite(2, 1, 10)]
    expect((await getBesoinsSemences('moi', 2026))[0]).toMatchObject({ besoinCaieux: 121, besoinCaieuxSansMarge: 110, caieuxACommander: 111, caieuxACommanderSansMarge: 100 })
  })

  it('une planche avec une quantité garde sa quantité : sa surface ne s y ajoute pas', async () => {
    m.cultures = [avecQuantite(1, 10, 40), avecQuantite(2, 1, 10)]
    expect((await getBesoinsSemences('moi', 2026))[0]).toMatchObject({ surfaceTotale: 11, besoinCaieux: 50, caieuxACommander: 40 })
  })

  it('sur une planche partagée, la culture sans quantité compte la moitié de la surface', async () => {
    const partagee = { ...avecQuantite(2, 10, 10), plancheId: 'p1', planche: surfaceSeule(1, 10).planche } as CultureTemoin
    m.cultures = [surfaceSeule(1, 10), partagee]
    // 5 m² à 10 caïeux, plus les 10 saisis.
    expect((await getBesoinsSemences('moi', 2026))[0]).toMatchObject({ besoinCaieux: 60, caieuxACommander: 50, besoinPartiel: false })
  })

  it('une dose en g/m² ne compte pas de caïeux : le besoin est partiel', async () => {
    Object.assign(espece, { uniteDose: 'g_m2' })
    m.cultures = [surfaceSeule(1, 10), avecQuantite(2, 1, 10)]
    expect((await getBesoinsSemences('moi', 2026))[0]).toMatchObject({ besoinCaieux: 10, besoinPartiel: true, statut: 'DONNEE_MANQUANTE' })
  })

  it('sans dose au référentiel, le besoin de l autre planche est dit partiel, jamais OK', async () => {
    Object.assign(espece, { doseSemis: null })
    m.cultures = [surfaceSeule(1, 10), avecQuantite(2, 1, 10)]
    expect((await getBesoinsSemences('moi', 2026))[0]).toMatchObject({ besoinCaieux: 10, besoinPartiel: true, statut: 'DONNEE_MANQUANTE', statutSansMarge: 'DONNEE_MANQUANTE' })
    m.cultures = [avecQuantite(1, 10, 40), avecQuantite(2, 1, 10)]
    expect((await getBesoinsSemences('moi', 2026))[0]).toMatchObject({ besoinCaieux: 50, besoinPartiel: false, statut: 'LOW' })
  })
})

describe('stock compté en graines : mêmes graines/g que le besoin', () => {
  const lire = async (nbGrainesG: number | null, stockGraines: number | null = null, nom = 'Radis') => {
    m.db.espece.findMany.mockResolvedValue([{ ...espece, nom }])
    m.db.variete.findMany.mockResolvedValue([{ id: 'radis-var', especeId: 'Radis', nbGrainesG }])
    m.db.userStockVariete.findMany.mockResolvedValue([{ varieteId: 'radis-var', stockGraines, stockNbGraines: 500, stockPlants: 0, dateStock: null }])
    return (await getBesoinsSemences('moi', 2026))[0]
  }

  it('se replie sur la valeur de l espèce quand la variété n en a pas', async () => {
    expect(await lire(null)).toMatchObject({ stockSource: 'estime', stockActuel: 5, stockNbGraines: 500, aCommander: 35, stockMessage: null })
  })
  it('garde la priorité au poids mesuré puis aux graines/g de la variété', async () => {
    expect(await lire(200)).toMatchObject({ stockSource: 'estime', stockActuel: 2.5 })
    expect(await lire(null, 12)).toMatchObject({ stockSource: 'mesure', stockActuel: 12 })
  })
  it('sans valeur pour la variété ni pour l espèce, le message reste', async () => {
    expect(await lire(null, null, 'Plante inconnue')).toMatchObject({ stockSource: 'non_convertible', stockActuel: 0, stockMessage: 'graines/g manquant : stock non pris en compte' })
  })
})

describe('plants à repiquer : les graines en stock, pas les plants (#167)', () => {
  const lire = async (stock: object, plus: object = {}) => {
    m.db.espece.findMany.mockResolvedValue([{ ...espece, nom: 'Physalis inconnu', modeSemis: 'plant_repique', uniteDose: 'graines_plant', doseSemis: 1, margeSecuritePct: 15, ...plus }])
    m.db.variete.findMany.mockResolvedValue([{ id: 'radis-var', especeId: 'Radis', nbGrainesG: null }])
    m.db.userStockVariete.findMany.mockResolvedValue([{ varieteId: 'radis-var', stockGraines: null, stockNbGraines: null, stockPlants: null, dateStock: null, ...stock }])
    m.cultures = [avecQuantite(1, 1, 40), avecQuantite(2, 1, 40)]
    return (await getBesoinsSemences('moi', 2026))[0]
  }

  it('35 graines se déduisent une fois, 80 plants prêts ne changent rien au besoin en graines', async () => {
    const attendu = { besoinCaieux: 92, besoinCaieuxSansMarge: 80, stockUnites: 35, caieuxACommander: 57, caieuxACommanderSansMarge: 45, grainesACommanderSansMarge: 45, statut: 'LOW', statutSansMarge: 'LOW' }
    expect(await lire({ stockNbGraines: 35 })).toMatchObject({ ...attendu, stockPlants: 0 })
    expect(await lire({ stockNbGraines: 35, stockPlants: 80 })).toMatchObject({ ...attendu, stockPlants: 80 })
    expect(await lire({ stockPlants: 80 })).toMatchObject({ stockUnites: 0, statut: 'MISSING' })
  })

  it('un besoin réellement en plants garde le stock de plants', async () => {
    expect(await lire({ stockNbGraines: 500, stockPlants: 30 }, { modeSemis: 'graine_directe', uniteDose: 'pieces_m2' })).toMatchObject({ stockUnites: 30, besoinGraines: null })
  })
})
