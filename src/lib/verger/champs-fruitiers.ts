/** Formations qui plantent des fruitiers : les seules où porte-greffe, type de plant et conduite ont un sens. */
export const accepteChampsFruitiers = (typeFormation: unknown): boolean =>
  typeFormation === "verger" || typeFormation === "agroforesterie"

/**
 * Champs fruitiers à enregistrer. Une campagne passée en futaie ou en haie ne
 * garde pas le « Scion » ou la « Palmette » choisis avant, que l'écran n'affiche plus.
 */
export function champsFruitiers(typeFormation: unknown, saisie: { porteGreffeId?: unknown; typePlant?: unknown; conduite?: unknown }) {
  const accepte = accepteChampsFruitiers(typeFormation)
  const texte = (v: unknown) => (accepte && typeof v === "string" && v.trim() ? v.trim() : null)
  return { porteGreffeId: texte(saisie.porteGreffeId), typePlant: texte(saisie.typePlant), conduite: texte(saisie.conduite) }
}
