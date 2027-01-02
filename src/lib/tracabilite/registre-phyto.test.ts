/**
 * QA cmsoghh2b — genererRegistrePhyto (SSOT écran Traçabilité + outil
 * assistant get_registre_phyto) agrégeait Intervention + ObservationSante
 * mais jamais operations_arbres, alors que le registre verger (SanteTab)
 * les affiche : la « Bouillie bordelaise 3 kg » d'un arbre manquait au
 * registre global.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  interventionFindMany: vi.fn(),
  observationFindMany: vi.fn(),
  operationFindMany: vi.fn(),
  cultureFindUnique: vi.fn(),
  plancheFindUnique: vi.fn(),
  arbreFindUnique: vi.fn(),
  // Contexte relu des fiches (contexte-registre.ts) pour les lignes sans contexte figé.
  cultureFindFirst: vi.fn(),
  plancheFindFirst: vi.fn(),
  arbreFindFirst: vi.fn(),
  parcelleFindFirst: vi.fn(),
}))

vi.mock('@/lib/prisma', () => ({
  default: {
    intervention: { findMany: mocks.interventionFindMany },
    observationSante: { findMany: mocks.observationFindMany },
    operationArbre: { findMany: mocks.operationFindMany },
    culture: { findUnique: mocks.cultureFindUnique, findFirst: mocks.cultureFindFirst },
    planche: { findUnique: mocks.plancheFindUnique, findFirst: mocks.plancheFindFirst },
    arbre: { findUnique: mocks.arbreFindUnique, findFirst: mocks.arbreFindFirst },
    parcelleGeo: { findFirst: mocks.parcelleFindFirst },
  },
}))

import { genererRegistrePhyto } from './registre-phyto'

const user = { name: 'Marc', email: 'marc@example.com' }

function fakeIntervention(overrides: Record<string, unknown> = {}) {
  return {
    id: 5,
    date: new Date('2026-04-10T08:00:00.000Z'),
    cultureId: null,
    plancheId: null,
    arbreId: null,
    produitPhyto: 'Savon noir',
    produitPhytoRef: null,
    numAMM: null,
    cibleTraitement: 'Pucerons',
    doseAppliquee: 2,
    uniteDose: 'L/ha',
    surfaceTraitee: 100,
    volumeBouillieLHa: null,
    temperatureC: null,
    ventKmh: null,
    hygrometriePct: null,
    dar: 3,
    delaiReentree: null,
    zntDistanceM: null,
    zntRespectee: null,
    conditionsMeteo: null,
    certiphytoNum: null,
    certiphytoValidite: null,
    justification: null,
    observationLieeId: null,
    intrantNumLot: null,
    notes: null,
    description: null,
    user,
    operateur: null,
    ...overrides,
  }
}

function fakeOperation(overrides: Record<string, unknown> = {}) {
  return {
    id: 938,
    date: new Date('2026-05-02T09:00:00.000Z'),
    produit: 'Bouillie bordelaise',
    description: 'Traitement préventif tavelure',
    quantite: 3,
    unite: 'kg',
    notes: null,
    temperatureC: null,
    ventKmh: null,
    hygrometriePct: null,
    arbre: { nom: 'Pommier Reinette', espece: 'Pommier', variete: null },
    user,
    operateur: null,
    ...overrides,
  }
}

describe('genererRegistrePhyto — 3ᵉ source operations_arbres', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.interventionFindMany.mockResolvedValue([])
    mocks.observationFindMany.mockResolvedValue([])
    mocks.operationFindMany.mockResolvedValue([])
  })

  it('nomme la planche traitée, pas celle où la culture a été déplacée depuis', async () => {
    mocks.interventionFindMany.mockResolvedValue([fakeIntervention({ cultureId: 7, plancheId: 'pl-levant' })])
    const culture = { espece: { id: 'radis', nom: 'Radis' }, variete: null, planche: { nom: 'Couchant', ilot: 'Serres', type: null } }
    mocks.cultureFindUnique.mockResolvedValue(culture)
    mocks.cultureFindFirst.mockResolvedValue(culture)
    mocks.plancheFindFirst.mockResolvedValue({ id: 'pl-levant', nom: 'Levant', ilot: 'Tunnels', type: null })

    const { registre } = await genererRegistrePhyto('user-1', 2026)

    expect(registre[0]).toMatchObject({ culture: 'Radis', parcelle: 'Levant', localisation: 'Tunnels', localisationReglementaire: 'Planche Levant (îlot Tunnels)' })
  })

  it("inclut une opération d'arbre type traitement au format écran (SanteTab)", async () => {
    mocks.operationFindMany.mockResolvedValue([fakeOperation()])

    const { registre, stats } = await genererRegistrePhyto('user-1', 2026)

    expect(mocks.operationFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          userId: 'user-1',
          type: 'traitement',
          fait: true,
          OR: [{ produit: { not: null } }, { description: { not: null } }],
        }),
      })
    )
    expect(registre).toHaveLength(1)
    const ligne = registre[0]
    expect(ligne.id).toBe(2_000_000_938) // id sans collision avec interventions/observations
    expect(ligne.produit).toBe('Bouillie bordelaise')
    expect(ligne.doseAppliquee).toBe(3)
    expect(ligne.uniteDose).toBe('kg')
    expect(ligne.culture).toBe('Pommier Reinette')
    expect(ligne.espece).toBe('Pommier')
    expect(ligne.numAMM).toBeNull() // champ absent du modèle OperationArbre
    expect(ligne.dar).toBeNull()
    // C7 (revue de conformité du 2026-11-12) : un libellé ne vaut pas statut AB.
    expect(ligne.classification).toBe('Minéral (AB à vérifier)')
    expect(ligne.classificationSource).toBe('heuristique')
    expect(ligne.description).toBe('Traitement préventif tavelure')
    expect(stats.totalTraitements).toBe(1)
    expect(stats.produitsUtilises).toContain('Bouillie bordelaise')
  })

  // QA cmv2962ey — une AMM « ABC » passait au registre sans badge.
  it("signale « Non conforme » une AMM qui n'a pas sept chiffres, et accepte 7 chiffres", async () => {
    mocks.interventionFindMany.mockResolvedValue([
      fakeIntervention({ id: 1, numAMM: 'ABC' }),
      fakeIntervention({ id: 2, numAMM: '2100123' }),
      // Produit sans classification connue : l'AMM est exigée (le savon noir
      // des autres fiches est classé PNPP, sans AMM attendue).
      fakeIntervention({ id: 3, numAMM: null, produitPhyto: 'Produit inconnu' }),
      // Référentiel produit : il complète une AMM jamais saisie.
      fakeIntervention({ id: 4, numAMM: null, produitPhytoRef: { id: 'p1', nomCommercial: 'Produit X', amm: '9800203', classification: 'Chimique conventionnel', autoriseAB: false, substanceActive: null, darJours: 3 } }),
    ])

    const { registre, stats } = await genererRegistrePhyto('user-1', 2026)
    const parId = new Map(registre.map((e) => [e.id, e]))

    expect(parId.get(1)?.champsManquants).toContain('numAMM invalide')
    expect(parId.get(1)?.complet).toBe(false)
    expect(parId.get(2)?.champsManquants).not.toContain('numAMM')
    expect(parId.get(2)?.champsManquants).not.toContain('numAMM invalide')
    expect(parId.get(3)?.champsManquants).toContain('numAMM')
    expect(parId.get(4)?.numAMM).toBe('9800203')
    expect(parId.get(4)?.champsManquants).not.toContain('numAMM invalide')
    // Les quatre fiches restent sans culture ni parcelle : toutes incomplètes
    // pour cette raison-là, l'AMM n'en ajoute ni n'en retire.
    expect(stats.nbIncomplets).toBe(4)
  })

  it('fusionne les trois sources triées par date, sans collision d’ids', async () => {
    mocks.interventionFindMany.mockResolvedValue([fakeIntervention({ id: 5 })])
    mocks.observationFindMany.mockResolvedValue([
      {
        id: 5,
        date: new Date('2026-06-01T08:00:00.000Z'),
        produit: 'Purin d’ortie',
        numAMM: null,
        doseAppliquee: 1,
        uniteDose: 'L/ha',
        volumeBouillieLHa: null,
        temperatureC: null,
        ventKmh: null,
        hygrometriePct: null,
        dar: null,
        diagnostic: 'Pucerons',
        symptome: null,
        traitement: null,
        certiphytoNum: null,
        arbre: { nom: 'Poirier', espece: 'Poirier', variete: null },
        parcelle: null,
        operateur: null,
        user,
      },
    ])
    mocks.operationFindMany.mockResolvedValue([fakeOperation({ id: 5 })])

    const { registre, stats } = await genererRegistrePhyto('user-1', 2026)

    expect(registre.map((e) => e.id)).toEqual([5, 2_000_000_005, 1_000_000_005])
    expect(new Set(registre.map((e) => e.id)).size).toBe(3)
    // Tri chronologique : intervention (04-10) < opération (05-02) < observation (06-01)
    expect(registre.map((e) => e.date)).toEqual(
      [...registre.map((e) => e.date)].sort()
    )
    expect(stats.totalTraitements).toBe(3)
  })
})

/**
 * QA cmvgeltj1 (2026-10-20) — traitement saisi depuis Verger > Santé & Phyto >
 * Registre phyto (ligne `observations_sante` relue en base : surface 0,01 ha,
 * ZNT 20 m respectée, 15 °C / vent 5 / hygro 70 / sans pluie, opérateur dans
 * les notes) : le registre général affichait Surface « Manquant », ZNT « - »,
 * Météo « - » et le nom de l'exploitation pour applicateur.
 */
