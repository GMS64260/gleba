// @vitest-environment jsdom
import * as React from "react"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

// Objets stables : un objet neuf à chaque rendu relancerait les chargements.
const m = vi.hoisted(() => ({ toast: vi.fn(), router: { push: vi.fn(), replace: vi.fn() } }))
vi.mock("next/navigation", () => ({ useRouter: () => m.router }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: m.toast }) }))
vi.mock("@/components/shell/AppHeader", () => ({
  AppHeader: () => null,
  PageToolbar: ({ children }: { children: React.ReactNode }) => React.createElement("header", null, children),
}))
vi.mock("@/components/assistant", () => ({ AssistantDialog: () => null, AssistantButton: () => null }))

import PlanchesPage from "./page"

// Une planche sans Type, Sol ni Rétention : le bandeau du terrain incomplet s'affiche.
const planche = {
  id: "planche-fictive", nom: "Planche fictive", largeur: 1.6, longueur: 9, surface: 14.4, ilot: null,
  rotationId: null, rotation: null, type: null, irrigation: null, typeSol: null, retentionEau: null,
  _count: { cultures: 0, fertilisations: 0 },
}

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} })
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    if (url === "/api/planches?pageSize=5000") return Response.json({ data: [planche], total: 1 })
    if (url === "/api/rotations?pageSize=200") return Response.json({ data: [] })
    throw new Error(`Requête inattendue : ${url}`)
  }))
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe("planches — terrain incomplet à 360 px (D371)", () => {
  it("laisse les libellés du bandeau et de la fenêtre de complétion passer à la ligne", async () => {
    render(React.createElement(PlanchesPage))
    const bouton = await screen.findByRole("button", { name: "Compléter toutes les planches en une fois" })
    // jsdom ne mesure pas : on vérifie ce qui permet le retour à la ligne, une
    // fois fusionné avec la hauteur fixe et le `nowrap` du bouton de base.
    const classes = bouton.className.split(" ")
    expect(classes).toEqual(expect.arrayContaining(["h-auto", "whitespace-normal"]))
    expect(classes).not.toContain("h-8")
    expect(classes).not.toContain("whitespace-nowrap")
    // Sans `min-w-0`, le texte du bandeau, élément flex, ne rétrécit pas sous son contenu.
    expect(bouton.parentElement!.className.split(" ")).toContain("min-w-0")

    fireEvent.click(bouton)
    const defauts = await screen.findByRole("button", { name: "Appliquer les défauts aux cellules vides" })
    expect(defauts.parentElement!.className.split(" ")).toEqual(expect.arrayContaining(["flex", "flex-wrap"]))
  })
})
