import { RECUL_ETROIT } from "@/components/garden/garden3d/cadrage"

/**
 * Points de vue de la ferme en 3D, dans le repère du plan (mètres, x vers
 * l'est, z vers le sud). Partagés par la page publique, son image d'attente et
 * les films : l'image fixe et la scène doivent se superposer au chargement.
 */
export interface Cadrage {
  x: number
  z: number
  hauteur: number
  recul: [number, number, number]
  /** Recul au plus sur un écran étroit, quand un bâtiment se trouve derrière la caméra. */
  reculMax?: number
}

export type NomVue = "ferme" | "champ" | "tunnel" | "serre" | "verger"

export const VUES: Record<NomVue, { titre: string; cadrage: Cadrage }> = {
  ferme: { titre: "Toute la ferme", cadrage: { x: 46, z: 20, hauteur: 0, recul: [-22, 15, 32] } },
  champ: { titre: "Plein champ", cadrage: { x: 50, z: 25, hauteur: 0, recul: [2, 5.2, 24] } },
  tunnel: { titre: "Tunnel", cadrage: { x: 37, z: 27, hauteur: 0, recul: [-0.4, 3.1, 17.4], reculMax: 1.1 } },
  serre: { titre: "Serre", cadrage: { x: 37, z: 8.6, hauteur: 0.5, recul: [-1.4, 2.6, 7.4] } },
  verger: { titre: "Verger", cadrage: { x: 15, z: 11, hauteur: 1.2, recul: [-0.4, 4.6, 20] } },
}

/**
 * Exposition de la vitrine : à peine plus claire que dans l'application, où l'on travaille de près.
 * Au-delà, la bâche du tunnel et les nuages perdent leur modelé.
 */
export const EXPOSITION = 1.15

/** Point de vue rapproché d'une planche : caméra au sud-ouest, à hauteur d'épaule. */
export function cadragePlanche(p: { x: number; y: number; largeur: number; longueur: number }): Cadrage {
  const sud = p.y + p.longueur
  return { x: p.x + p.largeur / 2, z: sud - Math.min(4, p.longueur / 2), hauteur: 0.3, recul: [-2.6, 2.7, 5.4], reculMax: 1.4 }
}

interface Spherique {
  distance: number
  azimut: number
  elevation: number
}

function versSpherique([x, y, z]: readonly [number, number, number]): Spherique {
  const distance = Math.hypot(x, y, z) || 0.001
  return { distance, azimut: Math.atan2(x, z), elevation: Math.asin(y / distance) }
}

/**
 * Trajet de caméra entre deux points de vue : la distance varie en proportion,
 * l'angle tourne par le plus court chemin. Une interpolation droite des
 * coordonnées ferait plonger la caméra vers le sol à mi-parcours.
 */
export function interpolerCadrage(a: Cadrage, b: Cadrage, t: number): Cadrage {
  if (t <= 0) return a
  if (t >= 1) return b
  const sa = versSpherique(a.recul)
  const sb = versSpherique(b.recul)
  let tour = sb.azimut - sa.azimut
  if (tour > Math.PI) tour -= 2 * Math.PI
  if (tour < -Math.PI) tour += 2 * Math.PI
  const distance = sa.distance * (sb.distance / sa.distance) ** t
  const azimut = sa.azimut + tour * t
  const elevation = sa.elevation + (sb.elevation - sa.elevation) * t
  const droit = (u: number, v: number) => u + (v - u) * t
  return {
    x: droit(a.x, b.x),
    z: droit(a.z, b.z),
    hauteur: droit(a.hauteur, b.hauteur),
    reculMax: droit(a.reculMax ?? RECUL_ETROIT, b.reculMax ?? RECUL_ETROIT),
    recul: [
      distance * Math.cos(elevation) * Math.sin(azimut),
      distance * Math.sin(elevation),
      distance * Math.cos(elevation) * Math.cos(azimut),
    ],
  }
}

/** Départ et arrivée en douceur. */
export function adoucir(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2
}
