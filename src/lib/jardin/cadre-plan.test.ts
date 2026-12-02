import { describe, expect, it } from "vitest"
import { corpsNomPlanche, empriseNomPlanche } from "./cadre-plan"

// D357 : planche C du plan de la fiche, 2 × 3 m posée en X = 0, Y = 8,5 m.
const planche = {
  id: "planche-c-fictive", nom: "QA grille export 360 C",
  largeur: 2, longueur: 3, posX: 0, posY: 8.5, rotation2D: null,
}

function arrondie(emprise: ReturnType<typeof empriseNomPlanche>) {
  return Object.fromEntries(Object.entries(emprise).map(([cote, valeur]) => [cote, Math.round(valeur * 1000) / 1000]))
}

describe("emprise du nom d'une planche sur le plan", () => {
  it("reprend le corps du rendu : 0,4 m au plus, réduit sur une planche étroite ou courte", () => {
    expect(corpsNomPlanche(2, 3)).toBe(0.4)
    expect(corpsNomPlanche(0.8, 2)).toBeCloseTo(0.3)
    expect(corpsNomPlanche(0.5, 1)).toBeCloseTo(0.15)
  })

  it("déborde la planche de part et d'autre quand le nom est plus long qu'elle", () => {
    // 22 caractères en corps 0,4 m : 6,16 m estimés autour du centre (1 ; 10).
    expect(arrondie(empriseNomPlanche(planche))).toEqual({ minX: -2.08, minY: 9.8, maxX: 4.08, maxY: 10.2 })
  })

  it("couvre la largeur des noms mesurée en Geist demi-gras, capitales comprises", () => {
    // Largeurs en corps, mesurées dans Chromium (getComputedTextLength, police du dépôt).
    const mesures: Record<string, number> = {
      "QA grille export 360 C": 10.76,
      "QA GRILLE EXPORT 360 C": 12.57,
      "PLANCHE NORD WWW": 11.01,
      "GRANDE PLANCHE OUEST": 12.74,
      "BUTTE MARAÎCHÈRE NORD": 13.25,
    }
    for (const [nom, largeur] of Object.entries(mesures)) {
      const emprise = empriseNomPlanche({ ...planche, nom })
      expect(emprise.maxX - emprise.minX, nom).toBeGreaterThanOrEqual(largeur * 0.4)
    }
  })

  it("tourne avec la planche autour de son centre", () => {
    expect(arrondie(empriseNomPlanche({ ...planche, rotation2D: 90 }))).toEqual({ minX: 0.8, minY: 6.92, maxX: 1.2, maxY: 13.08 })
    expect(arrondie(empriseNomPlanche({ ...planche, rotation2D: -90 }))).toEqual({ minX: 0.8, minY: 6.92, maxX: 1.2, maxY: 13.08 })
  })

  it("suit les valeurs par défaut du rendu : planche de 0,8 × 2 m à l'origine, nommée par son identifiant", () => {
    const sansMesures = { id: "planche-sans-nom", nom: null, largeur: null, longueur: null, posX: null, posY: null, rotation2D: null }
    expect(arrondie(empriseNomPlanche(sansMesures))).toEqual({ minX: -1.28, minY: 0.85, maxX: 2.08, maxY: 1.15 })
  })
})
