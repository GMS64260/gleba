/**
 * Revue du 2026-10-29 : le verger des Rapports ignorait le coût réel des
 * campagnes de plantation, compté par le KPI et Transactions, et comptait les
 * opérations d'arbre planifiées. Les écrans ne concordaient plus.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  encours: vi.fn(),
  exploitation: vi.fn(),
  campagnes: vi.fn(),
  operations: vi.fn(),
  arbres: vi.fn(),
  depensesCategories: vi.fn(),
  mensuel: vi.fn(),
  ventesManuelles: vi.fn(),
  ventesElevage: vi.fn(),
  cibles: vi.fn(),
  factures: vi.fn(),
  commandes: vi.fn(),
}))
vi.mock('@/lib/auth-utils', () => ({ requireAuthApi: mocks.auth }))
vi.mock('@/lib/kpi', () => ({
  getKpiCompta: vi.fn(async () => {
    const zero = [{ monnaie: 'XPF', total: 0 }]
    return {
      deviseCourante: 'XPF',
      revenusYtd: 0, depensesYtd: 0, beneficeYtd: 0, margePercentYtd: 0,
      revenusParModuleYtd: { parModule: { elevage: 0, verger: 0, potager: 0, autre: 0 }, composition: { avoirs: 0 } },
      revenusYtdParDevise: [{ monnaie: 'XPF', total: 0, count: 0, parModule: { elevage: 0, verger: 0, potager: 0, autre: 0 }, composition: { avoirs: 0 } }],
      revenusN1YtdParDevise: zero, revenusN1TotalParDevise: zero, depensesYtdParDevise: zero, depensesN1YtdParDevise: zero,
      depensesN1TotalParDevise: zero, beneficeYtdParDevise: zero, depensesNonPayeesYtdParDevise: zero, revenusNonPayesYtdParDevise: zero,
    }
  }),
}))
vi.mock('@/lib/kpi/compta', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/kpi/compta')>()),
  chargerMensuelComptaParDevise: mocks.mensuel,
}))
vi.mock('@/lib/comptabilite/encours', () => ({ chargerEncoursCompta: mocks.encours }))
vi.mock('@/lib/prisma', () => {
  // Toute autre lecture rend un résultat vide de la forme attendue.
  const vide = (methode: string) => async () =>
    methode === 'aggregate' ? { _sum: {}, _count: 0 } : methode === 'count' ? 0 : methode.startsWith('findFirst') || methode === 'findUnique' ? null : []
  const choisis: Record<string, unknown> = {
    'exploitation.findUnique': mocks.exploitation,
    'campagnePlantation.findMany': mocks.campagnes,
    'operationArbre.findMany': mocks.operations,
    'arbre.findMany': mocks.arbres,
    'depenseManuelle.findMany': mocks.depensesCategories,
    'venteManuelle.findMany': mocks.ventesManuelles,
    'venteProduit.findMany': mocks.ventesElevage,
    'cibleReglement.findMany': mocks.cibles,
    'facture.findMany': mocks.factures,
    'commandeBoutique.findMany': mocks.commandes,
  }
  const modele = (nom: string) => new Proxy({}, { get: (_, methode: string) => choisis[nom + '.' + methode] ?? vide(methode) })
  const racine: Record<string, unknown> = { $queryRaw: async () => [] }
  return { default: new Proxy(racine, { get: (cible, nom: string) => cible[nom] ?? modele(nom) }) }
})

import { GET } from './route'

const annee = 2026
/** Dépense comptable fictive, telle que la lit `chargerLignesDepensesDevise`. */
const depense = (id: number, categorie: string, montant: number, module: string | null = null) => ({
  id, auto: false, sourceType: null, sourceId: null, sourceRef: null, categorie, montant, module, date: new Date(annee, 1, 1),
})
const debut = new Date(annee, 0, 1)
const fin = new Date(annee, 11, 31, 23, 59, 59, 999)

