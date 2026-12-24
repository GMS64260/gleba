import { beforeEach, describe, expect, it, vi } from "vitest"

/**
 * QA cmvgddn3l (2026-10-20) — Verger > Arbres > Ajouter : « prunier » en
 * minuscules ne proposait que « Aucun » porte-greffe, « Prunier » en proposait
 * quatre. La liaison `porte_greffe_especes` porte l'id canonique : la route
 * résout la saisie par le même helper que la sauvegarde de l'arbre.
 */

const mocks = vi.hoisted(() => ({
  requireAuthApi: vi.fn(),
  porteGreffeFindMany: vi.fn(),
  porteGreffeFindUnique: vi.fn(),
  porteGreffeCreate: vi.fn(),
  especeFindMany: vi.fn(),
}))

vi.mock("@/lib/auth-utils", () => ({ requireAuthApi: mocks.requireAuthApi }))
vi.mock("@/lib/avis/stats-liste", () => ({ statsAvisPourRefs: vi.fn() }))
vi.mock("@/lib/prisma", () => ({
  default: {
    porteGreffe: {
      findMany: mocks.porteGreffeFindMany,
      findUnique: mocks.porteGreffeFindUnique,
      create: mocks.porteGreffeCreate,
    },
    espece: { findMany: mocks.especeFindMany },
  },
}))

import { GET, POST } from "./route"

const get = (especeId: string) =>
  GET(new Request(`http://localhost/api/verger/porte-greffes?especeId=${encodeURIComponent(especeId)}`) as never)

/** Clé d'espèce demandée à la base par la requête des porte-greffes. */
const especeDemandee = () => {
  const where = mocks.porteGreffeFindMany.mock.calls[0][0].where as {
    AND: Array<{ especes?: { some: { especeId: string } } }>
  }
  return where.AND[0].especes?.some.especeId
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.requireAuthApi.mockResolvedValue({ error: null, session: { user: { id: "user-1" } } })
  mocks.especeFindMany.mockResolvedValue([
    { id: "Prunier", nom: "Prunier", userId: null, type: "arbre_fruitier" },
    { id: "Pêcher", nom: "Pêcher", userId: null, type: "arbre_fruitier" },
  ])
  mocks.porteGreffeFindMany.mockResolvedValue([
    { id: "pg-1", nom: "Myrobolan", vigueur: 4, precocite: 3 },
  ])
})

describe("GET /api/verger/porte-greffes?especeId=… — espèce résolue comme à la sauvegarde", () => {
  it("scénario du ticket : « prunier » en minuscules interroge l'espèce canonique « Prunier »", async () => {
    const res = await get("prunier")
    expect(res.status).toBe(200)
    expect(especeDemandee()).toBe("Prunier")
    const body = await res.json()
    expect(body.especeId).toBe("Prunier")
    expect(body.count).toBe(1)
  })

  it("accents et espaces ignorés : « pecher » trouve « Pêcher »", async () => {
    await get("  pecher ")
    expect(especeDemandee()).toBe("Pêcher")
  })

  it("le libellé canonique reste inchangé", async () => {
    await get("Prunier")
    expect(especeDemandee()).toBe("Prunier")
  })

  it("hors catalogue : la saisie sert de clé, comme avant", async () => {
    await get("Asiminier")
    expect(especeDemandee()).toBe("Asiminier")
  })

  it("lit les espèces visibles du compte uniquement", async () => {
    await get("prunier")
    const where = mocks.especeFindMany.mock.calls[0][0].where
    expect(JSON.stringify(where)).toContain("user-1")
  })
})

/**
 * Revue du 2026-10-20 (cmvgeltj1) — l'id du compte qui a proposé une entrée
 * communautaire était renvoyé au client ; il servait d'`operateurId` pour faire
 * sortir un nom tiers au registre phyto.
 */
describe("GET /api/verger/porte-greffes — aucun id de compte tiers", () => {
  it("liste par espèce : pas de userId", async () => {
    await get("prunier")
    expect(mocks.porteGreffeFindMany.mock.calls[0][0].select.userId).toBeUndefined()
  })

  it("référentiel : Gleba = null, le sien = son id, un autre compte = marqueur non identifiant", async () => {
    mocks.porteGreffeFindMany.mockResolvedValue([
      { id: "pg-1", nom: "Myrobolan", userId: null, partageCommunaute: false, especes: [] },
      { id: "pg-2", nom: "Mien", userId: "user-1", partageCommunaute: false, especes: [] },
      {
        id: "pg-3",
        nom: "Partagé",
        userId: "user-tiers",
        partageCommunaute: true,
        especes: [{ especeId: "Prunier", espece: { nom: "Prunier", userId: null, partageCommunaute: false } }],
      },
    ])
    const res = await GET(new Request("http://localhost/api/verger/porte-greffes") as never)
    const { data } = await res.json()
    expect(data.map((pg: { userId: string | null }) => pg.userId)).toEqual([null, "user-1", "communaute"])
    expect(JSON.stringify(data)).not.toContain("user-tiers")
    expect(data[2].especesCompatibles).toEqual(["Prunier"])
  })
})

