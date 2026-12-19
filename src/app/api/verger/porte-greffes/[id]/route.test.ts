import { beforeEach, describe, expect, it, vi } from "vitest"

/**
 * Signalement du 2026-12-18 — « Comment modifier les espèces compatibles d'un
 * porte-greffe que j'ai ajouté ? » : la modification n'écrivait jamais la
 * liaison `porte_greffe_especes`, et aucun écran ne l'appelait.
 */

const mocks = vi.hoisted(() => ({
  requireAuthApi: vi.fn(),
  findFirst: vi.fn(),
  findUnique: vi.fn(),
  update: vi.fn(),
  especeFindMany: vi.fn(),
}))

vi.mock("@/lib/auth-utils", () => ({ requireAuthApi: mocks.requireAuthApi }))
vi.mock("@/lib/prisma", () => ({
  default: {
    porteGreffe: { findFirst: mocks.findFirst, findUnique: mocks.findUnique, update: mocks.update },
    espece: { findMany: mocks.especeFindMany },
  },
}))

import { PUT } from "./route"

const put = (body: object, id = "pg-mien") =>
  PUT(
    new Request(`http://localhost/api/verger/porte-greffes/${id}`, {
      method: "PUT",
      body: JSON.stringify(body),
      headers: { "content-type": "application/json" },
    }) as never,
    { params: Promise.resolve({ id }) },
  )

const donneesEcrites = () => mocks.update.mock.calls[0][0].data as Record<string, unknown>

beforeEach(() => {
  vi.clearAllMocks()
  mocks.requireAuthApi.mockResolvedValue({ error: null, session: { user: { id: "user-1", role: "USER" } } })
  mocks.findFirst.mockResolvedValue({ id: "pg-mien", nom: "Mien", userId: "user-1", partageCommunaute: false })
  mocks.findUnique.mockResolvedValue(null)
  mocks.update.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
    id: "pg-mien",
    nom: "Mien",
    userId: "user-1",
    partageCommunaute: false,
    ...data,
    especes: undefined,
  }))
  mocks.especeFindMany.mockResolvedValue([
    { id: "Prunier", nom: "Prunier", userId: null, type: "arbre_fruitier" },
    { id: "Pêcher", nom: "Pêcher", userId: null, type: "arbre_fruitier" },
    { id: "cmperso", nom: "Asiminier", userId: "user-1", type: "arbre_fruitier" },
  ])
})

describe("PUT /api/verger/porte-greffes/[id] — espèces compatibles", () => {
  it("scénario du signalement : la liste envoyée remplace la liaison, dans la même écriture", async () => {
    const res = await put({ especesCompatibles: ["prunier", "cmperso"] })
    expect(res.status).toBe(200)
    expect(donneesEcrites().especes).toEqual({
      deleteMany: {},
      create: [{ especeId: "Prunier" }, { especeId: "cmperso" }],
    })
    expect((await res.json()).especesCompatibles).toEqual(["Prunier", "cmperso"])
  })

  it("clé officielle cochée alors que le compte a une espèce personnelle du même nom : la clé cochée est gardée", async () => {
    mocks.especeFindMany.mockResolvedValue([
      { id: "Prunier", nom: "Prunier", userId: null, type: "arbre_fruitier" },
      { id: "cmhomonyme", nom: "Prunier", userId: "user-1", type: "arbre_fruitier" },
    ])
    await put({ especesCompatibles: ["Prunier", "cmhomonyme"] })
    expect(donneesEcrites().especes).toEqual({
      deleteMany: {},
      create: [{ especeId: "Prunier" }, { especeId: "cmhomonyme" }],
    })
  })

  it("espèce retirée entre le contrôle et l'écriture : 409 expliqué, pas 500", async () => {
    mocks.update.mockRejectedValue(Object.assign(new Error("fk"), { code: "P2003" }))
    const res = await put({ especesCompatibles: ["Prunier"] })
    expect(res.status).toBe(409)
    expect((await res.json()).error).toContain("retirée du référentiel")
  })

  it("liste vide : toutes les espèces sont retirées", async () => {
    await put({ especesCompatibles: [] })
    expect(donneesEcrites().especes).toEqual({ deleteMany: {}, create: [] })
  })

  it("bascule de partage seule : la liaison n'est pas touchée", async () => {
    const res = await put({ partageCommunaute: true })
    expect(res.status).toBe(200)
    expect(donneesEcrites()).toEqual({ partageCommunaute: true })
    expect(mocks.especeFindMany).not.toHaveBeenCalled()
  })

  it("espèce hors référentiel : 400 nommé, rien n'est écrit", async () => {
    const res = await put({ especesCompatibles: ["Prunier", "Arbre inconnu"] })
    expect(res.status).toBe(400)
    expect((await res.json()).error).toContain("Arbre inconnu")
    expect(mocks.update).not.toHaveBeenCalled()
  })

  it.each([
    ["vigueur hors de 1 à 5", { vigueur: 0 }],
    ["précocité en texte", { precocite: "3" }],
    ["sensibilités mal formées", { sensibilites: "gel" }],
    ["espèces en texte", { especesCompatibles: "Prunier" }],
  ])("saisie refusée en 400 (%s)", async (_cas, champs) => {
    const res = await put(champs)
    expect(res.status).toBe(400)
    expect(mocks.update).not.toHaveBeenCalled()
  })

  it("fiche complète : nom, notes, vigueur, précocité, sensibilités et drageonnement sont écrits", async () => {
    await put({ nom: " Mien corrigé ", vigueur: 4, precocite: 2, sensibilites: ["gel"], drageonnement: true, notes: "  " })
    expect(donneesEcrites()).toEqual({
      nom: "Mien corrigé",
      vigueur: 4,
      precocite: 2,
      sensibilites: ["gel"],
      drageonnement: true,
      notes: null,
    })
  })

  it("porte-greffe d'un autre compte : 403, liaison intacte", async () => {
    mocks.findFirst.mockResolvedValue({ id: "pg-tiers", nom: "Tiers", userId: "user-tiers", partageCommunaute: true })
    const res = await put({ especesCompatibles: [] }, "pg-tiers")
    expect(res.status).toBe(403)
    expect(mocks.update).not.toHaveBeenCalled()
  })

  it("entrée privée d'un autre compte : 404", async () => {
    mocks.findFirst.mockResolvedValue(null)
    const res = await put({ especesCompatibles: [] }, "pg-prive")
    expect(res.status).toBe(404)
    expect(mocks.update).not.toHaveBeenCalled()
  })
})
