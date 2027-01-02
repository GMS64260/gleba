import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
import { ESPECE_TYPES_MARAICHAGE } from "@/lib/validations/espece"

const mocks = vi.hoisted(() => ({
  requireAuthApi: vi.fn(),
  lotsFindMany: vi.fn(),
  idsHorsStock: vi.fn(),
  reserves: vi.fn(),
  lotCreate: vi.fn(),
  lotUpdate: vi.fn(),
  userStockVarieteFindMany: vi.fn(),
  userStockVarieteFindUnique: vi.fn(),
  userStockVarieteCreate: vi.fn(),
  userStockVarieteUpdate: vi.fn(),
  varieteFindMany: vi.fn(),
  varieteFindFirst: vi.fn(),
  fertilisantFindMany: vi.fn(),
  especeFindMany: vi.fn(),
  especeFindFirst: vi.fn(),
  userStockEspeceUpsert: vi.fn(),
  chargerUnitesStock: vi.fn(),
}))

vi.mock("@/lib/auth-utils", () => ({ requireAuthApi: mocks.requireAuthApi }))
vi.mock("@/lib/prisma", () => ({
  default: {
    userStockVariete: {
      findMany: mocks.userStockVarieteFindMany,
      findUnique: mocks.userStockVarieteFindUnique,
      create: mocks.userStockVarieteCreate,
      update: mocks.userStockVarieteUpdate,
    },
    variete: {
      findMany: mocks.varieteFindMany,
      findFirst: mocks.varieteFindFirst,
    },
    fertilisant: {
      findMany: mocks.fertilisantFindMany,
    },
    espece: {
      findMany: mocks.especeFindMany,
      findFirst: mocks.especeFindFirst,
    },
    // Le comptage s'écrit en transaction, après les verrous des règlements et
    // du stock commercial (`verrouillerStockCommercial`, deux `$executeRaw`).
    $transaction: (callback: (tx: unknown) => unknown) => callback({
      $executeRaw: vi.fn(),
      $queryRaw: vi.fn(async () => []),
      userStockEspece: { upsert: mocks.userStockEspeceUpsert },
      // Lots de l'espèce, alignés sur le comptage (modèle de stock unique, L3).
      recolte: { findMany: mocks.lotsFindMany, create: mocks.lotCreate, update: mocks.lotUpdate },
      // Lots en boutique, hors stock de l'espèce : aucun.
      produitBoutique: { findMany: vi.fn(async () => []) },
      // Réservations de la caisse de marché (version privée de `quantitesCaisse`) : aucune.
      caisseAffectation: { findMany: vi.fn(async () => []) },
      // Aucune commande à honorer : rien n'est mis de côté.
      commandeClient: { count: async () => 0 },
    }),
  },
}))
vi.mock("@/lib/stocks-helpers", () => ({
  calculerStocksNet: vi.fn(),
  // Lots hors stock de l'espèce (boutique) : rendus par le test au besoin.
  chargerIdsRecoltesHorsStock: mocks.idsHorsStock,
}))
// Réservations de la caisse de marché : aucune, sauf dans le cas qui les simule.
vi.mock("@/lib/caisse/reservations", () => ({ quantitesCaisse: mocks.reserves }))
vi.mock("@/lib/stocks/sortie-stock", () => ({
  chargerUnitesStock: async (...appel: unknown[]) => (await mocks.chargerUnitesStock(...appel)) ?? new Map(),
}))

import { GET, PATCH } from "./route"

const visibleVarietes = {
  OR: [
    { userId: null },
    { partageCommunaute: true },
    { userId: "user-1" },
  ],
}

/** Variétés de l'onglet Semences : les visibles, celles du compte, et celles dont il a un stock ou une culture. */
const duCompte = { some: { userId: "user-1" } }
const varietesDuStock = { OR: [{ userId: "user-1" }, { AND: [visibleVarietes, { espece: visibleVarietes }] }, { userStocks: duCompte }, { cultures: duCompte }] }

