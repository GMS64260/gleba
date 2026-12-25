// @vitest-environment jsdom

import * as React from "react"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const m = vi.hoisted(() => ({ toast: vi.fn() }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: m.toast }) }))
// La carte Leaflet ne se monte pas ici : seul compte ce qui entoure le contour.
vi.mock("next/dynamic", () => ({ default: () => ({ children }: { children?: React.ReactNode }) => React.createElement("div", null, children) }))

import ParcellesPage from "./page"

const geometry = JSON.stringify({ type: "Polygon", coordinates: [[[0.72, 45.19], [0.721, 45.19], [0.721, 45.191], [0.72, 45.19]]] })
const parcelle = {
  id: "parc-1", nom: "Champ nord", surface: 0.04, couches: [], usage: "culture", typeSol: null, geometry,
  centroidLat: 45.19, centroidLng: 0.72, _count: { planches: 0, arbres: 0, lotsAnimaux: 0 },
}
let lecture: () => Response
let modifications: number

beforeEach(() => {
  vi.clearAllMocks()
  modifications = 0
  lecture = () => Response.json([parcelle])
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} })
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === "PUT") { modifications += 1; return Response.json(parcelle) }
    if (url === "/api/parcelles") return lecture()
    throw new Error(`Requête inattendue : ${url}`)
  }))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe("Parcelles", () => {
  it("une lecture en échec n'est pas une ferme sans parcelle", async () => {
    lecture = () => Response.json({ error: "Erreur" }, { status: 500 })
    render(React.createElement(ParcellesPage))
    expect((await screen.findAllByText(/n'ont pas pu être chargées/)).length).toBeGreaterThan(0)
    expect(document.body.textContent).not.toContain("Aucune parcelle trouvée")
    expect(document.body.textContent).not.toContain("0 parcelle")
  })

  it("donne le total des petites parcelles en m², comme la liste", async () => {
    render(React.createElement(ParcellesPage))
    await screen.findAllByText("Champ nord")
    expect(screen.getByText(/1 parcelle/).textContent).toContain("400 m² au total")
  })

  it("ne ferme pas la fiche en perdant des sommets déplacés mais pas validés", async () => {
    render(React.createElement(ParcellesPage))
    fireEvent.click(await screen.findByRole("button", { name: "Modifier Champ nord" }))
    fireEvent.click(await screen.findByRole("button", { name: /Sommets/ }))
    fireEvent.click(screen.getByRole("button", { name: "Modifier" }))
    await waitFor(() => expect(m.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Contour non validé" })))
    expect(screen.getByLabelText("Nom de la parcelle")).toBeTruthy()
    expect(modifications).toBe(0)
  })

  it("laisse abandonner un nouveau tracé, puis enregistrer la fiche", async () => {
    render(React.createElement(ParcellesPage))
    fireEvent.click(await screen.findByRole("button", { name: "Modifier Champ nord" }))
    fireEvent.click(await screen.findByRole("button", { name: "Redessiner" }))
    fireEvent.change(screen.getByLabelText("Nom de la parcelle"), { target: { value: "Champ sud" } })
    fireEvent.click(screen.getByRole("button", { name: "Modifier" }))
    expect(modifications).toBe(0)
    const carte = screen.getByText(/dessiner le contour\.\.\./).parentElement!
    fireEvent.click(within(carte).getByRole("button", { name: "Annuler" }))
    fireEvent.click(screen.getByRole("button", { name: "Modifier" }))
    await waitFor(() => expect(modifications).toBe(1))
  })
})
