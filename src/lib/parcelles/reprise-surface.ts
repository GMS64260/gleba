import { calculateSurfaceHa } from '@/lib/geo-utils'

/**
 * Reprise des surfaces de parcelles enregistrées avant le 2026-11-13.
 *
 * Jusqu'à cette date, la surface calculée d'un contour était arrondie au
 * centième d'hectare avant d'être enregistrée. L'arrondi a été retiré sans
 * reprise : la liste des parcelles lit la valeur enregistrée, la fiche
 * recalcule celle du contour, et les deux affichaient jusqu'à 50 m² d'écart
 * pour une même parcelle.
 *
 * Une surface n'est reprise que si elle porte la signature de l'ancien
 * arrondi : parcelle sans contenance cadastrale, dont la valeur enregistrée
 * est exactement le calcul du contour arrondi à 0,01 ha. Une surface saisie,
 * cadastrale ou déjà exacte n'est jamais touchée.
 */
export interface ParcelleASurface {
  geometry: string
  surface: number | null
  contenance: number | null
}

/** Nouvelle surface à enregistrer, ou `null` s'il n'y a rien à reprendre. */
export function surfaceAReprendre(parcelle: ParcelleASurface): number | null {
  if (parcelle.surface == null || parcelle.contenance != null) return null
  const calcul = calculateSurfaceHa(parcelle.geometry)
  if (calcul == null || !Number.isFinite(calcul)) return null
  const arrondiAncien = Math.round(calcul * 100) / 100
  if (Math.abs(parcelle.surface - arrondiAncien) > 1e-9) return null
  // Déjà exacte (contour qui tombe sur un centième d'hectare) : rien à écrire.
  if (Math.abs(calcul - parcelle.surface) < 1e-7) return null
  return calcul
}
