import type { TypeCibleCorrection } from "@/lib/encyclopedie/types"
import { cheminFicheVegetal } from "@/lib/referentiel/url-fiche"

export function ancreCorrection(type: TypeCibleCorrection, refId: string) {
  return `reference-${type.toLowerCase()}-${refId}`
}

export function urlCorrection(especeId: string, type: TypeCibleCorrection, refId: string, modifier = false) {
  const params = new URLSearchParams({ corriger: type, ref: refId })
  return `${cheminFicheVegetal(especeId)}${modifier ? `?${params}` : ""}#${encodeURIComponent(ancreCorrection(type, refId))}`
}
