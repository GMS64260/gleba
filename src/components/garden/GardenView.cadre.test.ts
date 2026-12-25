// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { createElement } from "react"
import { cleanup, fireEvent, render } from "@testing-library/react"
import { GardenView } from "./GardenView"

// D357 : l'export PNG reprend le cadre (viewBox) du plan. Le nom de la
// planche C, centré sur ses 2 m de large, débordait ce cadre au bord gauche.
const planche = { id: "planche-c-fictive", nom: "QA grille export 360 C", largeur: 2, longueur: 3, posX: 0, posY: 8.5, rotation2D: null, ilot: null, cultures: [] }
// Valeurs stables : un tableau neuf à chaque rendu relancerait le cadrage sans fin.
const planches = [planche]
const enCapitales = [{ ...planche, nom: "PLANCHE NORD WWW" }]
const aucun: never[] = []
// Jeune arbre à droite : 1 m d'envergure aujourd'hui, 6 m adulte (catalogue).
const arbreJeune = [{ id: 1, nom: "Pommier fictif", type: "fruitier", espece: null, variete: null, posX: 10, posY: 4, envergure: 1, especeEtalement: 6, couleur: null }]
const sansNomsNiProjection = { etiquettes: false, projectionAdulte: false }

// Demi-largeur du nom à l'écran : largeur mesurée dans Chromium en Geist
// demi-gras (en corps, ici 0,4 m), 3 % de jeu pour le rendu, plus la moitié
// du contour blanc (0,045 m).
const demiNom = (corps: number) => (corps * 0.4 * 1.03) / 2 + 0.045 / 2

function cadre(container: HTMLElement) {
  const [x, y, w, h] = container.querySelector("svg")!.getAttribute("viewBox")!.split(" ").map(Number)
  return { x, y, w, h }
}
const bordGauche = (container: HTMLElement) => cadre(container).x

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

  it("ne bouge pas quand on masque les noms ou la projection adulte : le plan ne saute pas", () => {
    const { container, rerender } = render(createElement(GardenView, { planches, objets: aucun, arbres: arbreJeune, scale: 16 }))
    const avant = cadre(container)
    // Le nom déborde à gauche, la projection adulte à droite.
    expect(avant.x).toBeLessThan(-1)
    expect(avant.x + avant.w).toBe(14)
    rerender(createElement(GardenView, { planches, objets: aucun, arbres: arbreJeune, scale: 16, layers: sansNomsNiProjection }))
    expect(container.querySelector("[data-selection-planche]")).toBeNull()
    expect(cadre(container)).toEqual(avant)
  })

  it("cadre la tuile Plan de l'accueil sur ce qu'elle affiche, sans noms ni projection adulte", () => {
    const { container } = render(createElement(GardenView, { planches, objets: aucun, arbres: arbreJeune, scale: 16, layers: sansNomsNiProjection, cadreAffichageSeul: true }))
    const { x, w } = cadre(container)
    // Marge d'un mètre autour de la planche posée en X = 0 et de l'arbre
    // d'aujourd'hui (rayon 0,5 m en X = 10), comme la boîte de la tuile.
    expect(x).toBe(-1)
    expect(x + w).toBe(11.5)
  })

  it("garde une seule cible par rang, utilisable au clavier et au pointeur sans déplacer la planche", () => {
    const activer = vi.fn()
    const deplacer = vi.fn()
    const selectionner = vi.fn()
    const { getByRole } = render(createElement(GardenView, {
      planches, objets: aucun, arbres: aucun, editable: true, onSelectionChange: selectionner,
      onSelectionActivate: activer, onPlancheMove: deplacer,
    }))
    const etiquette = getByRole("button", { name: "Détails de la planche QA grille export 360 C" })
    expect(etiquette.tagName).toBe("g")
    expect(etiquette.getAttribute("tabindex")).toBe("0")
    expect(etiquette.querySelector("rect")?.getAttribute("vector-effect")).toBe("non-scaling-stroke")
    fireEvent.pointerDown(etiquette)
    expect(selectionner).toHaveBeenCalledWith([{ type: "planche", id: planche.id }])
    fireEvent.pointerUp(etiquette)
    fireEvent.keyDown(etiquette, { key: "Enter" })
    fireEvent.keyDown(etiquette, { key: " " })
    expect(activer).toHaveBeenCalledWith([{ type: "planche", id: planche.id }])
    expect(deplacer).not.toHaveBeenCalled()
  })
})
