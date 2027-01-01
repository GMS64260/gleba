/** Choix de l'écran et de la validation des produits transformés (sans dépendance serveur). */
export const UNITES_PRODUIT_TRANSFORME = ['bouteille', 'pot', 'bocal', 'sachet', 'pièce', 'L', 'kg'] as const
/**
 * Taux proposés à la vente d'un produit transformé. 2,1 % est le taux réduit
 * de la Guadeloupe, de la Martinique et de La Réunion (art. 296 du CGI) : sans
 * lui, une ferme de ces départements ne pouvait enregistrer que des taux de
 * métropole (revue du 2026-12-31). Tout taux de cette liste doit être admis
 * par les bons et les factures (`src/lib/validations/facture.ts`,
 * `src/lib/commercial/regles.ts`) : un taux qu'ils ne connaissent pas retombe à
 * 0 % sur un bon. Le taux normal de ces départements (8,5 %) n'y est pas, il
 * n'est donc pas proposé ici.
 */
export const TAUX_TVA_PRODUIT_TRANSFORME = [2.1, 5.5, 10, 20] as const
/** Précision affichée à côté d'un taux, quand il ne vaut pas partout. */
export const PRECISION_TAUX_TRANSFORME: Partial<Record<(typeof TAUX_TVA_PRODUIT_TRANSFORME)[number], string>> = {
  2.1: 'Guadeloupe, Martinique, La Réunion',
  20: 'boissons alcoolisées : cidre…',
}
