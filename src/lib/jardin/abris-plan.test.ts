import { describe, expect, it } from "vitest"
import { abriPlanche } from "./abris-plan"

const serre = { type: "serre", posX: 33, posY: 2.5, largeur: 8, longueur: 12, rotation2D: 0 }
const tunnel = { type: "tunnel", posX: 33, posY: 17, largeur: 8, longueur: 25, rotation2D: 0 }
const a1 = { type: "Serre", posX: 33.8, posY: 3.5, largeur: 1.2, longueur: 10, rotation2D: 0 }

describe("couvert individuel des planches en 2D et 3D", () => {
  it("laisse les deux abris de la démo couvrir leurs sept planches", () => {
    const planches = [
      ...[33.8, 36.4, 39].map(posX => ({ ...a1, posX })),
      ...[33.4, 35.3, 37.2, 39.1].map(posX => ({ ...a1, posX, type: "Tunnel", posY: 18, longueur: 23 })),
    ]
    for (const p of planches) {
      expect(abriPlanche(p, [serre, tunnel])).toBeNull()
      expect(abriPlanche(p, [])).toBe("haut")
    }
  })

  it("accepte les bords confondus et les libellés différents", () => {
    expect(abriPlanche({ ...serre, type: "Tunnel maraîcher" }, [serre])).toBeNull()
  })

  it("garde un abri si la planche dépasse malgré son centre à l'intérieur", () => {
    expect(abriPlanche({ ...a1, posX: 32.9 }, [serre])).toBe("haut")
    expect(abriPlanche({ ...a1, posX: 36.4, rotation2D: 90 }, [serre])).toBe("haut")
  })

  it("tient compte de la rotation autour du centre d'un abri oblique", () => {
    const oblique = { ...serre, posX: -1, posY: -5, largeur: 2, longueur: 10, rotation2D: 45 }
    const p = { ...a1, posX: -2.5, posY: 1, largeur: 1, longueur: 2, rotation2D: 45 }
    expect(abriPlanche(p, [oblique])).toBeNull()
    expect(abriPlanche({ ...p, posX: 1.5 }, [oblique])).toBe("haut")
    expect(abriPlanche({ ...p, rotation2D: 0 }, [oblique])).toBe("haut")
  })

  it("ne confond pas un bâtiment ou un tunnel voisin avec la serre", () => {
    expect(abriPlanche(a1, [{ ...serre, type: "batiment" }, tunnel])).toBe("haut")
  })

  it("ne déduit aucune inclusion sans position ou dimension", () => {
    expect(abriPlanche({ ...a1, posX: null }, [serre])).toBe("haut")
    expect(abriPlanche({ ...a1, longueur: null }, [serre])).toBe("haut")
  })

  it("garde un châssis bas même dans une serre", () => {
    expect(abriPlanche({ ...a1, type: "Châssis" }, [serre])).toBe("bas")
    expect(abriPlanche({ ...a1, type: "chassis" }, [])).toBe("bas")
  })

  it("distingue l'absence de protection d'un tunnel non chauffé", () => {
    expect(abriPlanche({ ...a1, type: "Plein champ sans tunnel" }, [])).toBeNull()
    expect(abriPlanche({ ...a1, type: "Hors serre" }, [])).toBeNull()
    expect(abriPlanche({ ...a1, type: "Tunnel sans chauffage" }, [])).toBe("haut")
  })

  it("ne crée rien pour une planche ordinaire", () => {
    expect(abriPlanche({ ...a1, type: "Plein champ" }, [])).toBeNull()
    expect(abriPlanche({ ...a1, type: null }, [])).toBeNull()
  })
})
