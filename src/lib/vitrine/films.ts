/** Films et images de la vitrine : une seule adresse par fichier. */

/** Film muet d'une année : sa durée couvre exactement les jours de l'année. */
export const FILM_ANNEE = {
  paysage: "/videos/annee-a-la-ferme.mp4",
  portrait: "/videos/annee-a-la-ferme-portrait.mp4",
  affiche: "/videos/annee-a-la-ferme.webp",
  affichePortrait: "/videos/annee-a-la-ferme-portrait.webp",
  /** 14 juillet : jour montré par l'affiche. */
  jourAffiche: 194,
} as const

/** Le plan 3D de l'application, ouvert sur la ferme de démonstration. */
export const LIEN_DEMO_3D = "/login?demo=1&callbackUrl=%2Fjardin%2F3d"

/** Image d'attente de la visite 3D, au point de vue « Toute la ferme ». */
export const IMAGE_VISITE = {
  src: "/screenshots/ferme-3d-juillet.webp",
  jour: 194,
} as const
