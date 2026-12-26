/**
 * Adresse de la fiche d'une planche.
 *
 * Les lignes de la planification portent le NOM de la planche dans `plancheId`
 * et son identifiant dans `plancheRef` (voir `CulturePrevue`). Un lien par le
 * nom ouvrait la mauvaise fiche quand deux planches s'appellent pareil, et
 * aucune quand le nom contient un « % » (FB-VFFYMY). Le nom ne reste qu'en repli.
 */
export function lienPlanche(ligne: { plancheRef?: string | null; plancheId: string }): string {
  return `/maraichage/planches/${encodeURIComponent(ligne.plancheRef || ligne.plancheId)}`
}
