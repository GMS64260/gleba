// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { useAnneeSousOnglet } from "./use-annee-sous-onglet"

afterEach(() => vi.useRealTimers())

describe("année d'un sous-onglet", () => {
  it("suit l'en-tête, accepte un choix local, puis se réaligne quand l'en-tête change", () => {
    vi.useFakeTimers({ now: new Date(2026, 11, 26) })
    const { result, rerender } = renderHook(({ annee }) => useAnneeSousOnglet(annee), { initialProps: { annee: 2025 as number | undefined } })
    expect(result.current.annee).toBe(2025)
    act(() => result.current.setAnnee(2024))
    expect(result.current.annee).toBe(2024)
    rerender({ annee: 2025 }) // même en-tête : le choix local tient
    expect(result.current.annee).toBe(2024)
    rerender({ annee: 2023 })
    expect(result.current.annee).toBe(2023)
  })

  it("propose toujours l'année affichée, même ancienne", () => {
    vi.useFakeTimers({ now: new Date(2026, 11, 26) })
    expect(renderHook(() => useAnneeSousOnglet(2019)).result.current.annees).toEqual([2026, 2025, 2024, 2023, 2019])
    expect(renderHook(() => useAnneeSousOnglet(undefined)).result.current.annee).toBe(2026)
  })
})
