import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  naissanceFindMany: vi.fn(),
  abattageGroupBy: vi.fn(),
  abattageFindMany: vi.fn(),
  animalGroupBy: vi.fn(),
  animalFindMany: vi.fn(),
  historiqueFindMany: vi.fn(),
  mouvementGroupBy: vi.fn(),
  comptages: vi.fn(),
}))

vi.mock("@/lib/prisma", () => ({
  default: {
    naissanceAnimale: { findMany: mocks.naissanceFindMany },
    abattage: { groupBy: mocks.abattageGroupBy, findMany: mocks.abattageFindMany },
    animal: { groupBy: mocks.animalGroupBy, findMany: mocks.animalFindMany },
    historiqueLotAnimal: { findMany: mocks.historiqueFindMany },
    mouvementEffectifLot: { groupBy: mocks.mouvementGroupBy, findMany: mocks.comptages },
  },
}))

import { reconstituerEffectifsLots } from "../effectif"

/**
 * `animal.groupBy` et `abattage.groupBy` sont appelés deux fois chacun, avec des
 * filtres différents (fiches actives vs sorties, abattages du lot vs abattages
 * déjà rattachés à une fiche). Les mocks répondent donc selon le `where`.
 */
type GroupByArgs = { where?: { statut?: { not?: string }; animalId?: unknown } }
const mockAnimaux = ({ actifs = [] as unknown[], sorties = [] as unknown[] } = {}) => {
  mocks.animalGroupBy.mockImplementation(async (args: GroupByArgs) =>
    args?.where?.statut?.not === "actif" ? sorties : actifs,
  )
}
const mockAbattages = ({ lot = [] as unknown[], nominatifs = [] as unknown[] } = {}) => {
  mocks.abattageGroupBy.mockImplementation(async (args: GroupByArgs) =>
    args?.where?.animalId ? nominatifs : lot,
  )
}

/** Passage terminé, écrit avant que Gleba demande si la fiche venait en plus. */
const CLOS = { dateFin: new Date("2026-06-01"), enPlus: null }

