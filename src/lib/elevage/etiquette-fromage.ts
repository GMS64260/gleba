/**
 * Mention de date limite d'une étiquette de fromage, PURE.
 * DLC (« à consommer jusqu'au ») pour un lot frais, sinon DLUO/DDM
 * (« à consommer de préférence avant le »). `null` si le lot n'en porte aucune.
 */
export function mentionDateLimite(lot: { dlc?: Date | null; dluo?: Date | null }): { libelle: string; date: Date } | null {
  if (lot.dlc) return { libelle: "À consommer jusqu'au", date: lot.dlc }
  if (lot.dluo) return { libelle: 'À consommer de préférence avant le', date: lot.dluo }
  return null
}

/** Mention imprimée tant qu'un lot ne précise pas sa recette (ancienne liste en dur). */
export const INGREDIENTS_FROMAGE_DEFAUT = 'sel, présure, ferments lactiques'

const LAIT_PAR_TRAITEMENT: Record<string, string> = { cru: 'cru', thermise: 'thermisé', pasteurise: 'pasteurisé' }

/**
 * Liste des ingrédients de l'étiquette, PURE : « LAIT <traitement> » (allergène
 * en majuscules, règlement UE 1169/2011), puis les ingrédients saisis sur le
 * lot, tels quels, puis ses allergènes. Sans ingrédient saisi, le lait et les
 * allergènes seuls : l'étiquette n'invente plus de sel, de présure ni de
 * ferments pour une recette qui n'en contient pas.
 */
export function listeIngredients(lot: {
  traitementThermique: string
  ingredients?: string | null
  allergenes?: string | null
}): string {
  return [
    `LAIT ${LAIT_PAR_TRAITEMENT[lot.traitementThermique] ?? 'pasteurisé'}`,
    lot.ingredients?.trim(),
    lot.allergenes?.trim(),
  ].filter(Boolean).join(', ')
}
