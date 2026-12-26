// @vitest-environment jsdom
import { createElement } from "react"
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

// Objets stables : un objet neuf à chaque rendu relancerait les chargements.
const stables = vi.hoisted(() => ({ recherche: new URLSearchParams(), fond: { fond: null, loading: false } }))
vi.mock("next/navigation", () => ({ useSearchParams: () => stables.recherche }))
vi.mock("@/hooks/use-fond-plan", () => ({ useFondPlan: () => stables.fond }))
vi.mock("@/hooks/use-exploitation", () => ({ useExploitation: () => ({ contexte: { tenantId: "ferme" }, peutEcrire: true }) }))
vi.mock("@/components/garden/garden3d", () => ({
  Garden3DView: ({ data, heureSolaire, voirContacts, onSelectPlanche }: Garden3DViewProps) => {
    const planche = data.planches[0]
    return createElement("button", {
      onClick: () => planche && onSelectPlanche?.(planche),
      "data-heure": heureSolaire,
      "data-contacts": voirContacts,
      "data-testid": "scene",
    }, planche?.cultures.map(c => c.espece.nom).join(", "))
  },
}))
vi.mock("@/components/meteo/PluviometriePlanche", () => ({ PluviometriePlanche: () => null }))
vi.mock("@/hooks/use-acces-service", () => ({ useAccesService: () => ({ acces: { meteo: true } }) }))

import Jardin3DPage from "./page"
import type { Garden3DViewProps } from "@/components/garden/garden3d"

beforeEach(() => {
  // Seule l'horloge est figée : les minuteries restent réelles pour findBy.
  vi.useFakeTimers({ toFake: ["Date"] })
  vi.setSystemTime(new Date(2026, 11, 1, 10, 0, 0))
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    // Un objet suffit à afficher la scène et sa frise.
    if (url === "/api/objets-jardin?parcelle=all") return Response.json([{ id: "objet-fictif", type: "serre" }])
    if (url === "/api/arbres?parcelle=all" || url === "/api/carte") return Response.json([])
    if (/^\/api\/jardin\?annee=202[678]&parcelle=all&terminees=1$/.test(url)) return Response.json([])
    if (url === "/api/cultures/irriguer?annee=2026") return Response.json({ error: "Non compris." }, { status: 403 })
    throw new Error(`Requête inattendue : ${url}`)
  }))
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe("vue 3D — « Année suivante »", () => {
  it("avance d'une année civile, même quand l'année traverse un 29 février (D376)", async () => {
    render(createElement(Jardin3DPage))
    const plusUnAn = await screen.findByRole("button", { name: "Année suivante" })
    expect(screen.getByText("1er décembre 2026")).toBeTruthy()

    fireEvent.click(plusUnAn)
    expect(screen.getByText("1er décembre 2027")).toBeTruthy()

    // 2028 est bissextile : 365 jours fixes menaient au 30 novembre 2028.
    fireEvent.click(plusUnAn)
    expect(screen.getByText("1er décembre 2028")).toBeTruthy()
    expect(screen.getByLabelText("Faire défiler le temps").getAttribute("max")).toBe("365")
    await waitFor(() => expect(screen.queryByText(/Chargement des cultures/)).toBeNull())
    const urls = vi.mocked(fetch).mock.calls.map(([url]) => url)
    expect(urls.filter(url => String(url).startsWith("/api/jardin?"))).toEqual([
      "/api/jardin?annee=2026&parcelle=all&terminees=1",
      "/api/jardin?annee=2027&parcelle=all&terminees=1",
      "/api/jardin?annee=2028&parcelle=all&terminees=1",
    ])
    expect(urls.filter(url => url === "/api/arbres?parcelle=all")).toHaveLength(1)
  })
})

function plan(nom: string) {
  return Response.json([{
    id: "p1", nom: "Planche 1",
    cultures: [{ id: 1, espece: { nom } }, { id: 2, espece: { nom: "Oignon" } }],
  }])
}

