/** Où poser un bâtiment ajouté sans dessiner : à côté de ce que le plan porte déjà. Module pur. */
import { emprise } from "@/lib/jardin/grille-planches"

interface Pose { posX: number; posY: number; largeur: number | null; longueur: number | null; rotation2D?: number | null }
interface ArbrePose { posX: number; posY: number; envergure: number }
export interface Cadre { gauche: number; haut: number; droite: number; bas: number }

/** Passage laissé entre le bâtiment et le reste, en mètres. */
const PASSAGE = 1

/** Rectangle occupé par chaque élément du plan. Les planches jamais posées passent d'abord par `placerPlanches`. */
export function cadres(poses: readonly Pose[], arbres: readonly ArbrePose[] = []): Cadre[] {
  const autour = (x: number, y: number, largeur: number, longueur: number) => ({ gauche: x - largeur / 2, haut: y - longueur / 2, droite: x + largeur / 2, bas: y + longueur / 2 })
  return [
    // La position écrite est celle du coin, avant rotation autour du centre.
    ...poses.map((p) => { const e = emprise(p); return autour(p.posX + e.largeur / 2, p.posY + e.longueur / 2, e.emprisX, e.emprisY) }),
    ...arbres.map((a) => autour(a.posX, a.posY, a.envergure, a.envergure)),
  ]
}

/**
 * À droite ou en dessous de ce que porte sa parcelle ; si la place est prise, à droite ou en
 * dessous de tout. Les parcelles partagent un même plan : `tous` les compte toutes.
 */
export function placeACote(proches: readonly Cadre[], tous: readonly Cadre[], taille: { largeur: number; longueur: number }): { posX: number; posY: number } {
  if (tous.length === 0) return { posX: 0, posY: 0 }
  const autour = (liste: readonly Cadre[]) => {
    const [gauche, haut] = [Math.min(...liste.map((c) => c.gauche)), Math.min(...liste.map((c) => c.haut))]
    const [droite, bas] = [Math.max(...liste.map((c) => c.droite)), Math.max(...liste.map((c) => c.bas))]
    // D'abord là où l'ensemble reste le plus ramassé : la vue 3D n'a pas à reculer pour le montrer.
    const cote = (p: { x: number; y: number }) => Math.max(Math.max(droite, p.x + taille.largeur) - gauche, Math.max(bas, p.y + taille.longueur) - haut)
    return [{ x: droite + PASSAGE, y: haut }, { x: gauche, y: bas + PASSAGE }].sort((a, b) => cote(a) - cote(b))
  }
  const libre = ({ x, y }: { x: number; y: number }) => tous.every((c) =>
    x >= c.droite + PASSAGE || y >= c.bas + PASSAGE || x + taille.largeur + PASSAGE <= c.gauche || y + taille.longueur + PASSAGE <= c.haut)
  const deTout = autour(tous)
  const { x, y } = [...(proches.length > 0 ? autour(proches) : []), ...deTout].find(libre) ?? deTout[0]
  const cm = (v: number) => Math.round(v * 100) / 100
  return { posX: cm(x), posY: cm(y) }
}
