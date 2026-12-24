import { jourCivilLocal } from '@/lib/cultures/execution'

/** Écart signé entre deux jours locaux, indépendant de l'heure et du changement d'heure. */
export function ecartJoursCivils(debut: Date, fin: Date): number {
  return (jourCivilLocal(fin) - jourCivilLocal(debut)) / 86_400_000
}

/**
 * Rang d'un jour dans son année, 0 pour le 1er janvier. Compté en jours
 * civils : après le passage à l'heure d'été, un minuit local est à N jours
 * moins une heure du 1er janvier, et l'écart d'instants arrondi vers le bas
 * rendait N − 1. Le curseur de date du plan restait bloqué au 30 mars au
 * clavier (FB-M89SKJ).
 */
export function rangJourAnnee(date: Date): number {
  return Math.max(0, ecartJoursCivils(new Date(date.getFullYear(), 0, 1), date))
}

/**
 * Même heure locale, `jours` jours civils plus tard (ou plus tôt si négatif).
 * Un pas de 24 h fixes change de jour quand il traverse un changement d'heure.
 */
export function decalerJoursCivils(date: Date, jours: number): Date {
  const decalee = new Date(date)
  decalee.setDate(decalee.getDate() + jours)
  return decalee
}

/**
 * Décalage, en jours civils depuis `ancre`, du même jour un an après
 * `ancre + jours`. Même règle que le « +1 an » du plan 2D (`setFullYear`) :
 * 366 jours quand l'année traverse un 29 février, et le 29 février mène au
 * 1er mars (D376 : la vue 3D comptait 365 jours fixes).
 */
export function decalageUnAnPlusTard(ancre: Date, jours: number): number {
  const cible = decalerJoursCivils(ancre, jours)
  cible.setFullYear(cible.getFullYear() + 1)
  return ecartJoursCivils(ancre, cible)
}
