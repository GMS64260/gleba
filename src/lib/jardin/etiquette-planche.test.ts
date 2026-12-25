import { describe, expect, it } from "vitest"
import { etiquettePlanche } from "./etiquette-planche"

describe("étiquettes des rangs", () => {
  it("suit le rang, garde les noms à l'endroit et précise les cultures au zoom", () => {
    for (const rotation of [0, 90, 180, 270, 320]) {
      const repere = etiquettePlanche("A1", ["Pois", "Navet"], 0.8, 10, rotation, 35)
      expect(repere.angle).toBeGreaterThanOrEqual(-90)
      expect(repere.angle).toBeLessThan(90)
      expect(repere.detail).toContain("Pois, Navet")
    }
    expect(etiquettePlanche("A1", [], 0.8, 10, 90, 16).angle).toBe(0)
  })

  it("ne capte pas les rangs voisins au dézoom et laisse de la place pour glisser", () => {
    const repere = etiquettePlanche("Planche nord des tomates", ["Tomate"], 0.8, 10, 0, 6)
    expect(repere.hauteur).toBeLessThanOrEqual(0.8)
    expect(repere.largeur).toBeLessThan(9)
    expect(repere.detail).toBe("")
  })

  it("met le volume d'eau avant les cultures, sans déborder ni changer l'étiquette habituelle", () => {
    const sans = etiquettePlanche("A1", ["Pois", "Navet"], 0.8, 10, 0, 16)
    expect(sans).toMatchObject({ mention: "", detail: " · Pois, Navet", texteX: 0 })
    const avec = etiquettePlanche("A1", ["Pois", "Navet"], 0.8, 10, 0, 16, "1 240 L")
    expect(avec).toMatchObject({ mention: " · 1 240 L", detail: " · Pois +1" })
    expect(avec.largeur).toBeLessThan(10 * 0.82 + 0.001)
    // La goutte tient dans l'étiquette, avant le texte.
    expect(avec.goutteX - avec.corps * 0.4).toBeGreaterThan(-avec.largeur / 2)
    expect(avec.goutteX).toBeLessThan(avec.texteX)
  })

  it("garde la goutte seule quand le volume ne tient pas, et le volume seul sans les noms", () => {
    expect(etiquettePlanche("Planche nord des tomates", [], 0.8, 3, 0, 16, "120 L").mention).toBe("")
    expect(etiquettePlanche("", [], 0.8, 10, 0, 16, "120 L").mention).toBe("120 L")
  })
})
