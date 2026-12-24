// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { createElement } from "react"
import { cleanup, render, screen } from "@testing-library/react"

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams() }))
// Fonction stable : une fonction neuve à chaque rendu relancerait les chargements.
const stables = vi.hoisted(() => ({ toast: vi.fn() }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: stables.toast }) }))

import { CalendrierTab } from "./CalendrierTab"

// D299 : deux campagnes dont la fenêtre de mises bas se touche le même jour.
// Le nom qui les distingue (A, B) est en fin de libellé.
const finA = "Fin estimée — Lutte caprine A · Chèvre laitière"
const debutB = "Début estimé — Lutte caprine B · Chèvre laitière"

beforeEach(() => {
  const aujourdhui = new Date()
  aujourdhui.setHours(12, 0, 0, 0)
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    if (url.startsWith("/api/elevage/agenda")) return Response.json({ echeances: [] })
    if (url === "/api/elevage/attentes") return Response.json({ data: [] })
    if (url.startsWith("/api/elevage/taches?")) {
      return Response.json({
        soins: [], productions: [], consommations: [],
        reproduction: [
          { id: "fenetre-a-fin", kind: "fenetre_mise_bas", date: aujourdhui.toISOString(), femelle: null, libelle: finA },
          { id: "fenetre-b-debut", kind: "fenetre_mise_bas", date: aujourdhui.toISOString(), femelle: null, libelle: debutB },
        ],
        stats: {
          soinsTotal: 0, soinsFaits: 0, soinsRestants: 0, totalOeufs: 0, totalConsoKg: 0,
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

describe("calendrier de l'élevage — fenêtres de mises bas", () => {
  it("rend le libellé complet de chaque campagne, sans le couper sur une ligne", async () => {
    render(createElement(CalendrierTab))
    for (const libelle of [finA, debutB]) {
      const ligne = await screen.findByText(libelle)
      // jsdom ne calcule pas la mise en page : le seul signe observable est
      // la classe qui coupe le texte sur une ligne (`truncate`, `nowrap`).
      expect(ligne.className).not.toMatch(/truncate|whitespace-nowrap/)
      expect(ligne.className).toContain("break-words")
    }
  })
})
