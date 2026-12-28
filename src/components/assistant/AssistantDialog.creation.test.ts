// @vitest-environment jsdom

import * as React from "react"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { AssistantDialog } from "./AssistantDialog"

const m = vi.hoisted(() => ({ toast: vi.fn(), confirmDialog: vi.fn() }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: m.toast }) }))
vi.mock("@/lib/global-dialog", () => ({ confirmDialog: m.confirmDialog }))
vi.mock("next-auth/react", () => ({ useSession: () => ({ data: { user: { id: "ferme-1" } }, status: "authenticated" }) }))

const radis = { id: "radis", nom: "Radis" }
const etat = {
  step: 4, mode: "existing-planche", selectedPlancheId: "p1", plancheId: null, cultureId: null, skipVariete: true, dateMode: "manual",
  planche: { id: "p1", nom: "Planche 1", largeur: 0.8, longueur: 10 },
  espece: radis, itp: null, variete: null,
  culture: { annee: 2027, especeId: "radis", espece: radis, dateSemis: "2027-03-22T00:00:00.000Z", nbRangs: 6, longueur: 10, espacement: 5 },
}

let reponsesCulture: Response[]
const corps: { url: string; corps: Record<string, unknown> }[] = []
const envois = (url: string) => corps.filter((c) => c.url === url)

const onCreation = vi.fn()
const brouillon = () => JSON.parse(localStorage.getItem("gleba-assistant-state:ferme-1") ?? "null")

function ouvrir(surcharge: object = {}, compte = "ferme-1") {
  localStorage.setItem(`gleba-assistant-state:${compte}`, JSON.stringify({ ...etat, ...surcharge }))
  // Comme à l'écran : la fenêtre existe fermée, puis s'ouvre au clic.
  const vue = render(React.createElement(AssistantDialog, { open: false, onOpenChange: vi.fn(), onCreation }))
  vue.rerender(React.createElement(AssistantDialog, { open: true, onOpenChange: vi.fn(), onCreation }))
}
const creer = async () => fireEvent.click(await screen.findByRole("button", { name: "Créer la culture" }))

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  corps.length = 0
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} })
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method !== "POST") return Response.json({ data: [] })
    corps.push({ url, corps: JSON.parse(String(init.body)) })
    if (url === "/api/planches") {
      return envois(url).length === 1
        ? Response.json({ id: "p-neuve", nom: "Planche 4" }, { status: 201 })
        : Response.json({ error: "Nom déjà pris" }, { status: 409 })
    }
    return reponsesCulture.shift()!
  }))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.history.replaceState(null, "", "/") })

describe("Assistant Semer : saison et changement de plante", () => {
  const plante = { step: 2, itp: null, dateMode: "calculated", culture: { annee: 2026, especeId: "radis", espece: radis } }

  it("ouvert depuis la saison 2027, propose 2027 (FB-019PAN)", async () => {
    window.history.replaceState(null, "", "/maraichage/cultures?annee=2027")
    ouvrir(plante)
    fireEvent.click(await screen.findByRole("button", { name: /Suivant/ }))
    expect((await screen.findByLabelText<HTMLInputElement>("Année de culture")).value).toBe("2027")
  })

  it("une année choisie à la main n'est pas remplacée, et un champ vidé garde la dernière", async () => {
    window.history.replaceState(null, "", "/maraichage/cultures?annee=2027")
    ouvrir({ ...plante, step: 3 })
    const annee = await screen.findByLabelText<HTMLInputElement>("Année de culture")
    fireEvent.change(annee, { target: { value: "2028" } })
    fireEvent.change(annee, { target: { value: "" } })
    await waitFor(() => expect(brouillon()).toMatchObject({ anneeChoisie: true, culture: { annee: 2028 } }))
  })

  it("changer de plante oublie les dates et les rangs posés par l'itinéraire d'avant", async () => {
    const lire = vi.mocked(fetch).getMockImplementation()!
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => (String(url).startsWith("/api/especes?") ? Response.json({ data: [radis, { id: "courge", nom: "Courge" }] }) : lire(url, init))))
    ouvrir({ ...plante, itp: { id: "itp-radis", nbRangs: 6, espacement: 5 }, culture: { ...etat.culture, itpId: "itp-radis" } })
    const courge = await screen.findByRole("option", { name: /Courge/ })
    // Au clavier : la carte se choisit avec Entrée (FB-37MBXB).
    fireEvent.keyDown(courge, { key: "Enter" })
    await waitFor(() => expect(brouillon().espece.id).toBe("courge"))
    expect(brouillon().culture.dateSemis).toBeUndefined()
    expect(brouillon().culture.nbRangs).toBeUndefined()
    expect(brouillon().culture.espacement).toBeUndefined()
  })
})