describe("vue 3D — date et parcelle de l'adresse (FB-USFJJD)", () => {
  afterEach(() => { stables.recherche = new URLSearchParams() })

  it("ouvre la date reçue du plan 2D et la rend au retour", async () => {
    stables.recherche = new URLSearchParams("annee=2027&parcelle=all&date=2027-07-14")
    render(createElement(Jardin3DPage))
    expect(await screen.findByText("14 juillet 2027")).toBeTruthy()
    const retour = () => screen.getByRole("link", { name: "Plan 2D" }).getAttribute("href")
    expect(retour()).toBe("/jardin?annee=2027&parcelle=all&date=2027-07-14")
    fireEvent.click(screen.getByRole("button", { name: "Année suivante" }))
    expect(retour()).toBe("/jardin?annee=2028&parcelle=all&date=2028-07-14")
  })

  it.each(["", "2027-02-31", "demain"])("revient à aujourd'hui pour la date « %s »", async (date) => {
    stables.recherche = new URLSearchParams({ parcelle: "all", date })
    render(createElement(Jardin3DPage))
    expect(await screen.findByText("1er décembre 2026")).toBeTruthy()
  })
})

describe("vue 3D — l'adresse suit la date affichée", () => {
  afterEach(() => {
    stables.recherche = new URLSearchParams()
    window.history.replaceState(null, "", "/")
  })

  function ouvrir(recherche: string) {
    stables.recherche = new URLSearchParams(recherche)
    window.history.replaceState(null, "", `/jardin/3d?${recherche}`)
    render(createElement(Jardin3DPage))
  }

  it("écrit la nouvelle date, comme en 2D, sans ajouter de page à l'historique", async () => {
    ouvrir("annee=2027&parcelle=all&date=2027-07-14")
    const pages = window.history.length
    fireEvent.click(await screen.findByRole("button", { name: "Année suivante" }))
    await waitFor(() => expect(window.location.search).toBe("?annee=2028&parcelle=all&date=2028-07-14"))
    fireEvent.change(screen.getByLabelText("Choisir la date du plan"), { target: { value: "2026-03-02" } })
    await waitFor(() => expect(window.location.search).toBe("?annee=2026&parcelle=all&date=2026-03-02"))
    expect(window.location.pathname).toBe("/jardin/3d")
    expect(window.history.length).toBe(pages)
  })

  it("retire la date au retour à aujourd'hui : un lien gardé rouvre le jour même", async () => {
    ouvrir("annee=2027&parcelle=all&date=2027-07-14")
    fireEvent.click(await screen.findByText("Aujourd'hui"))
    await waitFor(() => expect(window.location.search).toBe("?annee=2026&parcelle=all"))
  })

  it("n'écrit qu'une fois pour toute une glissade du curseur", async () => {
    ouvrir("annee=2026&parcelle=all")
    const curseur = await screen.findByLabelText("Faire défiler le temps")
    const remplacer = vi.spyOn(window.history, "replaceState")
    for (let jour = 0; jour < 120; jour++) fireEvent.change(curseur, { target: { value: String(jour) } })
    await waitFor(() => expect(window.location.search).toBe("?annee=2026&parcelle=all&date=2026-04-30"))
    expect(remplacer).toHaveBeenCalledTimes(1)
    remplacer.mockRestore()
  })
})