describe("GET /api/stocks", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.lotsFindMany.mockResolvedValue([])
    mocks.lotCreate.mockResolvedValue({ id: 900 })
    mocks.idsHorsStock.mockResolvedValue([])
    mocks.reserves.mockResolvedValue(new Map())
    mocks.requireAuthApi.mockResolvedValue({
      error: null,
      session: { user: { id: "user-1" } },
    })
    mocks.userStockVarieteFindMany.mockResolvedValue([])
    mocks.varieteFindMany.mockResolvedValue([])
    mocks.fertilisantFindMany.mockResolvedValue([])
    mocks.especeFindMany.mockResolvedValue([])
  })

  it("limite le catalogue complet aux variétés visibles par le compte, et à celles dont il se sert", async () => {
    const response = await GET(new NextRequest("http://localhost/api/stocks"))

    expect(response.status).toBe(200)
    expect(mocks.varieteFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          AND: [varietesDuStock],
        },
      })
    )
  })

  // Revue du 2026-12-22 : retirée du partage par son auteur, ou restée après son
  // départ, la variété emportait de l'écran la quantité saisie par les autres.
  it("garde le stock d'une variété retirée du partage : son nom, sans son fournisseur ni ses réglages", async () => {
    const variete = { id: "v1", nom: "Oca rouge", especeId: "e1", espece: { nom: "Oca" }, nbGrainesG: 300, fournisseurId: "f1", fournisseur: { nom: "Graines SA", userId: null }, userId: "autre" }
    const dateStock = new Date("2026-12-01T00:00:00.000Z")
    const servie = async (partageCommunaute: boolean) => {
      mocks.userStockVarieteFindMany.mockResolvedValue([{ stockGraines: 200, stockPlants: null, dateStock, variete: { ...variete, partageCommunaute } }])
      const corps = await (await GET(new NextRequest("http://localhost/api/stocks?type=graines"))).json()
      return corps.data[0]
    }
    const partagee = await servie(true)
    expect(partagee).toEqual({
      id: "v1", varieteNom: "Oca rouge", especeId: "e1", especeNom: "Oca", stockGraines: 200, stockPlants: null,
      dateStock: dateStock.toISOString(), dateStockGraines: dateStock.toISOString(), dateStockNbGraines: null, nbGrainesG: 300, fournisseurId: "f1", fournisseurNom: "Graines SA",
    })
    expect(await servie(false)).toEqual({ ...partagee, nbGrainesG: null, fournisseurId: null, fournisseurNom: null })
  })

  it("tait le fournisseur propre à la ferme qui a partagé la variété, et montre le sien", async () => {
    const servie = async (proprietaire: string) => {
      mocks.userStockVarieteFindMany.mockResolvedValue([{ stockGraines: 5, stockPlants: null, dateStock: null, variete: {
        id: "v1", nom: "Oca rouge", especeId: "e1", espece: { nom: "Oca" }, nbGrainesG: 300, userId: proprietaire, partageCommunaute: true,
        fournisseurId: "f1", fournisseur: { nom: "Voisin du bas", userId: proprietaire },
      } }])
      return (await (await GET(new NextRequest("http://localhost/api/stocks?type=graines"))).json()).data[0]
    }
    expect(await servie("autre")).toMatchObject({ varieteNom: "Oca rouge", fournisseurId: null, fournisseurNom: null })
    expect(await servie("user-1")).toMatchObject({ fournisseurId: "f1", fournisseurNom: "Voisin du bas" })
  })

  it("filtre les stocks du compte par type d'espèce", async () => {
    const response = await GET(
      new NextRequest("http://localhost/api/stocks?type=plants&especeType=legumes")
    )

    expect(response.status).toBe(200)
    expect(mocks.userStockVarieteFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: "user-1", variete: { espece: { type: { in: [...ESPECE_TYPES_MARAICHAGE] } } } },
      })
    )
  })
  it("Récoltes : seules les espèces visibles du compte, servies avec leur nom (revue du 2026-11-04)", async () => {
    const { calculerStocksNet } = await import("@/lib/stocks-helpers")
    vi.mocked(calculerStocksNet).mockResolvedValue({})
    mocks.especeFindMany.mockResolvedValue([
      { id: "cmv3perso", nom: "Dahlia", familleId: null, couleur: null, userStocks: [] },
    ])
    const response = await GET(new NextRequest("http://localhost/api/stocks?type=recoltes&especeType=legumes"))
    expect(response.status).toBe(200)
    const where = mocks.especeFindMany.mock.calls[0][0].where
    // La visibilité borne TOUTES les conditions de stock, « se conserve » compris.
    expect(where.AND[0]).toEqual(visibleVarietes)
    expect(where.AND[1].OR).toContainEqual({ conservation: true })
    expect(where.OR).toBeUndefined()
    const corps = await response.json()
    expect(corps.data[0]).toMatchObject({ id: "cmv3perso", nom: "Dahlia" })
  })
})

