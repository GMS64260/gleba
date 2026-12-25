type Identifiables = readonly { id: string | number }[]

/**
 * Sélection réduite aux éléments de la vue : une planche d'une autre parcelle
 * ne reste ni comptée, ni déplaçable avec le groupe (FB-10CE71). Rend la même
 * référence quand rien ne sort.
 */
export function limiterSelection<S extends { type: "planche" | "objet" | "arbre"; id: string | number }>(
  selection: S[],
  vue: { planches: Identifiables; objets: Identifiables; arbres: Identifiables },
): S[] {
  if (selection.length === 0) return selection
  const ids = {
    planche: new Set(vue.planches.map((p) => p.id)),
    objet: new Set(vue.objets.map((o) => o.id)),
    arbre: new Set(vue.arbres.map((a) => a.id)),
  }
  const visibles = selection.filter((s) => ids[s.type].has(s.id))
  return visibles.length === selection.length ? selection : visibles
}
