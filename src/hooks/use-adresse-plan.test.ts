// @vitest-environment jsdom
import { cleanup, renderHook } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { PAUSE_ADRESSE_MS, useAdressePlan } from "./use-adresse-plan"

const remplacer = vi.spyOn(window.history, "replaceState")
const jour = (rang: number) => new Date(Date.UTC(2027, 0, 1 + rang)).toISOString().slice(0, 10)
const suivre = (rang: number, immediat = false) =>
  renderHook(({ rang }) => useAdressePlan({ jour: jour(rang), aujourdhui: false, arrosage: false }, immediat), { initialProps: { rang } })

beforeEach(() => {
  vi.useFakeTimers()
  window.history.replaceState(null, "", "/jardin/3d?annee=2027&parcelle=p1")
  remplacer.mockClear()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe("adresse du plan pendant que la date change", () => {
  it("n'écrit qu'une fois pour toute une glissade du curseur, avec la dernière date", () => {
    const page = suivre(0)
    for (let rang = 1; rang <= 200; rang++) {
      vi.advanceTimersByTime(16)
      page.rerender({ rang })
    }
    expect(remplacer).not.toHaveBeenCalled()
    vi.advanceTimersByTime(PAUSE_ADRESSE_MS)
    expect(remplacer).toHaveBeenCalledTimes(1)
    expect(window.location.search).toBe(`?annee=2027&parcelle=p1&date=${jour(200)}`)
  })

  it.each([50, 200, 351, 400, 700])("reste sous les 100 réécritures en 30 secondes de Safari, une date toutes les %i ms", (rythme) => {
    const page = suivre(0)
    for (let rang = 1; rang * rythme <= 30_000; rang++) {
      vi.advanceTimersByTime(rythme)
      page.rerender({ rang })
    }
    expect(remplacer.mock.calls.length).toBeLessThan(100)
  })

  it("écrit tout de suite un changement de saison, et plus rien ensuite", () => {
    const page = suivre(3, true)
    expect(window.location.search).toBe(`?annee=2027&parcelle=p1&date=${jour(3)}`)
    page.rerender({ rang: 3 })
    vi.advanceTimersByTime(2 * PAUSE_ADRESSE_MS)
    expect(remplacer).toHaveBeenCalledTimes(1)
  })

  it("n'écrit rien après avoir quitté le plan", () => {
    suivre(5).unmount()
    vi.advanceTimersByTime(2 * PAUSE_ADRESSE_MS)
    expect(remplacer).not.toHaveBeenCalled()
  })
})
