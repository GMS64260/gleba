/**
 * Valeur d'un champ quand le choix dont elle dépend change (client, arbre,
 * itinéraire, lot, commune). Saisie à la main, elle reste. Vide, ou posée par le
 * choix précédent, elle prend celle du nouveau, même vide : l'ancienne valeur
 * servait sinon de repli, et la facture du client B portait l'adresse du client A
 * (FB-T3HXAO).
 */
export function apresChangementDeChoix<T extends string | number | null | undefined>(
  courante: T,
  poseeAvant: T,
  poseeApres: T,
): T {
  const saisieALaMain = courante !== "" && courante != null && courante !== poseeAvant
  return saisieALaMain ? courante : poseeApres
}
