/** Années que le calendrier d'entretien accepte (rattrapage ou anticipation) : l'écran et les routes. */
export const ANNEE_CALENDRIER_MIN = 1900
export const ECART_ANNEE_CALENDRIER_MAX = 5

/** Message de refus, `null` si l'année convient. */
export function refusAnneeCalendrier(annee: number, maintenant: Date = new Date()): string | null {
  const max = maintenant.getFullYear() + ECART_ANNEE_CALENDRIER_MAX
  return Number.isInteger(annee) && annee >= ANNEE_CALENDRIER_MIN && annee <= max
    ? null
    : `Année invalide : choisissez une année entre ${ANNEE_CALENDRIER_MIN} et ${max}.`
}

/** Saison à préparer par défaut : l'an prochain dès octobre, quand les tailles d'hiver s'organisent. */
export const saisonAPreparer = (maintenant: Date = new Date()): number =>
  maintenant.getFullYear() + (maintenant.getMonth() >= 9 ? 1 : 0)
