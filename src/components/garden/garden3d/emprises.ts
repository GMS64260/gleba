import type { Garden3DData, Garden3DFond } from "./types"

/** Surface au sol où l'herbe ne pousse pas, dans le repère de la scène (centre du jardin à l'origine). */
export interface Emprise {
  x: number
  z: number
  /** Demi-côtés, en mètres. */
  l: number
  p: number
  cos: number
  sin: number
  rond: boolean
  /** Une clôture se franchit : l'herbe y monte seulement plus haut. */
  ouverte: boolean
}

/** Mare : le même contour que celui de l'eau, en part du demi-côté. */
export function rayonMare(a: number) {
  return 0.78 + 0.062 * Math.sin(3 * a) + 0.028 * Math.cos(5 * a + 1.2) + 0.013 * Math.sin(12 * a)
}

const OUVERTES = new Set(["cloture", "bordure", "poteau"])

export function emprises(data: Pick<Garden3DData, "planches" | "objets">, fond: Garden3DFond | null | undefined, cx: number, cz: number): Emprise[] {
  const poser = (x: number, z: number, largeur: number, longueur: number, rotation: number, type = ""): Emprise => {
    const a = rotation * Math.PI / 180
    return {
      x: x + largeur / 2 - cx, z: z + longueur / 2 - cz, l: largeur / 2, p: longueur / 2,
      cos: Math.cos(a), sin: Math.sin(a), rond: type === "eau", ouverte: OUVERTES.has(type),
    }
  }
  const liste = [
    ...data.planches.map(p => poser(p.posX ?? 0, p.posY ?? 0, Math.max(0.01, p.largeur ?? 1), Math.max(0.01, p.longueur ?? 1), p.rotation2D ?? 0)),
    ...data.objets.map(o => poser(o.posX, o.posY, o.largeur, o.longueur, o.rotation2D, o.type)),
  ]
  // Une image satellite montre déjà son herbe : des brins par-dessus la rendraient illisible.
  if (fond) liste.push(poser(fond.offsetX, fond.offsetY, fond.imageWidth * fond.scale, fond.imageHeight * fond.scale, fond.rotation))
  return liste
}

/** Distance signée au bord de l'emprise, en mètres : négative dedans. */
export function ecartEmprise(e: Emprise, x: number, z: number) {
  const dx = x - e.x, dz = z - e.z
  const u = dx * e.cos + dz * e.sin, v = -dx * e.sin + dz * e.cos
  if (e.rond) {
    const a = Math.atan2(v / e.p, u / e.l), r = Math.hypot(u / e.l, v / e.p)
    return (r - rayonMare(a) * 1.02) * Math.min(e.l, e.p)
  }
  const a = Math.abs(u) - e.l, b = Math.abs(v) - e.p
  return Math.hypot(Math.max(a, 0), Math.max(b, 0)) + Math.min(Math.max(a, b), 0)
}
