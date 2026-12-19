"use client"

import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { erreurSaisieDateLimite, type TypeDateLimite } from "@/lib/elevage/date-limite-fromage"

/**
 * Date limite d'un lot de fromage : sa nature (DLC pour un fromage frais,
 * DLUO pour un affiné) et une seule date. La nature est déclarée par
 * l'éleveur, sans valeur par défaut : elle décide de la mention imprimée sur
 * l'étiquette et de la borne de vente. La date reste une chaîne
 * « AAAA-MM-JJ » jusqu'à l'envoi.
 */
export function ChampDateLimiteFromage(props: {
  id: string
  type: TypeDateLimite | ""
  jour: string
  jourFabrication: string | null
  onType: (type: TypeDateLimite | "") => void
  onJour: (jour: string) => void
}) {
  const erreur = erreurSaisieDateLimite(props.type, props.jour, props.jourFabrication)
  return (
    <div>
      <Label htmlFor={`${props.id}-jour`}>Date limite</Label>
      <div className="flex gap-2">
        <select
          id={`${props.id}-type`}
          aria-label="DLC ou DLUO"
          className="block h-10 w-28 shrink-0 rounded-md border border-slate-300 px-2 bg-white"
          value={props.type}
          onChange={(e) => props.onType(e.target.value as TypeDateLimite | "")}
        >
          <option value="">Choisir</option>
          <option value="dlc">DLC</option>
          <option value="dluo">DLUO</option>
        </select>
        <Input
          id={`${props.id}-jour`}
          type="date"
          min={props.jourFabrication ?? undefined}
          aria-invalid={erreur ? true : undefined}
          value={props.jour}
          onChange={(e) => props.onJour(e.target.value)}
        />
      </div>
      <p className="mt-1 text-xs text-muted-foreground">
        DLC pour un fromage frais, imprimée « à consommer jusqu’au » ; DLUO pour un affiné, « à consommer de préférence avant le ».
      </p>
      {erreur && <p role="alert" className="text-xs text-red-600">{erreur}</p>}
    </div>
  )
}
