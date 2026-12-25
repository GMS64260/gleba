import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping } from "three"
import { rnd } from "./procedural"

/** Côté du carreau de terre craquelée, en pixels et en mètres. */
export const GERCES = { pixels: 512, metres: 1.28 }

const TOUR = 2 * Math.PI

/**
 * Distance au bord de la plaque de terre (en largeur de plaque) et hasard de
 * chaque plaque. Plaques de Voronoï dont les bords ondulent ; le carreau se
 * raccorde à lui-même.
 */
function plaques(n: number, nb: number, graine: number, lire: (pixel: number, bord: number, hasard: number) => void) {
  const px = Float32Array.from({ length: nb * nb }, (_, i) => 0.12 + 0.76 * rnd(graine + 2 * i))
  const py = Float32Array.from({ length: nb * nb }, (_, i) => 0.12 + 0.76 * rnd(graine + 2 * i + 1))
  const tour = (v: number) => (v + nb) % nb
  for (let j = 0; j < n; j++) {
    const v = j / n
    for (let i = 0; i < n; i++) {
      const u = i / n
      const x = u * nb + 0.16 * Math.sin(TOUR * (4 * v + 2 * u) + graine) + 0.05 * Math.sin(TOUR * (17 * v - 5 * u))
      const y = v * nb + 0.16 * Math.sin(TOUR * (4 * u - 2 * v)) + 0.05 * Math.sin(TOUR * (19 * u + 7 * v) + graine)
      const cx = Math.floor(x), cy = Math.floor(y)
      let proche = 9, ax = 0, ay = 0, plaque = 0
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const k = tour(cy + dy) * nb + tour(cx + dx)
          const vx = cx + dx + px[k] - x, vy = cy + dy + py[k] - y
          const d = vx * vx + vy * vy
          if (d < proche) { proche = d; ax = vx; ay = vy; plaque = k }
        }
      }
      let bord = 9
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const k = tour(cy + dy) * nb + tour(cx + dx)
          const ex = cx + dx + px[k] - x - ax, ey = cy + dy + py[k] - y - ay
          const ecart = Math.sqrt(ex * ex + ey * ey)
          if (ecart > 1e-4) bord = Math.min(bord, ((ax + ex / 2) * ex + (ay + ey / 2) * ey) / ecart)
        }
      }
      lire(j * n + i, bord, rnd(graine + 7 * plaque))
    }
  }
}

/**
 * Terre craquelée, partagée par toutes les planches. Rouge : bord des grandes
 * plaques ; vert : bord des petites, qui s'ouvrent plus tard ; bleu : taches
 * qui sèchent plus ou moins vite ; alpha : nuance de chaque plaque.
 */
export function gerces() {
  const { pixels: n } = GERCES
  const donnees = new Uint8Array(4 * n * n)
  const octet = (v: number) => Math.round(255 * Math.min(1, Math.max(0, v)))
  plaques(n, 9, 11, (pixel, bord, hasard) => {
    donnees[4 * pixel] = octet(bord / 0.35)
    donnees[4 * pixel + 3] = octet(hasard)
  })
  plaques(n, 24, 57, (pixel, bord) => { donnees[4 * pixel + 1] = octet(bord / 0.35) })
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const u = TOUR * i / n, v = TOUR * j / n
      donnees[4 * (j * n + i) + 2] = octet(0.5 + 0.24 * Math.sin(u + 2 * v + 1.2 * Math.sin(v)) + 0.16 * Math.sin(3 * u - 2 * v + 2)
        + 0.1 * Math.sin(5 * v + 4 * u + 1.4 * Math.sin(2 * u)))
    }
  }
  const texture = new DataTexture(donnees, n, n)
  texture.wrapS = texture.wrapT = RepeatWrapping
  texture.generateMipmaps = true
  texture.magFilter = LinearFilter
  texture.minFilter = LinearMipmapLinearFilter
  texture.anisotropy = 4
  texture.needsUpdate = true
  return texture
}
