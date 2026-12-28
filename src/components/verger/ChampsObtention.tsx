"use client"

/**
 * Mode d'obtention de l'arbre et situation de son porte-greffe : un figuier
 * bouturé vit sur ses propres racines, il n'est pas « à compléter ».
 */

import { Label } from "@/components/ui/label"
import { SelectNatif } from "@/components/ui/select-natif"
import { MODES_OBTENTION, situationPorteGreffe, SITUATIONS_SANS_PORTE_GREFFE } from "@/lib/verger/porte-greffe-situation"

interface Valeurs { modeObtention?: string | null; situationPorteGreffe?: string | null }

export function ChampsObtention({ id, arbre, onChange }: {
  id: string
  arbre: Valeurs & { porteGreffeId?: string | null; portGreffe?: string | null }
  onChange: (valeurs: Valeurs) => void
}) {
  const situation = situationPorteGreffe(arbre)
  const surRacines = situationPorteGreffe({ modeObtention: arbre.modeObtention }) === "propres_racines"
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      <div>
        <Label htmlFor={`${id}-obtention`}>Mode d’obtention</Label>
        <SelectNatif id={`${id}-obtention`} value={arbre.modeObtention ?? ""} onChange={(e) => onChange({ modeObtention: e.target.value || null })}>
          <option value="">À renseigner</option>
          {MODES_OBTENTION.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
        </SelectNatif>
      </div>
      {situation !== "identifie" && (
        <div>
          <Label htmlFor={`${id}-situation`}>Situation du porte-greffe</Label>
          <SelectNatif id={`${id}-situation`} value={situation === "a_renseigner" ? "" : situation} onChange={(e) => onChange({ situationPorteGreffe: e.target.value || null })}>
            {/* Bouture, semis ou marcotte : la réponse est déjà connue. */}
            {!surRacines && <option value="">À renseigner</option>}
            {SITUATIONS_SANS_PORTE_GREFFE.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
          </SelectNatif>
        </div>
      )}
    </div>
  )
}
