// @vitest-environment jsdom
import { createElement, type ComponentType } from "react"
import { cleanup, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const m = vi.hoisted(() => ({
  toast: vi.fn(),
  router: { replace: vi.fn(), push: vi.fn() },
  recherche: new URLSearchParams(),
}))
vi.mock("next/navigation", () => ({ useRouter: () => m.router, useSearchParams: () => m.recherche, usePathname: () => "/elevage" }))
vi.mock("next-auth/react", () => ({ useSession: () => ({ status: "authenticated", data: { user: { id: "eleveur-fictif" } } }) }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: m.toast }) }))
vi.mock("@/hooks/use-devise", () => ({ useDevise: () => "EUR" }))

import { AffinageSubTab } from "./AffinageSubTab"
import { AlimentationTab, ConsommationsSubTab } from "./AlimentationTab"
import { AnimauxTab } from "./AnimauxTab"
import { LaitSubTab } from "./LaitSubTab"
import { LivraisonLaitSubTab } from "./LivraisonLaitSubTab"
import { ProductionTab } from "./ProductionTab"
import { ReproductionTab } from "./ReproductionTab"
import { ReservationsSubTab } from "./ReservationsSubTab"
import { SyntheseSanitaireCheptel } from "./SyntheseSanitaireCheptel"

const ecrans: Array<[string, ComponentType, string, string, RegExp]> = [
  ["ventes", ProductionTab, "ventes", "/api/elevage/ventes", /Aucune vente enregistrée/],
  ["œufs", ProductionTab, "oeufs", "/api/elevage/production-oeufs", /Aucune production enregistrée/],
  ["abattages", ProductionTab, "abattages", "/api/elevage/abattages", /Aucun abattage enregistré/],
  ["animaux", AnimauxTab, "animaux", "/api/elevage/animaux", /Aucun animal trouvé/],
  ["lots", AnimauxTab, "lots", "/api/elevage/lots", /Aucun lot enregistré/],
  ["aliments", AlimentationTab, "stocks", "/api/elevage/aliments", /Aucun aliment enregistré/],
  ["soins", AlimentationTab, "soins", "/api/elevage/soins", /Aucun soin enregistré/],
  ["consommations", ConsommationsSubTab, "", "/api/elevage/consommations-aliments", /Aucune consommation enregistrée/],
  ["naissances", ReproductionTab, "naissances", "/api/elevage/naissances", /Aucune naissance enregistrée/],
  ["saillies", ReproductionTab, "saillies", "/api/elevage/saillies", /Aucune saillie/],
  ["campagnes", ReproductionTab, "campagnes", "/api/elevage/campagnes", /Aucune campagne/],
  ["réservations", ReservationsSubTab, "", "/api/elevage/reservations", /Aucune réservation/],
  ["cave", AffinageSubTab, "", "/api/elevage/affinage", /Aucun lot en cave/],
  ["synthèse sanitaire", SyntheseSanitaireCheptel, "", "/api/elevage/statuts-sanitaires", /Aucune qualification structurée/],
]

let enEchec: string | null
beforeEach(() => {
  vi.clearAllMocks()
  window.localStorage.clear()
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} })
  vi.stubGlobal("fetch", vi.fn(async (url: RequestInfo | URL) => {
    const chemin = String(url).split("?")[0]
    if (chemin === enEchec) return Response.json({ error: "Erreur interne" }, { status: 500 })
    if (chemin === "/api/carte") return Response.json([])
    // Le stock d'œufs n'a pas de réponse sans chiffres : absent ici.
    if (chemin === "/api/elevage/stock-oeufs") return Response.json({}, { status: 503 })
    return Response.json({ data: [] })
  }))
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe("élevage : une lecture en échec n'est pas une liste vide", () => {
  it.each(ecrans)("%s", async (_nom, ecran, sousOnglet, route, texteVide) => {
    m.recherche = new URLSearchParams(sousOnglet ? { sub: sousOnglet } : {})
    window.history.replaceState(null, "", `/elevage?${m.recherche}`)

    enEchec = null
    render(createElement(ecran))
    expect((await screen.findAllByText(texteVide)).length).toBeGreaterThan(0)
    cleanup()

    enEchec = route
    render(createElement(ecran))
    expect((await screen.findAllByText(/n’a pas pu être chargée/)).length).toBeGreaterThan(0)
    await waitFor(() => expect(screen.queryByText(texteVide)).toBeNull())
  })
})

