// @vitest-environment jsdom
import { createElement } from "react"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { RationSubTab } from "./RationSubTab"

const toast = vi.fn()
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast }) }))
vi.mock("@/hooks/use-devise", () => ({ useDevise: () => "EUR" }))

const aliment = (a: object) => ({ ufl: null, pdin: null, pdie: null, uel: null, prix: null, energie: null, proteines: null, ...a })
const fetchMock = vi.fn<typeof fetch>()

beforeEach(() => {
  toast.mockClear()
  fetchMock.mockReset().mockImplementation(async (url) => {
    if (url === "/api/elevage/aliments") return Response.json({ data: [
      aliment({ id: "foin", nom: "Foin", ufl: 0.6, pdin: 52, pdie: 84, prix: 0.2 }),
      aliment({ id: "ponte", nom: "Aliment pondeuses", energie: 2750, proteines: 17, prix: 0.45 }),
      aliment({ id: "orge", nom: "Orge", ufl: 1, pdin: 70, pdie: 90, proteines: 11, prix: 0.3 }),
    ] })
    return Response.json({ data: [] })
  })
  vi.stubGlobal("fetch", fetchMock)
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

async function volaille() {
  render(createElement(RationSubTab))
  await screen.findByText("Foin")
  fireEvent.change(screen.getByLabelText("Catégorie nutritionnelle"), { target: { value: "volaille" } })
}

describe("calculateur de ration", () => {
  it("le poids de la chèvre ne sert pas à la poule (FB-0U3KFS)", async () => {
    await volaille()
    const poids = screen.getByLabelText<HTMLInputElement>("Poids vif (kg)")
    expect(poids.value).toBe("")
    expect(screen.getByText(/Indiquez le poids vif/)).toBeTruthy()
    expect(screen.queryByText(/kg d’aliment/)).toBeNull()

    fireEvent.change(screen.getByPlaceholderText(/^Nom/), { target: { value: "Pondeuses" } })
    fireEvent.click(screen.getByRole("button", { name: /^Enregistrer/ }))
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Poids vif requis" })))
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(0)
  })

  it("l'aliment pour pondeuses est proposé, et une énergie inconnue se dit (FB-B5YHNA)", async () => {
    await volaille()
    fireEvent.change(screen.getByLabelText("Poids vif (kg)"), { target: { value: "2,2" } })
    expect(screen.getByText("Aliment pondeuses")).toBeTruthy()
    expect(screen.queryByText("Foin")).toBeNull()
    fireEvent.change(screen.getByLabelText("Quantité de Orge en kg"), { target: { value: "1" } })
    expect(await screen.findByText("Incomplet")).toBeTruthy()
    expect(screen.getByText("énergie : Orge")).toBeTruthy()
    expect(screen.getByText(/% des besoins/)).toBeTruthy() // les protéines, elles, sont connues
  })
})
