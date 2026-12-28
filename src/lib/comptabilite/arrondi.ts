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

/**
 * Écritures relues avec ces montants au centime, une par une et avant toute
 * somme, comme le FEC. Une écriture d'avant la règle peut en porter davantage
 * en base : elle n'est pas réécrite, sa lecture l'arrondit (FB-88N2JL).
 */
export function lignesAuCentime<K extends string, T extends { [P in K]: number | null }>(lignes: readonly T[], ...champs: K[]): T[] {
  const auCentime = (ligne: T, champ: K): T => {
    const montant: number | null = ligne[champ]
    return montant === null ? ligne : { ...ligne, [champ]: arrondiEuros(montant) }
  }
  return lignes.map((ligne) => champs.reduce(auCentime, ligne))
}

/**
 * Prix unitaire derrière un montant arrondi au centime : celui qu'on connaît s'il
 * redonne ce montant, sinon le quotient. Le quotient seul fait passer 0,46 €/kg
 * à 0,50 pour 0,12 kg, et l'écart suit toutes les corrections de quantité.
 */
export function prixUnitaireDuMontant(quantite: number, montant: number, connu: number | null | undefined): number {
  return connu != null && arrondiEuros(quantite * connu) === arrondiEuros(montant) ? connu : montant / quantite
}