beforeEach(() => {
  vi.clearAllMocks()
  mocks.encours.mockResolvedValue({ creances: { items: [], total: 0 } })
  mocks.exploitation.mockResolvedValue({ devise: 'XPF', territoire: 'NOUVELLE_CALEDONIE' })
  mocks.auth.mockResolvedValue({ error: null, session: { user: { id: 'u1' } } })
  mocks.campagnes.mockResolvedValue([{ id: 1, coutReel: 220 }])
  mocks.operations.mockResolvedValue([{ id: 1, cout: 30 }])
  mocks.arbres.mockResolvedValue([{ id: 1, prixAchat: 50 }])
  mocks.depensesCategories.mockResolvedValue([])
  mocks.ventesManuelles.mockResolvedValue([])
  mocks.ventesElevage.mockResolvedValue([])
  mocks.cibles.mockResolvedValue([])
  mocks.factures.mockResolvedValue([])
  mocks.commandes.mockResolvedValue([])
  mocks.mensuel.mockResolvedValue(Array.from({ length: 12 }, () => ({
    revenus: 0, depenses: 0, revenusParDevise: [{ monnaie: 'XPF', total: 0, count: 0 }], depensesParDevise: [{ monnaie: 'XPF', total: 0, count: 0 }],
  })))
})

describe('GET /api/comptabilite/stats — dépenses du verger', () => {
  // Année en cours : ces lectures s'arrêtent au soir du jour, comme les totaux (FB-02YDYI).
  beforeEach(() => vi.useFakeTimers({ toFake: ['Date'], now: new Date(annee, 10, 5, 10) }))
  afterEach(() => vi.useRealTimers())
  const ceSoir = new Date(annee, 10, 5, 23, 59, 59, 999)

  it('compte le coût réel des campagnes, daté comme dans Transactions', async () => {
    const res = await GET(new NextRequest(`http://localhost/api/comptabilite/stats?year=${annee}`))
    expect(res.status).toBe(200)
    const j = await res.json()
    expect(j.stats.depensesParModule.verger).toBe(300)
    expect(mocks.campagnes).toHaveBeenCalledWith({
      where: { userId: 'u1', coutReel: { gt: 0 }, OR: [
        { datePlantationReelle: { gte: debut, lte: ceSoir } },
        { datePlantationReelle: null, datePlantationPrevue: { gte: debut, lte: ceSoir } },
        { datePlantationReelle: null, datePlantationPrevue: null, createdAt: { gte: debut, lte: ceSoir } },
      ] },
      select: { id: true, coutReel: true },
    })
  })

  it('exclut les opérations planifiées et date un arbre sans date à sa création', async () => {
    await GET(new NextRequest(`http://localhost/api/comptabilite/stats?year=${annee}`))
    expect(mocks.operations.mock.calls[0][0].where.NOT).toEqual({ fait: false })
    expect(mocks.arbres.mock.calls[0][0].where.OR).toContainEqual({ dateAchat: null, datePlantation: null, createdAt: { gte: debut, lte: ceSoir } })
  })
})

