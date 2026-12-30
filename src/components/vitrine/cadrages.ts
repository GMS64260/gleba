import { entreReculs, RECUL_ETROIT } from "@/components/garden/garden3d/cadrage"
import type { Visite } from "@/components/garden/garden3d/visite"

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

/** Un point de vue choisi, ou le type d'un ouvrage que la scène ouvre et cadre elle-même. */
type Vue = { titre: string; cadrage: Cadrage } | { titre: string; ouvrage: string }

export const VUES = {
  ferme: { titre: "Toute la ferme", cadrage: { x: 46, z: 20, hauteur: 0, recul: [-22, 15, 32] } },
  champ: { titre: "Plein champ", cadrage: { x: 50, z: 25, hauteur: 0, recul: [2, 5.2, 24] } },
  tunnel: { titre: "Tunnel", ouvrage: "tunnel" },
  serre: { titre: "Serre", ouvrage: "serre" },
  verger: { titre: "Verger", cadrage: { x: 15, z: 11, hauteur: 1.2, recul: [-0.4, 4.6, 20] } },
} satisfies Record<NomVue, Vue>

/** Point de vue du film de l'accueil (`annee.mjs`) : la visite ouverte depuis la bannière part de là. */
export const CADRAGE_BANNIERE: Cadrage = { x: 43, z: 13, hauteur: 3.2, recul: [21, 6, 31] }

/** Où s'arrête la visite. Sans cadrage, la caméra suit la scène jusqu'à l'ouvrage ouvert. */
export interface Arret {
  cadrage: Cadrage | null
  visite: Visite | null
}

/**
 * Exposition de la vitrine : à peine plus claire que dans l'application, où l'on travaille de près.
 * Au-delà, la bâche du tunnel et les nuages perdent leur modelé.
 */
export const EXPOSITION = 1.15

/**
 * Point de vue rapproché d'une planche : caméra au sud-ouest, à hauteur d'épaule. Dans un
 * tunnel, elle se tient dedans, du côté de l'allée centrale : dehors, les arceaux barrent la vue.
 */
export function cadragePlanche(p: { x: number; y: number; largeur: number; longueur: number }, axeTunnel?: number): Cadrage {
  const x = p.x + p.largeur / 2, sud = p.y + p.longueur
  if (axeTunnel !== undefined) return { x, z: sud - 6.2, hauteur: 0.5, recul: [x < axeTunnel ? 1.3 : -1.3, 1.9, 5.2], reculMax: 1.1 }
  return { x, z: sud - Math.min(4, p.longueur / 2), hauteur: 0.3, recul: [-2.6, 2.7, 5.4], reculMax: 1.4 }
}

/** Trajet de caméra entre deux points de vue. */
export function interpolerCadrage(a: Cadrage, b: Cadrage, t: number): Cadrage {
  if (t <= 0) return a
  if (t >= 1) return b
  const droit = (u: number, v: number) => u + (v - u) * t
  return {
    x: droit(a.x, b.x),
    z: droit(a.z, b.z),
    hauteur: droit(a.hauteur, b.hauteur),
    reculMax: droit(a.reculMax ?? RECUL_ETROIT, b.reculMax ?? RECUL_ETROIT),
    recul: entreReculs(a.recul, b.recul, t),
  }
}
