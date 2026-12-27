import { jourCivilLocal } from '@/lib/cultures/execution'
import { jourLocalISO } from '@/lib/jour-civil'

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

/** Veille d'un jour « AAAA-MM-JJ ». */
export function veille(jour: string): string {
  return jourLocalISO(decalerJoursCivils(new Date(`${jour}T12:00:00`), -1))
}
