import type { Objet3D } from "../types"

/**
 * Bout d'un ouvrage linéaire. Libre : il se termine là. Au raccord de deux
 * tronçons, un seul des deux porte le poteau commun ; l'autre s'arrête contre lui.
 */
export type Bout = "libre" | "porte" | "suit"

export interface Raccord {
  /** Bouts de l'ouvrage étudié avec sa longueur selon z : z négatif, puis z positif. */
  debut: Bout
  fin: Bout
  /** Place du milieu le long de la ligne, en mètres : l'appareil d'un mur suit d'un tronçon à l'autre. */
  place: number
}

export const LIBRE: Raccord = { debut: "libre", fin: "libre", place: 0 }

/** Jeu admis entre deux tronçons posés bout à bout, en mètres. */
const JEU = 0.05
const LINEAIRES = new Set(["mur", "cloture"])

/** Repère, pour chaque mur et chaque clôture, les bouts que prolonge un ouvrage du même type et de même direction. */
export function raccorder(objets: readonly Objet3D[]): Map<number, Raccord> {
  const lignes = objets.filter(o => LINEAIRES.has(o.type) && o.largeur > 0 && o.longueur > 0).map(o => {
    const t = (o.rotation2D || 0) * Math.PI / 180, couche = o.largeur > o.longueur, L = Math.max(o.largeur, o.longueur)
    // Direction du plan qui correspond à z croissant dans le repère de l'atelier.
    const ux = couche ? Math.cos(t) : -Math.sin(t), uy = couche ? Math.sin(t) : Math.cos(t)
    const x = o.posX + o.largeur / 2, y = o.posY + o.longueur / 2
    return { id: o.id, type: o.type, e: Math.min(o.largeur, o.longueur), x, y, ux, uy, place: x * ux + y * uy,
      bouts: [[x - ux * L / 2, y - uy * L / 2], [x + ux * L / 2, y + uy * L / 2]] as const }
  })
  return new Map(lignes.map(a => {
    const bout = ([x, y]: readonly [number, number]): Bout => {
      const suite = lignes.find(b => b !== a && b.type === a.type && Math.abs(a.ux * b.uy - a.uy * b.ux) < 0.02
        && Math.max(a.e, b.e) < 1.25 * Math.min(a.e, b.e) && b.bouts.some(q => Math.hypot(q[0] - x, q[1] - y) < JEU)
        // Il part de l'autre côté : deux murs superposés ne se prolongent pas.
        && (b.x - x) * (x - a.x) + (b.y - y) * (y - a.y) > 0)
      return !suite ? "libre" : a.id < suite.id ? "porte" : "suit"
    }
    return [a.id, { debut: bout(a.bouts[0]), fin: bout(a.bouts[1]), place: Math.round(a.place * 100) / 100 }]
  }))
}
