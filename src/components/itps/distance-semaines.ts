/**
 * Distance, en semaines et vers l'avant, entre la semaine ISO courante et une
 * semaine cible d'ITP (1–52).
 *
 * Le calcul « modulo 52 » de l'encart lunaire supposait une année de 52
 * semaines. Dans une année ISO qui en compte 53 (2026, 2032, 2037), les semis
 * de début d'année suivante paraissaient une semaine trop proches dès la fin
 * décembre, et en semaine 53 un semis de S1 était annoncé « cette semaine ».
 */
export function distanceSemainesAvant(
  courante: number,
  cible: number,
  semainesDansAnnee: number
): number {
  return cible >= courante ? cible - courante : cible + semainesDansAnnee - courante
}

/**
 * Même distance pour une semaine d'ITP décalée (zone climatique, réglage fin).
 *
 * `decalerSemaine` replie sur 52 semaines : un semis de S50 décalé de trois
 * semaines devenait S1, soit quatre semaines plus loin en 2026 (53 semaines)
 * au lieu de trois, et sortait de l'horizon de l'encart lunaire. Le décalage
 * s'ajoute ici avant tout repli, puis se compte sur la longueur réelle de
 * l'année en cours.
 */
export function distanceSemainesDecalee(
  courante: number,
  semaineItp: number,
  decalage: number,
  semainesDansAnnee: number
): number {
  let cible = Math.round(semaineItp) + decalage
  // Un décalage vers l'arrière depuis le début d'année retombe sur la fin
  // de l'année nominale de l'ITP (52 semaines).
  if (cible < 1) cible += 52
  // Au-delà de la semaine 52, la cible est aussi le début de l'année qui suit
  // une année nominale : début janvier, ce semis est celui des semaines en
  // cours (S51 + 3 = S2), pas celui de la fin d'année.
  if (cible > 52 && courante <= cible - 52) return cible - 52 - courante
  return (((cible - courante) % semainesDansAnnee) + semainesDansAnnee) % semainesDansAnnee
}