/**
 * Revue QA du 2026-10-20 — le comptage de stock d'une espèce (type `recolte`)
 * est aussi celui de la carte « Chez moi » de la fiche espèce, qui écrivait
 * jusque-là `Espece.inventaire` (colonne partagée). La route porte la règle :
 * espèce visible du compte, quantité dans l'unité du stock, refus nommé.
 */
describe("PATCH /api/stocks — comptage de stock d'une espèce (type recolte)", () => {
  const patch = (body: object) =>
    PATCH(
      new NextRequest("http://localhost/api/stocks", {
        method: "PATCH",
        body: JSON.stringify(body),
        headers: { "content-type": "application/json" },
      })
    )

  beforeEach(() => {
    vi.clearAllMocks()
    mocks.lotsFindMany.mockResolvedValue([])
    mocks.lotCreate.mockResolvedValue({ id: 900 })
    mocks.idsHorsStock.mockResolvedValue([])
    mocks.reserves.mockResolvedValue(new Map())
    mocks.requireAuthApi.mockResolvedValue({
      error: null,
      session: { user: { id: "user-1" } },
    })
    mocks.especeFindFirst.mockResolvedValue({ id: "Dahlia" })
    mocks.chargerUnitesStock.mockResolvedValue(new Map([["Dahlia", "tige"]]))
    mocks.userStockEspeceUpsert.mockImplementation(async (args: { create: object }) => args.create)
  })

  it("corps réel de la fiche espèce et de Stocks > Récoltes : écrit UserStockEspece daté du jour", async () => {
    const avant = Date.now()
    const response = await patch({ type: "recolte", id: "Dahlia", stock: 19 })
    expect(response.status).toBe(200)

    expect(mocks.especeFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { AND: [{ id: "Dahlia" }, expect.objectContaining({ OR: expect.any(Array) })] },
      })
    )
    expect(mocks.userStockEspeceUpsert).toHaveBeenCalledTimes(1)
    const args = mocks.userStockEspeceUpsert.mock.calls[0][0]
    expect(args.where).toEqual({ userId_especeId: { userId: "user-1", especeId: "Dahlia" } })
    expect(args.create).toMatchObject({ userId: "user-1", especeId: "Dahlia", inventaire: 19 })
    expect(args.update).toMatchObject({ inventaire: 19 })
    expect(args.update.dateInventaire).toBeInstanceOf(Date)
    expect(args.update.dateInventaire.getTime()).toBeGreaterThanOrEqual(avant)

    const corps = await response.json()
    expect(corps.data).toMatchObject({ inventaire: 19, especeId: "Dahlia", unite: "tige" })
  })

  // Modèle de stock unique, L3 : le comptage du jour aligne les lots.
  it("19 tiges comptées, 12 en lots : un lot d'inventaire de 7 tiges, sans culture, daté et saisi à l'instant du comptage", async () => {
    mocks.lotsFindMany.mockResolvedValue([
      { quantite: 10, stockDisponibleCommercial: null },
      { quantite: 4, stockDisponibleCommercial: 2 },
    ])
    const response = await patch({ type: "recolte", id: "Dahlia", stock: 19 })
    expect(response.status).toBe(200)
    const lot = mocks.lotCreate.mock.calls[0][0].data
    const comptage = mocks.userStockEspeceUpsert.mock.calls[0][0].update.dateInventaire
    expect(lot).toMatchObject({ userId: "user-1", especeId: "Dahlia", cultureId: null, quantite: 7, unite: "tige", statut: "en_stock", date: comptage, createdAt: comptage })
    const corps = await response.json()
    expect(corps.data.ajustement).toEqual({ type: "lot_inventaire", quantite: 7, lotId: 900 })
    expect(corps.data.message).toMatch(/7 tiges de plus que les lots enregistrés/)
  })

  it("le comptage ne lit que les lots du stock : hors boutique, datés jusqu'à son instant", async () => {
    mocks.idsHorsStock.mockResolvedValue([41, 42])
    await patch({ type: "recolte", id: "Dahlia", stock: 19 })
    const where = mocks.lotsFindMany.mock.calls[0][0].where
    const comptage = mocks.userStockEspeceUpsert.mock.calls[0][0].update.dateInventaire
    expect(where).toMatchObject({ userId: "user-1", especeId: "Dahlia", statut: "en_stock", id: { notIn: [41, 42] }, date: { lte: comptage } })
  })

  it("comptage égal aux lots : rien n'est créé ni sorti", async () => {
    mocks.lotsFindMany.mockResolvedValue([{ date: new Date("2026-10-01T00:00:00.000Z"), quantite: 19, stockDisponibleCommercial: null }])
    const response = await patch({ type: "recolte", id: "Dahlia", stock: 19 })
    expect((await response.json()).data.ajustement).toEqual({ type: "aucun" })
    expect(mocks.lotCreate).not.toHaveBeenCalled()
    expect(mocks.lotUpdate).not.toHaveBeenCalled()
  })

  // L4.1 : un comptage aligne les lots à l'instant où il est fait.
  it("refuse un comptage antidaté, sans rien écrire", async () => {
    const response = await patch({ type: "recolte", id: "Dahlia", stock: 4, dateStock: "2026-10-01" })
    expect(response.status).toBe(400)
    expect((await response.json()).error).toMatch(/dateStock/)
    expect(mocks.userStockEspeceUpsert).not.toHaveBeenCalled()
    expect(mocks.lotCreate).not.toHaveBeenCalled()
  })

  it("refuse un comptage dont une part de l'écart est réservée au marché en cours", async () => {
    // 10 tiges en un lot, dont 8 emportées au marché : on en compte 1, il faudrait en sortir 9 ; 2 seulement sont à la ferme.
    mocks.reserves.mockResolvedValue(new Map([["recolte:1:tige", 8]]))
    const lot = { id: 1, quantite: 10, unite: "tige", date: new Date("2026-10-01T00:00:00.000Z"), cultureId: 3, especeId: "Dahlia", datePeremption: null, statutBioSnapshot: null, notes: null, createdAt: new Date("2026-10-01T08:00:00.000Z"), stockDisponibleCommercial: null }
    mocks.lotsFindMany.mockResolvedValue([lot])
    const response = await patch({ type: "recolte", id: "Dahlia", stock: 1 })
    expect(response.status).toBe(409)
    expect((await response.json()).error).toMatch(/7 tiges de l'écart sont réservés au marché en cours/)
  })

  it("2,5 tiges : refus 400 qui nomme `stock`, rien d'écrit", async () => {
    const response = await patch({ type: "recolte", id: "Dahlia", stock: 2.5 })
    expect(response.status).toBe(400)
    expect((await response.json()).error).toMatch(/stock : un nombre entier de tiges/)
    expect(mocks.userStockEspeceUpsert).not.toHaveBeenCalled()
  })

  it("stock négatif ou non numérique : refus 400 qui nomme `stock`", async () => {
    const negatif = await patch({ type: "recolte", id: "Dahlia", stock: -1 })
    const texte = await patch({ type: "recolte", id: "Dahlia", stock: "beaucoup" })
    expect(negatif.status).toBe(400)
    expect(texte.status).toBe(400)
    expect((await negatif.json()).error).toMatch(/stock/)
    expect((await texte.json()).error).toMatch(/stock/)
    expect(mocks.userStockEspeceUpsert).not.toHaveBeenCalled()
  })

  it("stock null efface le comptage ET sa date (sinon les récoltes antérieures disparaissaient du stock net)", async () => {
    const response = await patch({ type: "recolte", id: "Dahlia", stock: null })
    expect(response.status).toBe(200)
    const args = mocks.userStockEspeceUpsert.mock.calls[0][0]
    expect(args.update).toEqual({ inventaire: null, dateInventaire: null })
  })

  it("espèce invisible du compte (privée d'un autre) : 404, rien d'écrit", async () => {
    mocks.especeFindFirst.mockResolvedValue(null)
    const response = await patch({ type: "recolte", id: "secrete", stock: 3 })
    expect(response.status).toBe(404)
    expect(mocks.userStockEspeceUpsert).not.toHaveBeenCalled()
  })
})

