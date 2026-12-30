import { describe, expect, it } from "vitest"
import { direPlace, direTetes, intituleBatiment, occupation } from "./batiments"

const lot = (famille: string, tetes: number) => ({ famille, tetes })
const texte = (t: string) => t.replace(/\u00a0/g, " ")

describe("place dans un bâtiment", () => {
  it("divise la surface du plan par les têtes de tous ses lots", () => {
    expect(occupation({ largeur: 8, longueur: 12, lots: [lot("chevre", 12)] })).toEqual({ surface: 96, tetes: 12, especes: 1, parTete: 8 })
    expect(occupation({ largeur: 8, longueur: 12, lots: [lot("chevre", 12), lot("chevre", 4)] }).parTete).toBe(6)
  })

  it("ne fait pas de moyenne entre une poule et une chèvre", () => {
    expect(occupation({ largeur: 8, longueur: 12, lots: [lot("chevre", 12), lot("poule", 30)] }))
      .toEqual({ surface: 96, tetes: 42, especes: 2, parTete: null })
  })

  it("un lot vide ne compte ni pour une tête ni pour une espèce", () => {
    expect(occupation({ largeur: 8, longueur: 12, lots: [lot("chevre", 12), lot("poule", 0)] })).toMatchObject({ tetes: 12, especes: 1, parTete: 8 })
    expect(occupation({ largeur: 8, longueur: 12, lots: [lot("chevre", 0)] })).toMatchObject({ tetes: 0, parTete: null })
    expect(occupation({ largeur: 8, longueur: 12, lots: [] }).parTete).toBeNull()
  })

  it("sans surface dessinée, rien à diviser", () => {
    expect(occupation({ largeur: 0, longueur: 12, lots: [lot("chevre", 12)] }).parTete).toBeNull()
  })

  it.each([
    [8, "8 m² par tête"], [1.26, "1,3 m² par tête"], [1, "1 m² par tête"],
    [0.25, "4 têtes par m²"], [0.6, "1,7 tête par m²"], [0.1111, "9 têtes par m²"],
  ])("%d m² pour une tête se dit « %s »", (parTete, attendu) => {
    expect(texte(direPlace(parTete))).toBe(attendu)
  })

  it("accorde les têtes et groupe les milliers", () => {
    expect([0, 1, 2].map(direTetes)).toEqual(["0 tête", "1 tête", "2 têtes"])
    expect(direTetes(1200)).toMatch(/^1\s200 têtes$/)
  })

  it("distingue deux bâtiments par leurs mesures, sans les répéter", () => {
    expect(texte(intituleBatiment({ nom: "Poulailler", largeur: 3, longueur: 2.5 }))).toBe("Poulailler, 3 × 2,5 m")
    expect(texte(intituleBatiment({ nom: "Serre 8\u00a0×\u00a012\u00a0m", largeur: 8, longueur: 12 }))).toBe("Serre 8 × 12 m")
  })
})
