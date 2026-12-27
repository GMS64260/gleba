/**
 * Année choisie dans un écran, gardée dans le navigateur.
 *
 * Un choix ne vaut que pendant l'année civile où il a été fait. Le plan de
 * jardin et la comptabilité mémorisent l'année affichée à chaque visite : sans
 * cette limite, un écran ouvert en décembre 2026 restait sur 2026 en janvier
 * 2027 (plan vide, ventes du mois absentes de la liste, nouvelles cultures
 * rangées dans la saison écoulée).
 *
 * Format : « année choisie:année du choix ».
 */

/** Les valeurs enregistrées avant ce format (« 2026 » seul) datent toutes de 2026. */
const ANNEE_DES_CHOIX_NON_DATES = 2026

/** Valeur à enregistrer pour l'année choisie. */
export function anneeAMemoriser(annee: number, maintenant: Date = new Date()): string {
  return `${annee}:${maintenant.getFullYear()}`
}

/** Année encore valable (« AAAA »), ou `null` : l'écran reprend son année par défaut. */
export function lireAnneeMemorisee(valeur: string | null | undefined, maintenant: Date = new Date()): string | null {
  const lu = /^(\d{4})(?::(\d{4}))?$/.exec(valeur ?? "")
  if (!lu) return null
  const anneeDuChoix = lu[2] ? Number(lu[2]) : ANNEE_DES_CHOIX_NON_DATES
  return anneeDuChoix === maintenant.getFullYear() ? lu[1] : null
}