describe("PATCH /api/stocks — stock d'une variété", () => {
  const patch = (body: object) =>
    PATCH(new NextRequest("http://localhost/api/stocks", { method: "PATCH", body: JSON.stringify(body), headers: { "content-type": "application/json" } }))

  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireAuthApi.mockResolvedValue({ error: null, session: { user: { id: "user-1" } } })
    mocks.userStockVarieteFindUnique.mockResolvedValue(null)
    mocks.userStockVarieteCreate.mockImplementation(async (args: { data: object }) => args.data)
  })

  it("écrit le stock d'une variété visible, ou dont le compte se sert", async () => {
    mocks.varieteFindFirst.mockResolvedValue({ id: "v1" })
    const response = await patch({ type: "graines", id: "v1", stock: 200 })
    expect(response.status).toBe(200)
    expect(mocks.varieteFindFirst.mock.calls[0][0].where).toEqual({ AND: [{ id: "v1" }, varietesDuStock] })
    expect((await response.json()).data).toMatchObject({ userId: "user-1", varieteId: "v1", stockGraines: 200 })
  })

  // Revue du 2026-12-22 : la ligne ainsi créée faisait lire le nom de la variété, puis l'espèce entière dans la sauvegarde.
  it("variété privée d'un autre compte : 404, rien d'écrit", async () => {
    mocks.varieteFindFirst.mockResolvedValue(null)
    const response = await patch({ type: "plants", id: "secrete", stock: 3 })
    expect(response.status).toBe(404)
    expect(mocks.userStockVarieteCreate).not.toHaveBeenCalled()
  })
})

