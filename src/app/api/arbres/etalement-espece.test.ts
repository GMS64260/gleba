import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

/** Cercle adulte du plan : un arbre saisi « prunier », sans lien au catalogue, garde l'étalement du Prunier. */
const mocks = vi.hoisted(() => ({ arbres: vi.fn(), especes: vi.fn() }))
vi.mock("@/lib/auth-utils", () => ({ requireAuthApi: async () => ({ error: null, session: { user: { id: "u1" } } }) }))
vi.mock("@/lib/verger/saison-recolte-arbre", async (original) => ({ ...(await original<object>()), chargerPeriodesRecolteVarietes: async () => new Map() }))
vi.mock("@/lib/prisma", () => ({ default: {
  arbre: { findMany: mocks.arbres },
  porteGreffe: { findMany: async () => [] },
  espece: { findMany: mocks.especes },
} }))
import { GET } from "./route"

const catalogue = [
  { id: "Prunier", nom: null, userId: null, type: "arbre_fruitier", etalement: 5 },
  { id: "Pêcher", nom: null, userId: null, type: "arbre_fruitier", etalement: 4 },
  { id: "cuid-perso", nom: "Asiminier", userId: "u1", type: "arbre_fruitier", etalement: 3 },
]
/** Base simulée : applique le filtre d'identifiants et de types envoyé par la route. */
const filtrer = (where: unknown) => {
  const texte = JSON.stringify(where)
  const ids = [...texte.matchAll(/"id":\{"in":(\[[^\]]*\])\}/g)].flatMap((m) => JSON.parse(m[1]) as string[])
  const types = [...texte.matchAll(/"type":\{"in":(\[[^\]]*\])\}/g)].flatMap((m) => JSON.parse(m[1]) as string[])
  return catalogue.filter((e) => ids.includes(e.id) || types.includes(e.type))
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.especes.mockImplementation(async ({ where }: { where: unknown }) => filtrer(where))
})

describe("GET /api/arbres : étalement de l'espèce", () => {
  it.each([
    ["prunier", null, 5],
    ["pecher", null, 4],
    ["asiminier", null, 3],
    ["Prunier", "Prunier", 5],
    ["Arbousier", null, null],
  ])("« %s » (lien %s) : %s", async (espece, especeId, attendu) => {
    mocks.arbres.mockResolvedValue([{ id: 1, nom: "Arbre", espece, especeId, variete: null, porteGreffeId: null }])
    const res = await GET(new NextRequest("http://localhost/api/arbres"))
    expect(res.status).toBe(200)
    expect((await res.json())[0].especeEtalement).toBe(attendu)
  })
})
