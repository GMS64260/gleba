import { describe, expect, it, vi } from "vitest"
import * as THREE from "three"

// Le moteur de rendu ne se charge pas hors du navigateur ; ces calculs n'en ont pas besoin.
vi.mock("@react-three/fiber", () => ({ useLoader: vi.fn(), useThree: vi.fn() }))

import type { GltfInstance } from "../GltfModels"
import { ombrerPieds, SOL, terreNue } from "../Sol"

/** Deux rangs de pieds, du bord à la planche entière selon leur taille. */
const rangs = (l: number, p: number, size: number): GltfInstance[] =>
  Array.from({ length: 24 }, (_, i) => ({ x: (i % 2 - 0.5) * l * 0.6, z: (i / 24 - 0.5) * p, size, rotY: 0 }))

const octets = (g: THREE.BufferGeometry, nom: string) => Buffer.from(new Uint8Array(g.attributes[nom].array.buffer))

describe("terre d'une planche", () => {
  it.each([[0.8, 10], [1.2, 3.5], [0.05, 0.4], [4, 25]])("%s × %s m : au bit près celle d'une terre neuve, quelle que soit la date d'avant", (l, p) => {
    const terre = terreNue(l, p, 4217)
    for (const plants of [[], rangs(l, p, 0.35), rangs(l, p, 0.06), []]) {
      ombrerPieds(terre, plants)
      const neuve = terreNue(l, p, 4217)
      ombrerPieds(neuve, plants)
      for (const nom of ["position", "normal", "uv", "color"]) {
        // Octet par octet : une comparaison de nombres laisserait passer un arrondi affiché pareil.
        expect(octets(terre.geo, nom).equals(octets(neuve.geo, nom)), nom).toBe(true)
      }
    }
  })

  it("assombrit la terre au pied des plants seulement", () => {
    const nue = terreNue(1.2, 4, 7), plantee = terreNue(1.2, 4, 7)
    ombrerPieds(plantee, [{ x: 0, z: 0, size: 0.3, rotY: 0 }])
    const { position, color } = plantee.geo.attributes
    for (let i = 0; i < position.count; i++) {
      const loin = Math.hypot(position.getX(i), position.getZ(i)) > 0.18
      if (loin) expect(color.getX(i)).toBe(nue.geo.attributes.color.getX(i))
      else expect(color.getX(i)).toBeLessThan(nue.geo.attributes.color.getX(i))
    }
  })

  it.each([[0.02, 0.02], [0.3, 0.3], [1.2, 8.6], [40, 200]])("%s × %s m : plate au milieu, enterrée au bord, sans déborder sur l'allée", (l, p) => {
    const { geo } = terreNue(l, p, 91)
    const { position, uv } = geo.attributes
    let milieu = -1, bord = 1
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i), y = position.getY(i), z = position.getZ(i)
      expect(Number.isFinite(x + y + z)).toBe(true)
      expect(Math.abs(x)).toBeLessThan(l / 2 + 0.1)
      expect(Math.abs(z)).toBeLessThan(p / 2 + 0.1)
      // La photo suit le sommet : aucune facette ne l'étire.
      expect(uv.getY(i)).toBeCloseTo(z, 5)
      if (Math.hypot(x / l, z / p) < 0.1) milieu = Math.max(milieu, y)
      if (Math.abs(x) > l * 0.49 || Math.abs(z) > p * 0.49) bord = Math.min(bord, y)
    }
    expect(Math.abs(milieu - SOL)).toBeLessThan(0.025)
    expect(bord).toBeLessThan(0)
  })
})
