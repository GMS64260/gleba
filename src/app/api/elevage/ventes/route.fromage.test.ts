/**
 * Vente de fromage depuis la cave : la sortie de cave suit l'unité de vente.
 * QA 2026-10-19 — corps envoyé par la Cave (AffinageSubTab, « Sortie > Vente »)
 * pour 2 pièces à 2 €/pièce, champ poids vide.
 */
import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const mocks = vi.hoisted(() => ({
  requireAuthApi: vi.fn(),
  lotFindFirst: vi.fn(),
  lotUpdate: vi.fn(),
  venteCreate: vi.fn(),
  venteFindFirst: vi.fn(),
  venteUpdate: vi.fn(),
  mouvementCreate: vi.fn(),
  mouvementDeleteMany: vi.fn(),
  executeRaw: vi.fn(),
  createVente: vi.fn(),
  collectesEcartees: vi.fn(),
}))

vi.mock("@/lib/auth-utils", () => ({ requireAuthApi: mocks.requireAuthApi }))
vi.mock("@/lib/kpi", () => ({ invalidateKpi: vi.fn() }))
vi.mock("@/lib/auto-compta", () => ({
  createVenteFromVenteProduit: mocks.createVente,
  deleteAutoEntry: vi.fn(),
}))
vi.mock("@/lib/facture-utils", () => ({ creerFacture: vi.fn(), annulerFactureLiee: vi.fn() }))
vi.mock("@/lib/prisma", () => {
  const tx = {
    blocageLot: { findMany: vi.fn().mockResolvedValue([]) },
    caisseLot: { findMany: async () => [] },
    caisseAffectation: { findMany: vi.fn().mockResolvedValue([]) },
    $executeRaw: mocks.executeRaw,
    $queryRaw: vi.fn(async () => []),
    lotFromage: { findFirst: mocks.lotFindFirst, update: mocks.lotUpdate },
    venteProduit: { create: mocks.venteCreate, findFirst: mocks.venteFindFirst, update: mocks.venteUpdate },
    mouvementFromage: { create: mocks.mouvementCreate, deleteMany: mocks.mouvementDeleteMany },
    // Aucune traite bloquée ; le lait écarté reste observé à part.
    collecteLait: { findMany: (lecture: { where: object }) => ("blocages" in lecture.where ? Promise.resolve([]) : mocks.collectesEcartees(lecture)) },
    // Aucune commande de la boutique en cours : rien n'est promis.
    ligneCommandeBoutique: { findMany: vi.fn().mockResolvedValue([]) },
  }
  return {
    default: {
      lotFromage: { findFirst: mocks.lotFindFirst },
      venteProduit: { findFirst: mocks.venteFindFirst },
      exploitation: { findUnique: async () => ({ devise: "EUR" }) }, venteManuelle: { findMany: async () => [] }, cibleReglement: { findMany: async () => [] },
      $transaction: (fn: (t: typeof tx) => unknown) => fn(tx),
    },
  }
})

import { DELETE, POST } from "./route"

const corpsCave = (surcharge: Record<string, unknown> = {}) => ({
  date: "2026-10-19",
  type: "fromage",
  description: "Crottin — L-2026-W01-01",
  quantite: 2,
  unite: "pièce",
  prixUnitaire: 2,
  client: null,
  lotFromageId: "lot-1",
  paye: true,
  ...surcharge,
})

const requete = (body: unknown) =>
  new NextRequest("http://localhost/api/elevage/ventes", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })

