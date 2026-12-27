// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { createElement } from "react"
import { cleanup, fireEvent, render } from "@testing-library/react"
import { GardenView, type SelectionItem } from "./GardenView"

// Un plan couvert de planches ne laisse presque pas de fond à toucher : le
// défilement partait d'une planche et la déplaçait, enregistrée une seconde après.
const planche = { id: "planche-fictive", nom: "Planche fictive", largeur: 2, longueur: 10, posX: 3, posY: 4, rotation2D: 0, ilot: null, cultures: [] }
const planches = [planche]
const aucun: never[] = []
const element: SelectionItem = { type: "planche", id: planche.id }

/** jsdom n'a ni évènement de pointeur ni repère SVG : 16 px valent 1 m. */
class PointeurFictif extends MouseEvent {
  pointerId: number
  pointerType: string
  constructor(type: string, init: PointerEventInit = {}) {
    super(type, init)
    this.pointerId = init.pointerId ?? 1
    this.pointerType = init.pointerType ?? "mouse"
  }
}
const repere = SVGElement.prototype as unknown as Record<string, unknown>

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} })
  Object.assign(document.defaultView!, { PointerEvent: PointeurFictif })
  repere.createSVGPoint = () => ({ x: 0, y: 0, matrixTransform() { return { x: this.x / 16, y: this.y / 16 } } })
  repere.getScreenCTM = () => ({ inverse: () => null })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  delete repere.createSVGPoint
  delete repere.getScreenCTM
  Reflect.deleteProperty(document.defaultView!, "PointerEvent")
})

function ouvrir(selection: SelectionItem[]) {
  const deplacer = vi.fn(), selectionner = vi.fn(), activer = vi.fn()
  const { container } = render(createElement(GardenView, {
    planches, objets: aucun, arbres: aucun, scale: 16, editable: true, selection,
    onSelectionChange: selectionner, onSelectionActivate: activer, onPlancheMove: deplacer,
  }))
  const corps = container.querySelector('g[filter="url(#garden-soft-shadow)"]')!
  const defilement = container.querySelector("svg")!.parentElement!
  const glisser = (pointerType: string, dx: number, dy: number) => {
    const p = { pointerId: 1, pointerType, bubbles: true }
    fireEvent.pointerDown(corps, { ...p, clientX: 80, clientY: 160 })
    fireEvent.pointerMove(corps, { ...p, clientX: 80 + dx, clientY: 160 + dy })
    fireEvent.pointerMove(corps, { ...p, clientX: 80 + dx, clientY: 160 + dy })
    fireEvent.pointerUp(corps, { ...p, clientX: 80 + dx, clientY: 160 + dy })
  }
  return { deplacer, selectionner, activer, defilement, glisser }
}

describe("plan du jardin au doigt", () => {
  it("un glissement parti d'une planche non sélectionnée fait défiler le plan sans la déplacer", () => {
    const { deplacer, defilement, glisser } = ouvrir([])
    glisser("touch", 0, -80)
    expect(deplacer).not.toHaveBeenCalled()
    expect(defilement.scrollTop).toBe(80)
  })

  it("un appui sélectionne la planche et ouvre sa fiche", () => {
    const { selectionner, activer, deplacer, glisser } = ouvrir([])
    glisser("touch", 2, 1)
    expect(selectionner).toHaveBeenLastCalledWith([element])
    expect(activer).toHaveBeenCalledWith([element])
    expect(deplacer).not.toHaveBeenCalled()
  })

  it("une planche déjà sélectionnée se déplace au doigt", () => {
    const { deplacer, glisser } = ouvrir([element])
    glisser("touch", 0, 32)
    expect(deplacer).toHaveBeenLastCalledWith(planche.id, 3, 6)
  })

  it("à la souris, rien ne change : la planche se glisse directement", () => {
    const { deplacer, glisser } = ouvrir([])
    glisser("mouse", 0, 32)
    expect(deplacer).toHaveBeenLastCalledWith(planche.id, 3, 6)
  })
})
