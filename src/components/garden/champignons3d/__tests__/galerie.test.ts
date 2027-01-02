// @vitest-environment jsdom

import * as React from "react"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { lireCatalogue, type Collection } from "../catalogue"
import { GalerieChampignons } from "../GalerieChampignons"
import { CATALOGUE } from "./catalogue-essai"

const m = vi.hoisted(() => ({ push: vi.fn(), toast: vi.fn(), peutEcrire: true, adresse: "", collection: undefined as unknown, scene: vi.fn() }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: m.push }), useSearchParams: () => new URLSearchParams(m.adresse) }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: m.toast }) }))
vi.mock("@/hooks/use-exploitation", () => ({ useExploitation: () => ({ peutEcrire: m.peutEcrire, contexte: { tenantId: "moi" } }) }))
vi.mock("@/components/shell/AppHeader", () => ({ PageToolbar: ({ children }: { children: React.ReactNode }) => children }))
vi.mock("../dossier", () => ({ CHAMPIGNONS: "/c/", miniature: (cle: string) => `/c/${cle}.webp`, useCollection: () => m.collection }))
// La scène dessine en WebGL, absent ici : on relève ce que la galerie lui demande de montrer.
vi.mock("../SceneChampignon", () => ({ SceneChampignon: (p: { description: string; children: React.ReactNode }) => { m.scene(p.description); return p.children } }))

type Envoi = { adresse: string; corps: Record<string, unknown> }
let envois: Envoi[], especes: unknown[], repondre: (e: Envoi) => Response | Promise<Response>