describe("POST /api/elevage/ventes — fromage", () => {
  let mouvements: Array<{ nbPieces: number; poidsKg: number }>
  let lotSurcharge: Record<string, unknown>

  beforeEach(() => {
    vi.clearAllMocks()
    mouvements = []
    lotSurcharge = {}
    mocks.requireAuthApi.mockResolvedValue({ error: null, session: { user: { id: "user-1" } } })
    mocks.collectesEcartees.mockResolvedValue([])
    mocks.lotFindFirst.mockImplementation(async () => ({
      id: "lot-1",
      userId: "user-1",
      nbPieces: 4,
      poidsTotalKg: 0.3,
      etat: "pret",
      dateFabrication: new Date("2026-10-01"),
      dlc: null,
      ...lotSurcharge,
      // La date de chaque sortie compte : une vente antidatée se juge au stock de son jour.
      mouvements: mouvements.map((m) => ({ date: new Date("2026-10-15"), ...m })),
    }))
    mocks.venteCreate.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({ id: 7, ...data }))
    mocks.mouvementCreate.mockImplementation(async ({ data }: { data: { nbPieces: number; poidsKg: number } }) => {
      mouvements.push({ nbPieces: data.nbPieces, poidsKg: data.poidsKg })
      return data
    })
  })

  it.each([
    ["datée avant la fabrication du lot", { dateFabrication: new Date("2026-10-25") }, "fabriqué le 25/10/2026"],
    ["datée après la date limite de consommation", { dlc: new Date("2026-10-18") }, "date limite de consommation"],
  ])("refuse une vente %s, sans sortie de cave ni recette (revue du 2026-11-11)", async (_cas, surcharge, extrait) => {
    lotSurcharge = surcharge
    const reponse = await POST(requete(corpsCave()))
    expect(reponse.status).toBe(409)
    expect((await reponse.json()).error).toContain(extrait)
    expect(mocks.venteCreate).not.toHaveBeenCalled()
    expect(mocks.mouvementCreate).not.toHaveBeenCalled()
  })

  it("vend encore le jour même de la date limite de consommation, et un lot à DLUO dépassée", async () => {
    lotSurcharge = { dlc: new Date("2026-10-19"), dluo: new Date("2026-10-01") }
    const reponse = await POST(requete(corpsCave()))
    expect(reponse.status).toBeLessThan(300)
    expect(mocks.venteCreate).toHaveBeenCalledTimes(1)
  })

  it("une vente à la pièce sort des pièces, pas des kilos, et facture 2 × 2 €", async () => {
    const res = await POST(requete(corpsCave()))
    expect(res.status).toBe(201)
    expect(mocks.venteCreate.mock.calls[0][0].data).toMatchObject({ quantite: 2, unite: "pièce", prixTotal: 4 })
    expect(mocks.mouvementCreate.mock.calls[0][0].data).toMatchObject({ nbPieces: 2, poidsKg: 0, type: "sortie_vente" })
    // 2 pièces sur 4 : le lot n'est pas écoulé.
    expect(mocks.lotUpdate).not.toHaveBeenCalled()
  })

  it("FB-5WCAQ8 : 0,25 kg à 19,90 € vaut 4,98 € dans la vente et dans son écriture", async () => {
    lotSurcharge = { nbPieces: 1, poidsTotalKg: 1.2 }
    expect((await POST(requete(corpsCave({ quantite: 0.25, unite: "kg", prixUnitaire: 19.9 })))).status).toBe(201)
    expect(mocks.venteCreate.mock.calls[0][0].data).toMatchObject({ prixTotal: 4.98 })
    expect(mocks.createVente).toHaveBeenCalledWith("user-1", expect.objectContaining({ prixTotal: 4.98 }), expect.anything())
  })

  // Décision du 2026-10-30 : une vente démarre payée, sauf vente à crédit.
  it("une sortie de cave vendue sans statut explicite est présumée payée, avec son mode", async () => {
    const res = await POST(requete(corpsCave({ paye: undefined, modeReglement: 'Virement' })))
    expect(res.status).toBe(201)
    expect(mocks.venteCreate.mock.calls[0][0].data).toMatchObject({ paye: true })
    expect(mocks.createVente).toHaveBeenCalledWith('user-1', expect.objectContaining({
      paye: true, modeReglement: 'Virement',
    }), expect.anything())
    expect(mocks.mouvementCreate.mock.calls[0][0].data).toMatchObject({ nbPieces: 2 })
  })

  it.each([
    [{ paye: false, modeReglement: 'Chèque' }, 'Chèque'],
    [{ paye: undefined, modeReglement: 'À crédit' }, 'À crédit'],
  ])("une vente décochée ou « À crédit » reste à encaisser (%o)", async (encaissement, mode) => {
    const res = await POST(requete(corpsCave(encaissement)))
    expect(res.status).toBe(201)
    expect(mocks.venteCreate.mock.calls[0][0].data).toMatchObject({ paye: false })
    expect(mocks.createVente).toHaveBeenCalledWith('user-1', expect.objectContaining({
      paye: false, modeReglement: mode,
    }), expect.anything())
  })

  it("refuse une vente déclarée payée et « À crédit » à la fois, sans sortie de cave", async () => {
    const res = await POST(requete(corpsCave({ paye: true, modeReglement: 'À crédit' })))
    expect(res.status).toBe(400)
    expect((await res.json()).details.fieldErrors.modeReglement).toBeDefined()
    expect(mocks.venteCreate).not.toHaveBeenCalled()
    expect(mocks.mouvementCreate).not.toHaveBeenCalled()
  })

  it("une vente au gramme sort son poids en kg", async () => {
    const res = await POST(requete(corpsCave({ quantite: 150, unite: "g", prixUnitaire: 0.02 })))
    expect(res.status).toBe(201)
    expect(mocks.mouvementCreate.mock.calls[0][0].data).toMatchObject({ nbPieces: 0, poidsKg: 0.15 })
  })

  it("refuse une unité sans sens pour un fromage en nommant le champ", async () => {
    const res = await POST(requete(corpsCave({ unite: "douzaine" })))
    const json = await res.json()
    expect(res.status).toBe(400)
    expect(json.details.fieldErrors.unite).toBeDefined()
    expect(mocks.venteCreate).not.toHaveBeenCalled()
  })

  it("refuse plus de pièces que le compte n'en laisse", async () => {
    mouvements = [{ nbPieces: 3, poidsKg: 0 }]
    const res = await POST(requete(corpsCave({ quantite: 2 })))
    expect(res.status).toBe(409)
    expect((await res.json()).error).toContain("1 pièce(s) en cave")
  })

  it("vend une pièce restante même si le poids moyen est déjà consommé", async () => {
    // 2 pièces données pesées 0,2 kg, 1 vendue sans pesée : 0 kg au calcul,
    // mais la 4e pièce existe et se vend.
    mouvements = [{ nbPieces: 2, poidsKg: 0.2 }, { nbPieces: 1, poidsKg: 0 }]
    const res = await POST(requete(corpsCave({ quantite: 1 })))
    expect(res.status).toBe(201)
  })

  it("la dernière pièce vendue passe le lot en écoulé", async () => {
    mouvements = [{ nbPieces: 3, poidsKg: 0 }]
    const res = await POST(requete(corpsCave({ quantite: 1 })))
    expect(res.status).toBe(201)
    expect(mocks.lotUpdate).toHaveBeenCalledWith({ where: { id: "lot-1" }, data: { etat: "ecoule", etatAvantEcoule: "pret" } })
  })

  // Revue du 2026-12-19 : un soin saisi après coup écarte une traite déjà
  // transformée ; la vente du fromage passait sans rien signaler.
  describe("lot fabriqué avec du lait écarté", () => {
    beforeEach(() => {
      mocks.collectesEcartees.mockResolvedValue([{ quantiteLitres: "10" }])
    })

    it("demande une confirmation (422 FROMAGE_LAIT_ECARTE) sans rien écrire", async () => {
      const res = await POST(requete(corpsCave({ quantite: 1 })))

      expect(res.status).toBe(422)
      const corps = await res.json()
      expect(corps.code).toBe("FROMAGE_LAIT_ECARTE")
      expect(corps.error).toContain("une traite écartée (10 L)")
      expect(corps.details).toEqual({ collectes: 1, litres: 10 })
      expect(mocks.collectesEcartees).toHaveBeenCalledWith({
        where: { userId: "user-1", lotFromageId: "lot-1", ecarteAttente: true },
        select: { quantiteLitres: true },
      })
      expect(mocks.venteCreate).not.toHaveBeenCalled()
      expect(mocks.mouvementCreate).not.toHaveBeenCalled()
    })

    it("enregistre la vente une fois confirmée, sans relire les collectes", async () => {
      const res = await POST(requete(corpsCave({ quantite: 1, confirmerLaitEcarte: true })))

      expect(res.status).toBe(201)
      expect(mocks.collectesEcartees).not.toHaveBeenCalled()
      expect(mocks.venteCreate).toHaveBeenCalledTimes(1)
    })
  })
})

