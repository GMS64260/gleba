// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { useAnnulationPlan } from "./use-annulation-plan"

type Plan = { planches: { id: string; posX: number }[]; objets: { id: number }[]; arbres: { id: number }[] }
const plan = (a: number, b: number): Plan => ({ planches: [{ id: "A", posX: a }, { id: "B", posX: b }], objets: [], arbres: [] })
const pointeur = (type: string) => act(() => { window.dispatchEvent(new Event(type)) })
const attendre = (ms: number) => act(() => { vi.advanceTimersByTime(ms) })
const touche = (cible: EventTarget, init: KeyboardEventInit) => act(() => { cible.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ctrlKey: true, ...init })) })

function monter(depart: Plan, options: { actif?: boolean } = {}) {
  const courant = { plan: depart }
  const rendu = renderHook(({ cle }) => useAnnulationPlan({ lire: () => courant.plan, ecrire: (p: Plan) => { courant.plan = p }, actif: options.actif ?? true, cle }), { initialProps: { cle: "p1|2027" } })
  const bouger = (suivant: Plan) => act(() => { rendu.result.current.noter(); courant.plan = suivant })
  return { courant, rendu, bouger, places: () => courant.plan.planches.map((p) => p.posX) }
}

describe("annuler et rétablir sur le plan", () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { cleanup(); vi.useRealTimers() })

  it("un glissement, pause comprise, s'annule d'un coup", () => {
    const { rendu, bouger, places } = monter(plan(0, 0))
    pointeur("pointerdown"); bouger(plan(1, 0)); attendre(2000); bouger(plan(3, 0))
    expect(rendu.result.current.annuler).toBeNull()
    pointeur("pointerup"); attendre(600)
    act(() => rendu.result.current.annuler!())
    expect(places()).toEqual([0, 0])
    act(() => rendu.result.current.retablir!())
    expect(places()).toEqual([3, 0])
  })

  it("deux glissements rapprochés s'annulent l'un après l'autre", () => {
    const { rendu, bouger, places } = monter(plan(0, 0))
    pointeur("pointerdown"); bouger(plan(3, 0)); pointeur("pointerup"); attendre(100)
    pointeur("pointerdown"); bouger(plan(3, 5)); pointeur("pointerup"); attendre(600)
    act(() => rendu.result.current.annuler!())
    expect(places()).toEqual([3, 0])
    act(() => rendu.result.current.annuler!())
    expect(places()).toEqual([0, 0])
    expect(rendu.result.current.annuler).toBeNull()
  })

  it("Ctrl+Z annule, sauf dans un champ de texte ou un dialogue", () => {
    const { bouger, places } = monter(plan(0, 0))
    bouger(plan(3, 0)); attendre(600)
    document.body.innerHTML = '<input id="nom"><div role="dialog"><button id="ok"></button></div>'
    touche(document.getElementById("nom")!, { key: "z" }); touche(document.getElementById("ok")!, { key: "z" })
    expect(places()).toEqual([3, 0])
    touche(document.body, { key: "z" })
    expect(places()).toEqual([0, 0])
    touche(document.body, { key: "Z", shiftKey: true })
    expect(places()).toEqual([3, 0])
  })

  it("oublie tout en changeant de parcelle, et ne propose rien en consultation", () => {
    const { rendu, bouger } = monter(plan(0, 0))
    bouger(plan(3, 0)); attendre(600)
    expect(rendu.result.current.annuler).not.toBeNull()
    rendu.rerender({ cle: "p2|2027" })
    expect(rendu.result.current.annuler).toBeNull()
    const lecture = monter(plan(0, 0), { actif: false })
    lecture.bouger(plan(3, 0)); attendre(600)
    expect(lecture.rendu.result.current.annuler).toBeNull()
  })
})
