"use client"

import { Button } from "@/components/ui/button"

/** « Listes non chargées : parcelles et rotations », avec « Réessayer ». `suite` dit ce que l'écran ne peut pas garantir. */
export function ListesNonLues({ listes, intro = "Listes non chargées", suite = "Ce qui est déjà enregistré reste affiché." }: {
  listes: { nonLues: string[]; enCours: boolean; reessayer: () => void }
  intro?: string
  suite?: string
}) {
  const { nonLues, enCours, reessayer } = listes
  if (nonLues.length === 0) return null
  const noms = nonLues.length === 1 ? nonLues[0] : `${nonLues.slice(0, -1).join(", ")} et ${nonLues[nonLues.length - 1]}`
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
      <span>{intro} : {noms}. {suite}</span>
      <Button type="button" variant="outline" size="sm" disabled={enCours} onClick={reessayer}>Réessayer</Button>
    </div>
  )
}
