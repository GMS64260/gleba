import { describe, expect, it } from "vitest"
import { apresChangementDeChoix } from "./changement-de-choix"

describe("apresChangementDeChoix (FB-T3HXAO)", () => {
  it("garde ce qui a été saisi à la main", () => {
    expect(apresChangementDeChoix("saisie", "posée par A", "posée par B")).toBe("saisie")
    expect(apresChangementDeChoix(12, 5, 8)).toBe(12)
    expect(apresChangementDeChoix(0, 5, 8)).toBe(0)
  })
  it("remplace la valeur du choix précédent, même par une valeur vide", () => {
    expect(apresChangementDeChoix("posée par A", "posée par A", "posée par B")).toBe("posée par B")
    expect(apresChangementDeChoix("posée par A", "posée par A", "")).toBe("")
    expect(apresChangementDeChoix(5, 5, null as number | null)).toBeNull()
  })
  it("remplit un champ vide", () => {
    expect(apresChangementDeChoix("", "posée par A", "posée par B")).toBe("posée par B")
    expect(apresChangementDeChoix(null as number | null, null, 8)).toBe(8)
  })
})
