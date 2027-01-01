import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  requireAuthApi: vi.fn(),
  lotFindMany: vi.fn(),
  animalFindMany: vi.fn(),
  soinFindMany: vi.fn(),
  consommationFindMany: vi.fn(),
  abattageFindMany: vi.fn(),
  productionOeufFindMany: vi.fn(),
  productionRucheFindMany: vi.fn(),
  livraisonFindMany: vi.fn(),
  paieFindMany: vi.fn(),
  chargerLignes: vi.fn(),
  reconstituerEffectifsLots: vi.fn(),
}))

vi.mock("@/lib/auth-utils", () => ({ requireAuthApi: mocks.requireAuthApi }))
// QA 2026-09-28 — l'effectif des lots passe par la reconstitution partagée
// (naissances, abattages, nominatifs) ; ici sans base, la route retombe sur
// `quantiteActuelle` quand le lot n'est pas dans la Map.
vi.mock("@/lib/elevage/effectif", () => ({ reconstituerEffectifsLots: mocks.reconstituerEffectifsLots }))
// Le rattachement des recettes a ses tests (`marge-atelier`) ; ici, ce que la route en fait.
vi.mock("@/lib/elevage/marge-atelier.server", () => ({ chargerLignesElevage: mocks.chargerLignes }))
vi.mock("@/lib/prisma", () => ({
  default: {
    lotAnimaux: { findMany: mocks.lotFindMany },
    animal: { findMany: mocks.animalFindMany },
    soinAnimal: { findMany: mocks.soinFindMany },
    consommationAliment: { findMany: mocks.consommationFindMany },
    abattage: { findMany: mocks.abattageFindMany },
    productionOeuf: { findMany: mocks.productionOeufFindMany },
    productionRuche: { findMany: mocks.productionRucheFindMany },
    livraisonLait: { findMany: mocks.livraisonFindMany },
    paieLait: { findMany: mocks.paieFindMany },
    depenseManuelle: { findMany: vi.fn(async () => []) },
  },
}))

import { GET } from "./route"

const request = (annee = 2026) =>
  new Request(`http://localhost/api/elevage/analyse-couts?annee=${annee}`) as never

type AtelierPayload = {
  code: string
  production: { oeufs: number; litresLivres: number; kgCarcasse: number; kgMiel: number }
  metriques: {
    coutParOeuf: number | null
    coutParKgCarcasse: number | null
    coutParLitre: number | null
    coutParKgMiel: number | null
  }
}

const atelierDe = (payload: { ateliers: AtelierPayload[] }, fragment: string) =>
  payload.ateliers.find(a => a.code.includes(fragment))

const lecture = (lignes: object[]) => ({
  lignes, devise: "EUR", decimales: 2, autreDevise: false,
  especes: [{ id: "poule", nom: "Poule" }, { id: "vache", nom: "Vache" }, { id: "cane", nom: "Cane" }],
  productions: { oeufs: [], lait: [], fromage: [], ruche: [], viande: [] },
})

// Ces essais interrogent l'exercice 2026 comme l'exercice en cours : l'horloge y reste. Au 1er janvier
// 2027 la route lisait 2026 comme une année close, par un chemin que ces simulations ne servent pas,
// et trente essais tombaient sans qu'aucune ligne du code ait changé.
beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-11-03T10:00:00Z") }) })
afterEach(() => { vi.useRealTimers() })

