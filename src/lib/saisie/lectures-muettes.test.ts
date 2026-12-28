// @vitest-environment jsdom
/** Écrans qui montraient une lecture ratée comme une liste vide ou une étape à faire (2026-12-28). */
import { createElement } from "react"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock("@/hooks/use-devise", () => ({ useDevise: () => "EUR" }))
vi.mock("@/hooks/use-is-demo", () => ({ useIsDemoAccount: () => false }))
vi.mock("@/hooks/use-exploitation", () => ({ useExploitation: () => ({ contexte: { tenantId: "u1" } }) }))
vi.mock("next-auth/react", () => ({ useSession: () => ({ data: { user: { id: "u1" } }, status: "authenticated" }) }))
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams("sub=bioagresseurs"), useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/" }))

let statut: (url: string) => number
const lues = vi.fn()
beforeEach(() => {
  statut = () => 503
  lues.mockClear()
  localStorage.clear()
  vi.stubGlobal("fetch", vi.fn(async (url: string) => { lues(url); const s = statut(url); return Response.json(s === 200 ? { data: [], declarations: [], resume: null } : { error: "Indisponible" }, { status: s }) }))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it("porte-greffes : la saisie libre reste, la panne se dit et se relance", async () => {
  const { ChampPorteGreffe } = await import("@/components/verger/ChampPorteGreffe")
  render(createElement(ChampPorteGreffe, { id: "pg", espece: "pommier", porteGreffeId: null, portGreffe: null, onChange: vi.fn(), suggestions: [] }))
  expect((await screen.findByRole("alert")).textContent).toContain("non lue")
  statut = () => 200
  fireEvent.click(screen.getByRole("button", { name: "réessayer" }))
  await waitFor(() => expect(screen.queryByRole("alert")).toBeNull())
})

it("boutique : les chiffres non lus se relisent sans recharger la page", async () => {
  const { BoutiqueDashboardTab } = await import("@/components/boutique/BoutiqueDashboardTab")
  render(createElement(BoutiqueDashboardTab))
  fireEvent.click(await screen.findByRole("button", { name: "Réessayer" }))
  await waitFor(() => expect(lues).toHaveBeenCalledTimes(2))
})

it("premiers pas : une panne ne dit pas « à faire », un module fermé ne cache pas la carte", async () => {
  const { PremiersPasBanner } = await import("@/components/premiers-pas-banner")
  const panne = render(createElement(PremiersPasBanner, { module: "maraichage" }))
  await waitFor(() => expect(lues).toHaveBeenCalled())
  await new Promise((suite) => setTimeout(suite, 20))
  expect(panne.container.textContent).toBe("")
  cleanup()
  statut = () => 403
  render(createElement(PremiersPasBanner, { module: "maraichage" }))
  expect(await screen.findByText(/Premiers pas/)).toBeTruthy()
})

it("registres sanitaires : « aucun » ne se dit que d'un registre lu, un numéro EDE non lu ne se retape pas", async () => {
  const { SanitaireReglementaireSubTab } = await import("@/components/elevage/SanitaireReglementaireSubTab")
  render(createElement<{ year?: number }>(SanitaireReglementaireSubTab, { year: 2026 }))
  expect(await screen.findByText(/Registres non lus/)).toBeTruthy()
  expect(screen.queryByText("Pharmacie non inventoriée")).toBeNull()
  expect(screen.queryByText("Aucune prophylaxie planifiée")).toBeNull()
  statut = () => 200
  fireEvent.click(screen.getAllByRole("button", { name: "Réessayer" })[0])
  await waitFor(() => expect(screen.queryByText(/Registres non lus/)).toBeNull())
})
