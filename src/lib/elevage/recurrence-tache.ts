/**
 * Prochaine échéance d'une tâche terrain répétée tous les N jours.
 *
 * « Tous les 7 jours à 7 h 30 » se compte à la montre de la ferme : ajouter des
 * multiples de 24 heures faisait passer la tâche à 6 h 30 après le changement
 * d'heure (signalement du 2026-12-27).
 */
const parts = (instant: Date, fuseau: string) => {
  const lu = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: fuseau, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
    }).formatToParts(instant).map((p) => [p.type, p.value]),
  )
  return { annee: +lu.year, mois: +lu.month, jour: +lu.day, heure: +lu.hour, minute: +lu.minute, seconde: +lu.second }
}

/** Écart du fuseau à l'instant donné, en millisecondes. */
const decalage = (instant: Date, fuseau: string) => {
  const p = parts(instant, fuseau)
  return Date.UTC(p.annee, p.mois - 1, p.jour, p.heure, p.minute, p.seconde) - Math.floor(instant.getTime() / 1000) * 1000
}

/** Même heure locale, `jours` jours plus tard. Une heure sautée au printemps se décale d'autant. */
function memeHeure(instant: Date, jours: number, fuseau: string): Date {
  const p = parts(instant, fuseau)
  const local = Date.UTC(p.annee, p.mois - 1, p.jour + jours, p.heure, p.minute, p.seconde, instant.getUTCMilliseconds())
  const estime = new Date(local - decalage(instant, fuseau))
  const corrige = new Date(local - decalage(estime, fuseau))
  // Heure inexistante (2 h 30 le jour du passage à l'heure d'été) : la plus tardive des deux lectures.
  return decalage(corrige, fuseau) === decalage(estime, fuseau) || corrige > estime ? corrige : estime
}

/** Première occurrence après `maintenant`, un multiple de `jours` après `echeance`. */
export function prochaineOccurrence(echeance: Date, jours: number, fuseau: string, maintenant: Date = new Date()): Date {
  // Saut direct au voisinage d'aujourd'hui : une tâche oubliée des années ne boucle pas.
  let rang = Math.max(1, Math.floor((maintenant.getTime() - echeance.getTime()) / 86_400_000 / jours) - 1)
  let prochaine = memeHeure(echeance, rang * jours, fuseau)
  while (prochaine <= maintenant) prochaine = memeHeure(echeance, ++rang * jours, fuseau)
  return prochaine
}
