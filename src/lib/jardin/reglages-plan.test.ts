import { describe, expect, it } from "vitest"
import { nettoyerReglagesPlan, refusReglagesPlan } from "./reglages-plan"

const DEFAUTS = {
  planWidth: 50,
  planHeight: 30,
  gridSize: 1,
  defaultPlancheLargeur: 0.8,
  defaultPlancheLongueur: 10,
  plancheColor: "#8B5A2B",
}

describe("réglages du plan du jardin (D344)", () => {
  it("accepte les valeurs par défaut et un envoi partiel", () => {
    expect(refusReglagesPlan(DEFAUTS)).toBeNull()
    expect(refusReglagesPlan({ plancheColor: "#000000" })).toBeNull()
  })

  it("refuse une largeur de planche négative, avec ses bornes à la française", () => {
    expect(refusReglagesPlan({ ...DEFAUTS, defaultPlancheLargeur: -2 })).toBe(
      "La largeur par défaut des planches doit être comprise entre 0,3 et 10 m.",
    )
  })

  it("refuse un plan de largeur nulle, une grille trop fine, une valeur qui n'est pas un nombre", () => {
    expect(refusReglagesPlan({ ...DEFAUTS, planWidth: 0 })).toContain("largeur du plan")
    expect(refusReglagesPlan({ ...DEFAUTS, gridSize: 0.1 })).toContain("grille")
    expect(refusReglagesPlan({ ...DEFAUTS, planHeight: "30" })).toContain("hauteur du plan")
    expect(refusReglagesPlan({ ...DEFAUTS, defaultPlancheLongueur: null })).toContain("longueur par défaut")
    expect(refusReglagesPlan(null)).toBe("Réglages du plan illisibles.")
  })

  it("à la lecture, un réglage hors bornes reprend sa valeur par défaut et les autres restent", () => {
    const lus = { ...DEFAUTS, planWidth: 80, defaultPlancheLargeur: -2, plancheColor: "#123456" }
    expect(nettoyerReglagesPlan(lus, DEFAUTS)).toEqual({
      ...DEFAUTS,
      planWidth: 80,
      plancheColor: "#123456",
    })
  })
})
