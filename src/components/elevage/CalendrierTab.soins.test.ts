// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { createElement } from "react"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams() }))
// Fonction stable : une fonction neuve à chaque rendu relancerait les chargements.
const stables = vi.hoisted(() => ({ toast: vi.fn() }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: stables.toast }) }))

import { CalendrierTab } from "./CalendrierTab"

// D356 : un soin coché par erreur ne se rouvrait pas depuis le calendrier. Le
// serveur exige un motif d'annulation, que l'écran ne demandait pas.
const envois: Array<{ url: string; corps: Record<string, unknown> }> = []

beforeEach(() => {
  envois.length = 0
  const aujourdhui = new Date()
  aujourdhui.setHours(12, 0, 0, 0)
  const soin = {
    id: 41, date: aujourdhui.toISOString(), dateReelle: aujourdhui.toISOString(), datePrevue: aujourdhui.toISOString(),
    type: "Vermifuge", description: null, produit: "Produit essai", dose: null, voie: null, cout: null, fait: true,
    animal: { id: 7, nom: "Chèvre essai", identifiant: "FR-ESSAI" }, lot: null,
  }
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === "PATCH") {
      envois.push({ url, corps: JSON.parse(String(init.body)) })
      return Response.json({ ok: true })
    }
    if (url.startsWith("/api/elevage/agenda")) return Response.json({ echeances: [] })
    if (url === "/api/elevage/attentes") return Response.json({ data: [] })
    if (url.startsWith("/api/elevage/taches?")) {
      return Response.json({
        soins: [soin], productions: [], consommations: [], reproduction: [],
        stats: {
          soinsTotal: 1, soinsFaits: 1, soinsRestants: 0, totalOeufs: 0, totalConsoKg: 0,
          estimationOeufsJour: 0, nbLotsPondeuses: 0, aPonte: false,
        },
      })
    }
    throw new Error(`Requête inattendue : ${url}`)
  }))
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe("calendrier de l'élevage — rouvrir un soin fait", () => {
  it("demande le motif de l'erreur puis l'envoie avec la réouverture", async () => {
    render(createElement(CalendrierTab))
    // Les soins faits sont repliés par défaut dans la semaine.
    fireEvent.click(await screen.findByLabelText("Afficher les tâches déjà faites"))
    fireEvent.click((await screen.findAllByText(/Vermifuge/))[0])
    fireEvent.click(await screen.findByRole("button", { name: "Rouvrir le soin" }))

    // Rien n'est envoyé avant le motif.
    fireEvent.click(await screen.findByLabelText(/erreur de saisie/))
    expect(envois).toEqual([])
    fireEvent.change(screen.getByLabelText(/Motif de l’erreur/), { target: { value: "Coché sur la mauvaise chèvre" } })
    fireEvent.click(screen.getByRole("button", { name: "Remettre à faire" }))

    await waitFor(() => expect(envois).toHaveLength(1))
    expect(envois[0].url).toBe("/api/elevage/soins")
    expect(envois[0].corps).toMatchObject({
      id: 41,
      fait: false,
      annulation: { nature: "erreur_saisie", motif: "Coché sur la mauvaise chèvre" },
    })
  })

  it("n'envoie rien si la fenêtre du motif est refermée", async () => {
    render(createElement(CalendrierTab))
    // Les soins faits sont repliés par défaut dans la semaine.
    fireEvent.click(await screen.findByLabelText("Afficher les tâches déjà faites"))
    fireEvent.click((await screen.findAllByText(/Vermifuge/))[0])
    fireEvent.click(await screen.findByRole("button", { name: "Rouvrir le soin" }))
    await screen.findByLabelText(/erreur de saisie/)
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" })
    await waitFor(() => expect(screen.queryByLabelText(/erreur de saisie/)).toBeNull())
    expect(envois).toEqual([])
  })
})

describe("calendrier de l'élevage — injection d'un protocole", () => {
  it("le bouton « Fait » de la liste enregistre l'injection, pas le soin entier", async () => {
    // Deuxième injection d'un traitement commencé avant-hier : la première est faite.
    const jour = new Date()
    jour.setHours(9, 0, 0, 0)
    const injection = {
      id: 52, injectionId: "inj-2", numeroInjection: 2, nombreInjections: 3,
      date: jour.toISOString(), dateReelle: jour.toISOString(), datePrevue: jour.toISOString(),
      type: "Traitement vétérinaire", description: null, produit: "Antibiotique essai", dose: null, voie: null, cout: null, fait: false,
      animal: { id: 7, nom: "Chèvre essai", identifiant: "FR-ESSAI" }, lot: null,
    }
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === "PATCH") {
        envois.push({ url, corps: JSON.parse(String(init.body)) })
        return Response.json({ ok: true })
      }
      if (url.startsWith("/api/elevage/agenda")) return Response.json({ echeances: [] })
      if (url === "/api/elevage/attentes") return Response.json({ data: [] })
      return Response.json({
        soins: [injection], productions: [], consommations: [], reproduction: [],
        stats: {
          soinsTotal: 1, soinsFaits: 0, soinsRestants: 1, totalOeufs: 0, totalConsoKg: 0,
          estimationOeufsJour: 0, nbLotsPondeuses: 0, aPonte: false,
        },
      })
    }))
    render(createElement(CalendrierTab))
    fireEvent.click(await screen.findByRole("button", { name: "Fait" }))
    await waitFor(() => expect(envois).toHaveLength(1))
    expect(envois[0].url).toBe("/api/elevage/soins/52/injections")
    expect(envois[0].corps).toMatchObject({ injectionId: "inj-2", statut: "realisee" })
  })

  it("dit que la semaine et les délais n'ont pas pu être chargés", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: "Erreur" }, { status: 500 })))
    render(createElement(CalendrierTab))
    expect(await screen.findByText(/Cette semaine n'a pas pu être chargée/)).toBeTruthy()
    expect(await screen.findByText(/délais d'attente n'ont pas pu être chargés/)).toBeTruthy()
  })
})
