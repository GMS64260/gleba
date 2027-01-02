// @vitest-environment jsdom
import { createElement } from "react"
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const contexte = vi.hoisted(() => ({ recherche: "", peutEcrire: true }))
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(contexte.recherche) }))
vi.mock("@/hooks/use-fond-plan", () => ({ useFondPlan: () => ({ fond: null, loading: false }) }))
vi.mock("@/hooks/use-exploitation", () => ({ useExploitation: () => ({ contexte: { tenantId: "ferme" }, peutEcrire: contexte.peutEcrire }) }))
vi.mock("@/hooks/use-acces-service", () => ({ useAccesService: () => ({ acces: { meteo: false } }) }))
vi.mock("@/components/garden/garden3d", () => ({
  Garden3DView: ({ data, visite, onVisite, onSelectPlanche, betes, onCompte }: Garden3DViewProps) => createElement("div", { "data-testid": "scene", "data-visite": JSON.stringify(visite), "data-betes": JSON.stringify([...betes ?? []]) },
    // La scène dit combien de bêtes tiennent dans le bâtiment.
    createElement("button", { onClick: () => onCompte?.(1, 9) }, "Dessiner 9 bêtes"), createElement("button", { onClick: () => onCompte?.(1, 0) }, "Ne plus rien dessiner"), createElement("button", { onClick: () => onCompte?.(1, 12) }, "Dessiner 12 bêtes"),
    ...data.planches.map(p => createElement("button", { key: p.id, onClick: () => onSelectPlanche?.(p) }, `Toucher ${p.nom}`)),
    ...data.objets.map(o => createElement("button", { key: o.id, onClick: () => onVisite?.(o) }, `Toucher ${o.nom ?? o.type}`))),
}))

import Jardin3DPage from "./page"
import { ATTENTE_MAX_MS } from "@/hooks/use-elevage-batiments"
import type { Garden3DViewProps } from "@/components/garden/garden3d"
import type { BatimentElevage, ElevageDesBatiments, LotAuBatiment, LotLoge } from "@/lib/elevage/batiments"

const objet = (id: number, type: string, nom: string, posX: number) => ({ id, nom, type, largeur: 8, longueur: 12, posX, posY: 0, rotation2D: 0, couleur: null })
const lot = (id: number, nom: string, tetes: number, plus: Partial<LotLoge> = {}): LotLoge => ({ id, nom, espece: "Chèvre", famille: "chevre", tetes, soins: [], attentes: [], ...plus })
const batiment = (id: number, nom: string, type: string, lots: LotAuBatiment[] = []): BatimentElevage => ({ id, nom, type, largeur: 8, longueur: 12, ouvrable: true, lots })
let objets: object[], planches: object[], elevage: ElevageDesBatiments, reponseElevage: () => Response | Promise<Response>
const lectures = () => vi.mocked(fetch).mock.calls.filter(([url]) => String(url).startsWith("/api/elevage"))

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(2026, 5, 10, 10), toFake: ["Date"] })
  localStorage.clear()
  window.history.replaceState(null, "", "/jardin/3d")
  Object.assign(contexte, { recherche: "", peutEcrire: true })
  objets = [objet(1, "batiment", "Chèvrerie", 0), objet(2, "batiment", "Hangar", 30), objet(3, "tunnel", "Tunnel", 60)]
  planches = [{ id: "a1", nom: "A1", largeur: 1, longueur: 10, posX: 2, posY: 1, cultures: [] }]
  elevage = {
    batiments: [batiment(1, "Chèvrerie", "batiment", [lot(10, "Laitières", 12, {
      soins: [{ id: "s1", libelle: "Parage onglons", cible: null, joursRestants: -2 }],
      attentes: [{ id: "a1", cible: "Cannelle · FR-1", traitement: "Produit fictif", lait: "2026-06-14T22:00:00.000Z", oeufs: null, viande: null }],
    })]), batiment(2, "Hangar", "batiment"), batiment(3, "Tunnel", "tunnel")],
    sansBatiment: [lot(11, "Chevrettes", 5)], animauxHorsLot: 0, parcelles: [],
  }
  reponseElevage = () => Response.json({ data: elevage })
  Element.prototype.scrollIntoView = vi.fn()
  Element.prototype.hasPointerCapture = vi.fn(() => false)
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} })
  vi.stubGlobal("fetch", vi.fn(async (url: string) => url.startsWith("/api/elevage/batiments") ? reponseElevage()
    : Response.json(url.startsWith("/api/jardin?") ? planches : url.startsWith("/api/objets-jardin") ? objets : [])))
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const attendre = async () => { for (let i = 0; i < 8; i++) await act(() => new Promise<void>(resolve => { setImmediate(resolve) })) }
async function ouvrir() {
  render(createElement(Jardin3DPage))
  await attendre()
}
const appuyer = (name: string | RegExp, zone: HTMLElement = document.body) => fireEvent.click(within(zone).getByRole("button", { name }))
const visite = () => JSON.parse(screen.getByTestId("scene").getAttribute("data-visite")!)
const fiche = () => screen.queryByRole("complementary", { name: "Animaux du bâtiment" })
const texte = (e: Element | null) => e?.textContent?.replace(/\u00a0/g, " ") ?? ""
const pastille = () => screen.queryByText(/^Vue en coupe/)?.closest("p") ?? null