beforeEach(() => {
  vi.clearAllMocks()
  Object.assign(m, { peutEcrire: true, adresse: "", collection: lireCatalogue(CATALOGUE) })
  envois = []
  especes = [{ id: "Poireau", nom: "Poireau", type: "legume", userId: null }]
  repondre = e => Response.json(e.adresse === "/api/especes" ? { id: "esp-neuve" } : { id: 77 }, { status: 201 })
  vi.stubGlobal("fetch", vi.fn(async (adresse: string, init?: RequestInit) => {
    if (!init) return Response.json({ data: especes })
    const envoi = { adresse, corps: JSON.parse(String(init.body)) as Record<string, unknown> }
    envois.push(envoi)
    return repondre(envoi)
  }))
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const ouvrir = (adresse = "") => { m.adresse = adresse; render(React.createElement(GalerieChampignons)) }
const montre = () => m.scene.mock.calls.at(-1)![0] as string

describe("galerie", () => {
  it("montre ce que l'on choisit, et le garde dans l'adresse", () => {
    ouvrir()
    expect(montre()).toBe("Pleurote rose, Sac de culture, À maturité")
    fireEvent.click(screen.getByRole("radio", { name: "Shiitaké" }))
    fireEvent.click(screen.getByRole("radio", { name: "Jeune bouquet" }))
    expect(montre()).toBe("Shiitaké, Bûche, Jeune bouquet")
    expect(screen.queryByRole("radio", { name: "Sac de culture" })).toBeNull()
    const adresse = window.location.search.slice(1)
    cleanup()
    ouvrir(adresse)
    expect(montre()).toBe("Shiitaké, Bûche, Jeune bouquet")
  })

  it("règle une place de l'étagère sans toucher aux autres", () => {
    ouvrir("vue=etagere&place=1")
    const places = () => within(screen.getByRole("group", { name: "Place sur l’étagère" })).getAllByRole("radio").map(r => r.getAttribute("aria-label"))
    const avant = places()
    fireEvent.click(screen.getByRole("radio", { name: "Hydne hérisson" }))
    expect(places().filter((p, i) => p !== avant[i])).toHaveLength(1)
  })

  it("dit que les modèles manquent", () => {
    m.collection = lireCatalogue(CATALOGUE)
    ;(m.collection as Collection).formes.clear()
    ouvrir()
    expect(screen.getByRole("alert").textContent).toContain("n’a pas pu être chargée")
    expect(screen.getByRole("button", { name: "Réessayer" })).toBeTruthy()
  })
})

describe("mettre en culture", () => {
  const remplir = async (nombre = "24") => {
    fireEvent.click(screen.getByRole("button", { name: "Mettre en culture" }))
    await waitFor(() => expect((screen.getByRole("button", { name: "Créer la culture" }) as HTMLButtonElement).disabled).toBe(false))
    fireEvent.change(screen.getByLabelText(/^Nombre de/), { target: { value: nombre } })
  }
  const creer = () => fireEvent.click(screen.getByRole("button", { name: "Créer la culture" }))

  it("crée l'espèce absente, puis sa culture sans planche, et ouvre sa fiche", async () => {
    ouvrir()
    await remplir()
    expect(screen.getByRole("dialog").textContent).toContain("« Pleurote rose » sera ajouté à vos espèces")
    creer()
    await waitFor(() => expect(m.push).toHaveBeenCalledWith("/maraichage/cultures/77"))
    expect(envois).toMatchObject([
      { adresse: "/api/especes", corps: { id: "Pleurote rose", type: "champignon", nomLatin: "Pleurote rose latin" } },
      { adresse: "/api/cultures", corps: { especeId: "esp-neuve", plancheId: null, quantite: 24, notes: "Support : sac de culture." } },
    ])
  })

  it("emploie le pleurote que la ferme a déjà, rangé en légumes", async () => {
    especes = [{ id: "cm1", nom: "Pleurote", type: "legume", userId: "moi" }]
    ouvrir("lot=pleurote-gris.paille.maturite")
    await remplir()
    expect(screen.getByRole("dialog").textContent).toContain("votre espèce « Pleurote » (légume)")
    expect(screen.getByLabelText("La ranger dans les champignons").getAttribute("aria-checked")).toBe("true")
    creer()
    await waitFor(() => expect(m.push).toHaveBeenCalled())
    expect(envois).toMatchObject([{ adresse: "/api/especes/cm1", corps: { type: "champignon" } }, { adresse: "/api/cultures", corps: { especeId: "cm1" } }])
  })

  it("laisse l'espèce en légume si on le demande, et crée la sienne plutôt que d'employer un légume du catalogue", async () => {
    especes = [{ id: "cm1", nom: "Pleurote", type: "legume", userId: "moi" }]
    ouvrir("lot=pleurote-gris.paille.maturite")
    await remplir()
    expect(screen.getByRole("dialog").textContent).not.toContain("plants à prévoir")
    fireEvent.click(screen.getByLabelText("La ranger dans les champignons"))
    expect(screen.getByRole("dialog").textContent).toContain("Vos bottes de paille compteront comme des plants à prévoir.")
    creer()
    await waitFor(() => expect(m.push).toHaveBeenCalled())
    expect(envois.map(e => e.adresse)).toEqual(["/api/cultures"])
    cleanup()
    especes = [{ id: "Pleurote", nom: "Pleurote", type: "legume", userId: null }]
    ouvrir("lot=pleurote-gris.paille.maturite")
    await remplir()
    expect(screen.queryByLabelText("La ranger dans les champignons")).toBeNull()
    expect(screen.getByRole("dialog").textContent).toContain("« Pleurote gris » sera ajouté à vos espèces")
  })

  it("culture refusée : le dit, et le second essai ne recrée pas l'espèce", async () => {
    repondre = e => e.adresse === "/api/especes" ? Response.json({ id: "esp-neuve" }, { status: 201 }) : Response.json({ error: "Exercice clos" }, { status: 409 })
    ouvrir()
    await remplir()
    creer()
    expect((await screen.findByRole("alert")).textContent).toBe("Exercice clos")
    expect(m.push).not.toHaveBeenCalled()
    repondre = () => Response.json({ id: 78 }, { status: 201 })
    creer()
    await waitFor(() => expect(m.push).toHaveBeenCalledWith("/maraichage/cultures/78"))
    expect(envois.map(e => e.adresse)).toEqual(["/api/especes", "/api/cultures", "/api/cultures"])
  })

  it("espèce créée entre-temps depuis un autre écran : reprend celle-là", async () => {
    repondre = e => e.adresse === "/api/especes" ? Response.json({ error: "Vous avez déjà…", conflit: "cm9" }, { status: 409 }) : Response.json({ id: 79 }, { status: 201 })
    ouvrir()
    await remplir()
    creer()
    await waitFor(() => expect(m.push).toHaveBeenCalled())
    expect(envois[1].corps.especeId).toBe("cm9")
  })

  it("réponse perdue : n'annonce pas un refus", async () => {
    repondre = e => e.adresse === "/api/especes" ? Response.json({ id: "esp-neuve" }, { status: 201 }) : new Response("", { status: 504 })
    ouvrir()
    await remplir()
    creer()
    expect((await screen.findByRole("alert")).textContent).toContain("peut-être enregistrée")
  })

  it("n'envoie rien sans nombre de sacs, ni en lecture seule", async () => {
    ouvrir()
    await remplir("")
    creer()
    expect((await screen.findByRole("alert")).textContent).toContain("nombre de sacs ou ballots")
    expect(envois).toEqual([])
    cleanup()
    m.peutEcrire = false
    ouvrir()
    expect(screen.queryByRole("button", { name: "Mettre en culture" })).toBeNull()
  })
})
