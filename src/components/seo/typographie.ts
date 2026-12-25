import type { ReactNode } from "react";

/**
 * Espaces insécables du français, posées à l'affichage : aucune ligne ne
 * commence par un deux-points, un point d'interrogation ou un guillemet
 * fermant. Les textes s'écrivent avec des espaces ordinaires ; les données
 * structurées et les balises de titre les gardent.
 */
export function insecables(texte: ReactNode): ReactNode {
  if (typeof texte !== "string") return texte;
  return texte.replace(/ (?=[:;?!»%€])/g, "\u00a0").replace(/« /g, "«\u00a0");
}
