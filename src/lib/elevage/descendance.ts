import { jourCivilStocke } from '@/lib/jour-civil'

/**
 * Nombre de descendants d'une mère, à partir de ses fiches d'enfants et de
 * ses portées déclarées.
 *
 * La carte prenait le plus grand des deux nombres, comme si toute fiche
 * faisait partie d'une portée déclarée : une chevrette déjà identifiée
 * disparaissait du compte à la saisie de la portée suivante. Chaque portée
 * compte ses petits vivants (ou ses fiches, si elles sont plus nombreuses), et
 * une fiche d'une autre naissance s'y ajoute.
 *
 * Une fiche sans lien vers une portée, née le même jour qu'une portée
 * déclarée, en fait partie tant que cette portée a des vivants sans fiche :
 * saisie à la main avant ou après la déclaration, elle n'est pas comptée deux
 * fois.
 */
export interface EnfantDescendance {
  dateNaissance: string | Date | null
  ficheNaissance?: { naissanceId: number } | null
}

export interface PorteeDescendance {
  id: number
  date: string | Date
  nombreVivants: number
}

// Jour civil de Paris (règle `jourCivilStocke`) : une mise bas notée à 0 h 30
// est du jour même, pas de la veille en UTC.
const jour = (date: string | Date): string | null => jourCivilStocke(date)

export function compterDescendance(
  enfants: readonly EnfantDescendance[],
  portees: readonly PorteeDescendance[],
): number {
  const fichesParPortee = new Map<number, number>(portees.map((p) => [p.id, 0]))
  const sansPortee: EnfantDescendance[] = []
  for (const enfant of enfants) {
    const naissanceId = enfant.ficheNaissance?.naissanceId
    if (naissanceId != null && fichesParPortee.has(naissanceId)) {
      fichesParPortee.set(naissanceId, (fichesParPortee.get(naissanceId) ?? 0) + 1)
    } else sansPortee.push(enfant)
  }

  let horsPortees = 0
  for (const enfant of sansPortee) {
    const portee = enfant.dateNaissance
      ? portees.find((p) => jour(p.date) !== null && jour(p.date) === jour(enfant.dateNaissance as string | Date)
          && (fichesParPortee.get(p.id) ?? 0) < p.nombreVivants)
      : undefined
    if (portee) fichesParPortee.set(portee.id, (fichesParPortee.get(portee.id) ?? 0) + 1)
    else horsPortees++
  }

  return horsPortees + portees.reduce((total, p) => total + Math.max(p.nombreVivants, fichesParPortee.get(p.id) ?? 0), 0)
}
