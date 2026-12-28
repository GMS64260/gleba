/**
 * Un arbre dans une liste : son nom entier, puis ce qui le distingue d'un
 * homonyme. Repère de terrain, parcelle, variété, et toujours son numéro de
 * fiche : deux noms identiques ne se confondent jamais. Module pur.
 */
import { contientTexte } from '@/lib/recherche/texte'
import { repereCourt } from './repere'

export interface ArbreChoix {
  id: number
  nom: string
  variete?: string | null
  rang?: string | null
  place?: number | null
  parcelleGeo?: { nom: string } | null
}

export function detailArbre(a: ArbreChoix): string {
  const variete = a.variete && !contientTexte(a.nom, a.variete) ? a.variete : null
  return [repereCourt(a), a.parcelleGeo?.nom, variete, `n° ${a.id}`].filter(Boolean).join(', ')
}

export const libelleArbreChoix = (a: ArbreChoix) => `${a.nom} : ${detailArbre(a)}`
