/**
 * Calendrier public de la taille et de la récolte des arbres fruitiers, lu
 * dans les profils d'entretien de l'application. Les traitements n'y figurent
 * pas : ils dépendent du produit, de l'année et de la réglementation.
 */

import { TREE_CARE_PROFILES, type TreeCareOperation } from "@/lib/tree-care-calendar"

import { MOIS } from "./calendrier-cultures"

const ESPECES = [
  "Pommier", "Poirier", "Cognassier", "Cerisier", "Prunier", "Pêcher", "Abricotier", "Amandier", "Figuier",
  "Noyer", "Noisetier", "Châtaignier", "Vigne", "Kiwi", "Olivier", "Framboisier", "Groseillier", "Cassissier",
] as const

/** Mois de 1 à 12, bornes comprises ; le début peut suivre la fin (novembre → février). */
type PeriodeMois = [debut: number, fin: number]

export interface ArbreCalendrier {
  nom: string
  tailles: { geste: string; mois: PeriodeMois }[]
  recoltes: PeriodeMois[]
}

/**
 * Figuier : ses deux tailles s'excluent, selon que la variété donne une ou deux
 * récoltes par an. La condition fait donc partie du conseil et reste écrite.
 */
const FIGUIER: Record<string, string> = {
  "Taille de formation (hiver)": "Taille d'hiver (variétés à une récolte)",
  "Taille bifère post-récolte d'été": "Taille légère après la récolte d'été (variétés à deux récoltes)",
  "Récolte figues-fleurs": "Récolte des figues-fleurs (variétés à deux récoltes)",
}

/** Libellé d'entretien de l'application, mis en mots pour une page publique. */
export const enClair = (label: string, espece?: string) =>
  (espece === "Figuier" && FIGUIER[label]) || label.replace(/\s*\(.*\)/, "").replace(/\s*\/\s*/, " et ")

const periode = (o: TreeCareOperation): PeriodeMois => [o.moisDebut, o.moisFin]

export const ARBRES_CALENDRIER: ArbreCalendrier[] = ESPECES.map((nom) => {
  const operations = TREE_CARE_PROFILES.find((p) => p.espece === nom)?.operations ?? []
  return {
    nom,
    tailles: operations
      .filter((o) => o.type === "taille")
      .map((o) => ({ geste: enClair(o.label, nom), mois: periode(o) })),
    recoltes: operations.filter((o) => o.type === "recolte").map(periode),
  }
})

const de = (mois: string) => (/^[aeiouyéèêâôîœ]/.test(mois) ? `d'${mois}` : `de ${mois}`)

/** « en février », « en juillet et août », « d'août à octobre ». */
export function moisEnMots([d, f]: PeriodeMois): string {
  const a = MOIS[d - 1], b = MOIS[f - 1]
  if (d === f) return `en ${a}`
  return f === (d % 12) + 1 ? `en ${a} et ${b}` : `${de(a)} à ${b}`
}

/** Segments d'une barre de douze mois, en pourcentage. */
export function segmentsMois([d, f]: PeriodeMois): { gauche: number; largeur: number }[] {
  const part = (a: number, b: number) => ({ gauche: ((a - 1) / 12) * 100, largeur: ((b - a + 1) / 12) * 100 })
  return d <= f ? [part(d, f)] : [part(d, 12), part(1, f)]
}
