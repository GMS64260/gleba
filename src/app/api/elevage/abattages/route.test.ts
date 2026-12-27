/**
 * Revue 2026-10-20 — la garde d'un abattage de lot (`ABATTAGE_OVER_EFFECTIF`)
 * lisait le compteur stocké `quantiteActuelle`, qui dérive : la mort d'une
 * fiche rattachée ne le décrémente pas. Lot démo « Pintades perle A3 1708 » :
 * compteur 5, effectif 4, on pouvait en abattre 5. Le plafond est désormais la
 * part collective reconstituée (effectif moins les fiches actives rattachées),
 * celle que l'écran Lots affiche et borne.
 *
 * Même jour — le PATCH (crayon d'Élevage > Production > Abattages) augmentait
 * la quantité sans plafond : même garde, le disponible étant la part collective
 * plus les têtes que cet abattage retire déjà.
 */
import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const mocks = vi.hoisted(() => ({
  requireAuthApi: vi.fn(),
  lotFindFirst: vi.fn(),
  soinFindMany: vi.fn(),
  abattageCreate: vi.fn(),
  abattageFindFirst: vi.fn(),
  abattageUpdate: vi.fn(),
  lotUpdate: vi.fn(),
  reconstituerEffectifsLots: vi.fn(),
  fichesActivesCount: vi.fn().mockResolvedValue(0),
  animalUpdateMany: vi.fn(),
}))

vi.mock("@/lib/auth-utils", () => ({ requireAuthApi: mocks.requireAuthApi }))
vi.mock("@/lib/elevage/effectif", () => ({ reconstituerEffectifsLots: mocks.reconstituerEffectifsLots }))
vi.mock("@/lib/auto-compta", () => ({ createVenteFromAbattage: vi.fn(), deleteAutoEntry: vi.fn() }))
vi.mock("@/lib/kpi", () => ({ invalidateKpi: vi.fn() }))
vi.mock("@/lib/facture-utils", () => ({ creerFacture: vi.fn(), annulerFactureLiee: vi.fn() }))
vi.mock("@/lib/prisma", () => {
  const tx = { $executeRaw: vi.fn(), $queryRaw: vi.fn().mockResolvedValue([]), soinAnimal: { findMany: mocks.soinFindMany },
    abattage: { create: mocks.abattageCreate, update: mocks.abattageUpdate, findFirst: async () => Object.fromEntries(Object.entries(await mocks.abattageFindFirst()).filter(([k]) => k !== 'animal' && k !== 'lot')) },
    animal: { findFirst: vi.fn().mockResolvedValue({ id: 500, statut: 'actif', lotId: 71 }), update: vi.fn(), updateMany: mocks.animalUpdateMany, count: mocks.fichesActivesCount },
    lotAnimaux: { findFirst: mocks.lotFindFirst, update: mocks.lotUpdate },
  }
  return {
    default: {
      lotAnimaux: { findFirst: mocks.lotFindFirst },
      abattage: { findFirst: mocks.abattageFindFirst },
      animal: { findFirst: vi.fn().mockResolvedValue({ id: 500 }) },
      soinAnimal: { findMany: mocks.soinFindMany },
      $transaction: vi.fn(async (callback: (client: typeof tx) => unknown) => callback(tx)),
    },
  }
})

import { PATCH, POST } from "./route"

const PINTADES = { id: 71, nom: "Pintades perle A3 1708", quantiteInitiale: 2, quantiteActuelle: 5, statut: "actif" }

// Corps envoyé par Élevage > Animaux > Lots > « Abattage depuis un lot » (AnimauxTab).
const corpsEcranLot = (lotId: number, quantite: number) => ({
  lotId,
  date: "2026-10-20",
  quantite,
  poidsVif: null,
  poidsCarcasse: null,
  destination: "auto_consommation",
  prixVente: null,
  lieu: null,
  nEtablissementDestination: null,
  notes: null,
})

const post = (body: object) =>
  POST(new NextRequest("http://localhost/api/elevage/abattages", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  }))

const patch = (body: object) =>
  PATCH(new NextRequest("http://localhost/api/elevage/abattages", {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  }))

