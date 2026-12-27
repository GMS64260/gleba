// @vitest-environment jsdom

import * as React from "react"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const m = vi.hoisted(() => ({ router: { push: vi.fn() }, toast: vi.fn() }))
vi.mock("next/navigation", () => ({ useRouter: () => m.router }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: m.toast }) }))

import OnboardingPage from "./page"

type Reponse = () => Response
let prefs: Record<string, unknown>
let fiche: Record<string, unknown> | null
let communes: Reponse
let configurer: Reponse
let envois: Record<string, unknown>[]
let termine: number

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  prefs = {}
  fiche = null
  envois = []
  termine = 0
  communes = () => Response.json([])
  configurer = () => Response.json({ parcelle: null })
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} })
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (url === "/api/user/preferences") return Response.json(init?.method === "PUT" ? { success: true } : prefs)
    if (url === "/api/exploitation") return Response.json({ data: fiche })
    if (url.startsWith("/api/carte/communes")) return communes()
    if (url === "/api/onboarding") { termine += 1; return Response.json({ completed: true }) }
    if (url === "/api/onboarding/configurer") {
      envois.push(JSON.parse(String(init?.body)))
      return configurer()
    }
    throw new Error(`Requête inattendue : ${url}`)
  }))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const coupure: Reponse = () => { throw new TypeError("Failed to fetch") }
const monter = () => render(React.createElement(OnboardingPage))
const cliquer = async (nom: RegExp | string) => fireEvent.click(await screen.findByRole("button", { name: nom }))
const titresToasts = () => m.toast.mock.calls.map(([t]) => t.title)

describe("Première connexion : commune", () => {
  it("ne passe pas à la suite avec une commune tapée mais pas choisie", async () => {
    monter()
    const champ = await screen.findByLabelText("Commune")
    fireEvent.change(champ, { target: { value: "Périgueux" } })
    await cliquer("Continuer")

    expect(await screen.findByText(/Choisissez votre commune dans la liste/)).toBeTruthy()
    expect(champ.getAttribute("aria-invalid")).toBe("true")
    expect(envois).toEqual([])
  })

  it("dit qu'aucune commune n'est trouvée, et qu'une recherche en panne est en panne", async () => {
    monter()
    const champ = await screen.findByLabelText("Commune")
    fireEvent.change(champ, { target: { value: "Pérrigueu" } })
    expect(await screen.findByText(/Aucune commune trouvée/)).toBeTruthy()

    communes = () => Response.json({ error: "indisponible" }, { status: 502 })
    fireEvent.change(champ, { target: { value: "Périgueux" } })
    expect(await screen.findByText(/Recherche de commune indisponible/)).toBeTruthy()
  })

  it("prévient quand la connexion est coupée au lieu de rester sans réponse", async () => {
    configurer = coupure
    monter()
    await screen.findByLabelText("Commune")
    await cliquer("Continuer")
    await waitFor(() => expect(titresToasts()).toContain("Connexion interrompue"))
  })
})

describe("Première connexion : production", () => {
  it("demande l'effectif des animaux cochés au lieu de les oublier", async () => {
    prefs = { onboardingEtape: "production", modulesActifs: ["elevage"] }
    monter()
    await cliquer("Poules pondeuses")
    await cliquer("Continuer")
    await waitFor(() => expect(m.toast).toHaveBeenCalled())
    expect(m.toast.mock.calls[0][0].description).toContain("Poules pondeuses")
    expect(envois).toEqual([])
  })
})

describe("Première connexion : démarrage", () => {
  it("n'ouvre pas une application vide quand les données d'exemple n'ont pas pu être créées", async () => {
    prefs = { onboardingEtape: "demarrage", modulesActifs: ["maraichage"] }
    configurer = () => Response.json({ error: "Erreur interne du serveur" }, { status: 500 })
    monter()
    fireEvent.click(await screen.findByRole("checkbox"))
    await cliquer("Démarrer")
    await waitFor(() => expect(titresToasts()).toContain("Données d'exemple non créées"))
    expect(termine).toBe(0)
    expect(m.router.push).not.toHaveBeenCalled()
  })

  it("après une reprise, rappelle la ville déjà enregistrée", async () => {
    prefs = { onboardingEtape: "demarrage", modulesActifs: ["maraichage"] }
    fiche = { ville: "Périgueux", codePostal: "24000" }
    monter()
    expect(await screen.findByText("Périgueux")).toBeTruthy()
    expect(document.body.textContent).not.toContain("Localisation à définir")
  })
})
