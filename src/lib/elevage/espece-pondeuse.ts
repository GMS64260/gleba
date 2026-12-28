/** Espèces pondeuses et mammifères : règles sans base de données, lues aussi par le navigateur. */

/** Espèce dont les lots entrent dans l'effectif pondeur (même test que /stats et /taches). */
export function estEspecePondeuse(production: string | null | undefined, type?: string | null): boolean {
  if (production === 'oeufs') return true
  // « Mixte » veut dire œufs et chair pour une volaille, lait et viande pour un
  // mammifère : une chèvre ou une brebis mixte n'est pas une pondeuse. Sans
  // type connu, l'ancien comportement est gardé.
  return production === 'mixte' && !estTypeMammifere(type)
}

/** Type d'espèce « mammifère… », quelle que soit sa casse ou son accent. */
export function estTypeMammifere(type: string | null | undefined): boolean {
  return (type ?? '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim().startsWith('mammif')
}
