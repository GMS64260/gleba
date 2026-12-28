import { formatNombre } from '@/lib/format-utils'
import { estLotApicole } from './produits-ruche'

/** Carcasse plus lourde que l'animal vivant : rendement impossible, souvent deux poids inversés (revue du 2026-12-27). */
export function motifCarcasseTropLourde(poidsVif: number | null | undefined, poidsCarcasse: number | null | undefined): string | null {
  if (!poidsVif || !poidsCarcasse || poidsCarcasse <= poidsVif) return null
  return `Carcasse de ${formatNombre(poidsCarcasse, 3)} kg pour ${formatNombre(poidsVif, 3)} kg vif : une carcasse pèse moins que l’animal vivant. Les deux poids sont peut-être inversés.`
}

export const MESSAGE_RUCHE_NON_ABATTABLE = 'Une ruche ne s’abat pas. Pour une colonie perdue ou cédée, ouvrez la fiche de la ruche et changez son statut ; pour un rucher suivi en lot, corrigez son effectif ou clôturez-le.'

/** Vrai si un abattage a un sens pour cette espèce : une ruche sortait du rucher en autoconsommation (revue du 2026-12-27). */
export const estAbattable = (sujet: Parameters<typeof estLotApicole>[0]) => !estLotApicole(sujet)
