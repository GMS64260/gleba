import { decalerJoursCivils, ecartJoursCivils } from '@/lib/dates/jours-civils'

export interface TermePrevu {
  /** Jour prévu de la naissance, à minuit local. */
  date: Date
  /** Jours civils restants : 0 le jour même, négatif une fois le terme passé. */
  joursRestants: number
  libelle: string
}

/**
 * Terme d'une gestation ou d'une couvaison, compté en jours civils (D387).
 * La date saisie (`AAAA-MM-JJ`) est un jour, pas un instant : lue comme minuit
 * UTC puis comparée à l'heure courante, elle annonçait « Terme dépassé » dès
 * 2 h du matin le jour prévu.
 */
export function termePrevu(dateAccouplement: string, dureeJours: number | null | undefined, maintenant: Date = new Date()): TermePrevu | null {
  // Une durée négative (donnée ancienne) ne prévoit pas une naissance avant l'accouplement.
  if (!dureeJours || dureeJours <= 0) return null
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateAccouplement)
  if (!m) return null
  const depart = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
  if (Number.isNaN(depart.getTime())) return null
  const date = decalerJoursCivils(depart, dureeJours)
  const joursRestants = ecartJoursCivils(maintenant, date)
  const libelle = joursRestants < 0
    ? 'Terme dépassé'
    : joursRestants === 0
      ? "Aujourd'hui"
      : joursRestants === 1
        ? 'Demain'
        : `Dans ${joursRestants} jours`
  return { date, joursRestants, libelle }
}
