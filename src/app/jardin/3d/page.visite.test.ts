// @vitest-environment jsdom
import { createElement } from "react"
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams() }))
vi.mock("@/hooks/use-fond-plan", () => ({ useFondPlan: () => ({ fond: null, loading: false }) }))
vi.mock("@/hooks/use-exploitation", () => ({ useExploitation: () => ({ contexte: { tenantId: "ferme" }, peutEcrire: true }) }))
vi.mock("@/hooks/use-acces-service", () => ({ useAccesService: () => ({ acces: { meteo: false } }) }))
vi.mock("@/components/garden/garden3d", () => ({
  Garden3DView: ({ data, visite, onVisite, onSelectPlanche }: Garden3DViewProps) => createElement("div", { "data-testid": "scene", "data-visite": JSON.stringify(visite) },
    ...data.planches.map(p => createElement("button", { key: p.id, onClick: () => onSelectPlanche?.(p) }, `Toucher ${p.nom}`)),
    ...data.objets.map(o => createElement("button", { key: o.id, onClick: () => onVisite?.(o) }, `Toucher ${o.nom ?? o.type}`))),
}))

import Jardin3DPage from "./page"
import type { Garden3DViewProps } from "@/components/garden/garden3d"

const objet = (id: number, type: string, nom: string | null, posX: number) => ({ id, nom, type, largeur: 8, longueur: 12, posX, posY: 0, rotation2D: 0, couleur: null })
const planche = (id: string, posX: number, type?: string) => ({ id, nom: id.toUpperCase(), largeur: 1, longueur: 10, posX, posY: 1, type, cultures: [] })
let objets: unknown[], planches: unknown[]

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(2026, 5, 10, 10), toFake: ["Date"] })
  localStorage.clear()
  objets = [objet(1, "serre", null, 0), objet(2, "batiment", "Hangar", 30)]
  planches = [planche("a1", 2), planche("a2", 5), planche("c1", 20), planche("t1", 50, "Tunnel")]
  Element.prototype.scrollIntoView = vi.fn()
  Element.prototype.hasPointerCapture = vi.fn(() => false)
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} })
  vi.stubGlobal("fetch", vi.fn(async (url: string) => Response.json(url.startsWith("/api/jardin?") ? planches : url.startsWith("/api/objets-jardin") ? objets : [])))
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

async function ouvrir() {
  render(createElement(Jardin3DPage))
  for (let i = 0; i < 6; i++) await act(() => new Promise<void>(resolve => { setImmediate(resolve) }))
}
const appuyer = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }))
const visite = () => JSON.parse(screen.getByTestId("scene").getAttribute("data-visite")!)
const pastille = () => screen.queryByText(/^Vue en coupe/)?.textContent ?? null
const fiche = () => screen.queryByRole("complementary", { name: "Fiche de la planche" })
const echap = (ou: Element = document.body) => fireEvent.keyDown(ou, { key: "Escape" })
const liste = () => screen.getByRole("combobox", { name: /^Choisir/ })
function choisir(name: string | RegExp) {
  fireEvent.keyDown(liste(), { key: "Enter" })
  fireEvent.keyDown(screen.getByRole("option", { name }), { key: "Enter" })
}

describe("entrer dans une serre ou un bâtiment", () => {
  it("un clic l'ouvre et l'annonce, « Refermer » ramène la vue d'avant", async () => {
    await ouvrir()
    expect(pastille()).toBeNull()
    appuyer("Toucher Hangar")
    expect(visite()).toEqual({ objet: 2, trajet: true })
    expect(pastille()).toBe("Vue en coupe\u00a0: Hangar")
    expect(liste().textContent).toBe("Hangar")
    appuyer("Refermer")
    expect(visite()).toEqual({ objet: null, trajet: true })
    expect(pastille()).toBeNull()
  })

  it("une planche touchée dans sa serre l'ouvre avec sa fiche ; Échap ferme l'une, puis l'autre", async () => {
    await ouvrir()
    appuyer("Toucher A1")
    expect(visite()).toEqual({ objet: 1, planche: "a1", trajet: true })
    expect(fiche()).not.toBeNull()
    echap(within(fiche()!).getAllByRole("button")[0])
    expect(fiche()).toBeNull()
    expect(pastille()).toBe("Vue en coupe\u00a0: Serre 8\u00a0×\u00a012\u00a0m")
    echap()
    expect(visite()).toEqual({ objet: null, trajet: true })
    expect(pastille()).toBeNull()
  })

  it("Échap frappé hors de la fiche la ferme d'abord, lui aussi", async () => {
    await ouvrir()
    appuyer("Toucher A1")
    echap()
    expect(fiche()).toBeNull()
    expect(pastille()).not.toBeNull()
  })

  it("la fiche fermée laisse la serre ouverte, mais referme l'abri d'une seule planche", async () => {
    await ouvrir()
    appuyer("Toucher A1")
    fireEvent.click(within(fiche()!).getByRole("button", { name: /^Fermer/ }))
    expect(visite().objet).toBe(1)
    appuyer("Refermer")
    appuyer("Toucher T1")
    expect(visite()).toEqual({ objet: null, planche: "t1", trajet: true })
    fireEvent.click(within(fiche()!).getByRole("button", { name: /^Fermer/ }))
    expect(visite()).toEqual({ objet: null, trajet: true })
  })

  it("visiter un bâtiment ferme la fiche d'une planche restée ailleurs", async () => {
    await ouvrir()
    appuyer("Toucher C1")
    expect(fiche()).not.toBeNull()
    appuyer("Toucher Hangar")
    expect(fiche()).toBeNull()
  })

  it("une planche dehors referme la serre : sur place quand on la touche, en reculant depuis la liste", async () => {
    await ouvrir()
    appuyer("Toucher serre")
    appuyer("Toucher C1")
    expect(visite()).toEqual({ objet: null, trajet: false })
    appuyer("Toucher serre")
    choisir("C1")
    expect(visite()).toEqual({ objet: null, trajet: true })
    expect(fiche()).not.toBeNull()
  })

  it("se fait aussi au clavier, par la liste, qui range les bâtiments après les planches", async () => {
    await ouvrir()
    fireEvent.keyDown(liste(), { key: "Enter" })
    expect(screen.getAllByRole("option").map(o => o.textContent)).toEqual(["A1", "A2", "C1", "T1", "Hangar", "Serre 8\u00a0×\u00a012\u00a0m"])
    fireEvent.keyDown(screen.getByRole("option", { name: "Hangar" }), { key: "Enter" })
    expect(visite()).toEqual({ objet: 2, trajet: true })
  })

  it("la liste dit ce qu'elle propose, avec ou sans bâtiment, avec ou sans planche", async () => {
    await ouvrir()
    expect(liste().getAttribute("aria-label")).toBe("Choisir une planche ou un bâtiment")
    cleanup()
    objets = []
    await ouvrir()
    expect(liste().getAttribute("aria-label")).toBe("Choisir une planche pour ouvrir sa fiche")
    cleanup()
    objets = [objet(2, "batiment", "Hangar", 30)]
    planches = []
    await ouvrir()
    expect(liste().getAttribute("aria-label")).toBe("Choisir un bâtiment")
  })
})