// Revue du 2026-11-01 — graphiques mensuel et par catégorie sur le total
// comptable, et non plus sur les tables brutes (coûts analytiques).
describe('GET /api/comptabilite/stats — graphiques sur le périmètre comptable', () => {
  it('reprend les mois comptables, bénéfice compris', async () => {
    const zero = () => [{ monnaie: 'XPF', total: 0, count: 0 }]
    const mois = Array.from({ length: 12 }, () => ({ revenus: 0, depenses: 0, revenusParDevise: zero(), depensesParDevise: zero() }))
    mois[1] = { revenus: 200, depenses: 575.58, revenusParDevise: [{ monnaie: 'XPF', total: 200, count: 1 }], depensesParDevise: [{ monnaie: 'XPF', total: 575.58, count: 2 }] }
    mocks.mensuel.mockResolvedValue(mois)

    const j = await (await GET(new NextRequest(`http://localhost/api/comptabilite/stats?year=${annee}`))).json()

    expect(mocks.mensuel).toHaveBeenCalledWith('u1', annee, expect.any(Date), 'XPF')
    expect(j.charts.mensuel[1]).toMatchObject({ mois: 'Fév', revenus: 200, depenses: 575.58, benefice: -375.58 })
    expect(j.charts.mensuel[1].beneficeParDevise).toEqual([{ monnaie: 'XPF', total: -375.58 }])
    expect(j.charts.mensuel.reduce((s: number, m: { depenses: number }) => s + m.depenses, 0)).toBeCloseTo(575.58, 2)
  })

  it('ventile par catégorie les seules charges comptables, achats d’animaux compris', async () => {
    mocks.depensesCategories.mockImplementation(async (args: { where: { comptable?: boolean } }) => args.where.comptable === true
      ? [depense(1, 'materiel', 24.99), depense(2, 'achats', 550.59)]
      : [])

    const j = await (await GET(new NextRequest(`http://localhost/api/comptabilite/stats?year=${annee}`))).json()

    const parCategorie = mocks.depensesCategories.mock.calls.find((c) => c[0].where.comptable === true)
    expect(parCategorie?.[0].where).toEqual(expect.objectContaining({ userId: 'u1', comptable: true }))
    expect(j.charts.depensesParCategorie).toEqual([
      expect.objectContaining({ categorie: 'Achats d’animaux', montant: 550.59 }),
      expect.objectContaining({ categorie: 'Matériel', montant: 24.99 }),
    ])
    // Les campagnes (220 €, coût analytique) restent dans les modules seulement.
    expect(j.charts.depensesParCategorie.some((d: { categorie: string }) => d.categorie === 'Plantations')).toBe(false)
  })
})

describe('GET /api/comptabilite/stats — revenus par catégorie de l’élevage', () => {
  it('compte la paie du lait, les abattages vendus et les réservations, une part par catégorie', async () => {
    mocks.ventesElevage.mockImplementation(async (args: { take?: number }) => args.take ? [] : [
      { id: 1, type: 'viande', prixTotal: 100, factureId: null },
      { id: 2, type: 'animal_vivant', prixTotal: 150, factureId: null },
    ])
    mocks.ventesManuelles.mockResolvedValue([
      { categorie: 'lait', montant: 9000 },
      { categorie: 'viande', montant: 300 },
      { categorie: 'animal_vivant', montant: 1200 },
      // Écritures des deux ventes d'élevage ci-dessus.
      { categorie: 'viande', montant: 100, auto: true, sourceType: 'vente_produit', sourceId: 1 },
      { categorie: 'animal_vivant', montant: 150, auto: true, sourceType: 'vente_produit', sourceId: 2 },
      // Récolte supprimée depuis : seule son écriture reste, et le total la compte.
      { categorie: 'legumes', montant: 28, auto: true, sourceType: 'recolte', sourceId: 900 },
    ])

    const j = await (await GET(new NextRequest(`http://localhost/api/comptabilite/stats?year=${annee}`))).json()

    const parts = Object.fromEntries(j.charts.revenusParCategorie.map((r: { categorie: string; montant: number }) => [r.categorie, r.montant]))
    expect(parts).toEqual({ Viande: 400, Animaux: 1350, Lait: 9000, 'Légumes (récoltes)': 28 })
  })

  it('réunit les conserves de la boutique et celles saisies à la main dans une seule part', async () => {
    mocks.ventesManuelles.mockResolvedValue([{ categorie: 'transformations', montant: 30 }, { categorie: 'transformation', montant: 12 }])
    const j = await (await GET(new NextRequest(`http://localhost/api/comptabilite/stats?year=${annee}`))).json()
    expect(j.charts.revenusParCategorie.map((r: { categorie: string; montant: number }) => [r.categorie, r.montant])).toEqual([['Transformation', 42]])
  })
})


