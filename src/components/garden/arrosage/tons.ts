import type { EauPlanche, NiveauEau } from "@/lib/jardin/arrosage-plan"

/** Ce que montre la goutte d'une planche. */
export type EtatGoutte = NiveauEau | "inconnu" | "exclue"

export function etatGoutte(eau: EauPlanche): EtatGoutte {
  return eau.niveau ?? (eau.inconnu === "exclue" ? "exclue" : "inconnu")
}

interface Ton {
  /** Voile posé sur une planche qui manque d'eau, et sur elle seule. */
  voile?: string
  /** Bord, motif et contour de la goutte. */
  trait: string
  /** Eau restante dans la goutte. */
  plein: string
}

/**
 * Teintes du manque d'eau, du jaune pâle au rouge sombre : plus la planche
 * manque d'eau, plus elle est foncée, donc lisible aussi en niveaux de gris.
 * Un motif et une goutte plus ou moins pleine les doublent toujours. En
 * hexadécimal : l'export PNG du plan sérialise le SVG sans feuille de style.
 */
export const TONS_EAU: Record<EtatGoutte, Ton> = {
  bien: { trait: "#2c5a64", plein: "#3f7a86" },
  surveiller: { voile: "#f0dc94", trait: "#6f5610", plein: "#c9a84a" },
  arroser: { voile: "#e8995a", trait: "#7a3614", plein: "#b5603f" },
  critique: { voile: "#a93029", trait: "#450f0c", plein: "#a3423b" },
  inconnu: { trait: "#5b675f", plein: "none" },
  exclue: { trait: "#5b675f", plein: "none" },
}
