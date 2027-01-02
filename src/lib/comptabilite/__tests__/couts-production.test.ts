/**
 * TICKET cmsog2niy — revenus Verger de computeCoutsProduction : la carte
 * atelier doit compter les VenteManuelle module='verger' saisies à la main
 * (ex. vente de bois de chauffage dans Transactions), ainsi que les BL et
 * avoirs via le revenu comptable du module, sans resommer les sources brutes.
 *
 * TICKET cmsoez28o — `totaux.depensesComptables` expose la SSOT dépenses du
 * dashboard (getKpiCompta) pour que l'écran affiche l'écart avec les coûts
 * analytiques au lieu de prétendre à un alignement.
 *
 * La fonction est la SSOT partagée écran + assistant (get_marges_ateliers) :
 * on teste la fonction d'écran elle-même, pas des valeurs de compte démo.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  cultureFindMany: vi.fn(),
  recolteFindMany: vi.fn(),
  factureFindMany: vi.fn(),
  interventionFindMany: vi.fn(),
  fertilisationFindMany: vi.fn(),
  depenseManuelleFindMany: vi.fn(),
  recolteArbreFindMany: vi.fn(),
  operationArbreFindMany: vi.fn(),
  productionBoisFindMany: vi.fn(),
  venteProduitFindMany: vi.fn(),
  abattageFindMany: vi.fn(),
  venteManuelleFindMany: vi.fn(),
  venteManuelleAggregate: vi.fn(),
  consommationAlimentFindMany: vi.fn(),
  soinAnimalFindMany: vi.fn(),
  userStockEspeceFindMany: vi.fn(),
  getKpiCompta: vi.fn(),
}))

vi.mock('@/lib/prisma', () => ({
  default: {
    culture: { findMany: mocks.cultureFindMany },
    recolte: { findMany: mocks.recolteFindMany },
    facture: { findMany: mocks.factureFindMany },
    intervention: { findMany: mocks.interventionFindMany },
    fertilisation: { findMany: mocks.fertilisationFindMany },
    depenseManuelle: { findMany: mocks.depenseManuelleFindMany },
    repartitionCharge: { findMany: async () => [] },
    exploitation: { findUnique: async () => null },
    immobilisation: { findMany: async () => [] },
    recolteArbre: { findMany: mocks.recolteArbreFindMany },
    operationArbre: { findMany: mocks.operationArbreFindMany },
    productionBois: { findMany: mocks.productionBoisFindMany },
    venteProduit: { findMany: mocks.venteProduitFindMany },
    abattage: { findMany: mocks.abattageFindMany },
    venteManuelle: { findMany: mocks.venteManuelleFindMany, aggregate: mocks.venteManuelleAggregate },
    consommationAliment: { findMany: mocks.consommationAlimentFindMany },
    soinAnimal: { findMany: mocks.soinAnimalFindMany },
    // Rendements déclarés par la ferme : ils fixent l'unité des quantités et
    // des ratios coût/prix (2026-08-20).
    userStockEspece: { findMany: mocks.userStockEspeceFindMany },
  },
}))
vi.mock('@/lib/kpi', () => ({ getKpiCompta: mocks.getKpiCompta }))

import { computeCoutsProduction } from '../couts-production'
import { bornesExerciceKpi } from '@/lib/kpi/compta'
import { formatQuantiteParUnite } from '@/lib/recolte/quantites'

const YEAR = 2026
const arbre = { nom: 'Cerisier A', espece: 'Cerisier', especeId: 'cerisier' }

describe('computeCoutsProduction — coûts et revenus', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.getKpiCompta.mockReset()
    mocks.cultureFindMany.mockResolvedValue([])
    mocks.recolteFindMany.mockResolvedValue([])
    mocks.factureFindMany.mockResolvedValue([])
    mocks.interventionFindMany.mockResolvedValue([])
    mocks.fertilisationFindMany.mockResolvedValue([])
    mocks.depenseManuelleFindMany.mockResolvedValue([])
    mocks.recolteArbreFindMany.mockResolvedValue([])
    mocks.operationArbreFindMany.mockResolvedValue([])
    mocks.productionBoisFindMany.mockResolvedValue([])
    mocks.venteProduitFindMany.mockResolvedValue([])
    mocks.abattageFindMany.mockResolvedValue([])
    mocks.venteManuelleFindMany.mockResolvedValue([])
    mocks.venteManuelleAggregate.mockResolvedValue({ _sum: { montant: 0 } })
    mocks.consommationAlimentFindMany.mockResolvedValue([])
    mocks.soinAnimalFindMany.mockResolvedValue([])
    mocks.userStockEspeceFindMany.mockResolvedValue([])
    mocks.getKpiCompta.mockResolvedValue({ revenusYtd: 1234.56, depensesYtd: 999.99, revenusParModuleYtd: { parModule: { potager: 0, verger: 450, elevage: 0 } } })
  })

  // Fiche du 2026-12-27 : le formulaire du verger note un temps total en heures, lu nulle part.
  it('compte le temps du verger noté en heures, une seule fois si une durée existe aussi', async () => {
    const op = { cout: null, arbre, dureeMinutes: null, nbPersonnes: 1, tempsHeures: null }
    mocks.operationArbreFindMany.mockResolvedValue([{ ...op, tempsHeures: 2 }, { ...op, dureeMinutes: 30, nbPersonnes: 2 }, { ...op, tempsHeures: 1, dureeMinutes: 60 }])
    expect((await computeCoutsProduction('user-1', YEAR)).parModule.verger.heures).toBe(4)
  })

  it.each(['EUR', null] as const)('refuse une écriture %s sur une ferme XPF avant les sommes analytiques', async monnaie => {
    mocks.getKpiCompta.mockResolvedValue({ deviseCourante: 'XPF', revenusYtd: 100,
      revenusYtdParDevise: [{ monnaie, total: 100, count: 1 }], depensesYtdParDevise: [],
      revenusParModuleYtd: { parModule: { potager: 100, verger: 0, elevage: 0 } } })
    await expect(computeCoutsProduction('user-1', YEAR)).rejects.toMatchObject({ status: 422 })
    expect(mocks.cultureFindMany).not.toHaveBeenCalled()
  })

  describe('interventions réalisées du potager', () => {
    beforeEach(() => {
      mocks.cultureFindMany.mockResolvedValue([{
        id: 1,
        especeId: 'Tomate',
        plancheId: 'p1',
        longueur: null,
        espece: { id: 'Tomate', nom: 'Tomate', rendement: 4, uniteRendement: 'kg_m2' },
        variete: null,
        planche: { id: 'p1', nom: 'P1', surface: 10, largeur: null, longueur: null },
        recoltes: [],
      }])
    })

    it('lit les interventions réalisées de la ferme, sur la période des comptes', async () => {
      await computeCoutsProduction('user-1', YEAR)

      expect(mocks.interventionFindMany).toHaveBeenCalledTimes(1)
      const { debut: gte, fin: lte } = bornesExerciceKpi(YEAR, new Date())
      expect(mocks.interventionFindMany).toHaveBeenCalledWith({ where: { userId: 'user-1', fait: true, date: { gte, lte } } })
    })

    it('compte seulement les coûts et minutes-personnes réalisés, hors intervention planifiée', async () => {
      const interventions = [
        { cultureId: 1, fait: true, dureeMinutes: 60, nbPersonnes: 2, coutMainOeuvre: 20, intrantCout: 5, coutTotal: 25 },
        { cultureId: 1, fait: false, dureeMinutes: 120, nbPersonnes: 1, coutMainOeuvre: 30, intrantCout: 0, coutTotal: 30 },
      ]
      // Les deux lignes ont les mêmes exploitation, période et culture.
      // La base simulée applique le filtre fait uniquement s'il est demandé.
      mocks.interventionFindMany.mockImplementation(async ({ where }: { where: { fait?: boolean } }) =>
        interventions.filter(intervention => where.fait === undefined || intervention.fait === where.fait),
      )

      const res = await computeCoutsProduction('user-1', YEAR)

      expect(res.parCulture).toHaveLength(1)
      expect(res.parCulture[0]).toMatchObject({
        coutMainOeuvre: 20,
        coutIntrants: 5,
        coutTotal: 25,
        minutesTravaillees: 120,
        heuresTravaillees: 2,
      })
    })

    // Fiche du 2026-12-31 : le détail affichait la clé de la variété à la place de son nom.
    it('nomme la variété de la culture ; illisible pour la ferme, elle est dite indisponible, sans sa clé', async () => {
      const [culture] = await mocks.cultureFindMany()
      mocks.cultureFindMany.mockResolvedValue([{ ...culture, varieteId: 'cmkvariete0001', variete: { id: 'cmkvariete0001', nom: 'Rond fictif' } }])
      expect((await computeCoutsProduction('user-1', YEAR)).parCulture[0].variete).toBe('Rond fictif')
      mocks.cultureFindMany.mockResolvedValue([{ ...culture, varieteId: 'cmkvariete0001', variete: null }])
      expect((await computeCoutsProduction('user-1', YEAR)).parCulture[0].variete).toBe('Variété indisponible')
      mocks.cultureFindMany.mockResolvedValue([{ ...culture, varieteId: null, variete: null }])
      expect((await computeCoutsProduction('user-1', YEAR)).parCulture[0].variete).toBeNull()
    })

    it('compte chaque coût au centime, comme sa dépense : trois fois 10,675 € font 32,04 € (FB-88N2JL)', async () => {
      const intervention = { cultureId: 1, fait: true, dureeMinutes: null, nbPersonnes: null, coutMainOeuvre: null, intrantCout: 10.675, coutTotal: 10.675 }
      mocks.interventionFindMany.mockResolvedValue([intervention, intervention, intervention])
      expect((await computeCoutsProduction('user-1', YEAR)).parCulture[0]).toMatchObject({ coutIntrants: 32.04, coutTotal: 32.04 })
    })
  })

  it('additionne les VenteManuelle module=verger saisies à la main aux récoltes et au bois', async () => {
    mocks.recolteArbreFindMany.mockResolvedValue([
      { statut: 'vendu', prixTotal: 100, prixKg: null, quantite: 10, arbre },
    ])
    mocks.productionBoisFindMany.mockResolvedValue([{ prixVente: 50 }])
    mocks.getKpiCompta.mockResolvedValue({ revenusYtd: 1234.56, depensesYtd: 999.99, revenusParModuleYtd: { parModule: { potager: 0, verger: 600, elevage: 0 } } })

    const res = await computeCoutsProduction('user-1', YEAR)

    // 100 (récolte vendue) + 50 (bois vendu) + 450 (vente manuelle verger)
    expect(res.parModule.verger.revenus).toBe(600)
  })

  it('reprend le revenu comptable après BL et avoir sans ajouter la récolte physique', async () => {
    mocks.recolteArbreFindMany.mockResolvedValue([{ statut: 'vendu', prixTotal: 100, quantite: 10, arbre }])
    mocks.getKpiCompta.mockResolvedValue({ revenusYtd: 1234.56, depensesYtd: 999.99, revenusParModuleYtd: { parModule: { potager: 0, verger: 580, elevage: 0 } } })
    const res = await computeCoutsProduction('user-1', YEAR)
    expect(res.parModule.verger.revenus).toBe(580)
    expect(res.parModule.verger.marge).toBe(580)
  })

  it('compte une vente manuelle verger même sans récolte ni bois', async () => {
    const res = await computeCoutsProduction('user-1', YEAR)

    expect(res.parModule.verger.revenus).toBe(450)
    expect(res.parModule.verger.marge).toBe(450)
  })

  it('expose les dépenses comptables SSOT du dashboard dans les totaux (cmsoez28o)', async () => {
    const res = await computeCoutsProduction('user-1', YEAR)

    expect(res.totaux.revenus).toBe(1234.56)
    expect(res.totaux.depensesComptables).toBe(999.99)
  })
})

/**
 * Une culture de fleurs coupées se compte en TIGES : le coût et le prix moyen
 * étaient nommés et affichés « par kilo » (2026-08-20).
 */