describe('GET /api/comptabilite/stats — devises des créances', () => {
  it('conserve le solde EUR et ventile les ventes et factures XPF sans conversion', async () => {
    const { construireImpayees } = await import('@/lib/comptabilite/impayees')
    const { projeterDevisesImpayees } = await import('@/lib/comptabilite/ventilation-impayees')
    // Même chaîne que `chargerEncoursCompta` : la devise figée de chaque facture
    // est projetée sur son item (aussi dans le dépôt public, dont
    // `construireImpayees` ne la recopie pas).
    const sources = {
      factures: [
        { id: 1, date: '2026-11-13', statut: 'emise', totalTTC: 1234.56, montantRegle: 234.56, emetteurSnapshot: { devise: 'EUR' } },
        { id: 2, date: '2026-11-13', statut: 'emise', totalTTC: 7500, emetteurSnapshot: { devise: 'XPF' } },
        { id: 3, date: '2026-11-13', statut: 'emise', totalTTC: 100 },
      ],
      ventesManuelles: [{ id: 4, date: '2026-11-13', categorie: 'autre', description: 'Carottes fictives', montant: 1500 }],
    }
    const brut = construireImpayees(sources as Parameters<typeof construireImpayees>[0])
    const creances = { ...brut, items: projeterDevisesImpayees(brut.items, sources) }
    mocks.encours.mockResolvedValue({ creances })
    const j = await (await GET(new NextRequest(`http://localhost/api/comptabilite/stats?year=${annee}`))).json()
    expect(j.stats.facturesImpayeesParDevise).toEqual([
      { monnaie: 'EUR', montant: 1000 },
      { monnaie: 'XPF', montant: 9000 },
      { monnaie: '', montant: 100 },
    ])
    expect(mocks.exploitation).toHaveBeenCalledWith({ where: { userId: 'u1' }, select: { devise: true, territoire: true, regimeTva: true } })
    // La devise courante est passée pour projeter la devise figée des ventes manuelles.
    const [compte, , borneHaute, devise] = mocks.encours.mock.lastCall!
    expect([compte, borneHaute, devise]).toEqual(['u1', fin, 'XPF'])
  })
})

describe('GET /api/comptabilite/stats — revenus par catégorie, devise figée (lot devise-totaux-api)', () => {
  it('une vente manuelle garde la devise de son contexte figé : pas de somme EUR + XPF', async () => {
    mocks.ventesElevage.mockImplementation(async (args: { take?: number }) => args.take ? [] : [{ id: 1, type: 'oeufs', prixTotal: 500, factureId: null }])
    mocks.ventesManuelles.mockResolvedValue([
      { categorie: 'legumes', montant: 12.5, contexteFiscal: { version: 1, regimeTva: 'reel-normal', territoire: 'METROPOLE', devise: 'EUR', date: '2026-05-01T00:00:00.000Z' } },
      { categorie: 'legumes', montant: 3000 },
      { categorie: 'oeufs', montant: 500, auto: true, sourceType: 'vente_produit', sourceId: 1 },
    ])
    const j = await (await GET(new NextRequest(`http://localhost/api/comptabilite/stats?year=${annee}`))).json()
    const legumes = j.charts.revenusParCategorie.find((r: { categorie: string }) => r.categorie === 'Légumes')
    const oeufs = j.charts.revenusParCategorie.find((r: { categorie: string }) => r.categorie === 'Oeufs')
    expect(legumes.montant).toBeNull()
    expect(oeufs.montant).toBeNull()
    expect(oeufs.montantParDevise).toEqual([{ monnaie: 'XPF', total: 500 }])
  })
})