// Fiche du 2026-12-27 : « Aucune récolte enregistrée » après une coupure invitait à ressaisir.
it("la ruche non lue le dit, propose de réessayer, puis montre la liste vide", async () => {
  m.recherche = new URLSearchParams({ sub: "ruche" })
  window.history.replaceState(null, "", "/elevage?sub=ruche")
  enEchec = "/api/elevage/production-ruche"
  render(createElement(ProductionTab))
  expect((await screen.findByRole("alert")).textContent).toMatch(/n’ont pas pu être lues/)
  expect(screen.queryByText(/Aucune récolte enregistrée/)).toBeNull()
  enEchec = null
  screen.getByRole("button", { name: "Réessayer" }).click()
  expect(await screen.findByText(/Aucune récolte enregistrée/)).toBeTruthy()
})

// Fiche du 2026-12-28 : « 100 derniers enregistrements » au-dessus de 361 collectes.
describe("l'historique des œufs compte les collectes affichées", () => {
  const collectes = (n: number) => Array.from({ length: n }, (_, i) => ({ id: i + 1, date: "2026-03-01T00:00:00.000Z", quantite: 10, casses: 0, sales: 0, calibre: null, notes: null, lot: null, animal: null }))
  it.each([
    [3, 3, "3 collectes en 2026, les plus récentes d’abord"],
    [1, 1, "1 collecte en 2026, les plus récentes d’abord"],
    [3, 12, "3 collectes sur 12 en 2026, les plus récentes d’abord"],
  ])("%i lues sur %i", async (lues, total, texte) => {
    enEchec = null
    const reste = globalThis.fetch
    vi.stubGlobal("fetch", vi.fn(async (url: RequestInfo | URL) => String(url).startsWith("/api/elevage/production-oeufs") ? Response.json({ data: collectes(lues), meta: { total } }) : reste(url)))
    m.recherche = new URLSearchParams({ sub: "oeufs" })
    window.history.replaceState(null, "", "/elevage?sub=oeufs")
    render(createElement(ProductionTab as ComponentType<{ year: number }>, { year: 2026 }))
    expect(await screen.findByText(texte)).toBeTruthy()
    expect(screen.queryByText(/100 derniers/)).toBeNull()
  })
})

it("les livraisons et paies du lait non lues sont dites", async () => {
  enEchec = "/api/elevage/paies-lait"
  render(createElement(LivraisonLaitSubTab))
  expect(await screen.findByText(/paies n’ont pas pu être chargées/)).toBeTruthy()
})

it("la traite reste fermée quand les délais d'attente n'ont pas été lus", async () => {
  enEchec = "/api/elevage/attentes"
  m.recherche = new URLSearchParams()
  render(createElement(LaitSubTab))
  await waitFor(() => expect(m.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Collectes non chargées" })))
})

describe("registre d'élevage (FB-BT79N3)", () => {
  it("s'ouvre sur l'année choisie en tête de page, et la nomme", async () => {
    enEchec = null
    m.recherche = new URLSearchParams("tab=animaux&sub=animaux")
    render(createElement(AnimauxTab as ComponentType<{ year: number }>, { year: 2025 }))
    const bouton = await screen.findByRole("button", { name: /Registre 2025/ })
    expect(decodeURIComponent(bouton.closest("a")!.getAttribute("href")!)).toContain("/api/elevage/registre-elevage?year=2025")
  })
})