describe("reconstituerEffectifsLots", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockAbattages()
    mockAnimaux()
    mocks.historiqueFindMany.mockResolvedValue([])
    mocks.animalFindMany.mockResolvedValue([])
    mocks.abattageFindMany.mockResolvedValue([])
    mocks.mouvementGroupBy.mockResolvedValue([])
    mocks.comptages.mockResolvedValue([])
  })

  it("compte les entrées et sorties notées en nombre dans le plafond", async () => {
    mocks.naissanceFindMany.mockResolvedValue([])
    // Trois achetées après l'arrivée : le compteur et le plafond montent ensemble.
    mocks.mouvementGroupBy.mockResolvedValue([{ lotId: 1, _sum: { quantite: 3 } }])
    const result = await reconstituerEffectifsLots("u1", [{ id: 1, quantiteInitiale: 20, quantiteActuelle: 23 }])
    expect(result.get(1)).toMatchObject({ effectifCalcule: 23, mouvementsEffectif: 3 })
  })

  // Signalement du 2026-12-11 : lot de 11 têtes, 9 fiches actives passées dans
  // un autre lot, 2 fiches mortes restées rattachées. Le lot affichait 9 têtes
  // et refusait sa clôture.
  it("retire du lot les fiches parties dans un autre lot ou détachées", async () => {
    mocks.naissanceFindMany.mockResolvedValue([])
    mockAnimaux({ sorties: [{ lotId: 31, _count: { _all: 2 } }] })
    const parties = [1, 2, 3, 4, 5, 6, 7, 8, 9]
    mocks.historiqueFindMany.mockResolvedValue(parties.map((animalId) => ({ lotId: 31, animalId, ...CLOS })))
    mocks.animalFindMany.mockResolvedValue(parties.map((id) => ({ id, lotId: id <= 3 ? 32 : null })))
    const result = await reconstituerEffectifsLots("u1", [{ id: 31, quantiteInitiale: 11, quantiteActuelle: 11 }])
    expect(result.get(31)?.effectifCalcule).toBe(0)
    expect(result.get(31)?.effectifCollectif).toBe(0)
    expect(mocks.historiqueFindMany).toHaveBeenCalledWith({
      where: { userId: "u1", lotId: { in: [31] } },
      orderBy: { dateDebut: "asc" },
      select: { lotId: true, animalId: true, dateFin: true, enPlus: true },
    })
  })

  it("ne retire pas deux fois la fiche abattue sur le lot puis retirée du lot", async () => {
    mocks.naissanceFindMany.mockResolvedValue([])
    mockAbattages({
      lot: [{ lotId: 9, _sum: { quantite: 1 } }],
      nominatifs: [{ lotId: 9, _count: { _all: 1 } }],
    })
    mocks.historiqueFindMany.mockResolvedValue([{ lotId: 9, animalId: 1, ...CLOS }])
    mocks.animalFindMany.mockResolvedValue([{ id: 1, lotId: null }])
    mocks.abattageFindMany.mockResolvedValue([{ lotId: 9, animalId: 1 }])
    const result = await reconstituerEffectifsLots("u1", [{ id: 9, quantiteInitiale: 5, quantiteActuelle: 5 }])
    expect(result.get(9)?.effectifCalcule).toBe(4)
  })

  it("ne retire ni la fiche revenue dans le lot ni la fiche supprimée", async () => {
    mocks.naissanceFindMany.mockResolvedValue([])
    mockAnimaux({ actifs: [{ lotId: 5, _count: { _all: 1 } }] })
    // 1 : sortie puis revenue ; 2 : fiche supprimée ; 3 : partie ailleurs.
    mocks.historiqueFindMany.mockResolvedValue([
      { lotId: 5, animalId: 1, ...CLOS },
      { lotId: 5, animalId: 1, dateFin: null, enPlus: null },
      { lotId: 5, animalId: 2, ...CLOS },
      { lotId: 5, animalId: 3, ...CLOS },
    ])
    mocks.animalFindMany.mockResolvedValue([{ id: 1, lotId: 5 }, { id: 3, lotId: 6 }])
    const result = await reconstituerEffectifsLots("u1", [{ id: 5, quantiteInitiale: 10, quantiteActuelle: 10 }])
    expect(result.get(5)?.effectifCalcule).toBe(9)
  })

  it("compte la fiche venue en plus, une fois par aller et retour", async () => {
    mocks.naissanceFindMany.mockResolvedValue([])
    mockAnimaux({ actifs: [{ lotId: 5, _count: { _all: 1 } }] })
    mocks.historiqueFindMany.mockResolvedValue([
      { lotId: 5, animalId: 1, dateFin: new Date("2026-06-01"), enPlus: true },
      { lotId: 5, animalId: 1, dateFin: null, enPlus: true },
      { lotId: 5, animalId: 3, dateFin: new Date("2026-06-01"), enPlus: true },
    ])
    mocks.animalFindMany.mockResolvedValue([{ id: 1, lotId: 5 }, { id: 3, lotId: 6 }])
    const result = await reconstituerEffectifsLots("u1", [{ id: 5, quantiteInitiale: 10, quantiteActuelle: 10 }])
    expect(result.get(5)).toMatchObject({ effectifCalcule: 11, effectifCollectif: 10, sansDate: 0 })
  })

  it("ne recherche que les naissances explicitement rattachées aux lots", async () => {
    mocks.naissanceFindMany.mockResolvedValue([])
    await reconstituerEffectifsLots("u1", [{ id: 4, quantiteInitiale: 10, quantiteActuelle: 10 }])
    expect(mocks.naissanceFindMany).toHaveBeenCalledWith({
      where: { userId: "u1", lotId: { in: [4] } },
      select: { lotId: true, nombreVivants: true },
    })
  })

  it("soustrait les abattages sans dépasser le compteur stocké prudent", async () => {
    mocks.naissanceFindMany.mockResolvedValue([{ lotId: 4, nombreVivants: 3 }])
    mockAbattages({ lot: [{ lotId: 4, _sum: { quantite: 5 } }] })
    const result = await reconstituerEffectifsLots("u1", [{ id: 4, quantiteInitiale: 10, quantiteActuelle: 12 }])
    expect(result.get(4)?.effectifCalcule).toBe(8)
  })

  // Ticket QA caprin cmrz0mt8c (2026-07-24) — les naissances individualisées en
  // fiches quittent le comptage anonyme (`quantiteActuelle` redescend) mais
  // deviennent des animaux nominatifs rattachés au lot : elles doivent être
  // réintégrées, sinon l'effectif fige.
  it("réintègre les naissances individualisées en fiches nominatives", async () => {
    // Lot : 6 initial, +3 naissances vivantes, 3 fiches créées → quantiteActuelle
    // redescendue à 6. Effectif réel attendu : 6 anonymes… non, 6 = 3 anonymes
    // restants + 3 nominatifs ; ici quantiteActuelle=6 + 3 nominatifs plafonné à 9.
    mocks.naissanceFindMany.mockResolvedValue([{ lotId: 51, nombreVivants: 3 }])
    mockAnimaux({ actifs: [{ lotId: 51, _count: { _all: 3 } }] })
    const result = await reconstituerEffectifsLots("u1", [
      { id: 51, quantiteInitiale: 6, quantiteActuelle: 6 },
    ])
    expect(result.get(51)?.effectifCalcule).toBe(9)
  })

  it("plafonne les affectations nominatives surnuméraires par les mouvements tracés", async () => {
    // 2 animaux nominatifs affectés manuellement (sans décrément du compteur),
    // initial 3 + 2 naissances : le plafond tracé (5) borne le total.
    mocks.naissanceFindMany.mockResolvedValue([{ lotId: 50, nombreVivants: 2 }])
    mockAnimaux({ actifs: [{ lotId: 50, _count: { _all: 2 } }] })
    const result = await reconstituerEffectifsLots("u1", [
      { id: 50, quantiteInitiale: 3, quantiteActuelle: 5 },
    ])
    expect(result.get(50)?.effectifCalcule).toBe(5)
  })

  // Ticket cmsogdr7i — le plafond tracé ignorait les affectations MANUELLES de
  // fiches nominatives : un lot de 4 entièrement individualisé auquel on
  // rattache une 5e fiche affichait « 4 effectif actuel » face à 5 nominatifs.
  // Les fiches actives rattachées sont des présences réelles : elles
  // planchonnent l'effectif calculé.
  it("ne descend jamais sous les fiches nominatives actives (affectation manuelle au-delà de la quantité initiale)", async () => {
    // Lot entièrement individualisé (quantiteActuelle: 0), 4 initial, aucune
    // naissance/abattage tracé → plafond 4. Une 5e fiche affectée manuellement
    // doit porter l'effectif à 5, pas rester bornée à 4.
    mocks.naissanceFindMany.mockResolvedValue([])
    mockAnimaux({ actifs: [{ lotId: 58, _count: { _all: 5 } }] })
    const result = await reconstituerEffectifsLots("u1", [
      { id: 58, quantiteInitiale: 4, quantiteActuelle: 0 },
    ])
    expect(result.get(58)?.effectifCalcule).toBe(5)
    expect(result.get(58)?.nominatifsActifs).toBe(5)
  })

  // QA cmswxat0n — le décès d'une fiche nominative rattachée à un lot ne
  // décrémentait rien : ni `quantiteActuelle` (comptage anonyme) ni le plafond
  // tracé. Un lot de 2 têtes + 2 naissances affichait toujours 4 après la mort
  // de sa seule fiche nominative, et le dashboard comptait un actif de trop.
  it("retranche du lot la fiche nominative décédée", async () => {
    mocks.naissanceFindMany.mockResolvedValue([{ lotId: 71, nombreVivants: 2 }])
    mockAnimaux({ actifs: [], sorties: [{ lotId: 71, _count: { _all: 1 } }] })
    const result = await reconstituerEffectifsLots("u1", [
      { id: 71, quantiteInitiale: 2, quantiteActuelle: 4 },
    ])
    expect(result.get(71)?.effectifCalcule).toBe(3)
    expect(result.get(71)?.sortiesNominatives).toBe(1)
  })

  // Un abattage saisi sur la fiche nominative décrémente déjà le lot : il ne
  // doit pas être retranché une seconde fois au titre de la sortie de fiche.
  it("ne compte pas deux fois un abattage saisi sur une fiche du lot", async () => {
    mocks.naissanceFindMany.mockResolvedValue([])
    mockAbattages({
      lot: [{ lotId: 72, _sum: { quantite: 1 } }],
      nominatifs: [{ lotId: 72, _count: { _all: 1 } }],
    })
    mockAnimaux({ actifs: [], sorties: [{ lotId: 72, _count: { _all: 1 } }] })
    const result = await reconstituerEffectifsLots("u1", [
      { id: 72, quantiteInitiale: 4, quantiteActuelle: 3 },
    ])
    expect(result.get(72)?.effectifCalcule).toBe(3)
    expect(result.get(72)?.sortiesNominatives).toBe(0)
  })

  // Une fiche active planchonne toujours l'effectif : retrancher les sorties ne
  // doit pas faire disparaître un animal réellement présent (lot 58 en prod).
  it("garde les fiches actives malgré une sortie nominative", async () => {
    mocks.naissanceFindMany.mockResolvedValue([])
    mockAnimaux({
      actifs: [{ lotId: 58, _count: { _all: 4 } }],
      sorties: [{ lotId: 58, _count: { _all: 1 } }],
    })
    const result = await reconstituerEffectifsLots("u1", [
      { id: 58, quantiteInitiale: 4, quantiteActuelle: 4 },
    ])
    expect(result.get(58)?.effectifCalcule).toBe(4)
  })

  // 2026-10-20 — part collective (têtes anonymes) : c'est elle qu'un abattage
  // de lot entame, les fiches rattachées s'abattant par leur propre parcours.
  it("expose la part collective : effectif reconstitué moins les fiches actives", async () => {
    mocks.naissanceFindMany.mockResolvedValue([{ lotId: 71, nombreVivants: 3 }])
    mockAnimaux({
      actifs: [{ lotId: 58, _count: { _all: 4 } }, { lotId: 73, _count: { _all: 1 } }],
      sorties: [{ lotId: 71, _count: { _all: 1 } }, { lotId: 58, _count: { _all: 1 } }],
    })
    const result = await reconstituerEffectifsLots("u1", [
      // Lot démo 71 : compteur 5, effectif 4, aucune fiche active.
      { id: 71, quantiteInitiale: 2, quantiteActuelle: 5 },
      // Toutes les têtes sont des fiches : rien à abattre en collectif.
      { id: 58, quantiteInitiale: 4, quantiteActuelle: 4 },
      // Trois anonymes et une fiche.
      { id: 73, quantiteInitiale: 4, quantiteActuelle: 3 },
    ])
    expect(result.get(71)).toMatchObject({ effectifCalcule: 4, nominatifsActifs: 0, effectifCollectif: 4 })
    expect(result.get(58)).toMatchObject({ effectifCalcule: 4, nominatifsActifs: 4, effectifCollectif: 0 })
    expect(result.get(73)).toMatchObject({ effectifCalcule: 4, nominatifsActifs: 1, effectifCollectif: 3 })
  })
})
