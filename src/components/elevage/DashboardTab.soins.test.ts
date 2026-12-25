// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { createElement } from "react"
import { cleanup, render, screen, within } from "@testing-library/react"

const stables = vi.hoisted(() => ({ toast: vi.fn() }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: stables.toast }) }))
vi.mock("@/lib/elevage/filiere-context", async (original) => ({
  ...await original<typeof import("@/lib/elevage/filiere-context")>(),
  useFiliereSelection: () => "toutes",
}))

import { DashboardTab } from "./DashboardTab"

const statistiques = {
  stats: { animauxActifs: 25, animauxTotal: 25, lotsActifs: 1, ventesAnnee: 0, ventesAnneePrecedente: 0, tauxPonte: null, fcr: null },
  productions: [], animauxParType: [], productionOeufsMois: [],
  ventesParCategorie: { categories: [], mois: [] },
}
// Vermifuge sur un lot de pondeuses : aucun délai lait, dix jours sur les œufs.
const attentePondeuses = {
  soinId: 12, key: "lot:3:vermifuge", soinIds: [12], date: "2026-12-20T00:00:00.000Z", traitement: "Vermifuge essai",
  cible: { type: "lot", id: 3, label: "Pondeuses essai", nom: "Pondeuses essai" },
  lait: null, viande: null,
  oeufs: { finAttente: "2026-12-30T12:00:00.000Z", remiseVente: "2026-12-31T12:00:00.000Z" },
}

const servir = (reponses: { taches: () => Response; attentes: () => Response }) =>
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    if (url.startsWith("/api/elevage/stats")) return Response.json(statistiques)
    if (url.startsWith("/api/elevage/taches")) return reponses.taches()
    if (url === "/api/elevage/attentes") return reponses.attentes()
    return Response.json({})
  }))

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe("tableau de bord Élevage — soins et délais d'attente", () => {
  it("donne la date de remise en vente des œufs dans le tableau des délais", async () => {
    servir({
      taches: () => Response.json({ soins: [], stats: {} }),
      attentes: () => Response.json({ data: [attentePondeuses] }),
    })
    render(createElement(DashboardTab, { year: 2026 }))
    const tableau = await screen.findByRole("table")
    expect(within(tableau).getByText(/Œufs/)).toBeTruthy()
    expect(within(tableau).getByText("le 31/12/2026")).toBeTruthy()
  })

  it("n'annonce pas que tout est à jour quand les soins n'ont pas pu être lus", async () => {
    const echec = () => Response.json({ error: "Erreur" }, { status: 500 })
    servir({ taches: echec, attentes: echec })
    render(createElement(DashboardTab, { year: 2026 }))
    expect(await screen.findByText(/Les soins n'ont pas pu être chargés/)).toBeTruthy()
    expect(await screen.findByText("Soins non chargés")).toBeTruthy()
    expect(await screen.findByText(/Délais d'attente non chargés/)).toBeTruthy()
    expect(screen.queryByText("Tous les soins sont à jour !")).toBeNull()
    expect(screen.queryByText("Aucun soin à faire")).toBeNull()
  })
})