// Revue du 2026-12-19 : annuler la vente complète d'un lot en affinage le
// rendait « prêt », et la boutique proposait ses pièces sans fin d'affinage.
describe("DELETE /api/elevage/ventes — vente de fromage annulée", () => {
  it.each([
    ["encore en affinage", "affinage", "affinage", true],
    ["déjà prêt", "pret", "pret", false],
    ["épuisé avant que l'état quitté soit noté", null, "affinage", true],
  ])("rend à la cave un lot %s dans l'état qu'il avait", async (_cas, etatAvantEcoule, attendu, signale) => {
    vi.clearAllMocks()
    let mouvements = [{ nbPieces: 4, poidsKg: 0 }]
    const lot = { id: "lot-1", userId: "user-1", nbPieces: 4, poidsTotalKg: 0.3, etat: "ecoule", etatAvantEcoule }
    mocks.requireAuthApi.mockResolvedValue({ error: null, session: { user: { id: "user-1" } } })
    mocks.venteFindFirst.mockResolvedValue({ id: 7, userId: "user-1", type: "fromage", lotFromageId: "lot-1", factureId: null, animalId: null, annule: false })
    mocks.lotFindFirst.mockImplementation(async () => ({ ...lot, mouvements }))
    mocks.mouvementDeleteMany.mockImplementation(async () => { mouvements = [] })

    const reponse = await DELETE(new NextRequest("http://localhost/api/elevage/ventes?id=7", { method: "DELETE" }))

    expect(reponse.status).toBe(200)
    expect(mocks.mouvementDeleteMany).toHaveBeenCalledWith({ where: { venteProduitId: 7, userId: "user-1" } })
    expect(mocks.lotUpdate).toHaveBeenCalledWith({ where: { id: "lot-1" }, data: { etat: attendu, etatAvantEcoule: null } })
    expect("info" in (await reponse.json())).toBe(signale)
  })
})