describe("projection à la date du plan", () => {
  it("affiche la saison, transmet l'heure et active les contacts sur la planche mixte sélectionnée", async () => {
    const charger = vi.mocked(fetch).getMockImplementation()!
    vi.mocked(fetch).mockImplementation((url, init) => String(url).startsWith("/api/jardin?")
      ? Promise.resolve(plan("Tomate")) : charger(url, init))
    render(createElement(Jardin3DPage))
    const scene = await screen.findByTestId("scene")
    expect(scene.textContent).toBe("Tomate, Oignon")
    expect(scene.getAttribute("data-heure")).toBe("14")
    fireEvent.change(screen.getByLabelText("Heure solaire"), { target: { value: "9" } })
    expect(scene.getAttribute("data-heure")).toBe("9")
    expect(scene.getAttribute("data-contacts")).toBe("false")
    fireEvent.click(scene)
    expect(scene.getAttribute("data-contacts")).toBe("true")
    expect(screen.getByText(/Les hachures orange/)).toBeTruthy()

    fireEvent.change(screen.getByLabelText("Choisir la date du plan"), { target: { value: "2026-07-14" } })
    expect(screen.getByText("14 juillet 2026")).toBeTruthy()
    expect(screen.getByText("Été")).toBeTruthy()
    fireEvent.change(screen.getByLabelText("Faire défiler le temps"), { target: { value: "0" } })
    expect(screen.getByText("1er janvier 2026")).toBeTruthy()
    fireEvent.click(screen.getByText("Aujourd'hui"))
    expect(screen.getByText("1er décembre 2026")).toBeTruthy()
    // Objets, arbres, carte, plan de l'année et conseil d'arrosage : une fois chacun.
    expect(fetch).toHaveBeenCalledTimes(5)
  })

  it("rejoint les étapes de la campagne depuis une planche vide et garde la frise accessible", async () => {
    const charger = vi.mocked(fetch).getMockImplementation()!
    vi.mocked(fetch).mockImplementation((url, init) => {
      if (!String(url).startsWith("/api/jardin?")) return charger(url, init)
      return Promise.resolve(Response.json([{
        id: "p1", nom: "Planche 1",
        cultures: [{
          id: 8, espece: { nom: "Tomate" }, dateSemis: "2026-12-03",
          datePlantation: "2026-12-10", dateRecolte: "2026-12-27",
        }],
      }]))
    })
    render(createElement(Jardin3DPage))
    const scene = await screen.findByTestId("scene")
    expect(scene.textContent).toBe("")
    fireEvent.click(scene)
    expect(screen.getByText("Prochaines étapes")).toBeTruthy()
    fireEvent.click(screen.getByText("Plantation prévue · Tomate"))
    expect(scene.textContent).toBe("Tomate")
    const date = screen.getByLabelText("Choisir la date du plan") as HTMLInputElement
    expect(date.value).toBe("2026-12-10")
    expect(screen.getByText("Détails").getAttribute("aria-expanded")).toBe("false")
    expect(screen.getByLabelText("Faire défiler le temps")).toBeTruthy()
    fireEvent.click(screen.getByText("Détails"))
    fireEvent.click(screen.getByRole("button", { name: "27 décembre 2026" }))
    expect(date.value).toBe("2026-12-27")
    fireEvent.click(screen.getByText("Détails"))
    fireEvent.click(screen.getByRole("button", { name: "3 décembre 2026" }))
    expect(date.value).toBe("2026-12-03")
    expect(scene.textContent).toBe("")
    expect(fetch).toHaveBeenCalledTimes(4)
  })

  it("permet de relancer le chargement après un échec sans afficher les anciennes cultures", async () => {
    const charger = vi.mocked(fetch).getMockImplementation()!
    let essais = 0
    vi.mocked(fetch).mockImplementation((url, init) => {
      if (url === "/api/jardin?annee=2026&parcelle=all&terminees=1") return Promise.resolve(plan("Chou"))
      if (url === "/api/jardin?annee=2027&parcelle=all&terminees=1") {
        essais++
        return Promise.resolve(essais === 1 ? new Response(null, { status: 503 }) : plan("Navet"))
      }
      return charger(url, init)
    })
    render(createElement(Jardin3DPage))
    expect(await screen.findByText("Chou, Oignon")).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "Année suivante" }))
    const reessayer = await screen.findByText("Réessayer")
    expect(screen.queryByText("Chou, Oignon")).toBeNull()
    fireEvent.click(reessayer)
    expect(await screen.findByText("Navet, Oignon")).toBeTruthy()
  })

  it("ignore une campagne arrivée après une nouvelle sélection", async () => {
    let terminer!: (r: Response) => void
    const attente = new Promise<Response>(resolve => { terminer = resolve })
    const charger = vi.mocked(fetch).getMockImplementation()!
    vi.mocked(fetch).mockImplementation((url, init) => {
      if (url === "/api/jardin?annee=2027&parcelle=all&terminees=1") return attente
      if (url === "/api/jardin?annee=2028&parcelle=all&terminees=1") return Promise.resolve(plan("Navet"))
      if (url === "/api/jardin?annee=2026&parcelle=all&terminees=1") return Promise.resolve(plan("Chou"))
      return charger(url, init)
    })
    render(createElement(Jardin3DPage))
    const avance = await screen.findByRole("button", { name: "Année suivante" })
    expect(await screen.findByText("Chou, Oignon")).toBeTruthy()
    fireEvent.click(avance)
    expect(screen.queryByText("Chou, Oignon")).toBeNull()
    fireEvent.click(avance)
    expect(await screen.findByText("Navet, Oignon")).toBeTruthy()
    await act(async () => { terminer(plan("Tomate")) })
    expect(screen.getByTestId("scene").textContent).toBe("Navet, Oignon")
  })
})
