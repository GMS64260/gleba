import { describe, expect, it } from "vitest"

import { CODE_INSEE, numeroCadastral, sectionCadastrale } from "./reference-cadastrale"

describe("référence cadastrale telle que l'IGN l'attend", () => {
  it.each([["A", "0A"], ["a", "0A"], ["ab", "AB"], [" 0b ", "0B"], ["", ""], [null, ""]])("section %j → %j", (saisie, attendu) => {
    expect(sectionCadastrale(saisie)).toBe(attendu)
  })
  it.each([["16", "0016"], ["0016", "0016"], [" 7", "0007"], ["", ""], [undefined, ""]])("numéro %j → %j", (saisie, attendu) => {
    expect(numeroCadastral(saisie)).toBe(attendu)
  })
  it("reconnaît un code INSEE, Corse comprise", () => {
    expect(["15014", "2A004", "2b033"].every((code) => CODE_INSEE.test(code))).toBe(true)
    expect(["1501", "Aurillac", "2C004"].some((code) => CODE_INSEE.test(code))).toBe(false)
  })
})
