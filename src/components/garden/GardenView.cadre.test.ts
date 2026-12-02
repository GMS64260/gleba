// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { createElement } from "react"
import { cleanup, render } from "@testing-library/react"
import { GardenView } from "./GardenView"

// D357 : l'export PNG reprend le cadre (viewBox) du plan. Le nom de la
// planche C, centré sur ses 2 m de large, débordait ce cadre au bord gauche.
const planches = [
  { id: "planche-c-fictive", nom: "QA grille export 360 C", largeur: 2, longueur: 3, posX: 0, posY: 8.5, rotation2D: null, ilot: null, cultures: [] },
]
// Valeurs stables : un tableau neuf à chaque rendu relancerait le cadrage sans fin.
const aucun: never[] = []
const sansNoms = { etiquettes: false }

// Ce nom mesure 10,494 corps en Geist normal (table hmtx de src/app/fonts/GeistVF.woff) ;
// 5 % de plus pour le demi-gras du plan, plus la moitié du contour blanc (0,045 m).
const DEMI_NOM = (10.494 * 0.4 * 1.05) / 2 + 0.045 / 2

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe("plan du jardin — cadre et noms de planche", () => {
  it("contient le nom entier de la planche, à l'écran comme à l'export", () => {
    const { container } = render(createElement(GardenView, { planches, objets: aucun, arbres: aucun, scale: 16 }))
    const [x] = container.querySelector("svg")!.getAttribute("viewBox")!.split(" ").map(Number)
    expect(x).toBeLessThanOrEqual(1 - DEMI_NOM)
  })

  it("garde le même cadre quand le calque des noms est masqué", () => {
    const { container, rerender } = render(createElement(GardenView, { planches, objets: aucun, arbres: aucun, scale: 16 }))
    const avec = container.querySelector("svg")!.getAttribute("viewBox")
    rerender(createElement(GardenView, { planches, objets: aucun, arbres: aucun, scale: 16, layers: sansNoms }))
    expect(container.querySelector("text[data-selection-planche]")).toBeNull()
    expect(container.querySelector("svg")!.getAttribute("viewBox")).toBe(avec)
  })
})
