// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

// Next relit l'adresse après `history.replaceState` : ici, à chaque rendu.
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(window.location.search),
  usePathname: () => window.location.pathname,
}))

import { useAnneeModule } from "./use-annee-module"

const CLE = "gleba_elevage_year"
const annees = [2026, 2025, 2024]
const ouvrir = (adresse: string, memoriserLien = true) => {
  window.history.replaceState(null, "", adresse)
  return renderHook(() => useAnneeModule({ cleStockage: CLE, annees, memoriserLien }))
}

beforeEach(() => { localStorage.clear(); vi.useFakeTimers({ now: new Date(2026, 11, 26) }) })
afterEach(() => { cleanup(); vi.useRealTimers() })

describe("année choisie dans un module", () => {
  it("le choix remplace l'année du lien : recharger ne la ramène pas (FB-QACFSI)", () => {
    const { result, rerender, unmount } = ouvrir("/elevage?tab=production&sub=oeufs&annee=2025")
    expect(result.current.annee).toBe(2025)
    act(() => result.current.definirAnnee(2026))
    rerender()
    expect(result.current.annee).toBe(2026)
    expect(window.location.search).toBe("?tab=production&sub=oeufs&annee=2026")
    unmount()
    expect(ouvrir(window.location.pathname + window.location.search).result.current.annee).toBe(2026)
  })

  it("l'année d'un lien reste celle du module au changement d'onglet", () => {
    const { rerender, result } = ouvrir("/elevage?tab=production&annee=2025")
    window.history.replaceState(null, "", "/elevage?tab=soins")
    rerender()
    expect(result.current.annee).toBe(2025)
  })

  it("un autre module ne retient pas l'année d'un lien, et une année hors plage est ignorée", () => {
    expect(ouvrir("/verger?annee=2025", false).result.current.annee).toBe(2025)
    expect(localStorage.getItem(CLE)).toBeNull()
    cleanup()
    expect(ouvrir("/elevage?annee=1890").result.current.annee).toBe(2026)
    expect(localStorage.getItem(CLE)).toBeNull()
  })
})
