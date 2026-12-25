const RAD = Math.PI / 180

/**
 * Direction unitaire vers le soleil dans le repère du plan (est, haut, sud).
 * Semaine ISO et heure solaire locale, midi au passage du méridien.
 * La latitude par défaut représente la France métropolitaine. La composante
 * verticale est négative sous l'horizon, pour pouvoir éteindre le soleil.
 */
export function directionSoleil(
  semaine: number,
  heure: number,
  latitude = 46.5,
  jourAnnee?: number,
): [number, number, number] {
  // Milieu de semaine, avec une déclinaison maximale au solstice de juin.
  const jour = jourAnnee ?? (semaine - 1) * 7 + 4
  const declinaison = 23.44 * RAD * Math.cos((2 * Math.PI * (jour - 172)) / 365.25)
  const angleHoraire = (heure - 12) * 15 * RAD
  const lieu = latitude * RAD

  // Passage du repère équatorial au repère local par rotation selon la latitude.
  const polaire = Math.sin(declinaison)
  const meridien = Math.cos(declinaison) * Math.cos(angleHoraire)
  return [
    -Math.cos(declinaison) * Math.sin(angleHoraire),
    meridien * Math.cos(lieu) + polaire * Math.sin(lieu),
    meridien * Math.sin(lieu) - polaire * Math.cos(lieu),
  ]
}
