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

function ouvrir(surcharge: object = {}, compte = "ferme-1") {
  localStorage.setItem(`gleba-assistant-state:${compte}`, JSON.stringify({ ...etat, ...surcharge }))
  // Comme à l'écran : la fenêtre existe fermée, puis s'ouvre au clic.
  const vue = render(React.createElement(AssistantDialog, { open: false, onOpenChange: vi.fn() }))
  vue.rerender(React.createElement(AssistantDialog, { open: true, onOpenChange: vi.fn() }))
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
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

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
