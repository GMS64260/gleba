/** FB-0U5AW9 : un coût négatif est refusé à la correction et dans la validation groupée. */
import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({ operation: {} as Record<string, unknown>, update: vi.fn(), updateMany: vi.fn(), depense: vi.fn() }))
vi.mock("@/lib/auth-utils", () => ({ requireAuthApi: async () => ({ error: null, session: { user: { id: "u1" } } }) }))
vi.mock("@/lib/comptabilite/verrou-reglements", () => ({ verrouillerReglements: vi.fn() }))
vi.mock("@/lib/auto-compta", () => ({ createDepenseFromOperationArbre: mocks.depense, deleteAutoEntry: vi.fn() }))
vi.mock("@/lib/prisma", () => {
  const db = {
    operationArbre: {
      findUnique: async () => mocks.operation, findFirst: async () => mocks.operation, findMany: async () => [mocks.operation],
      update: mocks.update, updateMany: mocks.updateMany,
    },
  }
  return { default: { ...db, $transaction: (fn: (tx: typeof db) => unknown) => fn(db) } }
})
import { PUT } from "./[id]/route"
import { POST as GROUPER } from "./bulk/route"

const requete = (method: string, body: object) =>
  new Request("http://localhost/api/arbres/operations/7", { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) }) as never
const corriger = (body: object) => PUT(requete("PUT", body), { params: Promise.resolve({ id: "7" }) })

beforeEach(() => {
  vi.clearAllMocks()
  mocks.operation = { id: 7, userId: "u1", arbreId: 1, type: "greffe", description: null, fait: true, cout: 11, date: new Date("2026-03-01") }
  mocks.update.mockImplementation(async ({ data }) => ({ ...mocks.operation, ...data }))
})

describe("coût négatif d'une opération du verger", () => {
  it("la correction refuse −11 € et accepte un coût positif, dépense comprise", async () => {
    const refus = await corriger({ cout: -11 })
    expect(refus.status).toBe(400)
    expect(mocks.update).not.toHaveBeenCalled()
    expect((await corriger({ cout: 9.5 })).status).toBe(200)
    expect(mocks.depense).toHaveBeenCalledWith("u1", expect.objectContaining({ id: 7, cout: 9.5 }), expect.anything())
  })

  it("une ancienne opération à −11 € reste corrigeable, mais ne devient pas réalisée", async () => {
    mocks.operation = { ...mocks.operation, cout: -11, fait: false }
    expect((await corriger({ cout: -11, notes: "Relue" })).status).toBe(200)
    expect((await corriger({ fait: true })).status).toBe(400)
    expect((await corriger({ fait: true, cout: 11 })).status).toBe(200)
  })

  it("la validation groupée refuse un coût négatif sans rien écrire ; solder reste possible", async () => {
    mocks.operation = { ...mocks.operation, cout: -11, fait: false }
    const refus = await GROUPER(requete("POST", { ids: [7], action: "fait" }))
    expect(refus.status).toBe(400)
    expect((await refus.json()).error).toContain("coût négatif")
    expect(mocks.updateMany).not.toHaveBeenCalled()
    expect((await GROUPER(requete("POST", { ids: [7], action: "solder" }))).status).toBe(200)
  })
})
