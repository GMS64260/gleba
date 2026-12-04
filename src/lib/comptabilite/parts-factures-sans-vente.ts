/**
 * Part « factures sans vente liée » du graphique Revenus par catégorie.
 *
 * D395 — le graphique additionnait les ventes des ateliers et les ventes
 * manuelles, pas les factures saisies directement : une facture libre de
 * 31,65 € entrait au compte de résultat et laissait le graphique à « Aucun
 * revenu ». Ces factures (et leurs avoirs, en négatif) forment une part à
 * elles, sur le même critère que la rubrique « factures sans vente » du total
 * des revenus : aucun module source.
 */
export const CATEGORIE_FACTURES_SANS_VENTE = 'Factures sans vente liée'

export function partsFacturesSansVente<F extends { type: string; totalTTC: number; moduleSource: string | null }, M>(
  factures: readonly F[],
  monnaie: (facture: F) => M,
  couleur: string,
): { categorie: string; montant: number; couleur: string; monnaie: M }[] {
  return factures
    .filter((f) => f.moduleSource == null)
    .map((f) => ({
      categorie: CATEGORIE_FACTURES_SANS_VENTE,
      montant: (f.type === 'avoir' ? -1 : 1) * (Number(f.totalTTC) || 0),
      couleur,
      monnaie: monnaie(f),
    }))
    .filter((p) => p.montant !== 0)
}
