"use client"

/**
 * Un geste conditionnel proposé par le calendrier (greffe, traitement) : le
 * planifier, l'écarter cette saison ou y revenir plus tard, pour tous les
 * arbres ou seulement ceux que l'on coche.
 */

import * as React from "react"
import { Button } from "@/components/ui/button"
import { usePeutEcrire } from "@/components/exploitation/ZoneSaisie"
import { cleDecision } from "@/hooks/use-decisions-reportees"
import { cibleDe } from "@/lib/verger/cible"
import { effectifLot, regrouperOperations, type LotOperations, type OperationDeLot } from "@/lib/verger/lots-operations"
import { libelleOperationArbre } from "@/lib/verger/operation-label"

export function LotADecider<O extends OperationDeLot>({ lot, enCours, onDecider, onReporter }: {
  lot: LotOperations<O>
  enCours: string | null
  /** Vrai si c'est enregistré : la sélection reste sinon, pour recommencer. */
  onDecider: (lot: LotOperations<O>, action: "planifier" | "ecarter") => Promise<boolean>
  /** Absent quand la décision est déjà remise à plus tard. */
  onReporter?: (cles: string[]) => void
}) {
  const peutEcrire = usePeutEcrire()
  const [coches, setCoches] = React.useState<ReadonlySet<number>>(() => new Set())
  const choisies = lot.operations.filter((o) => coches.has(o.id))
  const cible = choisies.length > 0 ? regrouperOperations(choisies)[0] : lot
  const nombre = effectifLot(cible)
  const occupe = enCours !== null
  const decider = async (action: "planifier" | "ecarter") => { if (await onDecider(cible, action)) setCoches(new Set()) }
  const reporter = () => {
    onReporter?.(choisies.length > 0 ? choisies.map((o) => cleDecision(o.id)) : [lot.cle])
    setCoches(new Set())
  }
  const cocher = (id: number, coche: boolean) => setCoches((avant) => {
    const apres = new Set(avant)
    if (coche) apres.add(id)
    else apres.delete(id)
    return apres
  })
  return (
    <div className="space-y-2 rounded-lg border border-lin-doux bg-craie p-3 text-sm">
      <p className="break-words font-medium">{lot.libelle}</p>
      <p className="text-xs text-muted-foreground">{[libelleOperationArbre(lot.type), effectifLot(lot), lot.fenetre && `fenêtre ${lot.fenetre}`].filter(Boolean).join(", ")}</p>
      <details>
        <summary className="flex min-h-11 cursor-pointer items-center">{peutEcrire ? "Choisir les arbres" : "Voir les arbres"}</summary>
        <ul className="max-h-64 divide-y divide-lin-doux overflow-y-auto border-t border-lin-doux">
          {lot.operations.map((o) => {
            const { libelle, repere, parcelle } = cibleDe(o)
            return (
              <li key={o.id}>
                <label className="flex min-h-11 cursor-pointer items-center gap-3 py-1">
                  {peutEcrire && <input type="checkbox" className="size-5 shrink-0 accent-sauge" checked={coches.has(o.id)} onChange={(e) => cocher(o.id, e.target.checked)} />}
                  <span className="min-w-0 break-words">{[libelle, repere, parcelle].filter(Boolean).join(", ")}</span>
                </label>
              </li>
            )
          })}
        </ul>
      </details>
      {peutEcrire && (
        <div className="flex flex-wrap gap-2">
          <Button type="button" className="h-11" disabled={occupe} onClick={() => void decider("planifier")}>Planifier pour {nombre}</Button>
          <Button type="button" variant="outline" className="h-11" disabled={occupe} onClick={() => void decider("ecarter")}>{choisies.length > 0 ? `Écarter pour ${nombre}` : "Écarter cette saison"}</Button>
          {onReporter && <Button type="button" variant="ghost" className="h-11" disabled={occupe} onClick={reporter}>{choisies.length > 0 ? `Décider plus tard pour ${nombre}` : "Décider plus tard"}</Button>}
        </div>
      )}
    </div>
  )
}