// Lot devise-totaux-api, tour 2 (QA32 / ADV33) — chaque écriture garde sa
// devise avant toute agrégation, et chaque montant agrégé a son voisin.
describe('GET /api/comptabilite/stats — devise figée des écritures (tour 2)', () => {
  it('une vente d’atelier facturée garde la devise de sa facture : pas de part « Oeufs » EUR + XPF', async () => {
    // Une vente facturée (en euros) n'a plus d'écriture ; l'autre a la sienne.
    mocks.ventesElevage.mockImplementation(async (args: { take?: number; where?: { factureId?: unknown } }) => args.take ? [] : args.where?.factureId ? [{ factureId: 10, type: 'oeufs' }] : [{ id: 2, type: 'oeufs' }])
    mocks.ventesManuelles.mockResolvedValue([{ categorie: 'oeufs', montant: 1000, auto: true, sourceType: 'vente_produit', sourceId: 2 }])
    mocks.factures.mockImplementation(async (args: { where?: { date?: unknown } }) => args.where?.date
      ? [{ id: 10, type: 'facture', statut: 'emise', totalTTC: 105.5, factureOrigineId: null, date: new Date(annee, 9, 1), emetteurSnapshot: { devise: 'EUR' }, lignes: [], _count: { ventesProduits: 1 } }]
      : [])
    const j = await (await GET(new NextRequest(`http://localhost/api/comptabilite/stats?year=${annee}`))).json()
    const oeufs = j.charts.revenusParCategorie.find((r: { categorie: string }) => r.categorie === 'Oeufs')
    expect(oeufs).toMatchObject({ montant: null, montantParDevise: [{ monnaie: 'EUR', total: 105.5 }, { monnaie: 'XPF', total: 1000 }] })
    // Factures lues dans l'exploitation seulement.
    for (const [args] of mocks.factures.mock.calls) expect(args.where.userId).toBe('u1')
  })

  it('une dépense réglée garde la devise de son dossier de règlement (ferme passée en XPF)', async () => {
    mocks.depensesCategories.mockImplementation(async (args: { where: { comptable?: boolean; auto?: unknown } }) =>
      args.where.comptable === true || typeof args.where.auto === 'object' ? [depense(8, 'materiel', 100, 'autre')] : [])
    mocks.cibles.mockResolvedValue([{ cle: 'depense:manuel:8', dossier: { devise: 'EUR' } }])
    const j = await (await GET(new NextRequest(`http://localhost/api/comptabilite/stats?year=${annee}`))).json()
    expect(mocks.cibles.mock.calls[0][0].where).toMatchObject({ userId: 'u1', dossier: { userId: 'u1' } })
    expect(j.charts.depensesParCategorie).toEqual([
      { categorie: 'Matériel', montant: 100, montantParDevise: [{ monnaie: 'EUR', total: 100 }], couleur: expect.any(String) },
    ])
    const autre = j.charts.parModule.find((m: { module: string }) => m.module === 'Autre')
    // Campagnes, opérations et arbres (analytiques, sans dossier) restent en XPF :
    // deux devises dans la ventilation, aucun total de module additionné.
    expect(autre.depensesParDevise).toEqual([{ monnaie: 'EUR', total: 100 }, { monnaie: 'XPF', total: 0 }])
    expect(autre.depenses).toBeNull()
    expect(j.stats.depensesParModule).toEqual({ elevage: null, verger: null, potager: null, autre: null })
    expect(j.stats.depensesParModuleParDevise).toEqual([
      { monnaie: 'EUR', total: 100, parModule: { elevage: 0, verger: 0, potager: 0, autre: 100 } },
      { monnaie: 'XPF', total: 300, parModule: { elevage: 0, verger: 300, potager: 0, autre: 0 } },
    ])
  })

  it('forme du contrat : chaque montant agrégé a son voisin par devise (stats, graphiques, cohérence)', async () => {
    mocks.depensesCategories.mockImplementation(async (args: { where: { comptable?: boolean } }) =>
      args.where.comptable === true ? [depense(3, 'materiel', 75)] : [])
    const j = await (await GET(new NextRequest(`http://localhost/api/comptabilite/stats?year=${annee}`))).json()
    for (const nom of ['revenus', 'depenses', 'benefice', 'depensesNonPayees', 'revenusNonPayes', 'revenusAnneePrecedente',
      'revenusAnneePrecedenteTotal', 'depensesAnneePrecedente', 'depensesAnneePrecedenteTotal', 'commandesEnAttenteTotal', 'revenusParModule', 'depensesParModule']) {
      expect(j.stats, nom).toHaveProperty(nom + 'ParDevise')
    }
    expect(j.stats).toHaveProperty('facturesImpayeesParDevise')
    expect(j.charts.depensesParCategorie[0]).toEqual({ categorie: 'Matériel', montant: 75, montantParDevise: [{ monnaie: 'XPF', total: 75 }], couleur: expect.any(String) })
    for (const m of j.charts.parModule) for (const champ of ['revenusParDevise', 'depensesParDevise', 'beneficeParDevise']) expect(m, champ).toHaveProperty(champ)
    for (const m of j.charts.mensuel) for (const champ of ['revenusParDevise', 'depensesParDevise', 'beneficeParDevise']) expect(m, champ).toHaveProperty(champ)
    const cc = j.stats.coherenceCheck
    for (const nom of ['revenusSsot', 'revenusSommeModules', 'revenusEcart', 'depensesSsot', 'depensesSommeModules', 'depensesEcart', 'avoirsExercice', 'depensesAnalytiques']) {
      expect(cc, nom).toHaveProperty(nom + 'ParDevise')
    }
    expect(cc.depensesSommeModulesParDevise).toEqual([{ monnaie: 'XPF', total: 300 }])
    expect(cc.depensesSommeModules).toBe(300)
  })
})