describe("les animaux d'un bâtiment ouvert en coupe", () => {
  it("se lisent à côté : têtes, place, soins et délais d'attente", async () => {
    await ouvrir()
    expect(fiche()).toBeNull()
    appuyer("Toucher Chèvrerie")
    expect(within(fiche()!).getByRole("heading", { level: 2 }).textContent).toBe("Chèvrerie")
    expect(texte(fiche())).toContain("12 têtes sur 96 m² au sol, soit 8 m² par tête")
    expect(texte(fiche())).toContain("en retard de 2 j")
    expect(texte(fiche())).toContain("Lait 15/06/2026")
    expect(texte(fiche())).not.toContain("Les animaux sont ceux")
    expect(within(fiche()!).getByRole("link", { name: "Laitières" }).getAttribute("href")).toBe("/elevage/lots/10")
    // On y lit, on n'y saisit rien.
    expect(within(fiche()!).queryAllByRole("textbox")).toEqual([])
    // Annoncée au lecteur d'écran, la vue en coupe n'est pas dite deux fois à l'écran.
    expect(pastille()?.className).toBe("sr-only")
  })

  it("se montrent dans la scène, qui dit s'il en manque", async () => {
    const chevres = { modele: "chevre/alpine", stature: "femelle" as const, nombre: 11 }, bouc = { modele: "chevre/alpine", stature: "male" as const, nombre: 1 }
    elevage.batiments[0].lots[0].allures = [chevres, bouc]
    await ouvrir()
    expect(new Map(JSON.parse(screen.getByTestId("scene").getAttribute("data-betes")!))).toEqual(new Map([[1, [chevres, bouc]], [2, []], [3, []]]))
    appuyer("Toucher Chèvrerie")
    expect(texte(fiche())).not.toContain("dessine")
    appuyer("Dessiner 9 bêtes")
    expect(texte(fiche())).toContain("La vue 3D dessine 9 des 12 animaux")
    appuyer("Ne plus rien dessiner")
    expect(texte(fiche())).not.toContain("dessine")
    appuyer("Dessiner 12 bêtes")
    expect(texte(fiche())).not.toContain("dessine")
  })

  it("se ferment avec le bâtiment, par Échap comme par le bouton", async () => {
    await ouvrir()
    appuyer("Toucher Chèvrerie")
    fireEvent.keyDown(within(fiche()!).getByRole("heading", { level: 2 }), { key: "Escape" })
    expect(fiche()).toBeNull()
    expect(visite()).toEqual({ objet: null, trajet: true })
    appuyer("Toucher Chèvrerie")
    appuyer("Refermer le bâtiment", fiche()!)
    expect(visite()).toEqual({ objet: null, trajet: true })
  })

  it("se ferment aussi par Échap depuis une longue liste de soins", async () => {
    elevage.batiments[0].lots[0].soins = Array.from({ length: 6 }, (_, i) => ({ id: `s${i}`, libelle: "Vaccination", cible: `Bête ${i}`, joursRestants: i }))
    await ouvrir()
    appuyer("Toucher Chèvrerie")
    fireEvent.keyDown(within(fiche()!).getByRole("button", { name: /^\+2 soins/ }), { key: "Escape" })
    expect(fiche()).toBeNull()
  })

  it("s'effacent devant la fiche d'une planche choisie, puis reviennent", async () => {
    await ouvrir()
    appuyer("Toucher Chèvrerie")
    appuyer("Toucher A1")
    expect(visite().objet).toBe(1)
    expect(fiche()).toBeNull()
    appuyer(/^Fermer/, screen.getByRole("complementary", { name: "Fiche de la planche" }))
    expect(fiche()).not.toBeNull()
  })

  it("à une autre date, disent qu'ils sont ceux d'aujourd'hui", async () => {
    contexte.recherche = "date=2026-04-02"
    await ouvrir()
    appuyer("Toucher Chèvrerie")
    expect(texte(fiche())).toMatch(/Les animaux sont ceux d’aujourd’hui, pas ceux du 2 avril/)
  })
})

