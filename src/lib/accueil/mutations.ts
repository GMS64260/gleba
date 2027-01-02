/**
 * Mutations des lignes de la tuile Aujourd'hui (accueil v2) : chaque action
 * de saisie expose son INVERSE exact, que le toast « Annuler » rejoue
 * (politique de notifications du plan du 2026-10-08 : pas de « soft delete »
 * caché). Les corps visent les routes existantes, idempotentes :
 * `PATCH /api/cultures/{id}` et `PATCH /api/irrigations/{id}`.
 *
 * Module PUR (descriptions seulement) : la composition serveur les attache
 * aux lignes, le client les exécute (`client.ts`).
 */

export interface MutationLigne {
  /** Route PATCH, scopée par le tenant comme toute route. */
  url: string
  /** Corps qui marque la ligne faite. */
  corps: Record<string, unknown>
  /** Corps qui la remet comme avant. */
  inverse: Record<string, unknown>
  /** Titre du toast de confirmation : « Semis noté ». */
  titre: string
  /** Détail du toast : « Radis · B1 ». */
  detail?: string
}

/**
 * `version` : celle de la culture lue pour composer la ligne. Le serveur la compare : le semis de radis coché
 * au téléphone ne valide pas les navets qui les ont remplacés au bureau (fiche du 2026-12-31). L'inverse
 * (« Annuler ») défait le geste qu'on vient de faire et ne la porte pas.
 */
export function mutationEtapeCulture(
  cultureId: number,
  etape: "semis" | "plantation",
  detail?: string,
  version?: number | null,
): MutationLigne {
  const champ = etape === "semis" ? "semisFait" : "plantationFaite"
  return {
    url: `/api/cultures/${cultureId}`,
    corps: { [champ]: true, ...(typeof version === "number" ? { versionLue: version } : {}) },
    inverse: { [champ]: false },
    titre: etape === "semis" ? "Semis noté" : "Plantation notée",
    detail,
  }
}
