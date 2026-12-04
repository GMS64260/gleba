/**
 * Emprise du nom d'une planche sur le plan du jardin (D357).
 *
 * Le nom est centré sur la planche et peut la déborder largement : en corps
 * 0,4 m, « QA grille export 360 C » mesure environ 4,3 m sur une planche de
 * 2 m de large. Le cadre du plan ne comptait que les planches, et l'export
 * PNG, qui reprend ce cadre, rognait le début du nom au bord gauche.
 */

/** Corps du nom d'une planche (m) : le même pour le rendu et pour le cadre. */
export function corpsNomPlanche(largeur: number, longueur: number): number {
  return Math.min(largeur * 0.4, longueur * 0.15, 0.4)
}

// Le texte n'est mesurable qu'une fois rendu : sa longueur est estimée d'après
// une chasse par caractère, en corps. Mesuré dans Chromium en Geist demi-gras :
// 0,49 pour un nom courant, de 0,57 à 0,69 pour des noms en capitales
// (« PLANCHE NORD WWW »). Une estimation basse rognerait encore le nom, une
// haute ne fait qu'ajouter du blanc, à peu près la marge d'un mètre du plan.
const CHASSE_PAR_CARACTERE = 0.7

export interface EmpriseNom {
  minX: number
  minY: number
  maxX: number
  maxY: number
}

export function empriseNomPlanche(planche: {
  id: string
  nom: string | null
  largeur: number | null
  longueur: number | null
  posX: number | null
  posY: number | null
  rotation2D: number | null
}): EmpriseNom {
  // Mêmes valeurs par défaut que le rendu du nom.
  const largeur = planche.largeur ?? 0.8
  const longueur = planche.longueur ?? 2
  const corps = corpsNomPlanche(largeur, longueur)
  const demiLongueur = ((planche.nom || planche.id).length * corps * CHASSE_PAR_CARACTERE) / 2
  const demiHauteur = corps / 2
  // Le nom tourne avec la planche, autour de son centre.
  const angle = ((planche.rotation2D ?? 0) * Math.PI) / 180
  const cos = Math.abs(Math.cos(angle))
  const sin = Math.abs(Math.sin(angle))
  const dx = demiLongueur * cos + demiHauteur * sin
  const dy = demiLongueur * sin + demiHauteur * cos
  const cx = (planche.posX ?? 0) + largeur / 2
  const cy = (planche.posY ?? 0) + longueur / 2
  return { minX: cx - dx, minY: cy - dy, maxX: cx + dx, maxY: cy + dy }
}
