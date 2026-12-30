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

/**
 * Position de la caméra autour de ce qu'elle regarde, entre deux points de vue : la
 * distance varie en proportion, l'angle tourne par le plus court chemin. Une
 * interpolation droite des coordonnées ferait plonger la caméra vers le sol à mi-parcours.
 */
export function entreReculs(a: readonly [number, number, number], b: readonly [number, number, number], t: number): [number, number, number] {
  const [pa, pb] = [a, b].map(([x, y, z]) => {
    const distance = Math.hypot(x, y, z) || 0.001
    return { distance, azimut: Math.atan2(x, z), elevation: Math.asin(y / distance) }
  })
  let tour = pb.azimut - pa.azimut
  if (tour > Math.PI) tour -= 2 * Math.PI
  if (tour < -Math.PI) tour += 2 * Math.PI
  const distance = pa.distance * (pb.distance / pa.distance) ** t, azimut = pa.azimut + tour * t, elevation = pa.elevation + (pb.elevation - pa.elevation) * t
  return [distance * Math.cos(elevation) * Math.sin(azimut), distance * Math.sin(elevation), distance * Math.cos(elevation) * Math.cos(azimut)]
}

/** Départ et arrivée en douceur. */
export function adoucir(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2
}
