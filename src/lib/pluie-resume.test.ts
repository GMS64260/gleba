import { describe, expect, it } from "vitest"
import { dureeSansPluie, portionPluie, resumerPluie } from "./pluie-resume"

const planche = (total7j: number | null, joursSansPluie: number | null, sousAbri = false) => ({ total7j, joursSansPluie, sousAbri })

describe("résumé de pluie des cultures (FB-7F5RDD)", () => {
  it("dit que la durée sans pluie ne vaut que pour la planche la plus sèche", () => {
    const resume = resumerPluie([planche(12.5, 1), planche(0.1, 15), planche(null, null, true), planche(null, null)])!
    expect(resume).toEqual({ total7j: 6.3, nbPlanches: 2, joursSansPluieMin: 1, joursSansPluieMax: 15 })
    expect(portionPluie(resume)).toBe("moyenne de 2 planches de plein air")
    expect(dureeSansPluie(resume)).toBe("jusqu’à 15 jours sans pluie significative selon la planche")
  })

  it("donne la durée telle quelle quand elle est la même partout", () => {
    expect(dureeSansPluie(resumerPluie([planche(0, 6), planche(0.2, 6)])!)).toBe("6 jours sans pluie significative")
  })

  it("se tait s'il a plu hier partout, et sans planche de plein air", () => {
    const resume = resumerPluie([planche(8, 1)])!
    expect(dureeSansPluie(resume)).toBeNull()
    expect(portionPluie(resume)).toBe("1 planche de plein air")
    expect(resumerPluie([planche(null, null, true)])).toBeNull()
  })
})
