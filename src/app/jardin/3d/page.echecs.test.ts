// @vitest-environment jsdom
import { createElement } from "react"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const etat = vi.hoisted(() => ({
  recherche: new URLSearchParams("parcelle=pg1"),
  fond: { fond: null, loading: false, erreur: false, recharger: () => {} } as Record<string, unknown>,
  sansWebgl: false,
}))
vi.mock("next/navigation", () => ({ useSearchParams: () => etat.recherche }))
vi.mock("@/hooks/use-fond-plan", () => ({ useFondPlan: () => etat.fond }))
vi.mock("@/hooks/use-exploitation", () => ({ useExploitation: () => ({ contexte: { tenantId: "ferme" }, peutEcrire: true }) }))
vi.mock("@/components/meteo/PluviometriePlanche", () => ({ PluviometriePlanche: () => null }))
vi.mock("@/hooks/use-acces-service", () => ({ useAccesService: () => ({ acces: { meteo: true } }) }))
vi.mock("@/components/garden/garden3d", async () => {
  const React = await import("react")
  return {
    Garden3DView: ({ data, fond, onIndisponible }: Garden3DViewProps) => {
      React.useEffect(() => { if (etat.sansWebgl) onIndisponible?.() }, [onIndisponible])
      return createElement("div", { "data-testid": "scene", "data-fond": String(!!fond), "data-places": data.planches.map(p => `${p.posX};${p.posY}`).join(" ") }, `${data.objets.length} objet, ${data.arbres.length} arbre`)
    },
  }
})

import Jardin3DPage from "./page"
import type { Garden3DViewProps } from "@/components/garden/garden3d"
import { placerPlanches } from "@/lib/jardin/grille-planches"

let enPanne: string[]
let objets: unknown[]
let planches: { id: string; nom: string; cultures: never[]; largeur?: number; longueur?: number; posX?: number | null; posY?: number | null }[]
beforeEach(() => {
  planches = [
    { id: "p10", nom: "Planche 10", cultures: [] },
    { id: "p2", nom: "Planche 2", cultures: [] },
  ]
  enPanne = []
  objets = [{ id: 1, type: "serre" }]
  etat.sansWebgl = false
  etat.fond = { fond: null, loading: false, erreur: false, recharger: vi.fn() }
  Element.prototype.scrollIntoView = vi.fn()
  Element.prototype.hasPointerCapture = vi.fn(() => false)
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} })
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    if (enPanne.some(debut => url.startsWith(debut))) return new Response(null, { status: 503 })
    if (url.startsWith("/api/objets-jardin")) return Response.json(objets)
    if (url.startsWith("/api/arbres")) return Response.json([{ id: 1, nom: "Pommier", type: "fruitier", envergure: 3, posX: 1, posY: 1 }])
    if (url === "/api/carte") return Response.json([])
    return Response.json(planches)
  }))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe("vue 3D : première lecture des cultures en panne", () => {
  it("« Réessayer » disparaît sans perdre le focus, même sans planche à choisir", async () => {
    enPanne = ["/api/jardin"]
    render(createElement(Jardin3DPage))
    const reessayer = await screen.findByRole("button", { name: "Réessayer" })
    enPanne = []
    reessayer.focus()
    fireEvent.click(reessayer)
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Outils" }))
    expect(await screen.findByRole("combobox", { name: /Choisir une planche/ })).toBeTruthy()
  })
})

describe("vue 3D : ce qui manque est nommé", () => {
  it("nomme les couches en échec et ne relit qu'elles (FB-3A28HK)", async () => {
    enPanne = ["/api/objets-jardin", "/api/arbres"]
    render(createElement(Jardin3DPage))
    expect(await screen.findByText(/Éléments non chargés : objets et bâtiments, arbres\./)).toBeTruthy()
    expect(screen.getByTestId("scene").textContent).toBe("0 objet, 0 arbre")

    enPanne = ["/api/arbres"]
    fireEvent.click(screen.getByRole("button", { name: "Réessayer" }))
    expect(await screen.findByText(/Éléments non chargés : arbres\./)).toBeTruthy()
    enPanne = []
    fireEvent.click(await screen.findByRole("button", { name: "Réessayer" }))
    await waitFor(() => expect(screen.queryByText(/non chargés/)).toBeNull())
    expect(screen.getByTestId("scene").textContent).toBe("1 objet, 1 arbre")
    const lus = vi.mocked(fetch).mock.calls.map(([url]) => String(url).split("?")[0])
    expect(lus.filter(url => url === "/api/objets-jardin")).toHaveLength(2)
    expect(lus.filter(url => url === "/api/carte")).toHaveLength(1)
  })

  it("n'annonce rien pour une liste réellement vide", async () => {
    objets = []
    render(createElement(Jardin3DPage))
    expect((await screen.findByTestId("scene")).textContent).toBe("0 objet, 1 arbre")
    expect(screen.queryByText(/non chargés/)).toBeNull()
  })

  it("ouvre la scène sans un fond indéchiffrable et propose de le relire (FB-CFQ9I9)", async () => {
    const recharger = vi.fn()
    etat.fond = { fond: { image: "data:image/png;base64,AAAA", source: "global", parcelleKey: "global", contour: null }, loading: false, erreur: false, recharger }
    vi.stubGlobal("Image", class { onerror?: () => void; set src(_: string) { setTimeout(() => this.onerror?.()) } })
    render(createElement(Jardin3DPage))
    expect((await screen.findByTestId("scene")).dataset.fond).toBe("false")
    expect(screen.getByText(/Éléments non chargés : fond de plan\./)).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "Réessayer" }))
    expect(recharger).toHaveBeenCalledOnce()
  })

  it("sans WebGL, explique la limite et ramène au plan 2D de la même parcelle (FB-RDWXH6)", async () => {
    etat.sansWebgl = true
    render(createElement(Jardin3DPage))
    expect((await screen.findByRole("alert")).textContent).toContain("La vue 3D ne peut pas s'afficher")
    expect(screen.getByRole("link", { name: "Ouvrir le plan 2D" }).getAttribute("href")).toMatch(/^\/jardin\?.*parcelle=pg1/)
    expect(screen.queryByRole("button", { name: "Rotation" })).toBeNull()
    etat.sansWebgl = false
    fireEvent.click(screen.getByRole("button", { name: "Réessayer" }))
    expect(await screen.findByTestId("scene")).toBeTruthy()
  })
})

