import { normalizeReferentielKey } from "@/lib/normalize"

/**
 * Recherche et tri de textes déjà chargés à l'écran.
 *
 * Au téléphone, « epinard » ou « mache » se tapent sans accent : un `includes`
 * simple répondait « aucun résultat » (FB-8V5XOQ). La saisie et le texte passent
 * par la clé des référentiels : ni accents, ni casse, ni différence entre tiret
 * et espace, ligatures éclatées (« oeuf » retrouve « œuf »).
 */
export function contientTexte(texte: string | number | null | undefined, saisie: string): boolean {
  return normalizeReferentielKey(String(texte ?? "")).includes(normalizeReferentielKey(saisie))
}

const ordreFrancais = new Intl.Collator("fr", { numeric: true, sensitivity: "base" })

/** Ordre alphabétique français : « Épinard » suit « Endive », pas « Zinnia » ; « A2 » précède « A10 ». */
export function comparerTexte(a: string, b: string): number {
  return ordreFrancais.compare(a, b)
}