describe("POST /api/elevage/abattages — plafond d'un abattage de lot", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireAuthApi.mockResolvedValue({ error: null, session: { user: { id: "user-1" } } })
    mocks.lotFindFirst.mockResolvedValue(PINTADES)
    mocks.soinFindMany.mockResolvedValue([])
    mocks.abattageCreate.mockImplementation(async ({ data }: { data: object }) => ({ id: 1, ...data, animal: null, lot: PINTADES }))
    mocks.reconstituerEffectifsLots.mockResolvedValue(new Map([
      [71, { effectifCalcule: 4, nominatifsActifs: 0, effectifCollectif: 4 }],
    ]))
  })

  it("refuse d'abattre 5 pintades quand 4 têtes collectives sont présentes (compteur stocké : 5)", async () => {
    const res = await post(corpsEcranLot(71, 5))
    const json = await res.json()

    expect(mocks.reconstituerEffectifsLots).toHaveBeenCalledWith("user-1", [PINTADES], expect.anything())
    expect(res.status).toBe(422)
    expect(json.code).toBe("ABATTAGE_OVER_EFFECTIF")
    expect(json.details).toMatchObject({ quantite: 5, effectifActuel: 4, effectifCollectif: 4, nominatifsActifs: 0 })
    expect(json.details.message).toBe(
      "4 têtes collectives présentes dans le lot « Pintades perle A3 1708 » : impossible d'en abattre 5.",
    )
    expect(mocks.abattageCreate).not.toHaveBeenCalled()
  })

  it("refuse un abattage daté d'avance : les animaux quitteraient le cheptel avant", async () => {
    const res = await post({ ...corpsEcranLot(71, 1), date: new Date(Date.now() + 4 * 86_400_000).toISOString().slice(0, 10) })
    expect(res.status).toBe(422)
    expect(await res.json()).toMatchObject({ champ: "date", error: expect.stringContaining("au plus tard aujourd'hui") })
    expect(mocks.abattageCreate).not.toHaveBeenCalled()
  })

  it("accepte d'abattre les 4 têtes collectives et décrémente le compteur stocké", async () => {
    const res = await post(corpsEcranLot(71, 4))

    expect(res.status).toBe(201)
    expect(mocks.abattageCreate).toHaveBeenCalledTimes(1)
    expect(mocks.lotUpdate).toHaveBeenCalledWith({ where: { id: 71 }, data: { quantiteActuelle: 1, statut: "actif" } })
  })

  it("plafonne à la part collective et renvoie vers la fiche quand une fiche active est rattachée", async () => {
    const lot = { id: 73, nom: "Canards Duclair", quantiteInitiale: 4, quantiteActuelle: 3, statut: "actif" }
    mocks.lotFindFirst.mockResolvedValue(lot)
    mocks.reconstituerEffectifsLots.mockResolvedValue(new Map([
      [73, { effectifCalcule: 4, nominatifsActifs: 1, effectifCollectif: 3 }],
    ]))

    const refus = await post(corpsEcranLot(73, 4))
    const json = await refus.json()
    expect(refus.status).toBe(422)
    expect(json.details).toMatchObject({ effectifCollectif: 3, nominatifsActifs: 1 })
    expect(json.details.message).toBe(
      "3 têtes collectives présentes dans le lot « Canards Duclair » : impossible d'en abattre 4. La fiche nominative rattachée au lot s'abat depuis sa fiche.",
    )

    expect((await post(corpsEcranLot(73, 3))).status).toBe(201)
  })

  it("ne plafonne pas l'abattage d'une fiche nominative (son propre parcours)", async () => {
    const res = await post({ ...corpsEcranLot(71, 1), lotId: undefined, animalId: 500 })
    expect(res.status).toBe(201)
    expect(mocks.reconstituerEffectifsLots).not.toHaveBeenCalled()
  })
})

// Lot 71 après un abattage de 2 têtes : compteur décrémenté à 3, part collective
// reconstituée 2 (plafond tracé 2 + 3 naissances − 2 abattues − 1 fiche morte).
const PINTADES_APRES = { ...PINTADES, quantiteActuelle: 3 }
const ABATTAGE_EXISTANT = {
  id: 31,
  userId: "user-1",
  lotId: 71,
  animalId: null,
  date: new Date("2026-10-20T00:00:00.000Z"),
  quantite: 2,
  poidsVif: null,
  poidsCarcasse: null,
  destination: "auto_consommation",
  prixVente: null,
  factureId: null,
  lieu: null,
  nEtablissementDestination: null,
  annule: false,
  notes: null,
  animal: null,
  lot: { id: 71, nom: PINTADES.nom },
}

// Corps envoyé par le crayon d'Élevage > Production > Abattages (ProductionTab) :
// l'id puis le même payload que la saisie, lot compris.
const corpsEcranModif = (quantite: number, extra: Record<string, unknown> = {}) => ({
  id: 31,
  ...corpsEcranLot(71, quantite),
  ...extra,
})

