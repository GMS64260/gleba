import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  requireAuthApi: vi.fn(),
  lotFindMany: vi.fn(),
  animalFindMany: vi.fn(),
  soinFindMany: vi.fn(),
  consommationFindMany: vi.fn(),
  abattageFindMany: vi.fn(),
  venteFindMany: vi.fn(),
  productionOeufFindMany: vi.fn(),
  productionRucheFindMany: vi.fn(),
  livraisonFindMany: vi.fn(),
  paieFindMany: vi.fn(),
  miroirsFindMany: vi.fn(),
  exploitationFindUnique: vi.fn(),
  reconstituerEffectifsLots: vi.fn(),
}))

vi.mock("@/lib/auth-utils", () => ({ requireAuthApi: mocks.requireAuthApi }))
// QA 2026-09-28 — l'effectif des lots passe par la reconstitution partagée
// (naissances, abattages, nominatifs) ; ici sans base, la route retombe sur
// `quantiteActuelle` quand le lot n'est pas dans la Map.
vi.mock("@/lib/elevage/effectif", () => ({ reconstituerEffectifsLots: mocks.reconstituerEffectifsLots }))
// La devise figée d'une vente se lit par ce module : le code public n'a pas sa colonne.
vi.mock("@/lib/comptabilite/devise-vente", () => ({
  SELECT_CONTEXTE_FISCAL_VENTE: { deviseFigee: true },
  monnaieVente: (vente: { deviseFigee?: string }, courante: string) => vente.deviseFigee ?? courante,
}))
vi.mock("@/lib/prisma", () => ({
  default: {
    lotAnimaux: { findMany: mocks.lotFindMany },
    animal: { findMany: mocks.animalFindMany },
    soinAnimal: { findMany: mocks.soinFindMany },
    consommationAliment: { findMany: mocks.consommationFindMany },
    abattage: { findMany: mocks.abattageFindMany },
    venteProduit: { findMany: mocks.venteFindMany },
    productionOeuf: { findMany: mocks.productionOeufFindMany },
    productionRuche: { findMany: mocks.productionRucheFindMany },
    livraisonLait: { findMany: mocks.livraisonFindMany },
    paieLait: { findMany: mocks.paieFindMany },
    venteManuelle: { findMany: mocks.miroirsFindMany },
    exploitation: { findUnique: mocks.exploitationFindUnique },
    depenseManuelle: { findMany: vi.fn(async () => []) },
    cibleReglement: { findMany: async () => [] },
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
    mocks.venteFindMany.mockResolvedValue([])
    mocks.productionOeufFindMany.mockResolvedValue([{ lotId: 1, animalId: null, quantite: 200 }])
    mocks.productionRucheFindMany.mockResolvedValue([])
    mocks.livraisonFindMany.mockResolvedValue([])
    mocks.paieFindMany.mockResolvedValue([])
    mocks.miroirsFindMany.mockResolvedValue([])
  })

  it("expose un coût par œuf à partir des coûts et de la production de l'atelier", async () => {
    const payload = await (await GET(request())).json()
    const poule = atelierDe(payload, "poule")

    expect(poule?.production.oeufs).toBe(200)
    // 40 € de soins / 200 œufs = 0,20 € par œuf.
    expect(poule?.metriques.coutParOeuf).toBe(0.2)
    expect(poule?.metriques.coutParKgCarcasse).toBeNull()
  })

  it("reprend la paie du lait au montant de son écriture et compte les cessions réservées", async () => {
    // Exploitation en franchise : la paie de 9 000 € n'est pas majorée de 5,5 %.
    mocks.paieFindMany.mockResolvedValue([{ mois: 10, litres: 20000, montantHT: 9000, laiterie: null }])
    mocks.miroirsFindMany.mockResolvedValue([
      { sourceType: "paie_lait", montant: 9000 },
      { sourceType: "reservation_elevage", montant: 300 },
      { sourceType: "reservation_elevage", montant: 1200 },
    ])
    const json = await (await GET(request())).json()
    const atelier = (code: string) => json.ateliers.find((a: { code: string }) => a.code === code)

    expect(atelier("lait_non_ventile").revenus.paiesLait).toBe(9000)
    expect(atelier("reservations").revenus).toMatchObject({ ventes: 1500, total: 1500 })
  })

  it("compte l’annulation d’une réservation d’un exercice passé, comme la comptabilité (FB-IPJG9E)", async () => {
    mocks.miroirsFindMany.mockResolvedValue([{ sourceType: "reservation_elevage", montant: -105.5 }])
    const json = await (await GET(request())).json()
    expect(json.ateliers.find((a: { code: string }) => a.code === "reservations").revenus.ventes).toBe(-105.5)
  })

  // Suite de FB-LW35SX : ces ventes n'ont pas d'autre trace que leur écriture, l'écran les oubliait.
  it("compte la part de l'élevage dans les ventes en ligne et au marché, sur une ligne à part", async () => {
    const vendu = (montant: number, atelier: string) => ({ atelier, montantTTC: montant, recolteId: null, quantite: Math.sign(montant), unite: "pièce" })
    mocks.miroirsFindMany.mockResolvedValue([
      { id: 1, auto: true, sourceType: "caisse", sourceRef: "ticket-1", montant: 13, lignes: [vendu(8, "elevage"), vendu(5, "verger")] },
      { id: 2, auto: true, sourceType: "caisse_avoir", sourceRef: "remboursement-1", montant: -2, lignes: [vendu(-2, "elevage")] },
      { id: 3, auto: true, sourceType: "commande_boutique", sourceId: 7, montant: 4.4, lignes: [vendu(4.4, "elevage")] },
      { id: 4, auto: true, sourceType: "reservation_elevage", sourceRef: "r1:solde", montant: 300, lignes: [] },
    ])
    const json = await (await GET(request())).json()
    const revenus = Object.fromEntries(json.ateliers.map((a: { libelle: string; revenus: { total: number } }) => [a.libelle, a.revenus.total]))

    expect(revenus).toEqual({ Poule: 0, "Cessions réservées": 300, "Boutique et marché": 10.4 })
    expect(json.data[0].revenus.ventes).toBe(0)
    expect(json.stats.totalRevenus).toBe(310.4)
    expect(json.methode.boutiqueMarche).toContain("sans partage entre les lots")
    expect(json.methode.autreDevise).toBeUndefined()
  })

  it("laisse de côté une vente faite dans une autre devise que celle de la ferme, et le dit", async () => {
    mocks.exploitationFindUnique.mockResolvedValue({ devise: "XPF", territoire: "NOUVELLE_CALEDONIE" })
    const vendu = (id: number, montant: number, deviseFigee: string) => ({
      id, auto: true, sourceType: "commande_boutique", sourceId: id, montant, deviseFigee,
      lignes: [{ atelier: "elevage", montantTTC: montant, recolteId: null, quantite: 1, unite: "pièce" }],
    })
    mocks.miroirsFindMany.mockResolvedValue([vendu(1, 2500, "XPF"), vendu(2, 18, "EUR")])
    const json = await (await GET(request())).json()

    expect(mocks.miroirsFindMany.mock.calls[0][0].select).toMatchObject({ deviseFigee: true })
    expect(json.stats.totalRevenus).toBe(2500)
    expect(json.methode.autreDevise).toContain("autre devise")
  })

  it("arrondit chaque paie au centime, comme Économie du lait et le FEC", async () => {
    mocks.miroirsFindMany.mockResolvedValue([{ sourceType: "paie_lait", montant: 528.555 }, { sourceType: "paie_lait", montant: 528.555 }])
    const json = await (await GET(request())).json()
    expect(json.ateliers.find((a: { code: string }) => a.code === "lait_non_ventile").revenus.paiesLait).toBe(1057.12)
  })

  it.each([0.3, 0])("valorise l'aliment au prix de la ferme (%s €), dans l'atelier comme dans le lot", async (coutUnitaire) => {
    mocks.consommationFindMany.mockResolvedValue([{
      lotId: 1, animalId: null, lot: { especeAnimaleId: "poule" }, animal: null,
      quantite: 100, aliment: { prix: 0.8, userStocks: [{ coutUnitaire, prix: 0.5 }] },
    }])
    const json = await (await GET(request())).json()
    const coutLot = json.data[0].couts.alimentation
    const coutAtelier = json.ateliers.find((a: { code: string }) => a.code === "poule").couts.alimentation
    expect(coutAtelier).toBe(100 * coutUnitaire)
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
  // « Non affecté » : le produit désigne l'atelier, comme pour le lait livré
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
  // le calcul garde la saisie globale dans « Non affecté », la méthode le dit.
  it("compte une consommation globale dans « Non affecté », sans la répartir", async () => {
    mocks.consommationFindMany.mockResolvedValue([
      { lotId: null, animalId: null, lot: null, animal: null, quantite: 1, aliment: { prix: 0.5, userStocks: [{ coutUnitaire: 0.39, prix: null }] } },
    ])

    const payload = await (await GET(request())).json()
    const nonAffecte = payload.ateliers.find((a: { code: string }) => a.code === "non_affecte")
    const poule = payload.ateliers.find((a: { code: string }) => a.code === "poule")

    expect(nonAffecte?.couts.alimentation).toBe(0.39)
    expect(poule?.couts.alimentation).toBe(0)
    expect(payload.methode.affectation).toContain("« Non affecté », sans répartition")
    expect(payload.methode.affectation).toContain("« Ventes <type> » par type")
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
