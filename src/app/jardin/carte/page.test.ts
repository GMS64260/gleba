// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { Fragment, createElement, type ReactNode } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams() }))
// La carte Leaflet et ses outils ne se montent pas sous jsdom : seul l'éditeur
// de tracé est représenté, par un bouton qui rend le tracé corrigé.
const TRACE_CORRIGE = JSON.stringify({ type: "Polygon", coordinates: [[[2.44, 44.93], [2.46, 44.93], [2.46, 44.95], [2.44, 44.93]]] })
vi.mock("next/dynamic", () => ({
  default: () => ({ children, isEditing, onEditComplete }: { children?: ReactNode; isEditing?: boolean; onEditComplete?: (g: string) => void }) =>
    createElement(Fragment, null, children, isEditing && onEditComplete
      ? createElement("button", { type: "button", onClick: () => onEditComplete(TRACE_CORRIGE) }, "Rendre le tracé corrigé") : null),
}))
// `toast` doit garder son identité : le chargement des parcelles en dépend.
const toast = vi.hoisted(() => vi.fn())
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast }) }))

import CartePage from "./page"

const parcelle = {
  id: "parcelle-fictive",
  nom: "Parcelle témoin",
  geometry: JSON.stringify({ type: "Polygon", coordinates: [[[2.44, 44.93], [2.45, 44.93], [2.45, 44.94], [2.44, 44.93]]] }),
  surface: 1200,
  couches: [],
}

beforeEach(() => {
  window.matchMedia = vi.fn().mockReturnValue({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() })
  vi.stubGlobal("fetch", vi.fn(async (url: RequestInfo | URL) => {
    if (String(url) === "/api/carte") return Response.json([parcelle])
    return new Response(null, { status: 404 })
  }))
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe("carte des parcelles sur téléphone", () => {
  it("masque la fiche pendant l'édition du tracé pour laisser les sommets recevoir le geste", async () => {
    render(createElement(CartePage))
    fireEvent.click(await screen.findByText("Parcelle témoin"))

    const fiche = () => screen.getByText("Modifier la parcelle").closest("div.absolute")
    expect(fiche()?.className).not.toContain("max-md:hidden")

    fireEvent.click(screen.getByRole("button", { name: /Modifier le tracé/ }))
    // La fiche reste montée (saisie gardée), seulement masquée sous 768 px.
    expect(fiche()?.className).toContain("max-md:hidden")
    expect(screen.getByRole("button", { name: /Valider/ })).toBeTruthy()

    fireEvent.click(screen.getByRole("button", { name: /Annuler/ }))
    expect(fiche()?.className).not.toContain("max-md:hidden")
  })

  it("la masque aussi pendant le déplacement de la parcelle", async () => {
    render(createElement(CartePage))
    fireEvent.click(await screen.findByText("Parcelle témoin"))
    fireEvent.click(screen.getByRole("button", { name: /Déplacer/ }))
    expect(screen.getByText("Modifier la parcelle").closest("div.absolute")?.className).toContain("max-md:hidden")
  })
})

describe("carte des parcelles : échecs dits", () => {
  it("une liste non lue ne passe pas pour une ferme sans parcelle", async () => {
    let panne = true
    vi.mocked(fetch).mockImplementation(async (url) => {
      if (String(url) !== "/api/carte") return new Response(null, { status: 404 })
      return panne ? Response.json({ error: "Panne fictive" }, { status: 503 }) : Response.json([parcelle])
    })
    render(createElement(CartePage))
    expect((await screen.findByRole("alert")).textContent).toContain("Impossible de charger vos parcelles")
    expect(screen.queryByText(/Aucune parcelle/)).toBeNull()
    expect(screen.queryByText("0 parcelle")).toBeNull()
    panne = false
    fireEvent.click(screen.getByRole("button", { name: "Réessayer" }))
    expect(await screen.findByText("Parcelle témoin")).toBeTruthy()
    expect(screen.queryByRole("alert")).toBeNull()
  })

  it("un tracé refusé reste à l'écran et se valide de nouveau", async () => {
    let refuser = true
    vi.mocked(fetch).mockImplementation(async (url, options) => {
      if (options?.method === "PUT") return refuser ? Response.json({ error: "Le contour se croise." }, { status: 400 }) : Response.json(parcelle)
      return String(url) === "/api/carte" ? Response.json([parcelle]) : new Response(null, { status: 404 })
    })
    render(createElement(CartePage))
    fireEvent.click(await screen.findByText("Parcelle témoin"))
    fireEvent.click(screen.getByRole("button", { name: /Modifier le tracé/ }))
    fireEvent.click(screen.getByRole("button", { name: "Rendre le tracé corrigé" }))
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ variant: "destructive", description: expect.stringContaining("Le contour se croise.") })))
    // Toujours en édition : le travail n'est pas à refaire.
    expect(screen.getByRole("button", { name: /Valider/ })).toBeTruthy()
    refuser = false
    fireEvent.click(screen.getByRole("button", { name: "Rendre le tracé corrigé" }))
    await waitFor(() => expect(screen.queryByRole("button", { name: /Valider/ })).toBeNull())
  })
})
