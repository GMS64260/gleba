/**
 * Surface d'une planche à partir de ses dimensions.
 *
 * Arrondie au centimètre carré : `0.8 * 17` vaut 13.600000000000001 en
 * flottant, et ce nombre est réellement parti à l'utilisateur dans un message
 * de l'assistant le 2026-08-05 (« Planche "Z1p4" créée (13.600000000000001
 * m²) »). Une dimension saisie au décimètre ne justifie pas quinze décimales.
 *
 * Renvoie `null` dès qu'une dimension manque : une surface ne s'invente pas à
 * partir d'une seule mesure.
 */
export function surfacePlanche(
  largeur: number | null | undefined,
  longueur: number | null | undefined,
): number | null {
  if (!largeur || !longueur) return null
  return Math.round(largeur * longueur * 100) / 100
}

/**
 * Surface à enregistrer : celle des dimensions quand elles existent, sinon la
 * surface saisie seule. Une dimension à ZÉRO n'est pas une dimension absente :
 * la planche n'a plus de surface, et celle d'avant (ou celle du fichier) ne
 * doit pas rester (D337 : largeur passée à 0, 14,4 m² gardés dans le total).
 */
export function surfaceRetenue<T extends number | null | undefined>(
  largeur: number | null | undefined,
  longueur: number | null | undefined,
  saisie: T,
): number | null | T {
  const calculee = surfacePlanche(largeur, longueur)
  if (calculee !== null) return calculee
  if (largeur === 0 || longueur === 0) return null
  return saisie
}
