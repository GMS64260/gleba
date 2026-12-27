import { describe, expect, it } from "vitest"
import { arrondiCentimes, arrondiEuros, lignesAuCentime } from "./arrondi"
import { ventilerTTC } from "./ventilation-ttc"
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

describe("écritures relues au centime (FB-88N2JL)", () => {
  it("arrondit chaque ligne avant la somme, sans toucher au reste ni à l’original", () => {
    const lues = [{ id: 1, montant: 10.075, quantite: 2.5555 }, { id: 2, montant: 10.075, quantite: 1 }]
    const lignes = lignesAuCentime(lues, "montant")
    expect(lignes).toEqual([{ id: 1, montant: 10.08, quantite: 2.5555 }, { id: 2, montant: 10.08, quantite: 1 }])
    expect(lignes.reduce((s, l) => s + l.montant, 0)).toBe(20.16)
    expect(lues[0].montant).toBe(10.075)
  })

  it("prend plusieurs montants par ligne et garde l’absence de montant", () => {
    expect(lignesAuCentime([{ intrants: 10.675, travail: null }, { intrants: null, travail: -10.675 }], "intrants", "travail"))
      .toEqual([{ intrants: 10.68, travail: null }, { intrants: null, travail: -10.68 }])
  })
})

describe("ventilation d’un TTC (FB-E1G6DS)", () => {
  it.each([[10.17, 20, 8.48, 1.69], [2.01, 20, 1.68, 0.33], [100.05, 20, 83.38, 16.67], [105.5, 5.5, 100, 5.5], [10.075, 5.5, 9.55, 0.53], [12, 0, 12, 0]])(
    "%d € à %d % : HT au centime, TVA par différence, au signe près pour une annulation", (ttc, taux, ht, tva) => {
      expect(ventilerTTC(ttc, taux)).toEqual({ montantHT: ht, montantTVA: tva })
      const annulation = ventilerTTC(-ttc, taux)
      expect([annulation.montantHT + ht, annulation.montantTVA + tva]).toEqual([0, 0])
    })
})
