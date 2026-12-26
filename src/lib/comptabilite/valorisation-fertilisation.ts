/**
 * Valeur d'une fertilisation : une seule règle pour l'écriture de gestion,
 * Transactions, les coûts de production, le tableau de bord et le registre des
 * interventions (FB-0SPJNI). C'est un coût interne : la dépense est l'achat de
 * l'engrais, jamais son épandage.
 */

type PrixFertilisant = {
  prix?: number | null
  userStocks?: { prix?: number | null; coutUnitaire?: number | null }[] | null
} | null | undefined

/** Ce qu'il faut lire d'un fertilisant pour connaître son prix dans cette ferme. */
export const selectPrixFertilisant = (userId: string) => ({
  prix: true,
  userStocks: { where: { userId }, select: { prix: true, coutUnitaire: true }, take: 1 },
}) as const

/** Coût unitaire saisi, sinon prix de la ferme, sinon prix du catalogue ; `null` si aucun n'est connu. */
export function prixFertilisant(fertilisant: PrixFertilisant): number | null {
  const stock = fertilisant?.userStocks?.[0]
  return stock?.coutUnitaire ?? stock?.prix ?? fertilisant?.prix ?? null
}

/** Quantité épandue × prix ; `null` si aucun prix n'est connu. */
export function valeurFertilisation(apport: { quantite: number; fertilisant?: PrixFertilisant }): number | null {
  const prix = prixFertilisant(apport.fertilisant)
  return prix === null ? null : apport.quantite * prix
}
