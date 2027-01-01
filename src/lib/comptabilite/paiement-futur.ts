import { finDuJourEnCours } from '@/lib/commercial/dates-stock'
import { formatJourPiece } from '@/lib/facture-regles'

/**
 * Une écriture datée d'un jour à venir n'est pas encore payée. Le règlement détaillé le refusait déjà ; « Payé »
 * coché sur la même pièce la soldait, et le FEC portait un virement neuf jours avant qu'il ait lieu (fiche du
 * 2027-01-01). Le pointage rapide date le paiement du jour de la pièce : il suit donc la même règle.
 */
export function refusPaiementFutur(nature: 'vente' | 'depense', paye: unknown, date: Date | null | undefined): string | null {
  if (paye !== true || !date || date <= finDuJourEnCours()) return null
  const [piece, faite, geste] = nature === 'vente' ? ['Cette vente', 'encaissée', 'encaissement'] : ['Cette dépense', 'payée', 'paiement']
  return `${piece} est datée du ${formatJourPiece(date)} : elle ne peut pas déjà être ${faite}. Laissez-la à régler, ou corrigez sa date. Un ${geste} déjà fait se note depuis « Règlements », à son jour.`
}
