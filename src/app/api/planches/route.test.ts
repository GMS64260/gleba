import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({ create: vi.fn() }))
vi.mock("@/lib/auth-utils", () => ({ requireAuthApi: async () => ({ error: null, session: { user: { id: "u1" } } }) }))
vi.mock("@/lib/kpi", () => ({ invalidateKpi: vi.fn() }))
vi.mock("@/lib/prisma", () => ({
  default: {
    planche: { findUnique: async () => null, create: mocks.create },
    parcelleGeo: { findFirst: async () => null },
  },
}))

import { POST } from "./route"

const creer = (corps: unknown) =>
  POST(new Request("http://localhost/api/planches", { method: "POST", body: JSON.stringify(corps) }) as never)

beforeEach(() => mocks.create.mockReset())

describe("POST /api/planches : refus lisibles", () => {
  it.each([
    [{ nom: "Tunnel", largeur: 1.2, longueur: 120 }, "La longueur d'une planche ne peut pas dépasser 100 m"],
    [{ nom: "Tunnel", largeur: 12, longueur: 50 }, "La largeur d'une planche ne peut pas dépasser 10 m"],
  ])("dit quelle dimension est refusée", async (corps, message) => {
    const res = await creer(corps)
    expect(res.status).toBe(400)
    expect((await res.json()).error).toBe(message)
    expect(mocks.create).not.toHaveBeenCalled()
  })

  it("refuse la parcelle d'un autre compte", async () => {
    const res = await creer({ nom: "Tunnel", largeur: 1.2, longueur: 20, parcelleGeoId: "parc-autre" })
    expect(res.status).toBe(400)
    expect((await res.json()).error).toBe("Parcelle introuvable")
  })
})
