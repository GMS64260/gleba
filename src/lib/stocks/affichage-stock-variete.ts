/**
 * Affichage en lecture seule du stock de graines d'une variété : nombre de
 * graines et/ou poids en g, selon ce qui est renseigné. Aucune conversion de
 * l'un vers l'autre (les deux sont saisis indépendamment).
 */
export function formaterStockGrainesVariete(
  poidsG: number | null | undefined,
  nbGraines: number | null | undefined,
): string {
  const morceaux: string[] = []
  if (nbGraines != null) {
    morceaux.push(`${nbGraines.toLocaleString("fr-FR")} ${nbGraines > 1 ? "graines" : "graine"}`)
  }
  if (poidsG != null) {
    morceaux.push(`${poidsG.toLocaleString("fr-FR", { maximumFractionDigits: 3 })} g`)
  }
  return morceaux.length > 0 ? morceaux.join(" · ") : "-"
}

/**
 * Une variété de semences est « en stock » dès qu'un nombre de graines OU un
 * poids strictement positif est renseigné : les deux sont saisis
 * indépendamment, l'un ne remplace pas l'autre.
 */
export function estEnStockSemences(
  g: { stockGraines?: number | null; stockNbGraines?: number | null },
): boolean {
  return (g.stockGraines ?? 0) > 0 || (g.stockNbGraines ?? 0) > 0
}
