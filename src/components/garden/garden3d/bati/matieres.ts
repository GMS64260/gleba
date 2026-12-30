import * as THREE from "three"

/** Facteur multiplicatif par canal, en linéaire : il teinte la photo sans l'aplatir. */
export type Teinte = readonly [number, number, number]

/**
 * Photos du bâti (`public/models/bati`) : surface couverte en mètres et couleur
 * moyenne linéaire, mesurée à la fabrication. La moyenne permet d'obtenir la
 * couleur demandée tout en gardant le grain.
 */
export const PHOTOS = {
  /** Huit planches côte à côte, fil vertical. */
  bois: { metres: [1.2, 2], moyenne: [0.323, 0.2628, 0.1982], relief: 1.1, repli: "#978d80" },
  pierre: { metres: [2.5, 2.5], moyenne: [0.2712, 0.2231, 0.1459], relief: 0.95, repli: "#90846d" },
  seche: { metres: [1.7, 1.7], moyenne: [0.2523, 0.1816, 0.1119], relief: 1.35, repli: "#89765e" },
  enduit: { metres: [2.2, 2.2], moyenne: [0.2754, 0.2497, 0.2018], relief: 0.8, repli: "#8f897c" },
  tuile: { metres: [2.3, 2.3], moyenne: [0.2559, 0.1876, 0.1313], relief: 1, repli: "#8a7766" },
  tole: { metres: [3, 3], moyenne: [0.6153, 0.6142, 0.6117], relief: 0, repli: "#cecece" },
  compost: { metres: [1.3, 1.3], moyenne: [0.1738, 0.077, 0.0355], relief: 1.3, repli: "#744d35" },
  paille: { metres: [0.9, 0.9], moyenne: [0.4495, 0.3186, 0.1179], relief: 1.1, repli: "#b19860" },
} as const satisfies Record<string, { metres: readonly [number, number]; moyenne: Teinte; relief: number; repli: string }>

export type NomPhoto = keyof typeof PHOTOS
/** Matières sans photo propre : verre sombre, verre clair, film, métal, peinture, grillage, terre et herbe du pied. */
export type NomMatiere = NomPhoto | "verre" | "vitrage" | "film" | "zinc" | "peint" | "grillage" | "terre" | "sol" | "herbe"

export const estPhoto = (nom: NomMatiere): nom is NomPhoto => nom in PHOTOS

/**
 * Couleur choisie sur le plan, passée au soleil et à la pluie. Le plan emploie des
 * teintes d'écran : à pleine saturation, un bardage aurait l'air en plastique.
 */
export function colorer(nom: NomMatiere, couleur: string | null | undefined, defaut: string): Teinte {
  if (!couleur) return teinter(nom, defaut)
  const c = new THREE.Color(couleur), gris = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b
  c.setRGB(...([c.r, c.g, c.b].map(v => Math.min(0.72, 0.012 + gris + (v - gris) * 0.6)) as [number, number, number]))
  return teinter(nom, `#${c.getHexString()}`)
}

/** Teinte qui donne en moyenne `couleur` à la matière. */
export function teinter(nom: NomMatiere, couleur: string): Teinte {
  const { r, g, b } = new THREE.Color(couleur)
  if (!estPhoto(nom)) return [r, g, b]
  const m = PHOTOS[nom].moyenne
  return [r / m[0], g / m[1], b / m[2]]
}

