// @vitest-environment jsdom
/** Suites de FB-QACFSI (2026-12-26) : le lien copié après un changement d'onglet perdait l'année choisie. */
import { createElement } from "react"
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

// Comme dans Next : l'adresse écrite par l'API History se relit au rendu suivant.
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(window.location.search),
  usePathname: () => "/elevage",
}))
vi.mock("next-auth/react", () => ({ useSession: () => ({ status: "authenticated", data: { user: { id: "ferme-fictive" } } }) }))
vi.mock("@/hooks/use-elevage-modes", () => ({ useElevageModes: () => ({ filieres: ["rente"] }) }))
const vide = vi.hoisted(() => () => null)
vi.mock("@/components/shell/AppHeader", () => ({ AppHeader: vide }))
vi.mock("@/components/chat/ChatPanel", () => ({ ChatPanel: vide }))
vi.mock("@/components/tours/tour-elevage", () => ({ TourElevage: vide }))
vi.mock("@/components/premiers-pas-banner", () => ({ PremiersPasBanner: vide }))
vi.mock("@/components/elevage/CalendrierTab", () => ({ CalendrierTab: vide }))
vi.mock("@/components/elevage/DashboardTab", () => ({ DashboardTab: vide }))
vi.mock("@/components/elevage/DashboardCompagnie", () => ({ DashboardCompagnie: vide }))
vi.mock("@/components/elevage/AnimauxTab", () => ({ AnimauxTab: vide }))
vi.mock("@/components/elevage/ProductionTab", () => ({ ProductionTab: vide }))
vi.mock("@/components/elevage/AlimentationTab", () => ({ AlimentationTab: vide }))
vi.mock("@/components/elevage/EspecesTab", () => ({ EspecesTab: vide }))
vi.mock("@/components/elevage/RacesTab", () => ({ RacesTab: vide }))
vi.mock("@/components/elevage/ReproductionTab", () => ({ ReproductionTab: vide }))
const carte = vi.hoisted(() => ({ props: null as null | { parcelleDemandee: string | null; elevage: { onFiche: (id: string | null) => void; onEnAttente: (oui: boolean) => void } } }))
const confirmer = vi.hoisted(() => vi.fn(async () => false))
vi.mock("@/lib/global-dialog", () => ({ confirmDialog: confirmer }))
vi.mock("next/dynamic", () => ({ default: () => (props: NonNullable<typeof carte.props>) => { carte.props = props; return "Carte des parcelles" } }))
import ElevagePage from "./page"

beforeEach(() => window.localStorage.clear())
afterEach(cleanup)

const onglet = (id: string) => document.querySelector<HTMLElement>(`[data-module-tab="${id}"]`)!
const adresse = () => Object.fromEntries(new URLSearchParams(window.location.search))

it("changer d'onglet garde l'année dans l'adresse, et rien d'autre", async () => {
  window.history.replaceState(null, "", "/elevage?tab=production&sub=oeufs&annee=2025")
  render(createElement(ElevagePage))
  await screen.findByText("Dashboard & Soins")
  fireEvent.click(onglet("animaux"))
  expect(adresse()).toEqual({ tab: "animaux", annee: "2025" })
})

it("sans année dans l'adresse, l'onglet n'en ajoute pas ; un ancien nom d'onglet la garde", async () => {
  window.history.replaceState(null, "", "/elevage?tab=animaux")
  const { unmount } = render(createElement(ElevagePage))
  fireEvent.click(onglet("production"))
  expect(adresse()).toEqual({ tab: "production" })
  unmount()
  window.history.replaceState(null, "", "/elevage?tab=lots&annee=2025")
  render(createElement(ElevagePage))
  await waitFor(() => expect(adresse()).toEqual({ tab: "animaux", sub: "lots", annee: "2025" }))
})

it("l'onglet Carte ouvre la parcelle de l'adresse, et l'adresse suit la fiche ouverte", async () => {
  window.history.replaceState(null, "", "/elevage?tab=carte&parcelle=pre&annee=2025")
  render(createElement(ElevagePage))
  await screen.findByText("Carte des parcelles")
  expect(carte.props!.parcelleDemandee).toBe("pre")
  act(() => carte.props!.elevage.onFiche("verger"))
  expect(adresse()).toEqual({ tab: "carte", parcelle: "verger", annee: "2025" })
  act(() => carte.props!.elevage.onFiche(null))
  expect(adresse()).toEqual({ tab: "carte", annee: "2025" })
})

it("quitter la carte avec une saisie en attente demande d'abord ; recliquer Carte garde la fiche", async () => {
  window.history.replaceState(null, "", "/elevage?tab=carte&parcelle=pre")
  render(createElement(ElevagePage))
  await screen.findByText("Carte des parcelles")
  fireEvent.click(onglet("carte"))
  expect(adresse()).toEqual({ tab: "carte", parcelle: "pre" })
  act(() => carte.props!.elevage.onEnAttente(true))
  await act(async () => { fireEvent.click(onglet("animaux")) })
  expect(adresse()).toEqual({ tab: "carte", parcelle: "pre" })
  confirmer.mockResolvedValueOnce(true)
  await act(async () => { fireEvent.click(onglet("animaux")) })
  expect(adresse()).toEqual({ tab: "animaux" })
})

it("le menu « Plus » ne double plus l'onglet Carte", async () => {
  window.history.replaceState(null, "", "/elevage")
  render(createElement(ElevagePage))
  fireEvent.keyDown(screen.getByRole("button", { name: "Autres actions d’élevage" }), { key: "Enter" })
  expect((await screen.findAllByRole("menuitem")).map((m) => m.textContent)).toEqual(["Tournée", "Inventaire", "Économie", "Assistant IA"])
})
