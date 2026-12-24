import { describe, expect, it } from "vitest"
import { arrondiCentimes, arrondiEuros } from "./arrondi"
import { auCentime, montantPaie } from "@/lib/elevage/paie-lait"

describe("arrondi au centime, comme une colonne numeric (D262)", () => {
  it("arrondit un demi-centime au centime supérieur", () => {
    expect(arrondiCentimes(10.075)).toBe(1008)
    expect(arrondiCentimes(1.005)).toBe(101)
    expect(arrondiCentimes(0.285)).toBe(29)
    expect(arrondiCentimes(-10.075)).toBe(-1008)
  })

  it("laisse intacts les montants déjà au centime et les cas ordinaires", () => {
    expect(arrondiCentimes(95.07)).toBe(9507)
    expect(arrondiCentimes(85.998)).toBe(8600)
    expect(arrondiCentimes(0)).toBe(0)
    expect(arrondiCentimes(-0.004)).toBe(0)
    expect(arrondiCentimes(123456789.12)).toBe(12345678912)
  })

  it("paie du lait : 125 L à 680 € les 1 000 L, prime de 10,075 € → 95,08 €", () => {
    expect(auCentime(10.075)).toBe(10.08)
    expect(montantPaie(125, 680, 10.075, 0)).toBe(95.08)
  })
})

describe("arrondiEuros (D394)", () => {
  it("rend le montant au centime, demi-centime vers le haut", () => {
    expect(arrondiEuros(2.5 * 4.27)).toBe(10.68)
    expect(arrondiEuros(10.674)).toBe(10.67)
    expect(arrondiEuros(-10.675)).toBe(-10.68)
    expect(arrondiEuros(Number.NaN)).toBeNaN()
  })
})
