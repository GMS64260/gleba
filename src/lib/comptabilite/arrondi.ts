/**
 * Arrondi d'un montant en centimes entiers, comme PostgreSQL arrondit un
 * `numeric` : au demi supérieur, loin de zéro, sur l'écriture décimale.
 *
 * `Math.round(x * 100)` travaille sur la valeur binaire : 10,075 × 100 vaut
 * 1007,4999999999999 et donnait 1007. L'astuce « + EPSILON » ne corrige rien
 * au-delà de 1 (D262). Ici le nombre est d'abord écrit en décimal (dix
 * décimales, bien au-delà de toute saisie), puis décalé de deux rangs par son
 * exposant, sans multiplication binaire.
 */
export function arrondiCentimes(valeur: number): number {
  if (!Number.isFinite(valeur)) return valeur
  const centimes = Math.round(Number(`${Math.abs(valeur).toFixed(10)}e2`))
  return valeur < 0 ? -centimes || 0 : centimes
}

/** Montant en euros arrondi au centime, même règle (10,675 → 10,68). */
export function arrondiEuros(valeur: number): number {
  return Number.isFinite(valeur) ? arrondiCentimes(valeur) / 100 : valeur
}