describe("PATCH /api/elevage/abattages — même plafond que le POST sur la quantité modifiée", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireAuthApi.mockResolvedValue({ error: null, session: { user: { id: "user-1" } } })
    mocks.soinFindMany.mockResolvedValue([])
    mocks.lotFindFirst.mockResolvedValue(PINTADES_APRES)
    mocks.abattageFindFirst.mockResolvedValue(ABATTAGE_EXISTANT)
    mocks.abattageUpdate.mockImplementation(async ({ data }: { data: object }) => ({ ...ABATTAGE_EXISTANT, ...data }))
    mocks.reconstituerEffectifsLots.mockResolvedValue(new Map([
      [71, { effectifCalcule: 2, nominatifsActifs: 0, effectifCollectif: 2 }],
    ]))
  })

  it("accepte de porter l'abattage de 2 à 4 têtes (2 collectives + les 2 qu'il retire déjà) et décrémente le compteur du delta", async () => {
    const res = await patch(corpsEcranModif(4))

    expect(res.status).toBe(200)
    expect(mocks.reconstituerEffectifsLots).toHaveBeenCalledWith("user-1", [PINTADES_APRES], expect.anything())
    expect(mocks.lotUpdate).toHaveBeenCalledWith({ where: { id: 71 }, data: { quantiteActuelle: 1, statut: "actif" } })
    expect(mocks.abattageUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 31 }, data: expect.objectContaining({ quantite: 4 }) }),
    )
  })

  it("efface le prix d'un abattage qui n'est plus une vente", async () => {
    mocks.abattageFindFirst.mockResolvedValue({ ...ABATTAGE_EXISTANT, destination: "vente", prixVente: 300 })

    // L'écran renvoyait le prix déjà saisi avec la nouvelle destination.
    const res = await patch({ id: 31, destination: "don", prixVente: 300 })

    expect(res.status).toBe(200)
    expect(mocks.abattageUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ destination: "don", prixVente: null }) }),
    )
  })

  it("ne clôt pas le lot dont le compteur tombe à zéro s'il y reste des fiches actives, et ne rouvre pas un lot réformé", async () => {
    // Compteur stocké 2, l'abattage passe de 2 à 4 têtes : compteur à 0.
    mocks.lotFindFirst.mockResolvedValue({ ...PINTADES_APRES, quantiteActuelle: 2 })
    mocks.fichesActivesCount.mockResolvedValueOnce(2)
    expect((await patch(corpsEcranModif(4, { overrideCoherence: true }))).status).toBe(200)
    expect(mocks.lotUpdate).toHaveBeenLastCalledWith({ where: { id: 71 }, data: { quantiteActuelle: 0, statut: "actif" } })

    mocks.fichesActivesCount.mockResolvedValueOnce(0)
    expect((await patch(corpsEcranModif(4, { overrideCoherence: true }))).status).toBe(200)
    expect(mocks.lotUpdate).toHaveBeenLastCalledWith({ where: { id: 71 }, data: { quantiteActuelle: 0, statut: "termine" } })

    // Lot réformé : rendre une tête (2 → 1) ne le remet pas en production.
    mocks.lotFindFirst.mockResolvedValue({ ...PINTADES_APRES, quantiteActuelle: 2, statut: "reforme" })
    expect((await patch(corpsEcranModif(1))).status).toBe(200)
    expect(mocks.lotUpdate).toHaveBeenLastCalledWith({ where: { id: 71 }, data: { quantiteActuelle: 3, statut: "reforme" } })
  })

  it("refuse 5 têtes avec le corps de refus du POST", async () => {
    const res = await patch(corpsEcranModif(5))
    const json = await res.json()

    expect(res.status).toBe(422)
    expect(json.error).toBe("Abattage incohérent")
    expect(json.code).toBe("ABATTAGE_OVER_EFFECTIF")
    expect(json.details).toEqual({
      quantite: 5,
      effectifActuel: 4,
      effectifCollectif: 4,
      nominatifsActifs: 0,
      effectifInitial: 2,
      lotNom: "Pintades perle A3 1708",
      statut: "actif",
      message: "4 têtes collectives présentes dans le lot « Pintades perle A3 1708 » : impossible d'en abattre 5.",
    })
    expect(mocks.abattageUpdate).not.toHaveBeenCalled()
    expect(mocks.lotUpdate).not.toHaveBeenCalled()
  })

  // Contre-revue du 2026-12-26 — un autre lot était ignoré, et l'écran disait
  // « Abattage mis à jour » : l'effectif des deux lots restait faux.
  it("refuse un autre lot ou un autre animal au lieu de les ignorer", async () => {
    for (const [extra, champ] of [[{ lotId: 72 }, "lotId"], [{ lotId: null }, "lotId"], [{ animalId: 501 }, "animalId"]] as const) {
      const res = await patch(corpsEcranModif(2, extra))
      expect(res.status).toBe(400)
      expect(await res.json()).toMatchObject({ champ, error: expect.stringContaining("annulez cet abattage puis saisissez-le de nouveau") })
    }
    expect(mocks.abattageUpdate).not.toHaveBeenCalled()
    expect(mocks.lotUpdate).not.toHaveBeenCalled()
  })

  it("ne reconstitue rien quand la quantité baisse, et rend les têtes au compteur", async () => {
    const res = await patch(corpsEcranModif(1))
    expect(res.status).toBe(200)
    expect(mocks.reconstituerEffectifsLots).not.toHaveBeenCalled()
    expect(mocks.lotUpdate).toHaveBeenCalledWith({ where: { id: 71 }, data: { quantiteActuelle: 4, statut: "actif" } })
  })

  it("laisse passer une modification forcée sans reconstituer", async () => {
    const res = await patch(corpsEcranModif(5, { overrideCoherence: true }))
    expect(res.status).toBe(200)
    expect(mocks.reconstituerEffectifsLots).not.toHaveBeenCalled()
    expect(mocks.abattageUpdate).toHaveBeenCalledTimes(1)
  })

  // D385 — le registre PDF lit la sortie sur la fiche de l'animal : elle gardait
  // l'ancienne date et l'ancien abattoir après la correction de l'abattage.
  it("reporte la date et l'abattoir corrigés sur la fiche de l'animal abattu", async () => {
    mocks.abattageFindFirst.mockResolvedValue({
      ...ABATTAGE_EXISTANT,
      lotId: null,
      animalId: 500,
      quantite: 1,
      animal: { id: 500, nom: "Gertrude", identifiant: null, race: null },
    })
    mocks.abattageUpdate.mockImplementation(async ({ data }: { data: object }) => ({
      ...ABATTAGE_EXISTANT, lotId: null, animalId: 500, quantite: 1,
      animal: { id: 500, nom: "Gertrude", identifiant: null, race: null }, lot: null, ...data,
    }))

    const res = await patch({ id: 31, date: "2026-11-30", nEtablissementDestination: "QA-DEST-031" })

    expect(res.status).toBe(200)
    expect(mocks.animalUpdateMany).toHaveBeenCalledWith({
      where: { id: 500, userId: "user-1", statut: "abattu", causeSortie: "Abattage" },
      data: { dateSortie: new Date("2026-11-30"), nExploitationDestination: "QA-DEST-031" },
    })
  })

  // Le formulaire renvoie toujours le numéro, vide compris : corriger le poids
  // ne doit pas effacer celui saisi entre-temps sur la fiche de l'animal.
  it("laisse le numéro de destination de l'animal quand il ne change pas sur l'abattage", async () => {
    const individuel = {
      ...ABATTAGE_EXISTANT, lotId: null, animalId: 500, quantite: 1,
      animal: { id: 500, nom: "Gertrude", identifiant: null, race: null },
    }
    mocks.abattageFindFirst.mockResolvedValue(individuel)
    mocks.abattageUpdate.mockImplementation(async ({ data }: { data: object }) => ({ ...individuel, lot: null, ...data }))

    const res = await patch({ id: 31, poidsCarcasse: 18, nEtablissementDestination: null })

    expect(res.status).toBe(200)
    expect(mocks.animalUpdateMany).toHaveBeenCalledTimes(1)
    expect(mocks.animalUpdateMany.mock.calls[0][0].data).not.toHaveProperty("nExploitationDestination")
  })

  it("ne touche aucune fiche d'animal pour un abattage de lot", async () => {
    const res = await patch(corpsEcranModif(4))
    expect(res.status).toBe(200)
    expect(mocks.animalUpdateMany).not.toHaveBeenCalled()
  })

  it("refuse plusieurs têtes sur une seule fiche nominative", async () => {
    mocks.abattageFindFirst.mockResolvedValue({
      ...ABATTAGE_EXISTANT,
      animalId: 500,
      quantite: 1,
      animal: { id: 500, nom: "Gertrude", identifiant: null, race: null },
    })
    const res = await patch(corpsEcranModif(5))
    expect(res.status).toBe(400)
    expect(mocks.reconstituerEffectifsLots).not.toHaveBeenCalled()
  })
})
