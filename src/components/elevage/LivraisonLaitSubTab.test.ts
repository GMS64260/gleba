// @vitest-environment jsdom
/** Paie du lait : le total des paies ne se présente plus comme le volume livré (FB-CKYNSA). */
import { createElement, type FC } from "react"
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

const m = vi.hoisted(() => ({ toast: vi.fn() }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: m.toast }) }))
vi.mock("@/hooks/use-devise", () => ({ useDevise: () => "EUR" }))
vi.mock("next/navigation", () => ({ usePathname: () => "/elevage", useSearchParams: () => new URLSearchParams() }))
import { LivraisonLaitSubTab } from "./LivraisonLaitSubTab"

beforeEach(() => {
  window.localStorage.clear()
  vi.stubGlobal("fetch", vi.fn(async (url: string) => Response.json(String(url).startsWith("/api/elevage/paies-lait")
    ? { data: [], stats: { montantTotal: 7.35, litresTotal: 10.5, prixMoyenMille: 700 } }
    : { data: [], stats: { nb: 2, litresTotal: 12 } })))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it("« Litres payés » porte les 10,5 L de la paie ; les 12 L livrés restent avec les livraisons", async () => {
  render(createElement(LivraisonLaitSubTab as FC<{ year: number }>, { year: 2026 }))
  const payes = await screen.findByText("Litres payés")
  expect(payes.parentElement!.textContent).toBe("Litres payés10,5 L")
  expect(screen.queryByText("Litres livrés")).toBeNull()
  expect(screen.getByText(/12\s?L/)).toBeTruthy()
})