describe("GET /api/elevage/analyse-couts — coûts unitaires par atelier", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireAuthApi.mockResolvedValue({ error: null, session: { user: { id: "user-1" } } })
    mocks.reconstituerEffectifsLots.mockResolvedValue(new Map())
    mocks.lotFindMany.mockResolvedValue([
      { id: 1, userId: "user-1", nom: "Pondeuses", quantiteActuelle: 10, quantiteInitiale: 10, statut: "actif", dateArrivee: null, prixAchatTotal: null, especeAnimaleId: "poule", especeAnimale: { id: "poule", nom: "Poule" } },
    ])
    mocks.animalFindMany.mockResolvedValue([])
    mocks.soinFindMany.mockResolvedValue([{ lotId: 1, animalId: null, cout: 40 }])
    mocks.consommationFindMany.mockResolvedValue([])
    mocks.abattageFindMany.mockResolvedValue([])
    mocks.productionOeufFindMany.mockResolvedValue([{ lotId: 1, animalId: null, quantite: 200 }])
    mocks.productionRucheFindMany.mockResolvedValue([])
    mocks.livraisonFindMany.mockResolvedValue([])
    mocks.paieFindMany.mockResolvedValue([])
    mocks.chargerLignes.mockResolvedValue(lecture([]))
  })

  it("expose un coût par œuf à partir des coûts et de la production de l'atelier", async () => {
    const payload = await (await GET(request())).json()
    const poule = atelierDe(payload, "poule")

    expect(poule?.production.oeufs).toBe(200)
    // 40 € de soins / 200 œufs = 0,20 € par œuf.
    expect(poule?.metriques.coutParOeuf).toBe(0.2)
    expect(poule?.metriques.coutParKgCarcasse).toBeNull()
  })

  const ligne = (montant: number, rattachement: { lien: string; parts: object[] }, plus: object = {}) => ({
    cle: `vente:${montant}`, sens: "recette", jour: "2026-06-01", canal: "Vente directe", famille: "Œufs", libelle: "Vente", montant, valide: null, rattachement: { raison: "", ...rattachement }, ...plus,
  })
  const entier = (especeId: string | null, lotId: number | null = null) => [{ especeId, lotId, part: 100 }]
  const analyser = async (...lignes: object[]) => { mocks.chargerLignes.mockResolvedValue(lecture(lignes)); return (await GET(request())).json() }

  it("range chaque recette dans son atelier, et ce qui attend une décision dans « À répartir »", async () => {
    const json = await analyser(
      ligne(48, { lien: "deduit", parts: entier("poule", 1) }),
      ligne(9000, { lien: "direct", parts: entier("vache") }, { canal: "Laiterie" }),
      ligne(300, { lien: "valide", parts: entier(null) }),
      ligne(40, { lien: "propose", parts: [{ especeId: "poule", lotId: null, part: 75 }, { especeId: "cane", lotId: null, part: 25 }] }),
      ligne(-10, { lien: "inconnu", parts: [] }),
    )
    const revenus = Object.fromEntries(json.ateliers.map((a: { libelle: string; revenus: { total: number }; aValider: number }) => [a.libelle, [a.revenus.total, a.aValider]]))

    expect(revenus).toEqual({ Poule: [48, 30], Vache: [9000, 0], "Commun à l’élevage": [300, 0], "À répartir": [30, 0], Cane: [0, 10] })
    expect(json.ateliers.find((a: { code: string }) => a.code === "vache").revenus.paiesLait).toBe(9000)
    // Une recette n'est comptée qu'une fois : le total est celui des lignes.
    expect(json.stats.totalRevenus).toBe(9378)
    expect(json.data[0].revenus.ventes).toBe(48)
    expect(json.aRattacher.map((g: { montant: number }) => g.montant)).toEqual([40, -10])
    expect(json.methode.autreDevise).toBeUndefined()
  })

  it("ajoute les autres charges de l'atelier et du lot, sans celles que les soins et rations comptent déjà", async () => {
    const json = await analyser(ligne(70, { lien: "valide", parts: [{ especeId: "poule", lotId: 1, part: 100 }] }, { sens: "charge" }))
    expect(json.ateliers.find((a: { code: string }) => a.code === "poule").couts).toMatchObject({ soins: 40, autres: 70, total: 110 })
    expect(json.data[0].couts).toMatchObject({ soins: 40, autres: 70, total: 110 })
    expect(mocks.chargerLignes).toHaveBeenCalledWith("user-1", 2026, { soins: 40, alimentation: 0 })
  })

  it("dit qu'une vente faite dans une autre devise est laissée de côté", async () => {
    mocks.chargerLignes.mockResolvedValue({ ...lecture([]), autreDevise: true })
    expect((await (await GET(request())).json()).methode.autreDevise).toContain("autre devise")
  })

  it("donne le lait livré à la seule espèce qui en produit, sinon le garde à part", async () => {
    mocks.livraisonFindMany.mockResolvedValue([{ date: new Date("2026-06-10"), litres: 200, laiterie: null }])
    const traite = (especeId: string) => ({ jour: Math.floor(Date.parse("2026-06-09") / 86_400_000), especeId, lotId: null, quantite: 100 })
    const litres = async (...traites: object[]) => {
      mocks.chargerLignes.mockResolvedValue({ ...lecture([]), productions: { oeufs: [], lait: traites, fromage: [], ruche: [], viande: [] } })
      const json = await (await GET(request())).json()
      return Object.fromEntries(json.ateliers.map((a: { libelle: string; production: { litresLivres: number } }) => [a.libelle, a.production.litresLivres]).filter((x: [string, number]) => x[1]))
    }
    expect(await litres(traite("vache"))).toEqual({ Vache: 200 })
    expect(await litres(traite("vache"), traite("cane"))).toEqual({ "Lait livré, espèce non notée": 200 })
  })

  it.each([0.3, 0])("valorise l'aliment au prix de la ferme (%s €), dans l'atelier comme dans le lot", async (prix) => {
    mocks.consommationFindMany.mockResolvedValue([{
      lotId: 1, animalId: null, lot: { especeAnimaleId: "poule" }, animal: null,
      quantite: 100, aliment: { prix: 0.8, userStocks: [{ coutUnitaire: 0.5, prix }] },
    }])
    const json = await (await GET(request())).json()
    const coutLot = json.data[0].couts.alimentation
    const coutAtelier = json.ateliers.find((a: { code: string }) => a.code === "poule").couts.alimentation
    expect(coutAtelier).toBe(100 * prix)
    expect(coutLot).toBe(coutAtelier)
  })

  it("ne valorise pas comme produits des œufs datés après aujourd'hui", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-11-03T10:00:00Z"))
    try {
      const pontes = [
        { lotId: 1, animalId: null, quantite: 20, date: new Date("2026-11-03") },
        { lotId: 1, animalId: null, quantite: 44, date: new Date("2026-11-28") },
      ]
      mocks.productionOeufFindMany.mockImplementation(async ({ where }) =>
        pontes.filter(p => p.date >= where.date.gte && p.date <= where.date.lte),
      )
      const json = await (await GET(request())).json()
      expect(atelierDe(json, "poule")?.production.oeufs).toBe(20)
      expect(json.data[0].metriques.totalOeufs).toBe(20)
    } finally {
      vi.useRealTimers()
    }
  })

  it("expose un coût par kg de carcasse et agrège le poids abattu", async () => {
    mocks.abattageFindMany.mockResolvedValue([
      { lotId: 1, animalId: null, prixVente: 90, poidsCarcasse: 12.5, quantite: 1 },
      { lotId: 1, animalId: null, prixVente: 60, poidsCarcasse: 7.5, quantite: 1 },
    ])

    const payload = await (await GET(request())).json()
    const poule = atelierDe(payload, "poule")

    expect(poule?.production.kgCarcasse).toBe(20)
    // 40 € de soins / 20 kg = 2 € par kg de carcasse.
    expect(poule?.metriques.coutParKgCarcasse).toBe(2)
  })

  it("n'invente pas d'indicateur quand la production est nulle", async () => {
    mocks.productionOeufFindMany.mockResolvedValue([])

    const payload = await (await GET(request())).json()
    const poule = atelierDe(payload, "poule")

    expect(poule?.metriques.coutParOeuf).toBeNull()
    expect(poule?.metriques.coutParKgCarcasse).toBeNull()
    expect(poule?.metriques.coutParLitre).toBeNull()
  })

  it("garde une précision au millième pour les coûts de quelques centimes", async () => {
    mocks.soinFindMany.mockResolvedValue([{ lotId: 1, animalId: null, cout: 15 }])
    mocks.productionOeufFindMany.mockResolvedValue([{ lotId: 1, animalId: null, quantite: 1000 }])

    const payload = await (await GET(request())).json()

    // 15 € / 1000 œufs = 0,015 € : un arrondi au centime aurait donné 0,02 €.
    expect(atelierDe(payload, "poule")?.metriques.coutParOeuf).toBe(0.015)
  })

  // QA cmswxw80j — l'atelier apicole portait ses coûts mais aucune production :
  // son coût unitaire restait « — » malgré une récolte de miel enregistrée.
  it("calcule le coût par kg de miel de l'atelier apicole", async () => {
    mocks.lotFindMany.mockResolvedValue([
      { id: 9, userId: "user-1", nom: "Ruches", quantiteActuelle: 10, quantiteInitiale: 10, statut: "actif", dateArrivee: null, prixAchatTotal: null, especeAnimaleId: "abeille", especeAnimale: { id: "abeille", nom: "Abeille domestique" } },
    ])
    mocks.soinFindMany.mockResolvedValue([{ lotId: 9, animalId: null, cout: 3 }])
    mocks.productionOeufFindMany.mockResolvedValue([])
    mocks.productionRucheFindMany.mockResolvedValue([
      { lotId: 9, animalId: null, quantite: 19, unite: "kg" },
      { lotId: 9, animalId: null, quantite: 300, unite: "g" },
    ])

    const payload = await (await GET(request())).json()
    const ruche = atelierDe(payload, "abeille")

    expect(ruche?.production.kgMiel).toBe(19.3)
    // 3,00 € / 19,3 kg ≈ 0,155 €/kg
    expect(ruche?.metriques.coutParKgMiel).toBe(0.155)
  })

  // Une récolte de miel sans ruche désignée ne relève pas du fourre-tout
  // « À répartir » : le produit désigne l'atelier, comme pour le lait livré
  // sans espèce renseignée.
  it("ventile à part le miel récolté sans ruche désignée", async () => {
    mocks.productionOeufFindMany.mockResolvedValue([])
    mocks.productionRucheFindMany.mockResolvedValue([
      { lotId: null, animalId: null, quantite: 12.5, unite: "kg" },
      { lotId: null, animalId: null, quantite: 2.5, unite: "kg" },
    ])

    const payload = await (await GET(request())).json()
    expect(atelierDe(payload, "miel_non_ventile")?.production.kgMiel).toBe(15)
    expect(atelierDe(payload, "non_affecte")).toBeUndefined()
  })

  // Sans coût imputé, « 0,000 € / kg » se lirait comme une production gratuite
  // alors que c'est l'imputation qui manque.
  it("n'annonce aucun coût unitaire quand aucun coût n'est imputé", async () => {
    mocks.soinFindMany.mockResolvedValue([])
    mocks.productionOeufFindMany.mockResolvedValue([{ lotId: 1, animalId: null, quantite: 200 }])

    const payload = await (await GET(request())).json()
    expect(atelierDe(payload, "poule")?.metriques.coutParOeuf).toBeNull()
  })

  // QA cmv2evlla — la saisie rapide annonçait une ventilation par effectif :
  // le calcul garde la saisie globale dans « À répartir », la méthode le dit.
  it("compte une consommation globale dans « À répartir », sans la répartir d'office", async () => {
    mocks.consommationFindMany.mockResolvedValue([
      { lotId: null, animalId: null, lot: null, animal: null, quantite: 1, aliment: { prix: 0.5, userStocks: [{ coutUnitaire: 0.39, prix: null }] } },
    ])

    const payload = await (await GET(request())).json()
    const nonAffecte = payload.ateliers.find((a: { code: string }) => a.code === "non_affecte")
    const poule = payload.ateliers.find((a: { code: string }) => a.code === "poule")

    expect(nonAffecte?.couts.alimentation).toBe(0.39)
    expect(poule?.couts.alimentation).toBe(0)
    expect(nonAffecte?.libelle).toBe("À répartir")
    expect(payload.methode.affectation).toContain("il reste dans « À répartir » jusqu'à votre validation")
  })

  // Revue 2026-10-20 — la ligne par lot servait le compteur stocké (5) et en
  // tirait le coût par animal, alors que l'atelier comptait l'effectif
  // reconstitué (4) : une seule valeur par lot, celle de l'écran Lots.
  it("sert l'effectif reconstitué du lot et en tire le coût par animal", async () => {
    const pintades = { id: 71, userId: "user-1", nom: "Pintades perle A3 1708", quantiteActuelle: 5, quantiteInitiale: 2, statut: "actif", dateArrivee: null, prixAchatTotal: null, especeAnimaleId: "pintade", especeAnimale: { id: "pintade", nom: "Pintade perle" } }
    const lotTermine = { id: 72, userId: "user-1", nom: "Ancien lot", quantiteActuelle: 3, quantiteInitiale: 3, statut: "termine", dateArrivee: null, prixAchatTotal: null, especeAnimaleId: "pintade", especeAnimale: { id: "pintade", nom: "Pintade perle" } }
    mocks.lotFindMany.mockResolvedValue([pintades, lotTermine])
    mocks.reconstituerEffectifsLots.mockResolvedValue(new Map([
      [71, { effectifCalcule: 4, nominatifsActifs: 0, effectifCollectif: 4, naissancesVivantes: 3, abattagesTotal: 0, sortiesNominatives: 1 }],
      [72, { effectifCalcule: 0, nominatifsActifs: 0, effectifCollectif: 0, naissancesVivantes: 0, abattagesTotal: 3, sortiesNominatives: 0 }],
    ]))
    mocks.soinFindMany.mockResolvedValue([{ lotId: 71, animalId: null, cout: 20 }, { lotId: 72, animalId: null, cout: 9 }])
    mocks.productionOeufFindMany.mockResolvedValue([])

    const payload = await (await GET(request())).json()
    const ligne = (id: number) => payload.data.find((l: { lotId: number }) => l.lotId === id)

    // Tous les lots sont reconstitués, pas seulement les actifs.
    expect(mocks.reconstituerEffectifsLots).toHaveBeenCalledWith("user-1", [pintades, lotTermine])
    expect(ligne(71).quantiteActuelle).toBe(4)
    // 20 € / 4 pintades = 5 € (le compteur stocké donnait 4 €).
    expect(ligne(71).metriques.coutParAnimal).toBe(5)
    expect(ligne(72).quantiteActuelle).toBe(0)
    expect(ligne(72).metriques.coutParAnimal).toBe(0)
    // L'atelier compte la même valeur (lot actif seulement).
    expect(atelierDe(payload, "pintade")).toMatchObject({ effectif: 4 })
  })
})
