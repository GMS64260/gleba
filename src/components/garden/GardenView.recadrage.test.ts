// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { createElement } from "react"
import { cleanup, render } from "@testing-library/react"
import { GardenView } from "./GardenView"

// D384 : glisser le plan fait défiler son conteneur ; « Recentrer » remettait
// l'échelle mais laissait le défilement, donc le haut de la planche hors champ.
const planche = {
  id: "planche-longue", nom: "Planche longue fictive", largeur: 1.2, longueur: 60,
  posX: 0, posY: 0.5, rotation2D: null, ilot: null, cultures: [],
}

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

// Tableaux stables, comme ceux de la page : un tableau neuf à chaque rendu
// relancerait sans fin le calcul du cadrage.
const planches = [planche]
const aucun: never[] = []

function vue(scale: number, recadrage: number) {
  return createElement(GardenView, { planches, objets: aucun, arbres: aucun, scale, recadrage })
}

describe("plan du jardin — Recentrer", () => {
  it("garde le défilement au zoom et le remet au cadrage d'ouverture à chaque recadrage", () => {
    const { container, rerender } = render(vue(16, 0))
    const defilement = container.querySelector("svg")!.parentElement!
    defilement.scrollTop = 200
    defilement.scrollLeft = 30

    rerender(vue(21, 0))
    expect([defilement.scrollTop, defilement.scrollLeft]).toEqual([200, 30])

    rerender(vue(16, 1))
    expect([defilement.scrollTop, defilement.scrollLeft]).toEqual([0, 0])
  })
})
