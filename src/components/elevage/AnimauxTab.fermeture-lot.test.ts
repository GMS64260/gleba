// @vitest-environment jsdom
import { createElement } from "react"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

const m = vi.hoisted(() => ({
  toast: vi.fn(),
  confirmer: vi.fn(),
  recherche: new URLSearchParams("tab=animaux&sub=lots"),
}))
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }), useSearchParams: () => m.recherche, usePathname: () => "/elevage" }))
vi.mock("next-auth/react", () => ({ useSession: () => ({ status: "authenticated", data: { user: { id: "eleveur-fictif" } } }) }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: m.toast }) }))
vi.mock("@/hooks/use-devise", () => ({ useDevise: () => "EUR" }))
vi.mock("@/lib/global-dialog", () => ({ confirmDialog: m.confirmer, alertDialog: vi.fn() }))

import { AnimauxTab } from "./AnimauxTab"

const pondeuses = {
  id: 7, nom: "Pondeuses 2025", dateArrivee: "2025-03-01T00:00:00.000Z", quantiteInitiale: 50, quantiteActuelle: 50,
  provenance: "Couvoir", prixAchatTotal: null, notes: null, statut: "actif", parcelleGeo: null,
  especeAnimale: { id: "poule", nom: "Poule pondeuse", type: "volaille", filiere: "rente", couleur: null },
  _count: { animaux: 0, productionsOeufs: 40, soins: 0 },
  effectifCalcule: 50, nominatifsActifs: 0, effectifCollectif: 50,
}
let lot: Omit<typeof pondeuses, "statut"> & { statut: string }
let corps: Array<Record<string, unknown>>
/** Têtes que la route compte encore au moment de chaque envoi. */
let restantes: number

beforeEach(() => {
  vi.clearAllMocks()
  window.localStorage.clear()
  window.history.replaceState(null, "", `/elevage?${m.recherche}`)
  lot = { ...pondeuses }
  corps = []
  restantes = 50
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} })
  vi.stubGlobal("fetch", vi.fn(async (url: RequestInfo | URL, options?: RequestInit) => {
    const chemin = String(url).split("?")[0]
    if (chemin === "/api/elevage/lots" && options?.method === "PATCH") {
      const envoye = JSON.parse(String(options.body)) as Record<string, unknown>
      corps.push(envoye)
      // Même refus que la route tant que la fermeture n'est pas confirmée.
      if (envoye.forcerCloture !== true || envoye.effectifConfirme !== restantes) {
        return Response.json({ error: `Le lot compte encore ${restantes} tête(s)`, code: "LOT_NON_SOLDE", effectifRestant: restantes }, { status: 409 })
      }
      return Response.json({ data: lot })
    }
    if (chemin === "/api/elevage/lots") return Response.json({ data: [lot] })
    if (chemin === "/api/carte") return Response.json([])
    return Response.json({ data: [] })
  }))
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it("ferme un lot saisi en nombre, sur une seconde confirmation, et date la sortie", async () => {
  m.confirmer.mockResolvedValue(true)
  render(createElement(AnimauxTab))
  fireEvent.click(await screen.findByRole("button", { name: "Clôturer" }))

  await waitFor(() => expect(m.toast).toHaveBeenCalledWith({ title: "Lot clôturé" }))
  expect(m.confirmer.mock.calls[1][0]).toContain("compte encore 50 têtes")
  expect(corps).toEqual([
    { id: 7, statut: "termine" },
    { id: 7, statut: "termine", forcerCloture: true, effectifConfirme: 50, dateReforme: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) },
  ])
})

it("corrigé à 55 têtes pendant la question, le lot ne se ferme qu'après un accord pour 55", async () => {
  m.confirmer.mockImplementation(async (texte: string) => { if (texte.includes("compte encore 50")) restantes = 55; return true })
  render(createElement(AnimauxTab))
  fireEvent.click(await screen.findByRole("button", { name: "Clôturer" }))

  await waitFor(() => expect(m.toast).toHaveBeenCalledWith({ title: "Lot clôturé" }))
  expect(m.confirmer).toHaveBeenCalledTimes(3)
  expect(m.confirmer.mock.calls[2][0]).toMatch(/vous aviez confirmé pour 50 têtes\. Le lot Pondeuses 2025 compte encore 55 têtes/)
  expect(corps.map((c) => c.effectifConfirme)).toEqual([undefined, 50, 55])
})

it("laisse le lot ouvert si l'éleveur renonce", async () => {
  m.confirmer.mockResolvedValueOnce(true).mockResolvedValueOnce(false)
  render(createElement(AnimauxTab))
  fireEvent.click(await screen.findByRole("button", { name: "Réformer" }))

  await waitFor(() => expect(m.confirmer).toHaveBeenCalledTimes(2))
  expect(corps).toHaveLength(1)
  expect(m.toast).not.toHaveBeenCalledWith({ title: "Lot réformé" })
})

it("demande les sorties quand des fiches d'animaux présents sont dans le lot", async () => {
  lot = { ...pondeuses, nominatifsActifs: 2, effectifCollectif: 48 }
  m.confirmer.mockResolvedValue(true)
  render(createElement(AnimauxTab))
  fireEvent.click(await screen.findByRole("button", { name: "Clôturer" }))

  await waitFor(() => expect(m.toast).toHaveBeenCalledWith(expect.objectContaining({ description: "Le lot compte encore 50 tête(s)" })))
  expect(corps).toHaveLength(1)
})

it("ne compte plus les têtes d'un lot terminé", async () => {
  lot = { ...pondeuses, statut: "termine" }
  render(createElement(AnimauxTab))
  expect(await screen.findByText(/0 animaux présents/)).toBeTruthy()
  expect(screen.getByText(/· 0 tête$/)).toBeTruthy()
})
