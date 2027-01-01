import { describe, expect, it } from "vitest"
import { uniteImportee } from "./apports"
import { IDS_NATURES, libelleNature, NATURE_LIQUIDE, NATURES_FERTILISANT, nDisponibleParDefaut } from "./natures"

describe("nature d'un fertilisant", () => {
  it("tient en six identifiants stables", () => {
    expect(IDS_NATURES).toEqual(["amendement_organique", "engrais_organique", "engrais_mineral", "amendement_mineral", "liquide", "paillage"])
    expect(new Set(NATURES_FERTILISANT.map((n) => n.libelle)).size).toBe(6)
  })

  it("se nomme en français, et laisse lire l'ancien texte libre d'une fiche", () => {
    expect(libelleNature("engrais_organique")).toBe("Engrais organique")
    expect(libelleNature("liquide")).toBe("Purin ou engrais liquide")
    expect(libelleNature("Organique")).toBe("Organique")
    expect(libelleNature(null)).toBe("")
    expect(libelleNature(undefined)).toBe("")
  })

  it("propose une part d'azote disponible, sans rien inventer pour une nature qui n'en dit rien", () => {
    expect(nDisponibleParDefaut("amendement_organique")).toBe(15)
    expect(nDisponibleParDefaut("engrais_organique")).toBe(65)
    expect(nDisponibleParDefaut("paillage")).toBe(0)
    expect(nDisponibleParDefaut("amendement_mineral")).toBeNull()
    expect(nDisponibleParDefaut("Organique")).toBeNull()
    expect(nDisponibleParDefaut(null)).toBeNull()
  })

  it("reste celle qui fait lire une quantité importée en litres", () => {
    expect(uniteImportee(NATURE_LIQUIDE)).toBe("L")
    for (const id of IDS_NATURES.filter((n) => n !== NATURE_LIQUIDE)) expect(uniteImportee(id)).toBe("kg")
  })
})