/**
 * Signalement du 2026-12-18 — un porte-greffe personnel n'avait jamais d'espèce
 * compatible : la création n'écrivait pas la liaison, et la fiche d'un arbre ne
 * propose que les porte-greffes liés à son espèce.
 */
describe("GET /api/verger/porte-greffes — espèces compatibles lisibles et cloisonnées", () => {
  it("rend le nom affiché d'une espèce personnelle, pas son identifiant technique", async () => {
    mocks.porteGreffeFindMany.mockResolvedValue([
      {
        id: "pg-2",
        nom: "Mien",
        userId: "user-1",
        partageCommunaute: false,
        especes: [{ especeId: "cmespeceperso", espece: { nom: "Asiminier", userId: "user-1", partageCommunaute: false } }],
      },
    ])
    const res = await GET(new Request("http://localhost/api/verger/porte-greffes") as never)
    const { data } = await res.json()
    expect(data[0].especesCompatibles).toEqual(["cmespeceperso"])
    expect(data[0].especesCompatiblesLibelles).toEqual(["Asiminier"])
  })

  it("porte-greffe partagé lié à l'espèce privée d'un autre compte : ni clé ni nom ne sortent", async () => {
    mocks.porteGreffeFindMany.mockResolvedValue([
      {
        id: "pg-3",
        nom: "Partagé",
        userId: "user-tiers",
        partageCommunaute: true,
        especes: [
          { especeId: "cmprivee", espece: { nom: "Espèce secrète", userId: "user-tiers", partageCommunaute: false } },
          { especeId: "Prunier", espece: { nom: "Prunier", userId: null, partageCommunaute: false } },
        ],
      },
    ])
    const res = await GET(new Request("http://localhost/api/verger/porte-greffes") as never)
    const texte = JSON.stringify(await res.json())
    expect(texte).not.toContain("cmprivee")
    expect(texte).not.toContain("Espèce secrète")
    expect(texte).toContain("Prunier")
  })
})

describe("POST /api/verger/porte-greffes — espèces compatibles à la création", () => {
  const post = (body: object) =>
    POST(
      new Request("http://localhost/api/verger/porte-greffes", {
        method: "POST",
        body: JSON.stringify(body),
        headers: { "content-type": "application/json" },
      }) as never,
    )

  beforeEach(() => {
    mocks.requireAuthApi.mockResolvedValue({ error: null, session: { user: { id: "user-1", role: "USER" } } })
    mocks.porteGreffeFindUnique.mockResolvedValue(null)
    mocks.porteGreffeCreate.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({ id: "pg-neuf", ...data, especes: undefined }))
  })

  it("scénario du signalement : les espèces choisies sont liées, sous leur clé canonique et sans doublon", async () => {
    const res = await post({ nom: "Myrobolan maison", especesCompatibles: ["prunier", "Prunier", " pecher "] })
    expect(res.status).toBe(201)
    const { data } = mocks.porteGreffeCreate.mock.calls[0][0]
    expect(data.especes).toEqual({ create: [{ especeId: "Prunier" }, { especeId: "Pêcher" }] })
    expect(data.userId).toBe("user-1")
    expect((await res.json()).especesCompatibles).toEqual(["Prunier", "Pêcher"])
  })

  it("sans espèce : création comme avant, aucune liaison écrite", async () => {
    const res = await post({ nom: "Sans espèce" })
    expect(res.status).toBe(201)
    expect(mocks.porteGreffeCreate.mock.calls[0][0].data.especes).toBeUndefined()
    expect(mocks.especeFindMany).not.toHaveBeenCalled()
  })

  it("espèce hors référentiel : 400 nommé, rien n'est créé", async () => {
    const res = await post({ nom: "Test", especesCompatibles: ["Asiminier"] })
    expect(res.status).toBe(400)
    expect((await res.json()).error).toContain("Asiminier")
    expect(mocks.porteGreffeCreate).not.toHaveBeenCalled()
  })

  it.each([
    ["liste attendue", { especesCompatibles: "Prunier" }],
    ["éléments texte attendus", { especesCompatibles: [12] }],
    ["vigueur hors de 1 à 5", { vigueur: 9 }],
    ["précocité non entière", { precocite: 2.5 }],
    ["sensibilités mal formées", { sensibilites: [{}] }],
  ])("saisie refusée en 400 (%s), pas d'erreur 500 de la base", async (_cas, champs) => {
    const res = await post({ nom: "Test", ...champs })
    expect(res.status).toBe(400)
    expect(mocks.porteGreffeCreate).not.toHaveBeenCalled()
  })

  it("ne lit que les espèces visibles du compte pour résoudre la liste", async () => {
    await post({ nom: "Test", especesCompatibles: ["Prunier"] })
    expect(JSON.stringify(mocks.especeFindMany.mock.calls[0][0].where)).toContain("user-1")
  })
})
