/**
 * Pluie des sept derniers jours, résumée pour toutes les planches de plein air
 * d'un écran. Les planches sous abri ne reçoivent pas la pluie : elles n'y sont pas.
 */
export interface PluiePlanche {
  sousAbri: boolean
  total7j: number | null
  joursSansPluie: number | null
}

export interface ResumePluie {
  /** Moyenne des planches, en millimètres. */
  total7j: number
  nbPlanches: number
  /** Durée sans pluie significative de la planche arrosée le plus récemment, puis de la plus sèche. */
  joursSansPluieMin: number
  joursSansPluieMax: number
}

export function resumerPluie(planches: Iterable<PluiePlanche>): ResumePluie | null {
  const connues = [...planches].filter((p) => !p.sousAbri && p.total7j !== null)
  if (!connues.length) return null
  const jours = connues.flatMap((p) => (p.joursSansPluie === null ? [] : [p.joursSansPluie]))
  return {
    total7j: Math.round((connues.reduce((s, p) => s + p.total7j!, 0) / connues.length) * 10) / 10,
    nbPlanches: connues.length,
    joursSansPluieMin: jours.length ? Math.min(...jours) : 0,
    joursSansPluieMax: jours.length ? Math.max(...jours) : 0,
  }
}

/** « moyenne de 11 planches de plein air », ou « 1 planche de plein air ». */
export const portionPluie = ({ nbPlanches }: ResumePluie) =>
  nbPlanches > 1 ? `moyenne de ${nbPlanches} planches de plein air` : '1 planche de plein air'

/**
 * Durée sans pluie, ou `null` s'il a plu hier ou aujourd'hui partout. Elle vaut
 * pour la planche la plus sèche : sans « jusqu'à », elle passait pour celle de
 * toutes, à côté d'une moyenne de pluie qui la contredisait (FB-7F5RDD).
 */
export function dureeSansPluie({ joursSansPluieMin, joursSansPluieMax }: ResumePluie): string | null {
  // Aujourd'hui compris : 1 veut dire qu'il a plu hier.
  if (joursSansPluieMax <= 1) return null
  return joursSansPluieMin === joursSansPluieMax
    ? `${joursSansPluieMax} jours sans pluie significative`
    : `jusqu’à ${joursSansPluieMax} jours sans pluie significative selon la planche`
}
