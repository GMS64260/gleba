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

  it("contrôle aussi les arbres et les récoltes, jamais leur position (FB-9HDSM6)", () => {
    expect(refusNombresImportes({ arbres: [{ nom: "Pommier", prixAchat: -3 }] })).toContain("Arbre « Pommier » : prix d’achat invalide")
    expect(refusNombresImportes({ recoltes: [{ id: 4, quantite: -1 }] })).toContain("Récolte « 4 » : quantité invalide")
    expect(refusNombresImportes({ arbres: [{ nom: "Pommier", posX: -2, posY: -4, gpsLat: -21.1, gpsLng: -0.6, prixAchat: 0 }] })).toBeNull()
  })

  it("refuse un repère de fumure négatif quand un administrateur relit les espèces", () => {
    const fichier = { especes: [{ id: "Tomate", besoinNKgHa: 110, besoinK2oKgHa: -160 }] }
    expect(refusNombresImportes(fichier, true))
      .toBe("Espèce « Tomate » : repère de potasse invalide (-160). Une valeur ne peut pas être négative. Rien n'a été importé.")
    // Une ferme : sa liste d'espèces n'est pas relue par l'import, elle n'est donc pas contrôlée.
    expect(refusNombresImportes(fichier)).toBeNull()
    // Un fichier d'avant les repères, ou un repère à zéro (engrais vert), passe.
    expect(refusNombresImportes({ especes: [{ id: "Phacélie", besoinNKgHa: 0 }, { id: "Carotte" }] }, true)).toBeNull()
  })
})
