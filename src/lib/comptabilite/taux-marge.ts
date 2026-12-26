/**
 * Taux de marge en %, au dixième. Sans recette il ne se calcule pas : `null`,
 * que les écrans affichent « — ». Un 0 % ou un −100 % faisait lire « Rentabilité
 * faible » sur une année sans activité (FB-9IVY7V).
 */
export function tauxMarge(revenus: number, marge: number): number | null {
  return revenus > 0 ? Math.round((marge / revenus) * 1000) / 10 : null
}

/**
 * Pourquoi un taux manque : deux devises, ou aucune recette. `benefice` vaut
 * `null` dès que deux devises coexistent ou qu'une devise est inconnue.
 */
export function raisonSansMarge({ benefice }: { benefice: number | null }): string {
  return benefice === null
    ? "Indisponible : revenus et dépenses en devises différentes"
    : "Sans recette, le taux ne se calcule pas"
}
