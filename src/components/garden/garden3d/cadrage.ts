/**
 * Recul de la caméra dans une vue basse (téléphone en paysage, FB-0RLSF0) :
 * le jardin occupe environ 77 % de la hauteur au cadrage initial et doit tenir
 * entre les bandeaux posés sur la scène. Vaut 1 dès que la vue est assez haute.
 */
export function reculVueBasse(hauteur: number, bandeaux: number): number {
  if (bandeaux <= 0) return 1
  return Math.max(1, (hauteur * 0.77) / Math.max(80, hauteur - bandeaux))
}
