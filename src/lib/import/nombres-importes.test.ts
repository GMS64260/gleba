import { describe, expect, it } from "vitest"
import { refusNombresImportes } from "./nombres-importes"

describe("contrôle des nombres d'un fichier d'import (D264)", () => {
  it("refuse une longueur de planche négative en nommant la planche", () => {
    expect(refusNombresImportes({ planches: [{ id: "A1", largeur: 1.25, longueur: -3.2 }] }))
      .toBe("Planche « A1 » : longueur invalide (-3.2). Une valeur ne peut pas être négative. Rien n'a été importé.")
  })

  it("refuse une quantité de culture négative et une dimension d'objet non numérique", () => {
    expect(refusNombresImportes({ cultures: [{ id: 12, quantite: -1 }] })).toContain("Culture « 12 » : quantité invalide")
    expect(refusNombresImportes({ objetsJardin: [{ nom: "Serre", largeur: "4" }] })).toContain("Objet du plan « Serre » : largeur invalide")
  })

  it("laisse passer zéro, l'absence de valeur et les anciens exports hors bornes des formulaires", () => {
    expect(refusNombresImportes({
      planches: [{ id: "B", largeur: 0, longueur: null }, { id: "Très longue", longueur: 250 }],
      cultures: [{ id: 1 }],
    })).toBeNull()
    expect(refusNombresImportes(null)).toBeNull()
  })
})
