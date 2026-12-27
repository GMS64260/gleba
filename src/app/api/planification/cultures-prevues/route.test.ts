import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const m = vi.hoisted(() => ({ cultures: vi.fn(), itps: vi.fn() }))
vi.mock("@/lib/auth-utils", () => ({
  requireAuthApi: async () => ({ error: null, session: { user: { id: "u1" } } }),
  getUserId: () => "u1",
}))
vi.mock("@/lib/planification", () => ({ getCulturesPrevuesEtEtapesNonSuivies: m.cultures }))
vi.mock("@/lib/prisma", () => ({
  default: { espece: { findMany: async () => [{ id: "Tomate", nom: "Tomate" }] }, iTP: { findMany: m.itps } },
}))

import { GET } from "./route"

const ligne = (itpId: string) => ({ plancheId: "P1", especeId: "Tomate", itpId, ilot: null, surface: 12, existante: false })

beforeEach(() => vi.clearAllMocks())

describe("GET /api/planification/cultures-prevues", () => {
  it("nomme les itinéraires comme la liste des itinéraires, sans identifiant technique", async () => {
    m.cultures.mockResolvedValue({
      cultures: [ligne("Tomate-ete-serre"), ligne("ITP-Tomate"), ligne("cuid-perso")],
      etapesNonSuivies: [ligne("Tomate-ete-serre")],
    })
    m.itps.mockResolvedValue([
      { id: "Tomate-ete-serre", nom: "Tomate-ete-serre", userId: null, especeId: "Tomate", modeDemarrage: null, typePlanche: null, espece: { id: "Tomate", nom: "Tomate" } },
      { id: "ITP-Tomate", nom: null, userId: null, especeId: "Tomate", modeDemarrage: null, typePlanche: "Serre", espece: { id: "Tomate", nom: "Tomate" } },
      { id: "cuid-perso", nom: "Ma-tomate_2026", userId: "u1", especeId: "Tomate", modeDemarrage: null, typePlanche: null, espece: { id: "Tomate", nom: "Tomate" } },
    ])

    const res = await GET(new NextRequest("http://localhost/api/planification/cultures-prevues?annee=2027"))
    const corps = await res.json()

    expect(corps.data.map((c: { itpNom: string }) => c.itpNom)).toEqual(["Tomate · été · serre", "Tomate — serre", "Ma-tomate_2026"])
    expect(corps.etapesNonSuivies[0].itpNom).toBe("Tomate · été · serre")
  })
})
