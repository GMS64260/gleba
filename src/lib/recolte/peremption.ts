/**
 * Péremption d'une récolte de légumes : une seule règle pour tous les canaux de
 * vente. Jours comparés à Paris : un lot périmé le 19 se vend jusqu'au 19
 * compris, comme le fromage (`dlcDepassee`) et les fruits
 * (`indisponibiliteLotVerger`).
 *
 * Revue maraîchage du 2026-12-24 : seule la publication en boutique la
 * contrôlait. Un lot mis en ligne puis périmé restait commandable, livrable et
 * comptabilisé, et la vente directe l'acceptait aussi. Sans dépendance
 * serveur : lu aussi par les écrans.
 */
import { dateIsoFacture } from '@/lib/facture-regles'

/** Récolte périmée : 422 confirmable pour une commande, un don ou une consommation, 409 pour une vente directe. */
export const CODE_RECOLTE_PERIMEE = 'RECOLTE_PERIMEE'

/** Jour « AAAA-MM-JJ » de la péremption quand elle est dépassée à `date`, `null` sinon. */
export function peremptionDepassee(datePeremption: Date | string | null | undefined, date: Date | string): string | null {
  if (!datePeremption) return null
  const limite = dateIsoFacture(datePeremption)
  return dateIsoFacture(date) > limite ? limite : null
}

/** Correction de la péremption d'un lot vendu qui la placerait avant sa vente : 409, à confirmer. */
export const CODE_PEREMPTION_AVANT_VENTE = 'PEREMPTION_AVANT_VENTE'

/**
 * Péremption d'un lot vendu ramenée avant le jour de sa vente : acceptée sans un mot, elle laissait un lot
 * « vendu le 22 » avec une péremption au 21, alors que cette vente serait refusée à la saisie (fiche du
 * 2026-12-31). La vente a eu lieu et reste telle quelle : la correction se confirme, rien d'autre. Rend le
 * texte de la question, ou `null` si la date ne contredit pas la vente.
 */
export function questionPeremptionAvantVente(datePeremption: Date | string | null | undefined, dateVente: Date | string | null | undefined): string | null {
  if (!dateVente) return null
  const limite = peremptionDepassee(datePeremption, dateVente)
  return limite
    ? `Ce lot a été vendu le ${jourPeremptionFr(dateIsoFacture(dateVente))} : avec une péremption au ${jourPeremptionFr(limite)}, cette vente tomberait après la date limite du lot. La vente reste enregistrée telle quelle. Vérifiez-la, puis confirmez cette date si c’est bien celle du lot.`
    : null
}

/** « 2026-12-24 » → « 24/12/2026 ». */
export const jourPeremptionFr = (jour: string): string => jour.split('-').reverse().join('/')

/**
 * Refus d'une vente directe, `null` si le lot se vendait encore ce jour-là. Le
 * jour comparé est celui de la vente, pas celui de la saisie : une vente du
 * dernier jour saisie le lendemain reste valable.
 */
export function refusVentePeremption(datePeremption: Date | string | null | undefined, jourVente: Date | string): string | null {
  const limite = peremptionDepassee(datePeremption, jourVente)
  return limite
    ? `Ce lot se vendait jusqu’au ${jourPeremptionFr(limite)}, sa date de péremption. Indiquez le jour réel de la vente. Si le lot n’a pas été vendu avant cette date, sortez-le en perte, ou corrigez sa date de péremption si elle est fausse.`
    : null
}
