// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { createElement } from "react"
import { cleanup, render, waitFor } from "@testing-library/react"

// Objet stable : un objet neuf à chaque rendu relancerait le cadrage.
const stables = vi.hoisted(() => ({ fond: { fond: null, loading: false } }))
vi.mock("@/hooks/use-fond-plan", () => ({ useFondPlan: () => stables.fond }))

import { PlanVivant } from "./PlanVivant"

// Deux planches de 0,8 × 10 m aux bords du plan, au nom plus long qu'elles.
// La tuile masque les noms et cadre le plan sur ses seules planches : le plan
// ne doit pas déborder la boîte qu'elle lui donne (contre-relecture de D357).
const planches = [
  { id: "planche-nord-fictive", nom: "Planche nord des tomates", largeur: 0.8, longueur: 10, posX: 0, posY: 0, rotation2D: null, ilot: null, cultures: [] },
  { id: "planche-sud-fictive", nom: "Planche sud des courges", largeur: 0.8, longueur: 10, posX: 18, posY: 0, rotation2D: null, ilot: null, cultures: [] },
]

let arbres: unknown[]

beforeEach(() => {
  arbres = []
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} })
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    if (url === "/api/jardin") return Response.json(planches)
    if (url === "/api/arbres") return Response.json(arbres)
    if (url === "/api/objets-jardin") return Response.json([])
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
    const { container } = render(createElement(PlanVivant))
    const svg = await waitFor(() => {
      const trouve = container.querySelector("svg")
      expect(trouve).not.toBeNull()
      return trouve!
    })
    const boite = svg.closest("div[style]") as HTMLElement
    // 1 px de jeu : la boîte est arrondie au pixel inférieur.
    expect(Number(svg.getAttribute("width"))).toBeLessThanOrEqual(parseFloat(boite.style.width) + 1)
    expect(svg.getAttribute("viewBox")!.split(" ").slice(0, 1)).toEqual(["-1"])
  })

  it("garde le plan dans sa boîte avec un jeune arbre au bord, sa projection adulte étant masquée", async () => {
    // 1 m d'envergure aujourd'hui, 6 m adulte (étalement du catalogue).
    arbres = [{ id: 1, nom: "Pommier fictif", type: "fruitier", espece: null, variete: null, posX: 19, posY: 5, envergure: 1, especeEtalement: 6, couleur: null }]
    const { container } = render(createElement(PlanVivant))
    const svg = await waitFor(() => {
      const trouve = container.querySelector("svg")
      expect(trouve).not.toBeNull()
      return trouve!
    })
    const boite = svg.closest("div[style]") as HTMLElement
    expect(Number(svg.getAttribute("width"))).toBeLessThanOrEqual(parseFloat(boite.style.width) + 1)
  })
})
