// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { createElement } from "react"
import { cleanup, render, waitFor } from "@testing-library/react"

// Objet stable : un objet neuf à chaque rendu relancerait le cadrage.
const stables = vi.hoisted(() => ({ fond: { fond: null, loading: false } }))
vi.mock("@/hooks/use-fond-plan", () => ({ useFondPlan: () => stables.fond }))

import type { PlanVignetteDonnees } from "@/lib/accueil/types"
import { PlanVivant } from "./PlanVivant"

// Deux planches de 0,8 × 10 m aux bords du plan, au nom plus long qu'elles.
// La tuile masque les noms et cadre le plan sur ses seules planches : le plan
// ne doit pas déborder la boîte qu'elle lui donne (contre-relecture de D357).
const planches = [
  { id: "planche-nord-fictive", nom: "Planche nord des tomates", largeur: 0.8, longueur: 10, posX: 0, posY: 0, rotation2D: null, ilot: null, cultures: [] },
  { id: "planche-sud-fictive", nom: "Planche sud des courges", largeur: 0.8, longueur: 10, posX: 18, posY: 0, rotation2D: null, ilot: null, cultures: [] },
]

const plan: PlanVignetteDonnees = {
  planches: planches.map(p => ({ ...p, rotation2D: 0, etat: "libre" })),
  arbres: [], objets: [],
}

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} })
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    if (url === "/api/jardin") return Response.json(planches)
    if (url === "/api/user/preferences") return Response.json({ gardenSettings: { plancheColor: "#2563eb" } })
    throw new Error(`Requête inattendue : ${url}`)
  }))
  // jsdom ne met rien en page : la tuile mesure 400 × 300 px.
  Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get: () => 400 })
  Object.defineProperty(HTMLElement.prototype, "clientHeight", { configurable: true, get: () => 300 })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  Reflect.deleteProperty(HTMLElement.prototype, "clientWidth")
  Reflect.deleteProperty(HTMLElement.prototype, "clientHeight")
})

describe("tuile Plan de l'accueil", () => {
  it("garde le plan dans sa boîte quand des noms de planche dépassent du plan", async () => {
    const { container } = render(createElement(PlanVivant, { plan }))
    await waitFor(() => expect(container.querySelector("svg")?.getAttribute("width")).toBe("400"))
    const svg = container.querySelector("svg")!
    expect(svg.getAttribute("height")).toBe("300")
    expect(svg.getAttribute("viewBox")?.split(" ").map(Number)).toEqual([-1, -1, expect.closeTo(20.8), 12])
    expect(svg.querySelector("[data-selection-planche]")).toBeNull()
  })

  it("cadre un verger éloigné sans réserver de place à l'origine ni recharger les fiches", async () => {
    const arbres = [{ id: 1, posX: 80, posY: 45, envergure: 1, especeEtalement: 6 }]
    const { container } = render(createElement(PlanVivant, { plan: { planches: [], arbres, objets: [] } }))
    await waitFor(() => expect(container.querySelector("svg")?.getAttribute("viewBox")).toBe("78.5 43.5 3 3"))
    expect(container.querySelector("[data-arbre-id]")).not.toBeNull()
    expect(fetch).not.toHaveBeenCalledWith("/api/jardin", expect.anything())
  })

  it("conserve l'emprise horizontale d'une planche tournée et sa position calculée côté accueil", async () => {
    const tournee = { ...plan.planches[0], posX: 50, posY: 40, largeur: 1, rotation2D: 90 }
    const { container } = render(createElement(PlanVivant, { plan: { ...plan, planches: [tournee] } }))
    await waitFor(() => {
      const cadre = container.querySelector("svg")?.getAttribute("viewBox")?.split(" ").map(Number)
      expect(cadre).toEqual([44.5, 43.5, 12, 3])
    })
    expect(vi.mocked(fetch).mock.calls.filter(([url]) => url === "/api/jardin")).toHaveLength(1)
  })

  it("peint les planches de la couleur réglée pour le plan, comme le plan lui-même", async () => {
    const { container } = render(createElement(PlanVivant, { plan }))
    await waitFor(() => expect(container.querySelectorAll('rect[fill="#2563eb"]')).toHaveLength(2))
    expect(container.querySelector('rect[fill="#8B5A2B"]')).toBeNull()
  })
})
