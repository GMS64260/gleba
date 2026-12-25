// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("next/navigation", () => ({
  usePathname: () => "/verger",
  useSearchParams: () => new URLSearchParams(window.location.search),
}))

import { useAnneeModule } from "@/hooks/use-annee-module"
import { anneeAMemoriser, lireAnneeMemorisee } from "./annee-memorisee"

const DECEMBRE = new Date(2026, 11, 28, 10)
const JANVIER = new Date(2027, 0, 4, 10)
const ANNEES = [2028, 2027, 2026, 2025]

describe("année choisie, gardée dans le navigateur", () => {
  it("tient jusqu'à la fin de l'année civile du choix, pas au-delà", () => {
    const valeur = anneeAMemoriser(2026, DECEMBRE)
    expect(lireAnneeMemorisee(valeur, DECEMBRE)).toBe("2026")
    expect(lireAnneeMemorisee(valeur, JANVIER)).toBeNull()
  })

  it("garde une année passée ou à venir choisie cette année", () => {
    expect(lireAnneeMemorisee(anneeAMemoriser(2024, DECEMBRE), DECEMBRE)).toBe("2024")
    expect(lireAnneeMemorisee(anneeAMemoriser(2026, JANVIER), JANVIER)).toBe("2026")
  })

  it("relit les valeurs déjà enregistrées, sans année de choix : elles datent de 2026", () => {
    expect(lireAnneeMemorisee("2025", DECEMBRE)).toBe("2025")
    expect(lireAnneeMemorisee("2026", JANVIER)).toBeNull()
  })

  it.each([null, undefined, "", "abc", "2026:", "2026:20", "20267"])("ignore la valeur illisible %s", (valeur) => {
    expect(lireAnneeMemorisee(valeur, DECEMBRE)).toBeNull()
  })
})

describe("année d'un module après le Nouvel An", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] })
    window.localStorage.clear()
    window.history.replaceState(null, "", "/verger")
  })
  afterEach(() => { vi.useRealTimers() })

  it("un écran visité en décembre 2026 s'ouvre sur 2027 en janvier", async () => {
    vi.setSystemTime(DECEMBRE)
    const avant = renderHook(() => useAnneeModule({ cleStockage: "cle", annees: ANNEES }))
    await waitFor(() => expect(avant.result.current.pret).toBe(true))
    act(() => avant.result.current.definirAnnee(2026))
    avant.unmount()

    vi.setSystemTime(JANVIER)
    window.history.replaceState(null, "", "/verger")
    const apres = renderHook(() => useAnneeModule({ cleStockage: "cle", annees: ANNEES }))
    await waitFor(() => expect(apres.result.current.pret).toBe(true))
    expect(apres.result.current.annee).toBe(2027)
  })

  it("le choix d'une autre année survit à un rechargement", async () => {
    vi.setSystemTime(DECEMBRE)
    const avant = renderHook(() => useAnneeModule({ cleStockage: "cle", annees: ANNEES }))
    act(() => avant.result.current.definirAnnee(2027))
    avant.unmount()
    window.history.replaceState(null, "", "/verger")
    const apres = renderHook(() => useAnneeModule({ cleStockage: "cle", annees: ANNEES }))
    await waitFor(() => expect(apres.result.current.pret).toBe(true))
    expect(apres.result.current.annee).toBe(2027)
  })
})
