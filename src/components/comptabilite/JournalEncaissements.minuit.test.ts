// @vitest-environment jsdom
/**
 * Fiche du 2026-12-31 : sur une page restée ouverte, « Ce mois » pressé le 1er janvier reprenait décembre,
 * dans le journal comme dans le CSV. Les bornes d'un raccourci se calculent au moment du clic.
 */
import { createElement } from "react"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

const navigation = vi.hoisted(() => ({ params: new URLSearchParams(), choisi: [] as string[] }))
vi.mock("next/navigation", () => ({ useSearchParams: () => navigation.params }))
vi.mock("@/lib/dashboard-navigation", () => ({ updateDashboardSearchParams: (q: URLSearchParams) => { navigation.choisi.push(q.toString()) } }))
import { JournalEncaissements } from "./JournalEncaissements"

beforeEach(() => {
  navigation.params = new URLSearchParams(); navigation.choisi = []
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 31, 22, 0) })
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ data: { mouvements: [], annulees: [], transferts: [], creditsSansPiece: [] } })))
})
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals() })

it("« Ce mois » pressé après minuit vise le mois du clic ; « 2026 » reste 2026", async () => {
  render(createElement(JournalEncaissements))
  const ceMois = screen.getByRole("button", { name: "Ce mois" })
  expect(screen.getByRole("button", { name: "2026" })).toBeTruthy()
  // La nuit passe, la page reste ouverte.
  vi.setSystemTime(new Date(2027, 0, 1, 8, 0))
  fireEvent.click(ceMois)
  expect(navigation.choisi.at(-1)).toBe("debut=2027-01-01&fin=2027-01-31")
  // Les raccourcis suivent : l'année en cours est maintenant 2027, et l'ancienne garde son nom.
  expect(screen.getByRole("button", { name: "2027" })).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "2026" }))
  expect(navigation.choisi.at(-1)).toBe("debut=2026-01-01&fin=2026-12-31")
})

it("le bouton d'une année affiché avant minuit garde son année au clic", async () => {
  render(createElement(JournalEncaissements))
  const annee2025 = screen.getByRole("button", { name: "2025" })
  vi.setSystemTime(new Date(2027, 0, 1, 8, 0))
  fireEvent.click(annee2025)
  expect(navigation.choisi.at(-1)).toBe("debut=2025-01-01&fin=2025-12-31")
})
