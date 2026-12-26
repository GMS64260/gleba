import type { VersionRetenue } from "@/hooks/use-version-fiche"

/** Champs de la fiche parcelle, tels qu'ils se saisissent. */
export interface ChampsParcelle {
  nom: string
  usages: string[]
  typeSol: string | undefined
  couleur: string
  notes: string
}

/**
 * Saisie de la fiche pas encore enregistrée. Seuls les champs retouchés y sont :
 * les autres suivent la parcelle relue. `version` est celle de la fiche au début
 * de la saisie : une modification faite ailleurs entre-temps est signalée.
 */
export interface BrouillonParcelle {
  champs: Partial<ChampsParcelle>
  version: VersionRetenue
}

export const COULEUR_PARCELLE = "#16a34a"

/** Clé du brouillon d'une parcelle dessinée et pas encore créée. */
export const NOUVELLE_PARCELLE = "nouvelle"

export function champsParcelle(
  parcelle: { nom: string; usage?: string | null; typeSol?: string | null; couleur?: string | null; notes?: string | null } | null,
): ChampsParcelle {
  return {
    nom: parcelle?.nom ?? "",
    usages: parcelle?.usage ? parcelle.usage.split(",").map((u) => u.trim()) : [],
    typeSol: parcelle?.typeSol ?? undefined,
    couleur: parcelle?.couleur ?? COULEUR_PARCELLE,
    notes: parcelle?.notes ?? "",
  }
}

/** Vrai si la saisie diffère de la fiche enregistrée : retapée à l'identique, elle n'a rien à enregistrer. */
export function saisieModifiee(parcelle: Parameters<typeof champsParcelle>[0], champs: Partial<ChampsParcelle> | undefined): boolean {
  if (!champs) return false
  const enregistre = champsParcelle(parcelle)
  return (Object.keys(champs) as (keyof ChampsParcelle)[]).some((champ) => String(champs[champ] ?? "") !== String(enregistre[champ] ?? ""))
}
