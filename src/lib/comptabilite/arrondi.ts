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

/** Montant à la précision de sa monnaie : le franc Pacifique n'a pas de centimes. Monnaie inconnue : au centime. */
export function arrondiDevise(valeur: number, devise: string | null): number {
  if (devise !== 'XPF' || !Number.isFinite(valeur)) return arrondiEuros(valeur)
  const francs = Math.round(Number(Math.abs(valeur).toFixed(10)))
  return valeur < 0 ? -francs || 0 : francs
}

/**
 * Total d'une vente saisie, à la précision de sa monnaie. Quand le total reçu n'est
 * que quantité × prix au centime, on repart du produit exact : arrondi une seconde
 * fois, 1,365 kg à 363 F (495,495) passait par 495,50 puis 496 F au lieu de 495.
 */
export function totalDeVente(quantite: number, total: number | null | undefined, prixUnitaire: number | null | undefined, devise: string | null): number {
  const produit = quantite * (prixUnitaire ?? 0)
  return arrondiDevise(total == null || (prixUnitaire != null && arrondiEuros(produit) === arrondiEuros(total)) ? produit : total, devise)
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
export function prixUnitaireDuMontant(quantite: number, montant: number, connu: number | null | undefined, devise: string | null = 'EUR'): number {
  return connu != null && arrondiDevise(quantite * connu, devise) === arrondiDevise(montant, devise) ? connu : montant / quantite
}