describe("Assistant Semer : création de la culture", () => {
  const horsRotation = () => Response.json({
    warning: "La rotation prévoit une légumineuse.", rotationViolation: { message: "La rotation prévoit une légumineuse." },
  }, { status: 409 })

  it("hors rotation : pose la question et crée la culture après accord", async () => {
    reponsesCulture = [horsRotation(), Response.json({ id: 31 }, { status: 201 })]
    m.confirmDialog.mockResolvedValue(true)
    ouvrir()
    await creer()

    await screen.findByText("Culture créée avec succès !")
    expect(m.confirmDialog.mock.calls[0][0]).toContain("La rotation prévoit une légumineuse.")
    expect(envois("/api/cultures").map((e) => e.corps.confirmRotation)).toEqual([false, true])
    // L'écran resté derrière relit ses cultures, une seule fois.
    expect(onCreation).toHaveBeenCalledTimes(1)
  })

  it("hors rotation sans accord : rien n'est créé, aucune erreur affichée", async () => {
    reponsesCulture = [horsRotation()]
    m.confirmDialog.mockResolvedValue(false)
    ouvrir()
    await creer()

    await waitFor(() => expect(m.confirmDialog).toHaveBeenCalled())
    await screen.findByRole("button", { name: "Créer la culture" })
    expect(envois("/api/cultures")).toHaveLength(1)
    expect(m.toast).not.toHaveBeenCalled()
    expect(onCreation).not.toHaveBeenCalled()
  })

  it("culture refusée sur une planche neuve : le second essai garde la planche créée", async () => {
    reponsesCulture = [
      Response.json({ error: "Largeur insuffisante", suggestions: ["Réduire à 4 rangs"] }, { status: 400 }),
      Response.json({ id: 32 }, { status: 201 }),
    ]
    ouvrir({ mode: "new-planche", selectedPlancheId: null, planche: { nom: "Planche 4", largeur: 0.8, longueur: 10 } })
    await creer()
    await waitFor(() => expect(m.toast.mock.lastCall?.[0].description).toContain("Largeur insuffisante"))
    expect(m.toast.mock.lastCall?.[0].description).toContain("La planche « Planche 4 » est créée")

    await creer()
    await screen.findByText("Culture créée avec succès !")
    expect(envois("/api/planches")).toHaveLength(1)
    expect(envois("/api/cultures").map((e) => e.corps.plancheId)).toEqual(["p-neuve", "p-neuve"])
  })

  it("brouillon repris : la planche garde le nom et les dimensions saisis", async () => {
    reponsesCulture = [Response.json({ id: 34 }, { status: 201 })]
    ouvrir({ mode: "new-planche", selectedPlancheId: null, planche: { nom: "Serre 2", largeur: 1.2, longueur: 30 } })
    await creer()

    await screen.findByText("Culture créée avec succès !")
    expect(envois("/api/planches")[0].corps).toMatchObject({ nom: "Serre 2", largeur: 1.2, longueur: 30 })
  })

  it("ne reprend pas le brouillon commencé dans un autre compte, la démo par exemple", async () => {
    ouvrir({}, "demo")
    await screen.findByRole("dialog")
    expect(screen.queryByText("Session précédente restaurée.")).toBeNull()
    expect(screen.queryByRole("button", { name: "Créer la culture" })).toBeNull()
  })

  it("première ouverture : n'annonce pas de session restaurée", async () => {
    const vue = render(React.createElement(AssistantDialog, { open: false, onOpenChange: vi.fn() }))
    vue.rerender(React.createElement(AssistantDialog, { open: true, onOpenChange: vi.fn() }))
    await screen.findByRole("dialog")
    expect(screen.queryByText("Session précédente restaurée.")).toBeNull()
  })

  it("montre ce que le serveur demande de vérifier", async () => {
    reponsesCulture = [Response.json({ id: 33, warnings: ["Planche déjà occupée jusqu'au 12 avril."] }, { status: 201 })]
    ouvrir()
    await creer()

    await screen.findByText("Culture créée avec succès !")
    expect(m.toast.mock.lastCall?.[0].description).toContain("déjà occupée jusqu'au 12 avril")
  })
})

describe("Assistant Semer : graines manquantes au récapitulatif", () => {
  // 8 m² à 2 g/m² : 16 g, soit 18,4 g avec la marge ; 100 graines de radis par gramme.
  const espece = { ...radis, modeSemis: "graine_directe", doseSemis: 2, uniteDose: "g_m2", margeSecuritePct: 15 }
  const alerte = /Stock insuffisant|Juste pour la germination|Stock non vérifiable/
  const ouvrirAvecStock = (stock: object) =>
    ouvrir({ espece, variete: { id: "v1", especeId: "radis", ...stock }, skipVariete: false })
  const creerMalgreTout = async () => {
    reponsesCulture = [Response.json({ id: 35 }, { status: 201 })]
    await creer()
    await screen.findByText("Culture créée avec succès !")
    expect(envois("/api/cultures")).toHaveLength(1)
  }

  it("rouge sous le besoin, et la création reste possible", async () => {
    ouvrirAvecStock({ userStockGraines: 12 })
    expect(await screen.findByText(/Stock insuffisant : il manque ≈ 400 graines \(4 g\)/)).toBeTruthy()
    await creerMalgreTout()
  })

  it("ambre quand la marge de germination n'est pas couverte, sans bloquer", async () => {
    ouvrirAvecStock({ userStockGraines: 17 })
    expect(await screen.findByText(/Juste pour la germination : il manque ≈ 140 graines \(1,4 g\)/)).toBeTruthy()
    expect(screen.queryByText(/Stock insuffisant/)).toBeNull()
    await creerMalgreTout()
  })

  it("aucune alerte quand le stock couvre le besoin et la marge", async () => {
    ouvrirAvecStock({ userStockGraines: 19 })
    await screen.findByRole("button", { name: "Créer la culture" })
    expect(screen.queryByText(alerte)).toBeNull()
  })

  it("semis direct : un stock compté en graines se compare et se dit en graines", async () => {
    ouvrirAvecStock({ userStockNbGraines: 1000 })
    expect(await screen.findByText(/il manque ≈ 600 graines \(6 g\)/)).toBeTruthy()
    expect(screen.getByText(/Stock utilisable : 1\s000 graines \(≈ 10 g\)/)).toBeTruthy()
  })
})
