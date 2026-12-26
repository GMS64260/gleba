// @vitest-environment jsdom
import { createElement } from "react"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import PaturagePage from "./page"

const toast = vi.fn()
vi.mock("@/components/shell/AppHeader", () => ({ AppHeader: () => null }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast }) }))

const pre = (id: string, nom: string, fourrage: number | null) => ({
  id, nom, surface: 1000, disponibiliteFourragereKgMsHa: fourrage, eauDisponible: true, etatCloture: "bon",
  lots: [], totalTetes: 0, ugb: 0, chargementUgbHa: 0, joursOccupation: null, joursRepos: null, occupeeDepuis: null,
})
const fetchMock = vi.fn<typeof fetch>()
let parcelles: ReturnType<typeof pre>[]
let panne = false

beforeEach(() => {
  toast.mockClear()
  panne = false
  parcelles = [pre("p1", "Pré du bas", 1200), pre("p2", "Pré du haut", 900)]
  fetchMock.mockReset().mockImplementation(async (url, init) => {
    if (panne) throw new TypeError("réseau")
    if (init?.method === "PATCH") {
      const corps = JSON.parse(init.body as string)
      parcelles = parcelles.map((p) => (p.id === corps.parcelleId ? { ...p, ...corps } : p))
      return Response.json({ data: {} })
    }
    if (String(url).startsWith("/api/elevage/paturage")) return Response.json({ data: parcelles, lotsSansParcelle: [] })
    return Response.json({ data: [] })
  })
  vi.stubGlobal("fetch", fetchMock)
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const fourrages = () => screen.getAllByLabelText<HTMLInputElement>(/Fourrage/)
const envois = () => fetchMock.mock.calls.filter(([, i]) => i?.method === "PATCH").map(([, i]) => JSON.parse(i!.body as string))

describe("réglages des paddocks (FB-TECGIB)", () => {
  it("enregistrer un pré garde la saisie en cours sur le voisin", async () => {
    render(createElement(PaturagePage))
    await screen.findByText("Pré du bas")
    fireEvent.change(fourrages()[0], { target: { value: "1500" } })
    fireEvent.change(fourrages()[1], { target: { value: "700" } })
    fireEvent.click(screen.getByRole("button", { name: "Mettre à jour Pré du bas" }))
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "État du paddock mis à jour" })))
    expect(envois()).toEqual([{ parcelleId: "p1", disponibiliteFourragereKgMsHa: 1500 }])
    expect(fourrages().map((c) => c.value)).toEqual(["1500", "700"])
    // Seul le voisin reste à enregistrer.
    expect(screen.getAllByText("Modifications non enregistrées.")).toHaveLength(1)
  })

  it("une coupure garde la saisie et le dit", async () => {
    render(createElement(PaturagePage))
    await screen.findByText("Pré du bas")
    fireEvent.change(fourrages()[0], { target: { value: "1500" } })
    panne = true
    fireEvent.click(screen.getByRole("button", { name: "Mettre à jour Pré du bas" }))
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Paddock non mis à jour" })))
    expect(fourrages()[0].value).toBe("1500")
  })

  it("une lecture en échec ne passe pas pour une ferme sans pré", async () => {
    panne = true
    render(createElement(PaturagePage))
    const alerte = await screen.findByRole("alert")
    expect(alerte.textContent).toMatch(/n'ont pas pu être relues/)
    panne = false
    fireEvent.click(within(alerte).getByRole("button"))
    expect(await screen.findByText("Pré du haut")).toBeTruthy()
  })
})
