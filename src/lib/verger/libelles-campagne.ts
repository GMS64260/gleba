/**
 * Libellés d'une campagne de plantation : la fiche à l'écran et son dossier
 * PDF lisent les mêmes, jamais les codes enregistrés (« planifiee »,
 * « replantation_apres_coupe »).
 */

/** Verger et haie : les mots de l'assistant de plantation, pas ceux du boisement. */
const NATURES_VERGER_LIBELLES: Record<string, string> = {
  boisement: "Première plantation",
  replantation_apres_mortalite: "Remplacement",
  regarnissage: "Complément de rang",
}

const NATURE_LIBELLES: Record<string, string> = {
  boisement: "Boisement (terrain nu)",
  replantation_apres_coupe: "Replantation après coupe",
  replantation_apres_mortalite: "Replantation après mortalité",
  regarnissage: "Regarnissage",
  renouvellement: "Renouvellement progressif",
  // Legacy
  reboisement: "Reboisement",
  remplacement: "Remplacement",
}

// Retour du 2026-05-16 : l'aperçu campagne affichait
// `forestier_futaie` / `planifiee` (valeurs brutes DB) alors que la
// liste utilise les libellés humains. On centralise les labels ici.
// Clés alignées sur les valeurs réellement persistées en base
// (cf. TYPES_LIBELLE de PlantationsTab.tsx).
export const TYPE_FORMATION_LIBELLES: Record<string, string> = {
  verger: "Verger",
  haie: "Haie",
  agroforesterie: "Agroforesterie",
  forestier_futaie: "Futaie forestière",
  forestier_taillis: "Taillis forestier",
  bosquet: "Bosquet",
  miscanthus: "Miscanthus",
  autre: "Autre",
}

export const STATUT_LIBELLES: Record<string, string> = {
  planifiee: "Planifiée",
  prep_sol: "Préparation du sol",
  plantation: "Plantation",
  suivi: "Suivi",
  terminee: "Terminée",
  echec: "Échec",
}

export function labelTypeFormation(v: string): string {
  return TYPE_FORMATION_LIBELLES[v] ?? v.replace(/_/g, " ")
}

export function labelStatut(v: string): string {
  return STATUT_LIBELLES[v] ?? v.replace(/_/g, " ")
}

export function labelNature(v: string, typeFormation?: string | null): string {
  const auVerger = typeFormation === "verger" || typeFormation === "haie"
  return (auVerger ? NATURES_VERGER_LIBELLES[v] : undefined) ?? NATURE_LIBELLES[v] ?? v.replace(/_/g, " ")
}
