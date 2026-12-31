// @vitest-environment jsdom

import * as React from "react"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { ConsommationsTab } from "./ConsommationsTab"

const m = vi.hoisted(() => ({ toast: vi.fn(), confirmDialog: vi.fn(), garder: vi.fn() }))
vi.mock("@/hooks/use-devise", () => ({ useDevise: () => "EUR" }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: m.toast }) }))
vi.mock("@/lib/global-dialog", () => ({ confirmDialog: m.confirmDialog }))
vi.mock("@/lib/creation-cliente", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/creation-cliente")>()), garderSousPortee: m.garder }))

const sortie = {
  id: 4, date: "2026-11-20T00:00:00.000Z", especeId: "carotte", quantite: 3, unite: "kg", prix: null,
  destinationId: "Don", notes: null, espece: { id: "carotte", nom: "Carotte", couleur: null }, destination: null,
}
let lireSorties: () => Response
let annuler: () => Response

beforeEach(() => {
  vi.clearAllMocks()
  lireSorties = () => Response.json({ consommations: [sortie], stocksNet: {} })
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === "DELETE") return annuler()
    return url === "/api/consommations" ? lireSorties() : Response.json({ data: [] })
  }))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe("Sorties de stock", () => {
  it("une lecture en échec n'est pas « aucune sortie », et se relance", async () => {
    lireSorties = () => Response.json({ error: "Service indisponible" }, { status: 503 })
    render(React.createElement(ConsommationsTab))

    expect((await screen.findByRole("alert")).textContent).toContain("n'ont pas pu être chargées")
    expect(screen.queryByText("Aucune sortie de stock enregistrée")).toBeNull()
    lireSorties = () => Response.json({ consommations: [sortie], stocksNet: {} })
    fireEvent.click(screen.getByRole("button", { name: "Réessayer" }))

    expect(await screen.findByText("Carotte")).toBeTruthy()
  })

  it("les destinations non lues ne cachent pas l'historique", async () => {
    const lire = fetch
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) =>
      url.includes("destinations") ? Response.json({ error: "Service indisponible" }, { status: 503 }) : lire(url, init)))
    render(React.createElement(ConsommationsTab))

    expect(await screen.findByText("Carotte")).toBeTruthy()
    expect(screen.queryByText(/n'ont pas pu être chargées/)).toBeNull()
  })

  it("dit pourquoi une sortie ne peut pas être annulée", async () => {
    const raison = "Ce lot est engagé dans une vente en caisse."
    annuler = () => Response.json({ error: raison }, { status: 409 })
    m.confirmDialog.mockResolvedValue(true)
    render(React.createElement(ConsommationsTab))
    fireEvent.click(await screen.findByRole("button", { name: "Annuler la sortie" }))

    await waitFor(() => expect(m.toast).toHaveBeenCalledWith(expect.objectContaining({ description: raison })))
  })
})

describe("Sorties de stock : l'inventaire affiché ailleurs se relit (FB-Q00ECF)", () => {
  it("prévient la page après une annulation réussie, pas après un refus", async () => {
    const onStockModifie = vi.fn()
    m.confirmDialog.mockResolvedValue(true)
    annuler = () => Response.json({ error: "Refus." }, { status: 409 })
    render(React.createElement(ConsommationsTab as React.FC<{ onStockModifie: () => void }>, { onStockModifie }))
    fireEvent.click(await screen.findByRole("button", { name: "Annuler la sortie" }))
    await waitFor(() => expect(m.toast).toHaveBeenCalled())
    expect(onStockModifie).not.toHaveBeenCalled()
    annuler = () => Response.json({ success: true })
    fireEvent.click(screen.getByRole("button", { name: "Annuler la sortie" }))
    await waitFor(() => expect(onStockModifie).toHaveBeenCalledTimes(1))
  })
})

/**
 * Fiche du 2026-12-31 : la sortie enregistrée, sa réponse perdue, l'écran disait « Pas de connexion au
 * serveur. Réessayez. » et la même perte, ressaisie après rechargement, était déduite deux fois.
 */
describe("Sorties de stock : réponse perdue", () => {
  it("dit que la sortie est peut-être enregistrée, relit le journal derrière la saisie et garde la portée de reprise", async () => {
    const lire = fetch
    lireSorties = () => Response.json({ consommations: [sortie], stocksNet: {}, porteeSortie: "portee-sortie-fictive" })
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === "POST") throw new TypeError("Pas de connexion au serveur. Réessayez.")
      if (url.startsWith("/api/especes")) return Response.json({ data: [{ id: "carotte", nom: "Carotte", prixKg: null, uniteRendement: "kg" }] })
      return lire(url, init)
    }))
    render(React.createElement(ConsommationsTab))
    fireEvent.click(await screen.findByRole("button", { name: /Nouvelle sortie/ }))
    await waitFor(() => expect(screen.getByRole("option", { name: /Carotte/ })).toBeTruthy())
    fireEvent.change(screen.getByLabelText("Espèce *"), { target: { value: "carotte" } })
    fireEvent.change(screen.getByLabelText(/Quantité/), { target: { value: "2,5" } })
    const lectures = () => vi.mocked(fetch).mock.calls.filter(([url, init]) => url === "/api/consommations" && !init?.method).length
    const avant = lectures()
    fireEvent.submit(screen.getByLabelText("Espèce *").closest("form")!)
    await waitFor(() => expect(m.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Réponse non reçue", description: expect.stringContaining("peut-être enregistrée") })))
    await waitFor(() => expect(lectures()).toBe(avant + 1))
    // La portée servie par la lecture est gardée : c'est elle qui fait retrouver la clé après un rechargement.
    expect(m.garder).toHaveBeenCalledWith("/api/consommations", "portee-sortie-fictive")
    // La saisie reste ouverte, sans passer par le squelette de chargement.
    expect((screen.getByLabelText(/Quantité/) as HTMLInputElement).value).toBe("2,5")
  })
})

