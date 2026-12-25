import { describe, expect, it } from "vitest"
import { aspectEau } from "./aspect-eau"

const sol = (depletionMm: number) => ({ depletionMm, reserveFacileMm: 20, reserveUtileMm: 50 })

describe("aspect du sol et du feuillage", () => {
  it("sèche de façon continue, sans saut ni retour", () => {
    let avant = -1
    for (let d = 0; d <= 55; d += 0.5) {
      const { secheresse } = aspectEau(sol(d), null, 0)
      expect(secheresse).toBeGreaterThanOrEqual(avant)
      expect(secheresse - Math.max(0, avant)).toBeLessThan(0.05)
      avant = secheresse
    }
    expect(avant).toBe(1)
  })

  it("reprend les paliers d'urgence du conseil", () => {
    expect(aspectEau(sol(15), null, 0).secheresse).toBeCloseTo(0.42)
    expect(aspectEau(sol(20), null, 0).secheresse).toBeCloseTo(0.6)
    expect(aspectEau(sol(35), null, 0).secheresse).toBeCloseTo(0.85)
  })

  it("ne flétrit le feuillage qu'une fois la réserve facile épuisée", () => {
    expect(aspectEau(sol(19.9), null, 0).fletrissement).toBe(0)
    expect(aspectEau(sol(35), null, 0).fletrissement).toBeCloseTo(0.5)
    expect(aspectEau(sol(60), null, 0).fletrissement).toBe(1)
  })

  it("garde la terre sombre après un arrosage ou une pluie, moins si le sol reste sec dessous", () => {
    expect(aspectEau(sol(0), 0, 0).humidite).toBe(1)
    expect(aspectEau(sol(0), 1, 0).humidite).toBeCloseTo(0.6)
    expect(aspectEau(sol(0), 3, 0).humidite).toBe(0)
    expect(aspectEau(sol(0), null, 25).humidite).toBeCloseTo(0.6)
    expect(aspectEau(sol(0), null, 5).humidite).toBeCloseTo(0.3)
    expect(aspectEau(sol(40), 0, 0).humidite).toBeLessThan(0.55)
  })

  it("reste neutre quand la réserve du sol n'est pas décrite", () => {
    expect(aspectEau({ depletionMm: 0, reserveFacileMm: 0, reserveUtileMm: 0 }, null, 0)).toEqual({ secheresse: 0, fletrissement: 0, humidite: 0 })
  })
})
