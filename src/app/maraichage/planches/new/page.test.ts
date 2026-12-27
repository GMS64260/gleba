// @vitest-environment jsdom

import * as React from "react"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const m = vi.hoisted(() => ({ router: { push: vi.fn() }, toast: vi.fn() }))
vi.mock("next/navigation", () => ({ useRouter: () => m.router }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: m.toast }) }))
vi.mock("@/hooks/use-settings", () => ({ useSettings: () => ({ defaultPlancheLargeur: 0.8, defaultPlancheLongueur: 10 }) }))
vi.mock("@/components/shell/AppHeader", () => ({ AppHeader: () => null, PageToolbar: () => null }))

import NewPlanchePage from "./page"

let parcelles: () => Response
let envoi: Record<string, unknown> | null

beforeEach(() => {
  vi.clearAllMocks()
  envoi = null
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} })
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (url.startsWith("/api/planches?")) return Response.json({ data: [], total: 0 })
    if (url === "/api/carte") return parcelles()
    if (url === "/api/planches" && init?.method === "POST") {
      envoi = JSON.parse(String(init.body))
      return Response.json({ id: "pl-1" }, { status: 201 })
    }
    throw new Error(`Requête inattendue : ${url}`)
  }))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

async function enregistrer() {
  render(React.createElement(NewPlanchePage))
  await waitFor(() => expect((screen.getByLabelText(/Nom de la planche/) as HTMLInputElement).value).toBe("Planche 1"))
  await waitFor(() => expect(document.body.textContent).toMatch(/Parcelle|parcelle/))
  fireEvent.click(screen.getByRole("button", { name: "Enregistrer" }))
  await waitFor(() => expect(envoi).not.toBeNull())
}

describe("Nouvelle planche : rattachement à la parcelle", () => {
  it("choisit d'office la seule parcelle du compte", async () => {
    parcelles = () => Response.json([{ id: "parc-1", nom: "Ferme", usage: "culture", couches: [] }])
    await enregistrer()
    expect(envoi).toMatchObject({ nom: "Planche 1", parcelleGeoId: "parc-1" })
  })

  it("dit qu'il manque une parcelle au lieu de cacher le champ", async () => {
    parcelles = () => Response.json([])
    render(React.createElement(NewPlanchePage))
    expect((await screen.findByRole("link", { name: "Créer une parcelle" })).getAttribute("href")).toBe("/parcelles")
  })

  it("n'annonce pas « aucune parcelle » quand la liste n'a pas pu être lue", async () => {
    parcelles = () => Response.json({ error: "Erreur" }, { status: 500 })
    render(React.createElement(NewPlanchePage))
    await waitFor(() => expect((screen.getByLabelText(/Nom de la planche/) as HTMLInputElement).value).toBe("Planche 1"))
    expect(screen.queryByText(/Aucune parcelle enregistrée/)).toBeNull()
  })
})
