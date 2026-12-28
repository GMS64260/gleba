/** « graine » jusqu'à 1 (0 compris), « graines » au-delà. */
export function accorderGraines(nbGraines: number | null | undefined): "graine" | "graines" {
  return (nbGraines ?? 0) > 1 ? "graines" : "graine"
}

/** Règle du « stock bas » : strictement sous le seuil ; sans seuil ni comptage, pas d'alerte. */
export function estSousSeuil(quantite: number | null | undefined, seuil: number | null | undefined): boolean {
  return quantite != null && seuil != null && seuil > 0 && quantite < seuil
}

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
    morceaux.push(`${nbGraines.toLocaleString("fr-FR")} ${accorderGraines(nbGraines)}`)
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
