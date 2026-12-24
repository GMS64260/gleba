// @vitest-environment jsdom
/** FB-3G3DKR et FB-EFZIYD : total de l'aperçu de vente et lot daté après aujourd'hui dans Productions. */
import { createElement } from "react"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest"
import { ProductionsTab } from "./ProductionsTab"

const stables = vi.hoisted(() => ({ toast: vi.fn() }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: stables.toast }) }))
vi.mock("next-auth/react", () => ({ useSession: () => ({ data: { user: { id: "acteur-fictif" } }, status: "authenticated" }) }))

const arbre = { id: 4, nom: "Pommier fictif", type: "fruitier", espece: "Pommier", datePlantation: "2026-11-02T00:00:00.000Z" }
const lot = {
  id: 51, arbreId: 4, arbre, date: "2026-12-01T00:00:00.000Z", quantite: 2.5, qualite: null, prixKg: 1.51, statut: "en_stock",
  dateVente: null, prixTotal: null, clientId: null, clientNom: null, factureId: null, datePeremption: null, notes: null, numLot: "LOT-1",
}
const envois: Array<Record<string, unknown>> = []

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver
  Element.prototype.scrollIntoView ??= () => {}
})
beforeEach(() => {
  envois.length = 0
  stables.toast.mockClear()
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method) { envois.push({ url, ...JSON.parse(String(init.body)) }); return Response.json({ id: 51 }) }
    if (url === "/api/arbres/recoltes") return Response.json([lot, { ...lot, id: 52, date: "2099-10-11T00:00:00.000Z", quantite: 9, prixKg: 3 }])
    if (url === "/api/arbres") return Response.json([arbre])
    return Response.json({ data: [] })
  }))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it("2,5 kg à 1,51 €/kg : l'aperçu annonce 3,78 et c'est ce qui part", async () => {
  render(createElement(ProductionsTab))
  fireEvent.click((await screen.findAllByTitle("Vendre"))[0])
  expect(screen.getByText("Total : 3.78 EUR")).toBeTruthy()
  fireEvent.change(screen.getByLabelText(/^Mode du règlement/), { target: { value: "Espèces" } })
  fireEvent.click(screen.getByRole("button", { name: "Valider la vente" }))
  await waitFor(() => expect(envois).toHaveLength(1))
  expect(envois[0]).toMatchObject({ prixKg: 1.51, prixTotal: 3.78 })
})

it("un lot daté après aujourd'hui ne compte pas et reste corrigeable, pas vendable", async () => {
  render(createElement(ProductionsTab))
  expect(await screen.findByText("Date à venir")).toBeTruthy()
  expect(screen.queryByText("11,5 kg")).toBeNull()
  expect(screen.getByText(/ne compte pas dans le stock/)).toBeTruthy()
  expect((screen.getAllByTitle("Vendre")[1] as HTMLButtonElement).disabled).toBe(true)
  expect((screen.getAllByTitle(/^Modifier/)[1] as HTMLButtonElement).disabled).toBe(false)
})

it("le formulaire refuse une récolte future ou antérieure à la plantation, sans envoi", async () => {
  render(createElement(ProductionsTab))
  await screen.findByText("Date à venir")
  fireEvent.click(screen.getByRole("button", { name: /Nouvelle récolte/ }))
  fireEvent.change(screen.getByLabelText("Arbre *"), { target: { value: "4" } })
  const quantite = document.querySelector<HTMLInputElement>("form input[inputmode=decimal]")!
  fireEvent.change(quantite, { target: { value: "6" } })
  for (const date of ["2099-10-11", "2026-09-10"]) {
    stables.toast.mockClear()
    fireEvent.change(screen.getByLabelText("Date"), { target: { value: date } })
    fireEvent.submit(document.querySelector("form")!)
    await waitFor(() => expect(stables.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Date de récolte à corriger" })))
  }
  expect(envois).toHaveLength(0)
})
