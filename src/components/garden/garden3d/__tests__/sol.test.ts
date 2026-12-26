import { describe, expect, it, vi } from "vitest"
import * as THREE from "three"

// Le moteur de rendu ne se charge pas hors du navigateur ; ces calculs n'en ont pas besoin.
vi.mock("@react-three/fiber", () => ({ useLoader: vi.fn(), useThree: vi.fn() }))

import type { GltfInstance } from "../GltfModels"
import { rnd } from "../procedural"
import { ombrerPieds, SOL, terreNue } from "../Sol"

/** Le calcul d'origine, qui refaisait tout le relief à chaque date. */
function terreDOrigine(l: number, p: number, graine: number, plants: GltfInstance[]) {
  const nx = Math.min(64, Math.max(8, Math.ceil(l * 20)))
  const nz = Math.min(240, Math.max(8, Math.ceil(p * 18)))
  const g = new THREE.PlaneGeometry(l, p, nx, nz)
  g.rotateX(-Math.PI / 2)
  const pos = g.attributes.position
  const tons = new Float32Array(pos.count * 3)
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i)
    const bruit = rnd(graine + i)
    const bord = Math.min(l / 2 - Math.abs(x), p / 2 - Math.abs(z))
    const talus = Math.max(0, 1 - bord / Math.min(0.155, l * 0.22, p * 0.22))
    const y = SOL - 0.115 * talus ** 2 + (bruit - 0.5) * 0.017
    pos.setXYZ(i, x + (bruit - 0.5) * Math.min(0.045, l / nx), y, z + (rnd(i) - 0.5) * Math.min(0.045, p / nz))
    tons.fill((0.84 + 0.27 * bruit) * (1 - 0.47 * talus), i * 3, i * 3 + 3)
  }
  for (const { x, z, size } of plants) {
    const r = Math.max(0.085, size * 0.6)
    const col = (v: number) => Math.round((v / l + 0.5) * nx)
    const row = (v: number) => Math.round((v / p + 0.5) * nz)
    for (let j = Math.max(0, row(z - r)); j <= Math.min(nz, row(z + r)); j++) {
      for (let k = Math.max(0, col(x - r)); k <= Math.min(nx, col(x + r)); k++) {
        const i = j * (nx + 1) + k
        const d = ((pos.getX(i) - x) ** 2 + (pos.getZ(i) - z) ** 2) / (r * r)
        const v = 1 - 0.62 * Math.max(0, 1 - d) ** 2
        for (let c = 0; c < 3; c++) tons[i * 3 + c] *= v
      }
    }
  }
  g.setAttribute("color", new THREE.BufferAttribute(tons, 3))
  g.computeVertexNormals()
  return g
}

/** Deux rangs de pieds, du bord à la planche entière selon leur taille. */
const rangs = (l: number, p: number, size: number): GltfInstance[] =>
  Array.from({ length: 24 }, (_, i) => ({ x: (i % 2 - 0.5) * l * 0.6, z: (i / 24 - 0.5) * p, size, rotY: 0 }))

describe("terre d'une planche", () => {
  it.each([[0.8, 10], [1.2, 3.5], [0.05, 0.4], [4, 25]])("%s × %s m : au bit près celle d'origine, quelle que soit la date d'avant", (l, p) => {
    const terre = terreNue(l, p, 4217)
    for (const plants of [[], rangs(l, p, 0.35), rangs(l, p, 0.06), []]) {
      ombrerPieds(terre, plants)
      const attendue = terreDOrigine(l, p, 4217, plants)
      for (const nom of ["position", "normal", "color"]) {
        // Octet par octet : une comparaison de nombres laisserait passer un arrondi affiché pareil.
        const octets = (g: THREE.BufferGeometry) => Buffer.from(new Uint8Array(g.attributes[nom].array.buffer))
        expect(octets(terre.geo).equals(octets(attendue)), nom).toBe(true)
      }
    }
  })
})
