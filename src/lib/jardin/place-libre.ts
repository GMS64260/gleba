/** Où poser un bâtiment ajouté sans dessiner : à côté de ce que le plan porte déjà. Module pur. */
import { emprise } from "@/lib/jardin/grille-planches"

interface Pose { posX: number | null; posY: number | null; largeur: number | null; longueur: number | null; rotation2D?: number | null }
interface ArbrePose { posX: number; posY: number; envergure: number }

/** Passage laissé entre le bâtiment et le reste, en mètres. */
const PASSAGE = 1

/**
 * À droite ou en dessous de tout ce qui est dessiné, là où le plan reste le plus ramassé : le
 * bâtiment ne recouvre rien, et la vue 3D n'a pas à reculer pour le montrer.
 */
export function placeACote(poses: readonly Pose[], arbres: readonly ArbrePose[], taille: { largeur: number; longueur: number }): { posX: number; posY: number } {
  let gauche = Infinity, haut = Infinity, droite = -Infinity, bas = -Infinity
  const couvrir = (x: number, y: number, largeur: number, longueur: number) => {
    gauche = Math.min(gauche, x - largeur / 2); droite = Math.max(droite, x + largeur / 2)
    haut = Math.min(haut, y - longueur / 2); bas = Math.max(bas, y + longueur / 2)
  }
  // La position écrite est celle du coin, avant rotation autour du centre.
  for (const p of poses) {
    const e = emprise(p)
    couvrir((p.posX ?? 0) + e.largeur / 2, (p.posY ?? 0) + e.longueur / 2, e.emprisX, e.emprisY)
  }
  for (const a of arbres) couvrir(a.posX, a.posY, a.envergure, a.envergure)
  if (gauche === Infinity) return { posX: 0, posY: 0 }
  const cm = (v: number) => Math.round(v * 100) / 100
  const cote = (x: number, y: number) => Math.max(Math.max(droite, x + taille.largeur) - gauche, Math.max(bas, y + taille.longueur) - haut)
  const aDroite = [droite + PASSAGE, haut] as const, enDessous = [gauche, bas + PASSAGE] as const
  const [x, y] = cote(...aDroite) <= cote(...enDessous) ? aDroite : enDessous
  return { posX: cm(x), posY: cm(y) }
}
