// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { createElement } from "react"
import { cleanup, render } from "@testing-library/react"
import { GardenView } from "./GardenView"

// D357 : l'export PNG reprend le cadre (viewBox) du plan. Le nom de la
// planche C, centré sur ses 2 m de large, débordait ce cadre au bord gauche.
const planche = { id: "planche-c-fictive", nom: "QA grille export 360 C", largeur: 2, longueur: 3, posX: 0, posY: 8.5, rotation2D: null, ilot: null, cultures: [] }
// Valeurs stables : un tableau neuf à chaque rendu relancerait le cadrage sans fin.
const planches = [planche]
const enCapitales = [{ ...planche, nom: "PLANCHE NORD WWW" }]
const aucun: never[] = []
const sansNoms = { etiquettes: false }

// Demi-largeur du nom à l'écran : largeur mesurée dans Chromium en Geist
// demi-gras (en corps, ici 0,4 m), 3 % de jeu pour le rendu, plus la moitié
// du contour blanc (0,045 m).
const demiNom = (corps: number) => (corps * 0.4 * 1.03) / 2 + 0.045 / 2

function bordGauche(container: HTMLElement) {
  return Number(container.querySelector("svg")!.getAttribute("viewBox")!.split(" ")[0])
}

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
    expect(bordGauche(container)).toBeLessThanOrEqual(1 - demiNom(10.76))
  })

  it("contient aussi un nom en capitales larges", () => {
    const { container } = render(createElement(GardenView, { planches: enCapitales, objets: aucun, arbres: aucun, scale: 16 }))
    expect(bordGauche(container)).toBeLessThanOrEqual(1 - demiNom(11.01))
  })

  it("ne compte pas les noms masqués : la tuile Plan de l'accueil cadre sur les seules planches", () => {
    const { container, rerender } = render(createElement(GardenView, { planches, objets: aucun, arbres: aucun, scale: 16 }))
    expect(bordGauche(container)).toBeLessThan(-1)
    rerender(createElement(GardenView, { planches, objets: aucun, arbres: aucun, scale: 16, layers: sansNoms }))
    expect(container.querySelector("text[data-selection-planche]")).toBeNull()
    // Marge d'un mètre autour de la planche posée en X = 0.
    expect(bordGauche(container)).toBe(-1)
  })
})
