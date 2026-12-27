// @vitest-environment jsdom
/** Semences nécessaires : le fichier exporté est ce que l'écran montre, onglet et recherche compris (FB-R7VW9Y). */
import { createElement } from "react"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

const m = vi.hoisted(() => ({ toast: vi.fn(), fichiers: [] as { nom: string; lignes: unknown[][] }[] }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: m.toast }) }))
vi.mock("next-auth/react", () => ({ useSession: () => ({ data: null, status: "authenticated" }) }))
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/maraichage/planification/semences",
  useSearchParams: () => new URLSearchParams(),
}))
vi.mock("../export-csv", async (original) => ({
  ...(await original<object>()),
  telechargerCsv: (nom: string, lignes: unknown[][]) => { m.fichiers.push({ nom, lignes }) },
}))
import SemencesPage from "./page"

const besoin = (especeId: string, mode: string, plus = {}) => ({
  especeId, especeNom: especeId, especeCouleur: null, varieteId: null, varieteNom: null, surfaceTotale: 4, nbPlants: 40, mode, grainesNecessaires: 12.5, besoinCaieux: 0,
  margeSecuritePct: 15, stockActuel: 0, stockUnites: 0, nbGrainesG: 300, doseSemis: 2, uniteDose: "g_m2", tauxGerminationPct: 80, aCommander: 12.5, caieuxACommander: 0,
  statut: "MISSING", stockDateMaj: null, ...plus,
})

beforeEach(() => {
  m.fichiers.length = 0
  window.localStorage.clear()
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} })
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({
    data: [besoin("Fève", "graine_directe"), besoin("Radis", "graine_directe", { statut: "LOW" }), besoin("Laitue", "plant_repique"), besoin("Ail", "bulbe_caieu", { besoinCaieux: 60, caieuxACommander: 60 })],
    stats: { nbEspeces: 4, nbGraineDirecte: 2, nbPlantRepique: 1, nbBulbeCaieu: 1, totalPlants: 40, totalGraines: 37.5, totalACommander: 37.5, totalCaieux: 60, totalCaieuxACommander: 60, especesSansStock: 4, nbMissing: 3, nbLow: 1, stockObsolete: false, stockObsoleteSeuilJours: 90, derniereMajStockISO: null },
  })))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const exporter = () => fireEvent.click(screen.getByRole("button", { name: /Export/ }))
const especes = () => m.fichiers.at(-1)!.lignes.slice(1).map((l) => l[0])

it("n'exporte que l'onglet affiché, et la recherche en cours", async () => {
  render(createElement(SemencesPage))
  await screen.findByText("Radis")
  exporter()
  expect(especes()).toEqual(["Fève", "Radis"])
  expect(m.fichiers[0].nom).toMatch(/graines\.csv$/)

  fireEvent.change(screen.getByPlaceholderText("Rechercher..."), { target: { value: "feve" } })
  await waitFor(() => expect(screen.queryByText("Radis")).toBeNull())
  exporter()
  expect(especes()).toEqual(["Fève"])

  const onglet = screen.getByRole("tab", { name: /Bulbilles/ })
  fireEvent.mouseDown(onglet); fireEvent.click(onglet)
  await screen.findByText("Ail")
  exporter()
  expect(especes()).toEqual(["Ail"])
  expect(m.fichiers.at(-1)!.nom).toMatch(/bulbilles\.csv$/)
})

it("écrit les états comme à l'écran, pas en code", async () => {
  render(createElement(SemencesPage))
  await screen.findByText("Radis")
  exporter()
  const cellules = m.fichiers[0].lignes.flat().map(String)
  expect(cellules).toContain("Semis direct")
  expect(cellules).toContain("Manquant")
  expect(cellules).toContain("Insuffisant")
  expect(cellules.some((c) => /graine_directe|MISSING|LOW/.test(c))).toBe(false)
})
