import { describe, expect, it } from "vitest"

import { directionSoleil } from "../soleil"

describe("direction du soleil dans le plan 3D", () => {
  it("passe plein sud à midi, plus haut en juin qu'en décembre en métropole", () => {
    const ete = directionSoleil(25, 12)
    const hiver = directionSoleil(51, 12)
    for (const [est, haut, sud] of [ete, hiver]) {
      expect(est).toBeCloseTo(0)
      expect(haut).toBeGreaterThan(0)
      expect(sud).toBeGreaterThan(0)
    }
    expect(Math.asin(ete[1]) * 180 / Math.PI).toBeCloseTo(66.94, 1)
    expect(Math.asin(hiver[1]) * 180 / Math.PI).toBeCloseTo(20.06, 1)
  })

  it("se déplace de l'est vers l'ouest, avec des hauteurs symétriques autour de midi", () => {
    const matin = directionSoleil(12, 9.5)
    const soir = directionSoleil(12, 14.5)
    expect(matin[0]).toBeGreaterThan(0)
    expect(soir[0]).toBeCloseTo(-matin[0])
    expect(matin[1]).toBeCloseTo(soir[1])
    expect(matin[2]).toBeCloseTo(soir[2])
  })

  it("respecte la latitude et le passage sous l'horizon", () => {
    expect(directionSoleil(51, 12, -46.5)[2]).toBeLessThan(0)
    expect(directionSoleil(51, 8, 52)[1]).toBeLessThan(0)
    expect(directionSoleil(25, 8, 52)[1]).toBeGreaterThan(0)
  })

  it("garde une direction unitaire toute l'année, semaine 53 comprise", () => {
    for (let semaine = 1; semaine <= 53; semaine++) {
      for (const heure of [8, 9, 12, 15, 16]) {
        expect(Math.hypot(...directionSoleil(semaine, heure))).toBeCloseTo(1, 10)
      }
    }
  })
})
