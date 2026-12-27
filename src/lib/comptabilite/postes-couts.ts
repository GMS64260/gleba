/**
 * Postes de « Répartition des coûts » (FB-4JHEVT). Le moteur additionne cette
 * liste pour son total, l'écran la dessine : une nature de coût ajoutée à l'un
 * ne peut plus manquer à l'autre. Sans accès à la base : l'écran l'importe.
 */
export const POSTES_COUT = [
  { cle: 'coutSemences', libelle: 'Semences' },
  { cle: 'coutIntrants', libelle: 'Intrants' },
  { cle: 'coutFertilisation', libelle: 'Fertilisation' },
  { cle: 'coutMainOeuvre', libelle: 'Main d’œuvre' },
  { cle: 'coutMaraichage', libelle: 'Maraîchage, hors cultures' },
  { cle: 'coutVerger', libelle: 'Verger' },
  { cle: 'coutElevage', libelle: 'Élevage' },
  { cle: 'coutsGeneraux', libelle: 'Frais généraux' },
] as const

export type CleCout = (typeof POSTES_COUT)[number]['cle']

/** Montant de chaque poste, au centime. */
export type CoutsParPoste = Record<CleCout, number>
