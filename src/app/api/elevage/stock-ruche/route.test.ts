/** Sorties de la ruche : la quantité part dès l'enregistrement, donc jamais à une date à venir (FB-M9XBMQ). */
import { NextRequest } from "next/server"
import { beforeEach, expect, it, vi } from "vitest"

const m = vi.hoisted(() => ({ sortir: vi.fn(async () => "operation-fictive") }))
vi.mock("@/lib/auth-utils", () => ({ requireAuthApi: async () => ({ error: null, session: { user: { id: "ferme-fictive" } } }) }))
vi.mock("@/lib/prisma", () => ({ default: { $transaction: (f: (tx: object) => unknown) => f({}) } }))
vi.mock("@/lib/elevage/stock-ruche", () => ({ sortirStockRuche: m.sortir, verrouillerStockRuche: vi.fn(), StockRucheError: class extends Error {} }))
import { POST } from "./route"
import { MESSAGE_SORTIE_STOCK_FUTURE } from "@/lib/interventions/date-realisee"

const perdre = (date: string) => POST(new NextRequest("http://localhost/api/elevage/stock-ruche", {
  method: "POST", headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ produit: "cire", unite: "g", quantite: 240, type: "destruction", date }),
}))

beforeEach(() => { m.sortir.mockClear() })

it("refuse une perte de cire à venir, sans toucher au stock", async () => {
  const reponse = await perdre("2099-12-29")
  expect(reponse.status).toBe(422)
  expect(await reponse.json()).toEqual({ error: MESSAGE_SORTIE_STOCK_FUTURE, champ: "date" })
  expect(m.sortir).not.toHaveBeenCalled()
})

it("accepte une perte déjà arrivée", async () => {
  expect((await perdre("2026-12-20")).status).toBe(201)
  expect(m.sortir).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ produit: "cire", quantite: 240 }))
})