describe('computeCoutsProduction — unité des quantités et des ratios', () => {
  const planche = { id: 'p1', nom: 'P1', surface: 10, largeur: null, longueur: null }

  beforeEach(() => {
    vi.clearAllMocks()
    mocks.getKpiCompta.mockReset()
    for (const mock of [
      mocks.cultureFindMany,
      mocks.recolteFindMany,
      mocks.factureFindMany,
      mocks.interventionFindMany,
      mocks.fertilisationFindMany,
      mocks.depenseManuelleFindMany,
      mocks.recolteArbreFindMany,
      mocks.operationArbreFindMany,
      mocks.productionBoisFindMany,
      mocks.venteProduitFindMany,
      mocks.abattageFindMany,
      mocks.venteManuelleFindMany,
      mocks.consommationAlimentFindMany,
      mocks.soinAnimalFindMany,
      mocks.userStockEspeceFindMany,
    ]) {
      mock.mockResolvedValue([])
    }
    mocks.venteManuelleAggregate.mockResolvedValue({ _sum: { montant: 0 } })
    mocks.getKpiCompta.mockResolvedValue({ revenusYtd: 0, depensesYtd: 0, revenusParModuleYtd: { parModule: { potager: 0, verger: 0, elevage: 0 } } })
  })

  it('rend le coût et le prix moyen PAR TIGE quand la ferme compte en tiges', async () => {
    mocks.recolteFindMany.mockResolvedValue([{ cultureId: 1, quantite: 200, unite: 'tige', prixKg: 1.5, prixTotal: 300 }])
    mocks.cultureFindMany.mockResolvedValue([
      {
        id: 1,
        especeId: 'Dahlia',
        plancheId: 'p1',
        longueur: null,
        espece: { id: 'Dahlia', nom: 'Dahlia', rendement: 4, uniteRendement: 'kg_m2' },
        variete: null,
        planche,
        recoltes: [
          { quantite: 200, unite: 'tige', statut: 'vendu', prixKg: 1.5, prixTotal: 300 },
        ],
      },
    ])
    // L'espèce est OFFICIELLE (kg/m² au catalogue) : c'est la surcharge de la
    // ferme qui la fait compter en tiges.
    mocks.userStockEspeceFindMany.mockResolvedValue([
      { especeId: 'Dahlia', rendement: 40, uniteRendement: 'tiges_m2' },
    ])

    const res = await computeCoutsProduction('user-1', YEAR)
    const dahlia = res.parEspece.find((e) => e.especeId === 'Dahlia')

    expect(dahlia?.unite).toBe('tige')
    expect(dahlia?.production).toBe(200)
    expect(dahlia?.prixMoyenUnitaire).toBe(1.5) // 300 € / 200 tiges
    expect(res.totauxEspeces.productionParUnite).toEqual({ tige: 200 })
    // La part en kilos reste à zéro : aucune tige n'y entre.
    expect(res.totauxEspeces.production).toBe(0)
  })

  it('une récolte dans une AUTRE unité que celle de l’espèce n’est pas additionnée', async () => {
    mocks.cultureFindMany.mockResolvedValue([
      {
        id: 2,
        especeId: 'Dahlia',
        plancheId: 'p1',
        longueur: null,
        espece: { id: 'Dahlia', nom: 'Dahlia', rendement: 40, uniteRendement: 'tiges_m2' },
        variete: null,
        planche,
        recoltes: [
          { quantite: 100, unite: 'tige', statut: 'en_stock', prixKg: null, prixTotal: null },
          // Ligne héritée en kilos (l'espèce comptait autrement à l'époque).
          { quantite: 3, unite: null, statut: 'en_stock', prixKg: null, prixTotal: null },
        ],
      },
    ])

    const res = await computeCoutsProduction('user-1', YEAR)
    const dahlia = res.parEspece.find((e) => e.especeId === 'Dahlia')

    expect(dahlia?.unite).toBe('tige')
    expect(dahlia?.production).toBe(100) // et non 103
  })

  // QA cmvge3bqj — KPI « 14 241,5 kg » = 11 696,49 kg + 2 485 kg + 60 tiges
  // comptées comme 60 kg. Le total ferme ventile comme la carte Maraîchage.
  it('le total ferme somme les masses seules et présente les tiges à part', async () => {
    mocks.cultureFindMany.mockResolvedValue([
      {
        id: 10,
        especeId: 'Tomate',
        plancheId: 'p1',
        longueur: null,
        espece: { id: 'Tomate', nom: 'Tomate', rendement: 4, uniteRendement: 'kg_m2' },
        variete: null,
        planche,
        recoltes: [{ quantite: 11696.49, unite: 'kg', statut: 'en_stock', prixKg: null, prixTotal: null }],
      },
      {
        id: 1220,
        especeId: 'Dahlia',
        plancheId: 'p1',
        longueur: null,
        espece: { id: 'Dahlia', nom: 'Dahlia', rendement: 20, uniteRendement: 'tiges_m2' },
        variete: null,
        planche,
        recoltes: [{ quantite: 60, unite: 'tige', statut: 'en_stock', prixKg: null, prixTotal: null }],
      },
    ])
    mocks.recolteArbreFindMany.mockResolvedValue([
      { statut: 'en_stock', prixTotal: null, prixKg: null, quantite: 2485, arbre },
    ])

    const res = await computeCoutsProduction('user-1', YEAR)

    // Carte Maraîchage (inchangée) : 11 696,49 kg + 60 tiges.
    expect(res.parModule.potager.productionParUnite).toEqual({ kg: 11696.49, tige: 60 })
    // KPI et pied de tableau : 14 181,49 kg, et 60 tiges à part.
    expect(res.totaux.production).toBe(14181.49)
    expect(res.totaux.productionParUnite).toEqual({ kg: 14181.49, tige: 60 })
    expect(formatQuantiteParUnite(res.totaux.productionParUnite)).toBe('14\u202f181,49 kg + 60 tiges')
    // Ligne « Non affecté aux espèces » : le verger seul.
    expect(res.totaux.productionHorsEspecesParUnite).toEqual({ kg: 2485 })
  })
})
