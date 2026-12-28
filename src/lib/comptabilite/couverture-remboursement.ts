import { jourCivilStocke } from '@/lib/jour-civil'
import { entierCentimes } from './monnaie'

/**
 * Premier jour, à partir de `depuis`, où il a été rendu plus que ce qui avait
 * été reçu ; `null` si chaque remboursement est couvert. Seul le total était
 * comparé : un remboursement daté d'avant le premier paiement passait, et la
 * créance dépassait la facture à la clôture (revue du 2026-12-27). Le même
 * jour, l'ordre de saisie ne compte pas.
 *
 * Un versement qui porte une heure (acompte daté de sa création) se lit au jour
 * de Paris : reçu le soir à la Martinique, il y est déjà du lendemain, et le
 * rendre le jour même était refusé. Il compte dès la veille.
 */
export function jourDecouvert(mouvements: ReadonlyArray<{ date: Date; montantCentimes: bigint | number }>, depuis?: Date): string | null {
  const parJour = new Map<string, number>()
  for (const m of mouvements) {
    const centimes = entierCentimes(m.montantCentimes)
    const jourSeul = m.date.getTime() % (12 * 3_600_000) === 0
    const jour = jourCivilStocke(centimes > 0 && !jourSeul ? new Date(m.date.getTime() - 86_400_000) : m.date)!
    parJour.set(jour, (parJour.get(jour) ?? 0) + centimes)
  }
  const debut = depuis ? jourCivilStocke(depuis)! : ''
  let cumul = 0
  for (const jour of [...parJour.keys()].sort()) {
    cumul += parJour.get(jour)!
    if (cumul < 0 && jour >= debut) return jour
  }
  return null
}