describe('genererRegistrePhyto — traitement du registre Verger (observation santé)', () => {
  const compte = { name: 'Ferme test', email: 'ferme@example.test' }

  function fakeObservationVerger(overrides: Record<string, unknown> = {}) {
    return {
      id: 70,
      date: new Date('2026-10-20T00:00:00.000Z'),
      type: 'ravageur',
      methodeTraitement: 'chimique_conventionnel',
      produit: 'v8 produit fictif',
      numAMM: '9999999',
      doseAppliquee: 0.5,
      uniteDose: 'L/ha',
      dar: 7,
      surfaceTraiteeHa: 0.01,
      volumeBouillieLHa: 500,
      volumeBouillieLTotal: 5,
      temperatureC: 15,
      ventKmh: 5,
      hygrometriePct: 70,
      pluie24h: false,
      pluie24hMm: null,
      epiPortes: ['gants'],
      zntRespectee: true,
      zntDistanceM: 20,
      certiphytoNum: 'TEST-1',
      operateurId: null,
      notes: 'Opérateur : v8-Hélène',
      diagnostic: null,
      symptome: null,
      traitement: null,
      arbre: { nom: 'v8 prunier (5)', espece: 'Prunier', variete: null },
      parcelle: { nom: 'Demo-V' },
      operateur: null,
      user: compte,
      ...overrides,
    }
  }

  beforeEach(() => {
    vi.clearAllMocks()
    mocks.interventionFindMany.mockResolvedValue([])
    mocks.observationFindMany.mockResolvedValue([])
    mocks.operationFindMany.mockResolvedValue([])
  })

  it('projette surface (m²), ZNT, météo et opérateur saisis', async () => {
    mocks.observationFindMany.mockResolvedValue([fakeObservationVerger()])

    const { registre, stats } = await genererRegistrePhyto('user-1', 2026)
    const ligne = registre[0]

    expect(ligne.surfaceTraitee).toBe(100)
    expect(ligne.zntDistanceM).toBe(20)
    expect(ligne.zntRespectee).toBe(true)
    expect(ligne.conditionsMeteo).toBe('15 °C · vent 5 km/h · hygrométrie 70 % · sans pluie ±24 h')
    expect(ligne.applicateur).toBe('v8-Hélène')
    expect(ligne.operateurNom).toBe('v8-Hélène')
    // Déjà repris avant le correctif : inchangé.
    expect(ligne).toMatchObject({ culture: 'v8 prunier (5)', parcelle: 'Demo-V', numAMM: '9999999', doseAppliquee: 0.5, dar: 7 })
    expect(ligne.champsManquants).toEqual([])
    expect(ligne.complet).toBe(true)
    expect(stats.surfaceTotalTraitee).toBe(100)
  })

  it('méthode chimique : même exigence que la saisie, surface et DAR absents sont manquants', async () => {
    mocks.observationFindMany.mockResolvedValue([fakeObservationVerger({ surfaceTraiteeHa: null, dar: null })])

    const { registre } = await genererRegistrePhyto('user-1', 2026)

    expect(registre[0].champsManquants).toEqual(['surfaceTraitee', 'dar'])
    expect(registre[0].complet).toBe(false)
  })

  // Revue de conformité du 2026-11-12 (C1) : l'ancien test entérinait une
  // règle fausse. Un produit de biocontrôle sous AMM est un produit
  // phytopharmaceutique (code rural, art. L. 253-6, 2°) : l'annexe I de
  // l'arrêté du 24 décembre 2025 exige son AMM, sa dose et sa surface.
  it("biocontrôle sous AMM : AMM et surface manquantes signalées (DAR, météo et Certiphyto non exigés)", async () => {
    mocks.observationFindMany.mockResolvedValue([
      fakeObservationVerger({
        methodeTraitement: 'biocontrole',
        numAMM: null,
        surfaceTraiteeHa: null,
        dar: null,
        temperatureC: null,
        certiphytoNum: null,
        zntRespectee: null,
      }),
    ])

    const { registre } = await genererRegistrePhyto('user-1', 2026)

    expect(registre[0].champsManquants).toEqual(['numAMM', 'surfaceTraitee'])
    expect(registre[0].complet).toBe(false)
  })

  it('macro-organismes auxiliaires : aucune AMM exigée, la ligne reste conforme', async () => {
    mocks.observationFindMany.mockResolvedValue([
      fakeObservationVerger({
        methodeTraitement: 'macro_organismes',
        produit: 'Trichogrammes',
        numAMM: null,
        surfaceTraiteeHa: null,
        dar: null,
        temperatureC: null,
        certiphytoNum: null,
        zntRespectee: null,
      }),
    ])

    const { registre } = await genererRegistrePhyto('user-1', 2026)

    expect(registre[0].champsManquants).toEqual([])
    expect(registre[0].complet).toBe(true)
  })

  // Revue de conformité du 2026-11-12 (C4) : le registre passé ne doit plus
  // suivre le référentiel actuel ni les fiches vivantes.
  it("AMM, nom et DAR enregistrés priment sur le référentiel mis à jour depuis", async () => {
    mocks.interventionFindMany.mockResolvedValue([
      fakeIntervention({
        id: 1,
        produitPhyto: 'Produit A',
        numAMM: '2100123',
        dar: null,
        produitPhytoRef: { id: 'p1', nomCommercial: 'Produit B', amm: '9800203', classification: 'Chimique conventionnel', autoriseAB: false, substanceActive: null, darJours: 14 },
      }),
    ])

    const { registre } = await genererRegistrePhyto('user-1', 2026)

    expect(registre[0]).toMatchObject({ produit: 'Produit A', numAMM: '2100123', dar: null })
    expect(registre[0].champsManquants).toContain('dar')
  })

  it('contexte figé : culture, localisation et conduite bio lues sur le traitement, pas sur les fiches', async () => {
    mocks.interventionFindMany.mockResolvedValue([
      fakeIntervention({
        cultureId: 12,
        cultureRegistre: 'Tomate (Cœur de bœuf)',
        localisationRegistre: 'Planche P3 · GPS 43.2951234, -0.3707890 (WGS84)',
        conduiteBio: true,
        stadeBBCH: '65',
        heureDebut: '06:30',
      }),
    ])
    // Une fiche culture relue donnerait autre chose : elle ne doit pas l'être.
    mocks.cultureFindUnique.mockResolvedValue(null)

    const { registre } = await genererRegistrePhyto('user-1', 2026)

    expect(registre[0]).toMatchObject({
      culture: 'Tomate (Cœur de bœuf)',
      localisationReglementaire: 'Planche P3 · GPS 43.2951234, -0.3707890 (WGS84)',
      conduiteBio: true,
      contexteFige: true,
      stadeBBCH: '65',
      heureDebut: '06:30',
    })
    expect(mocks.cultureFindFirst).not.toHaveBeenCalled()
  })

  // Revue Codex CR-PHY-03 : une opération d'arbre réalisée garde son contexte figé.
  it("opération d'arbre : le contexte figé prime sur la fiche actuelle", async () => {
    mocks.operationFindMany.mockResolvedValue([
      fakeOperation({
        arbreId: 5,
        cultureRegistre: 'Pommier Reinette — ancien nom',
        localisationRegistre: 'Arbre ancien nom · Parcelle Nord',
        conduiteBio: false,
      }),
    ])
    const { registre } = await genererRegistrePhyto('user-1', 2026)
    expect(registre[0]).toMatchObject({
      localisationReglementaire: 'Arbre ancien nom · Parcelle Nord',
      conduiteBio: false,
      contexteFige: true,
    })
    expect(mocks.arbreFindFirst).not.toHaveBeenCalled()
  })

  it('une dose sans unité est signalée (annexe II : valeur et unité)', async () => {
    mocks.interventionFindMany.mockResolvedValue([fakeIntervention({ uniteDose: null })])

    const { registre } = await genererRegistrePhyto('user-1', 2026)

    expect(registre[0].champsManquants).toContain('uniteDose')
  })

  it("C7 : « Chaux vive » ou « bouillie maison au cuivre » ne donnent jamais « Autorisé AB »", async () => {
    const { classifierProduitHeuristique } = await import('./registre-phyto')
    for (const nom of ['Chaux vive', 'Bouillie maison au cuivre', 'Soufre mouillable']) {
      expect(classifierProduitHeuristique(nom)).not.toBe('Autorisé AB')
    }
  })

  it('une AMM saisie mal formée reste signalée, quelle que soit la méthode', async () => {
    mocks.observationFindMany.mockResolvedValue([fakeObservationVerger({ methodeTraitement: 'biocontrole', numAMM: 'ABC' })])

    const { registre } = await genererRegistrePhyto('user-1', 2026)

    expect(registre[0].champsManquants).toEqual(['numAMM invalide'])
  })

  it('intervention : météo structurée et opérateur relus aussi (trace détachée d’un arbre supprimé)', async () => {
    mocks.interventionFindMany.mockResolvedValue([
      fakeIntervention({
        surfaceTraitee: null,
        surfaceTraiteeHa: 0.01,
        temperatureC: 15,
        ventKmh: 5,
        hygrometriePct: 70,
        pluie24h: false,
        notes: '[Arbre supprimé : v8 prunier (Prunier)]\nOpérateur : v8-Hélène',
        user: compte,
      }),
    ])

    const { registre } = await genererRegistrePhyto('user-1', 2026)

    expect(registre[0].surfaceTraitee).toBe(100)
    expect(registre[0].conditionsMeteo).toContain('15 °C')
    expect(registre[0].applicateur).toBe('v8-Hélène')
  })
})