describe("vue 3D : commandes", () => {
  it("ouvre la fiche au clavier, y place le focus et le rend à la fermeture (FB-XB5GV5)", async () => {
    render(createElement(Jardin3DPage))
    const choix = await screen.findByRole("combobox", { name: /Choisir une planche/ })
    await waitFor(() => expect((choix as HTMLButtonElement).disabled).toBe(false))
    choix.focus()
    fireEvent.keyDown(choix, { key: "Enter" })
    const options = await screen.findAllByRole("option")
    expect(options.map(o => o.textContent)).toEqual(["Planche 2", "Planche 10"])
    options[1].focus()
    fireEvent.keyDown(options[1], { key: "Enter" })
    const titre = await screen.findByRole("heading", { name: "Planche 10" })
    await waitFor(() => expect(document.activeElement).toBe(titre))
    fireEvent.click(screen.getByRole("button", { name: "Fermer le détail" }))
    expect(screen.queryByRole("heading", { name: "Planche 10" })).toBeNull()
    expect(document.activeElement).toBe(choix)
  })

  it("en faible hauteur, replie les réglages et les outils du haut derrière deux commandes (FB-0RLSF0)", async () => {
    render(createElement(Jardin3DPage))
    await screen.findByRole("combobox", { name: /Choisir une planche/ })
    const commandees = (bouton: HTMLElement) => bouton.getAttribute("aria-controls")!.split(" ").map(id => document.getElementById(id)!)
    const repliees = (bouton: HTMLElement) => commandees(bouton).map(zone => zone.className.split(" ").includes("[@media(max-height:500px)]:hidden"))
    const reglages = screen.getByRole("button", { name: "Mois, année et heure" })
    expect(repliees(reglages)).toEqual([true, true, true])
    const outils = screen.getByRole("button", { name: "Outils" })
    expect(repliees(outils)).toEqual([true, true])
    const noms = ["Arrosage", "Étiquettes", "Rotation"].map(name => screen.getByRole("button", { name }))
    expect(noms.every(bouton => commandees(outils)[1].contains(bouton))).toBe(true)

    for (const bouton of [reglages, outils]) {
      fireEvent.click(bouton)
      expect(bouton.getAttribute("aria-expanded")).toBe("true")
      expect(repliees(bouton)).not.toContain(true)
    }

    // Échap ferme d'abord la liste des planches, puis replie les outils.
    const choix = screen.getByRole("combobox", { name: /Choisir une planche/ })
    await waitFor(() => expect((choix as HTMLButtonElement).disabled).toBe(false))
    fireEvent.keyDown(choix, { key: "Enter" })
    fireEvent.keyDown((await screen.findAllByRole("option"))[0], { key: "Escape" })
    await waitFor(() => expect(screen.queryByRole("option")).toBeNull())
    expect(outils.getAttribute("aria-expanded")).toBe("true")
    fireEvent.keyDown(screen.getByRole("button", { name: "Étiquettes" }), { key: "Escape" })
    expect(outils.getAttribute("aria-expanded")).toBe("false")
    expect(document.activeElement).toBe(outils)
  })
})

describe("vue 3D : planches jamais placées sur le plan", () => {
  it("prennent la même place qu'en 2D au lieu de s'empiler à l'origine", async () => {
    // Trois planches créées depuis Maraîchage, sans passer par le plan.
    planches = ["A1", "A2", "A3"].map(nom => ({ id: nom, nom, cultures: [], largeur: 0.8, longueur: 10, posX: null, posY: null }))
    render(createElement(Jardin3DPage))
    const places = () => screen.getByTestId("scene").dataset.places!.split(" ").filter(Boolean)
    await screen.findByTestId("scene")
    await waitFor(() => expect(places()).toHaveLength(3))
    expect(new Set(places()).size).toBe(3)
    const attendues = placerPlanches(planches.map(p => ({ ...p, posX: null, posY: null }))).planches
    expect(places()).toEqual(attendues.map(p => `${p.posX};${p.posY}`))
  })
})
