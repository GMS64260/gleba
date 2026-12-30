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

  // La page passe `null` tant que le plan est en lecture.
  it("se tait pendant la lecture d'une année, puis écrit la bonne date dès la pause", () => {
    const page = renderHook(({ rang, lecture }) =>
      useAdressePlan(lecture ? null : { jour: jour(rang), aujourdhui: false, arrosage: false }), { initialProps: { rang: 0, lecture: false } })
    vi.advanceTimersByTime(PAUSE_ADRESSE_MS)
    remplacer.mockClear()
    for (let rang = 0; rang <= 364; rang += 7) {
      page.rerender({ rang, lecture: true })
      vi.advanceTimersByTime(640)
    }
    expect(remplacer).not.toHaveBeenCalled()
    page.rerender({ rang: 364, lecture: false })
    expect(window.location.search).toBe(`?annee=2027&parcelle=p1&date=${jour(364)}`)
    page.rerender({ rang: 365, lecture: false })
    expect(remplacer).toHaveBeenCalledTimes(1)
  })

  it("attend, comme avant, quand la première vue arrive après l'ouverture", () => {
    const page = renderHook(({ pret }) => useAdressePlan(pret ? { jour: jour(9), aujourdhui: false, arrosage: false } : null),
      { initialProps: { pret: false } })
    page.rerender({ pret: true })
    expect(remplacer).not.toHaveBeenCalled()
    vi.advanceTimersByTime(PAUSE_ADRESSE_MS)
    expect(window.location.search).toBe(`?annee=2027&parcelle=p1&date=${jour(9)}`)
  })

  it("n'écrit rien après avoir quitté le plan", () => {
    suivre(5).unmount()
    vi.advanceTimersByTime(2 * PAUSE_ADRESSE_MS)
    expect(remplacer).not.toHaveBeenCalled()
  })

  it("suit le bâtiment ouvert puis refermé", () => {
    const page = renderHook(({ batiment }: { batiment: number | null }) => useAdressePlan({ jour: jour(0), aujourdhui: true, arrosage: false, batiment }),
      { initialProps: { batiment: 14 as number | null } })
    vi.advanceTimersByTime(PAUSE_ADRESSE_MS)
    expect(window.location.search).toBe("?annee=2027&parcelle=p1&batiment=14")
    page.rerender({ batiment: null })
    vi.advanceTimersByTime(PAUSE_ADRESSE_MS)
    expect(window.location.search).toBe("?annee=2027&parcelle=p1")
  })
})
