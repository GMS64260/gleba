// @vitest-environment jsdom

import { createElement } from "react"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("next-auth/react", () => ({ useSession: () => ({ data: null, status: "unauthenticated" }) }))
vi.mock("@/hooks/use-devise", () => ({ useDevise: () => "EUR" }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast }) }))
vi.mock("@/lib/global-dialog", () => ({ confirmDialog: async () => true }))
const toast = vi.fn()

import { AssistantPlantationDialog } from "./AssistantPlantationDialog"
import { CampagneDetailDialog } from "./CampagneDetailDialog"

type Etape = { id: number; type: string; description: string; ordre: number; fait: boolean; datePrevue: null; dateRealisation: null; cout: null; notes: null }
const etape = (id: number, type: string, description: string): Etape =>
  ({ id, type, description, ordre: id, fait: false, datePrevue: null, dateRealisation: null, cout: null, notes: null })
let etapes: Etape[]
const fetchMock = vi.fn<typeof fetch>()
const appels = (methode: string) => fetchMock.mock.calls.filter(([, o]) => o?.method === methode)

beforeEach(() => {
  toast.mockReset()
  etapes = [etape(1, "preparation_sol", "Trous"), etape(2, "plantation", "Mise en terre")]
  fetchMock.mockReset().mockImplementation(async (url, options) => {
    if (options?.method === "DELETE") { etapes = etapes.filter((e) => !String(url).endsWith(`/${e.id}`)); return Response.json({ success: true }) }
    if (options?.method === "POST") return Response.json(etape(9, "plantation", "Plantation"), { status: 201 })
    if (options?.method === "PUT") return Response.json({})
    if (String(url) === "/api/arbres/campagnes/17") {
      return Response.json({ id: 17, nom: "Verger", typeFormation: "verger", nature: "regarnissage", statut: "planifiee", tauxReprise: null, datePlantationReelle: null, etapes, observations: [] })
    }
    return Response.json([])
  })
  vi.stubGlobal("fetch", fetchMock)
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe("détail d'une campagne", () => {
  const onUpdate = vi.fn()
  const ouvrir = async (onglet: RegExp) => {
    onUpdate.mockReset()
    render(createElement(CampagneDetailDialog, { campagneId: 17, open: true, onOpenChange: () => {}, onUpdate }))
    fireEvent.mouseDown(await screen.findByRole("tab", { name: onglet }), { button: 0 })
  }

  it("prévient la liste après une suppression (FB-MVU5EI)", async () => {
    await ouvrir(/^Étapes/)
    fireEvent.click(screen.getAllByRole("button", { name: /^Supprimer l'étape/ })[0])
    await screen.findByRole("tab", { name: "Étapes (1)" })
    expect(onUpdate).toHaveBeenCalledOnce()
  })

  it("ne propose pas de supprimer l'unique étape de plantation (FB-BA8KU8)", async () => {
    await ouvrir(/^Étapes/)
    expect(screen.getByText("Mise en terre")).toBeTruthy()
    expect(screen.getAllByRole("button", { name: /^Supprimer l'étape/ })).toHaveLength(1)
  })

  it("rétablit l'étape manquante et enregistre la date réelle depuis le suivi (FB-BA8KU8)", async () => {
    etapes = [etape(1, "preparation_sol", "Trous")]
    await ouvrir(/^Suivi/)
    fireEvent.change(screen.getByLabelText("Date réelle de plantation"), { target: { value: "2026-11-20" } })
    fireEvent.click(screen.getByRole("button", { name: "Enregistrer la plantation" }))
    await waitFor(() => expect(onUpdate).toHaveBeenCalledOnce())
    expect(appels("POST").map(([u]) => u)).toEqual(["/api/arbres/campagnes/17/etapes"])
    expect(appels("PUT").map(([u, o]) => [u, o?.body])).toEqual([
      ["/api/arbres/campagnes/17/etapes/9", JSON.stringify({ fait: true, dateRealisation: "2026-11-20" })],
    ])
  })
})

describe("assistant de plantation", () => {
  const ouvrir = (prefill: object) =>
    render(createElement(AssistantPlantationDialog, { open: true, onOpenChange: () => {}, prefill }))
  const champ = (label: string) => {
    const l = screen.getByText(label)
    return l.parentElement!.querySelector("input")!
  }
  const saisir = (label: string, value: string) => fireEvent.change(champ(label), { target: { value } })

  it("le budget calculé suit un prix nul ou effacé, le budget saisi reste (FB-MKZW7G)", async () => {
    const prefill = { step: 4, nombrePlants: "50" }
    ouvrir(prefill)
    saisir("Prix unitaire (€/plant)", "12,50")
    const budget = () => champ("Budget total prévu (€)").value
    await waitFor(() => expect(budget()).toBe("625,00"))
    saisir("Prix unitaire (€/plant)", "0")
    await waitFor(() => expect(budget()).toBe("0,00"))
    saisir("Prix unitaire (€/plant)", "2")
    await waitFor(() => expect(budget()).toBe("100,00"))
    saisir("Prix unitaire (€/plant)", "")
    await waitFor(() => expect(budget()).toBe(""))
    saisir("Budget total prévu (€)", "300")
    saisir("Prix unitaire (€/plant)", "0")
    await waitFor(() => expect(budget()).toBe("300"))
  })

  it("ne passe pas l'étape avec une surface négative ou illisible (FB-3MFE88)", () => {
    const prefill = { step: 2, nature: "boisement" }
    ouvrir(prefill)
    for (const faute of ["-0,5", "1,2,3"]) {
      saisir("Surface à replanter (hectares)", faute)
      fireEvent.click(screen.getByRole("button", { name: "Suivant" }))
      expect(screen.getByRole("alert").textContent).not.toBe("")
      expect(champ("Surface à replanter (hectares)")).toBeTruthy()
    }
    saisir("Surface à replanter (hectares)", "0,1")
    expect(screen.queryByRole("alert")).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "Suivant" }))
    expect(screen.getByText("Nombre total de plants")).toBeTruthy()
  })

  it("après une densité saisie à la main, « Nouvelle campagne » propose de nouveau densité et nombre de plants", async () => {
    vi.stubGlobal("fetch", vi.fn(async (_: string, init?: RequestInit) => Response.json(init?.method === "POST" ? { id: 1 } : [])))
    // Objet stable, comme dans l'écran : un objet neuf à chaque rendu remettrait la saisie à zéro.
    const prefill = { nom: "Verger fictif", surfaceHa: "0.25", essenceLibre: "Pommier", datePlantationPrevue: "2027-01-15" }
    ouvrir(prefill)
    const densite = () => champ("Densité (plants/ha)")
    const choisirLeVerger = () => { for (const bouton of [/^Verger fruitier/, "Suivant", "Suivant"]) fireEvent.click(screen.getByRole("button", { name: bouton })) }
    choisirLeVerger()
    await waitFor(() => expect(densite().value).toBe("500"))
    fireEvent.change(densite(), { target: { value: "400" } })
    for (const bouton of ["Suivant", "Suivant", "Créer la campagne"]) fireEvent.click(screen.getByRole("button", { name: bouton }))
    fireEvent.click(await screen.findByRole("button", { name: "Nouvelle campagne" }))
    choisirLeVerger()
    await waitFor(() => expect(densite().value).toBe("500"))
    await waitFor(() => expect(champ("Nombre total de plants").value).toBe("125"))
  })

  it("efface la bulle de l'assistant sur téléphone (FB-H46NTT)", () => {
    const prefill = { step: 5 }
    ouvrir(prefill)
    expect(screen.getByRole("dialog").hasAttribute("data-masque-bulle")).toBe(true)
    expect(screen.getByRole("button", { name: "Créer la campagne" }).className).toContain("w-full")
  })
})