it('commandes en attente : aucun total EUR/XPF et requête limitée à l’exploitation', async () => {
  const snapshot = (devise: string) => ({ version: 1, devise, territoire: 'METROPOLE', regimeTva: 'reel-normal', date: '2026-11-17T12:00:00.000Z' })
  mocks.commandes.mockResolvedValue([
    { total: 100, fiscaliteSnapshot: snapshot('EUR') },
    { total: 3000, fiscaliteSnapshot: snapshot('XPF') },
    { total: 20, fiscaliteSnapshot: {} },
  ])
  const j = await (await GET(new NextRequest(`http://localhost/api/comptabilite/stats?year=${annee}`))).json()
  expect(j.stats.commandesEnAttente).toBe(3)
  expect(j.stats.commandesEnAttenteTotal).toBeNull()
  expect(j.stats.commandesEnAttenteTotalParDevise).toEqual([
    { monnaie: 'EUR', total: 100, count: 1 },
    { monnaie: 'XPF', total: 3000, count: 1 },
    { monnaie: null, total: 20, count: 1 },
  ])
  expect(mocks.commandes).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ userId: 'u1' }) }))
})

// Constat du 2026-12-25 : au 1er janvier, ce qui restait à encaisser et à livrer
// disparaissait du tableau de bord, alors que l'onglet Impayées et la boutique le gardent.
describe('GET /api/comptabilite/stats — créances et commandes en attente au changement d’année', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['Date'], now: new Date(2027, 0, 5, 10) }))
  afterEach(() => vi.useRealTimers())
  const lire = (year: number) => GET(new NextRequest(`http://localhost/api/comptabilite/stats?year=${year}`))

  it('l’année en cours garde les pièces de décembre', async () => {
    await lire(2027)
    const finAnnee = new Date(2027, 11, 31, 23, 59, 59, 999)
    expect(mocks.encours).toHaveBeenCalledWith('u1', null, finAnnee, 'XPF')
    expect(mocks.commandes.mock.calls[0][0].where.createdAt).toEqual({ lte: finAnnee })
  })

  it('une année passée ne montre que les siennes', async () => {
    await lire(2026)
    expect(mocks.encours).toHaveBeenCalledWith('u1', debut, fin, 'XPF')
    expect(mocks.commandes.mock.calls[0][0].where.createdAt).toEqual({ gte: debut, lte: fin })
  })
})
