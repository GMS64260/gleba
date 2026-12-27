import { describe, expect, it } from "vitest"
import { nettoyerReglagesPlan, refusReglagesPlan } from "./reglages-plan"

const DEFAUTS = {
  planWidth: 50,
  planHeight: 30,
  gridSize: 1,
  defaultPlancheLargeur: 0.8,
  defaultPlancheLongueur: 10,
  plancheColor: "#8B5A2B",
  plancheSelectedColor: "#22c55e",
  gridColor: "#e5e7eb",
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

  it.each(["vert", "#12", "", null, "#8B5A2B; x"])("refuse la couleur %s, et la lecture remet celle par défaut", (couleur) => {
    expect(refusReglagesPlan({ plancheColor: couleur })).toBe(
      "La couleur des planches n’est pas reconnue. Choisissez-la dans la pastille, ou écrivez un code comme #8B5A2B.",
    )
    expect(refusReglagesPlan({ plancheSelectedColor: couleur })).toContain("de la sélection")
    expect(refusReglagesPlan({ gridColor: couleur })).toContain("de la grille")
    expect(nettoyerReglagesPlan({ ...DEFAUTS, gridColor: couleur as string, plancheColor: "#123456" }, DEFAUTS)).toEqual({ ...DEFAUTS, plancheColor: "#123456" })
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
