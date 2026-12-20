import { DataTexture, LinearFilter, LinearMipmapLinearFilter } from "three"
import { rnd } from "./procedural"

/**
 * Relief des feuilles, partagé par tous les légumes. Les limbes ont leur
 * propre repère UV, le reste de la plante utilise un seul texel neutre.
 */
export function nervures() {
  const n = 512
  const pixels = new Uint8Array(n * n * 4)
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const t = j / n, s = i / n * 2 - 1
      const x = Math.abs(s)
      const phase = t * 9 - 2.8 * x + 0.6 * x * x + s * 0.3 + Math.sin(t * 36 + x * 8) * 0.08
      const milieu = Math.exp(-x * (18 + 46 * t))
      const laterales = Math.abs(Math.cos(Math.PI * phase)) ** 22 * (1 - x * 0.8)
      const fines = Math.abs(Math.sin(phase * 11 + 12 * x + 0.3 * Math.sin(s * 36))) ** 18
      const grain = rnd(i + j * n) - 0.5
      const ton = 0.72 + grain * 0.17 + Math.cos(phase * 6.28) * 0.046
        + 0.25 * milieu + 0.24 * laterales + fines * 0.09 + x * 0.09
      const offset = (j * n + i) * 4
      pixels[offset] = Math.min(255, 255 * ton)
      pixels[offset + 1] = Math.min(255, 255 * (0.25 + 0.75 * ton))
      pixels[offset + 2] = Math.min(255, 255 * ton)
      pixels[offset + 3] = 255
    }
  }
  pixels.fill(255, 0, 4)
  pixels.fill(255, (n - 1) * 4, n * 4)
  // Le canal vert du deuxième atlas pilote la rugosité. Peau lisse des
  // fruits au texel (1, 0), tiges mates en (0, 0) et limbes satinés ailleurs.
  const rugosite = new Uint8Array(n * n * 4).fill(230)
  rugosite[(n - 1) * 4 + 1] = 108
  const roughnessMap = new DataTexture(rugosite, n, n)
  roughnessMap.needsUpdate = true
  const map = new DataTexture(pixels, n, n)
  map.generateMipmaps = true
  map.magFilter = LinearFilter
  map.minFilter = LinearMipmapLinearFilter
  map.needsUpdate = true
  return { map, roughnessMap }
}
