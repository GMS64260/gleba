import { describe, expect, it } from "vitest"
import { placerHaie } from "../haie"

describe("haie du plan 3D", () => {
  it.each([
    [86, 1.5], [1.5, 55], [12, 2], [2, 12], [0.2, 4],
  ])("occupe le rectangle de %s × %s m autour du centre de l'objet", (largeur, longueur) => {
    const { instances, echelle, hauteurRelative } = placerHaie(largeur, longueur, 1.8)
    const [sx, sy, sz] = echelle
    const premier = instances[0], dernier = instances[instances.length - 1]
    expect(instances.length).toBeGreaterThan(1)
    for (const { x, z, size } of instances) {
      expect(largeur > longueur ? z : x).toBe(0)
      expect(size).toBe(Math.min(largeur, longueur))
      expect(size * 1.12 * hauteurRelative * sy).toBeCloseTo(1.8)
    }
    expect((premier.x - premier.size / 2) * sx).toBeCloseTo(-largeur / 2)
    expect((dernier.x + dernier.size / 2) * sx).toBeCloseTo(largeur / 2)
    expect((premier.z - premier.size / 2) * sz).toBeCloseTo(-longueur / 2)
    expect((dernier.z + dernier.size / 2) * sz).toBeCloseTo(longueur / 2)
  })

  it.each([[86, 1.5], [0.5, 300]])("garde un rang continu de 60 arbustes sur %s × %s m", (largeur, longueur) => {
    const { instances, echelle } = placerHaie(largeur, longueur, 1.5)
    expect(instances).toHaveLength(60)
    const axe = largeur > longueur ? "x" : "z"
    const facteur = axe === "x" ? echelle[0] : echelle[2]
    for (let i = 1; i < instances.length; i++) {
      const pas = (instances[i][axe] - instances[i - 1][axe]) * facteur
      expect(pas).toBeGreaterThan(0)
      expect(pas).toBeLessThan(instances[i].size * facteur)
    }
  })

  it("centre un seul arbuste pour une emprise carrée", () => {
    const { instances, echelle } = placerHaie(1.2, 1.2, 1.5)
    expect(instances).toHaveLength(1)
    expect(instances[0]).toMatchObject({ x: 0, z: 0, size: 1.2 })
    expect(echelle).toEqual([1, 1, 1])
  })
})