describe("PATCH /api/stocks — nombre de graines (type nbGraines)", () => {
  const patch = (body: object) =>
    PATCH(
      new NextRequest("http://localhost/api/stocks", {
        method: "PATCH",
        body: JSON.stringify(body),
        headers: { "content-type": "application/json" },
      })
    )

  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireAuthApi.mockResolvedValue({ error: null, session: { user: { id: "user-1" } } })
    mocks.userStockVarieteFindUnique.mockResolvedValue({ stockGraines: 80, stockNbGraines: null, stockPlants: null, dateStock: new Date() })
    mocks.userStockVarieteUpdate.mockImplementation(async ({ data }: { data: object }) => data)
    mocks.userStockVarieteCreate.mockImplementation(async ({ data }: { data: object }) => data)
    mocks.varieteFindFirst.mockResolvedValue({ id: "v1" })
  })

  it("écrit le nombre de graines sans toucher le poids", async () => {
    const response = await patch({ type: "nbGraines", id: "v1", stock: 15 })
    expect(response.status).toBe(200)
    const { data } = mocks.userStockVarieteUpdate.mock.calls[0][0]
    expect(data).toMatchObject({ stockNbGraines: 15 })
    expect(data).not.toHaveProperty("stockGraines")
  })

  it("type variete : graines, plants et nombre de graines en un appel atomique", async () => {
    const response = await patch({ type: "variete", id: "v1", stockGraines: 5, stockPlants: 2, stockNbGraines: 35 })
    expect(response.status).toBe(200)
    expect(mocks.userStockVarieteUpdate.mock.calls[0][0].data).toMatchObject({ stockGraines: 5, stockPlants: 2, stockNbGraines: 35 })
  })

  it("refuse un nombre de graines décimal, négatif ou hors INTEGER, rien d'écrit", async () => {
    for (const stock of [2.5, -3, 2147483648]) {
      const response = await patch({ type: "nbGraines", id: "v1", stock })
      expect(response.status).toBe(400)
      expect((await response.json()).error).toContain("stockNbGraines")
    }
    expect(mocks.userStockVarieteUpdate).not.toHaveBeenCalled()
  })

  it("GET renvoie le nombre de graines", async () => {
    mocks.varieteFindMany.mockResolvedValue([
      { id: "v1", nom: "V1", especeId: "Tomate", nbGrainesG: null, fournisseurId: null, espece: { nom: "Tomate" },
        userStocks: [{ stockGraines: null, stockNbGraines: 15, stockPlants: null, dateStock: null }] },
    ])
    mocks.fertilisantFindMany.mockResolvedValue([])
    mocks.especeFindMany.mockResolvedValue([])
    const { calculerStocksNet } = await import("@/lib/stocks-helpers")
    vi.mocked(calculerStocksNet).mockResolvedValue({})
    const response = await GET(new NextRequest("http://localhost/api/stocks"))
    const corps = await response.json()
    expect(corps.graines[0].stockNbGraines).toBe(15)
    expect(mocks.varieteFindMany.mock.calls[0][0].select.userStocks.select.stockNbGraines).toBe(true)
  })
})
