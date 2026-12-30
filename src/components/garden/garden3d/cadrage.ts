/**
 * Recul de la caméra dans une vue basse (téléphone en paysage, FB-0RLSF0) :
 * le jardin occupe environ 77 % de la hauteur au cadrage initial et doit tenir
 * entre les bandeaux posés sur la scène. Vaut 1 dès que la vue est assez haute.
 */
export function reculVueBasse(hauteur: number, bandeaux: number): number {
  if (bandeaux <= 0) return 1
  return Math.max(1, (hauteur * 0.77) / Math.max(80, hauteur - bandeaux))
}

/** Recul au plus, sur un écran plus haut que large. */
export const RECUL_ETROIT = 1.72

/** Recul d'un point de vue choisi sur un écran plus haut que large, où ses côtés seraient coupés. */
export function reculEcranEtroit(aspect: number, max = RECUL_ETROIT): number {
  return Math.max(1, Math.min(max, 0.8 / aspect))
}
