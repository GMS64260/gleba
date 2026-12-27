/** Code INSEE d'une commune, Corse comprise (2A004). */
export const CODE_INSEE = /^(\d{5}|2[AB]\d{3})$/i

/**
 * Le cadastre de l'IGN n'accepte que deux caractères de section et quatre
 * chiffres de numéro : « A » et « 16 », tels qu'ils se lisent sur un relevé,
 * étaient refusés. Ils partent « 0A » et « 0016 ».
 */
export const sectionCadastrale = (saisie: string | null | undefined): string =>
  complete(saisie?.replace(/\s+/g, '').toUpperCase(), 2)

export const numeroCadastral = (saisie: string | null | undefined): string =>
  complete(saisie?.replace(/\s+/g, ''), 4)

const complete = (valeur: string | undefined, longueur: number) => (valeur ? valeur.padStart(longueur, '0') : '')
