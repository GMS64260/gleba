/** Une opération du verger ne devient pas « réalisée » à une date à venir. */
import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({ operation: {} as Record<string, unknown>, update: vi.fn(), depense: vi.fn() }))
vi.mock("@/lib/auth-utils", () => ({ requireAuthApi: async () => ({ error: null, session: { user: { id: "u1" } } }) }))
vi.mock("@/lib/comptabilite/verrou-reglements", () => ({ verrouillerReglements: vi.fn() }))
vi.mock("@/lib/auto-compta", () => ({ createDepenseFromOperationArbre: mocks.depense, deleteAutoEntry: vi.fn() }))
vi.mock("@/lib/prisma", () => {
  const db = { operationArbre: { findUnique: async () => mocks.operation, findFirst: async () => mocks.operation, update: mocks.update } }
  return { default: { ...db, $transaction: (fn: (tx: typeof db) => unknown) => fn(db) } }
})
import { PUT } from "./route"

const jour = (decalage: number) => new Date(Date.now() + decalage * 86_400_000).toISOString().slice(0, 10)
const corriger = (body: object) =>
  PUT(new Request("http://localhost/api/arbres/operations/7", { method: "PUT", body: JSON.stringify(body) }) as never, { params: Promise.resolve({ id: "7" }) })

beforeEach(() => {
  vi.clearAllMocks()
  mocks.operation = { id: 7, userId: "u1", arbreId: 1, type: "taille", description: null, fait: false, cout: 35, date: new Date(jour(30)), datePrevue: new Date(jour(30)) }
  mocks.update.mockImplementation(async ({ data }) => ({ ...mocks.operation, ...data }))
})

describe("date de réalisation d'une opération du verger", () => {
  it("cochée faite à une date à venir : refus, rien d'écrit ni en comptabilité", async () => {
    const refus = await corriger({ fait: true, date: jour(30) })
    expect(refus.status).toBe(400)
    expect((await refus.json()).champ).toBe("date")
    expect(mocks.update).not.toHaveBeenCalled()
    expect(mocks.depense).not.toHaveBeenCalled()
  })

  it("une date illisible est refusée avec un message, pas par une erreur du serveur", async () => {
    const refus = await corriger({ date: "bientôt" })
    expect(refus.status).toBe(400)
    expect(mocks.update).not.toHaveBeenCalled()
  })

  it("cochée faite aujourd'hui, remise à faire ou replanifiée : accepté", async () => {
    expect((await corriger({ fait: true, date: jour(0) })).status).toBe(200)
    expect((await corriger({ date: jour(60) })).status).toBe(200)
    mocks.operation = { ...mocks.operation, fait: true, date: new Date(jour(-1)) }
    expect((await corriger({ fait: false, date: jour(30) })).status).toBe(200)
  })

  // Contre-relecture du 2027-01-01 : « Marquer fait » depuis un calendrier resté ouvert redatait le travail à aujourd'hui.
  it("déjà noté fait un autre jour : « marquer fait » ne le redate pas ; la fiche, elle, corrige sa date", async () => {
    mocks.operation = { ...mocks.operation, fait: true, date: new Date(`${jour(-20)}T12:00:00Z`) }
    const refus = await corriger({ fait: true, date: jour(0) })
    expect(refus.status).toBe(409)
    expect((await refus.json()).error).toMatch(/^Ce travail est déjà noté fait le \d{2}\/\d{2}\/\d{4} : il n’a pas été redaté/)
    expect(mocks.update).not.toHaveBeenCalled()
    // Le même jour renvoyé ne gêne pas, et la fiche (autres champs joints) redate librement.
    expect((await corriger({ fait: true, date: jour(-20) })).status).toBe(200)
    expect((await corriger({ fait: true, date: jour(-2), description: "Taille de formation" })).status).toBe(200)
  })

  it("une ancienne opération réalisée datée à venir se corrige sur le reste", async () => {
    mocks.operation = { ...mocks.operation, fait: true }
    expect((await corriger({ cout: 40 })).status).toBe(200)
    expect((await corriger({ dar: 21, natureProduit: null })).status).toBe(200)
  })
})