describe("bâtiment sans lot", () => {
  it("garde la pastille d'avant, et propose d'y loger ceux qui attendent", async () => {
    await ouvrir()
    appuyer("Toucher Hangar")
    expect(fiche()).toBeNull()
    expect(within(pastille()!).getByRole("link", { name: "Y loger un lot" }).getAttribute("href")).toBe("/elevage/batiments")
    // Un tunnel est d'abord fait pour des cultures.
    appuyer("Toucher Tunnel")
    expect(within(pastille()!).queryByRole("link")).toBeNull()
  })

  it.each([["en consultation", () => { contexte.peutEcrire = false }], ["quand tous les lots sont logés", () => { elevage.sansBatiment = [] }]])("ne propose rien %s", async (_, regler) => {
    regler()
    await ouvrir()
    appuyer("Toucher Hangar")
    expect(within(pastille()!).queryByRole("link")).toBeNull()
  })
})

describe("ouverte par une adresse", () => {
  it("montre le bâtiment demandé une fois ses animaux lus, et l'adresse le suit", async () => {
    contexte.recherche = "batiment=1"
    let repondre!: (reponse: Response) => void
    reponseElevage = () => new Promise(resolve => { repondre = resolve })
    await ouvrir()
    // La caméra se cadre à côté de la fiche : elle attend de savoir s'il y en a une.
    expect(visite()).toBeNull()
    await act(async () => repondre(Response.json({ data: elevage })))
    await attendre()
    expect(visite()).toEqual({ objet: 1, trajet: true })
    expect(fiche()).not.toBeNull()
  })

  it("n'attend pas une réponse qui tarde : ni pour un autre bâtiment, ni sans fin pour le sien", async () => {
    vi.useFakeTimers({ now: new Date(2026, 5, 10, 10), toFake: ["Date", "setTimeout", "clearTimeout"] })
    contexte.recherche = "batiment=1"
    reponseElevage = () => new Promise(() => {})
    await ouvrir()
    expect(visite()).toBeNull()
    appuyer("Toucher Hangar")
    expect(visite()).toEqual({ objet: 2, trajet: true })
    appuyer("Toucher Chèvrerie")
    expect(visite()).toBeNull()
    act(() => { vi.advanceTimersByTime(ATTENTE_MAX_MS) })
    expect(visite()).toEqual({ objet: 1, trajet: true })
  })

  it("laisse ouvrir une planche sous tunnel quand le plan n'a plus de bâtiment", async () => {
    contexte.recherche = "batiment=1"
    objets = []
    planches = [{ id: "t1", nom: "T1", type: "Tunnel", largeur: 6, longueur: 20, posX: 100, posY: 100, cultures: [] }]
    await ouvrir()
    appuyer("Toucher T1")
    expect(visite()).toEqual({ objet: null, planche: "t1", trajet: true })
  })

  it.each(["batiment=99", "batiment=abc", "batiment=-1"])("« %s » n'ouvre rien et ne casse rien", async (recherche) => {
    contexte.recherche = recherche
    await ouvrir()
    expect(fiche()).toBeNull()
    expect(pastille()).toBeNull()
    appuyer("Toucher Chèvrerie")
    expect(fiche()).not.toBeNull()
  })
})

describe("droits et pannes", () => {
  it.each([401, 403])("un membre sans l'élevage (%i) garde la visite, sans panneau ni alerte", async (status) => {
    reponseElevage = () => Response.json({ error: "Module fermé" }, { status })
    await ouvrir()
    appuyer("Toucher Chèvrerie")
    expect(visite()).toEqual({ objet: 1, trajet: true })
    expect(fiche()).toBeNull()
    expect(texte(pastille())).toBe("Vue en coupe : ChèvrerieRefermer")
    expect(document.body.textContent).not.toContain("animaux des bâtiments")
  })

  it("une panne se dit, et un nouvel essai rend les animaux", async () => {
    reponseElevage = () => Response.json({}, { status: 500 })
    await ouvrir()
    expect(document.body.textContent).toContain("animaux des bâtiments")
    reponseElevage = () => Response.json({ data: elevage })
    appuyer("Réessayer")
    await attendre()
    expect(document.body.textContent).not.toContain("animaux des bâtiments")
    appuyer("Toucher Chèvrerie")
    expect(fiche()).not.toBeNull()
  })

  it("une relecture en panne le lendemain garde la fiche ouverte, et le dit", async () => {
    await ouvrir()
    appuyer("Toucher Chèvrerie")
    reponseElevage = () => { throw new TypeError("Failed to fetch") }
    vi.setSystemTime(new Date(2026, 5, 11, 7))
    fireEvent.focus(window)
    await attendre()
    expect(lectures()).toHaveLength(2)
    expect(fiche()).not.toBeNull()
    expect(document.body.textContent).toContain("animaux des bâtiments")
  })

  it("un plan sans bâtiment ne demande rien à l'élevage", async () => {
    objets = [objet(4, "haie", "Haie", 0)]
    await ouvrir()
    expect(lectures()).toEqual([])
  })
})
