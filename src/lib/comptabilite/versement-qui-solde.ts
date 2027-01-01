import type { Prisma } from '@prisma/client'
import { entierCentimes } from './monnaie'

export type VersementActif = { date: Date; montantCentimes: bigint | number; modeReglement: string }

/** Versements actifs d'un dossier, remboursements compris, dans l'ordre où l'argent a bougé. Le même jour, l'ordre de saisie départage. */
export const lireVersementsActifs = (db: Pick<Prisma.TransactionClient, 'reglement'>, userId: string, dossierId: string): Promise<VersementActif[]> =>
  db.reglement.findMany({
    where: { userId, dossierId, annuleLe: null },
    orderBy: [{ date: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
    select: { date: true, montantCentimes: true, modeReglement: true },
  })

/**
 * Versement qui solde une pièce : celui dont le jour voit le cumul, lu dans
 * l'ordre des dates, atteindre le montant dû. Il donne le jour et le mode du
 * paiement, quel que soit l'ordre de saisie (FB-D8GC95). Un remboursement qui
 * rouvre la créance reporte ce jour au versement qui la referme. `null` tant que
 * le montant dû n'est pas atteint, et quand rien n'est dû : une facture ramenée à zéro par ses avoirs
 * est soldée, pas payée, et son premier acompte ne devient pas après coup « le paiement » (7,20 €
 * payés en deux fois puis crédités et remboursés s'imprimaient « Payée le 31/12 — Virement », jour
 * du seul acompte de 3,17 € ; fiche du 2026-12-31).
 */
export function versementQuiSolde<V extends VersementActif>(versements: readonly V[], duCentimes: number): V | null {
  if (duCentimes <= 0) return null
  let cumul = 0
  let solde: V | null = null
  for (const v of [...versements].sort((a, b) => a.date.getTime() - b.date.getTime())) {
    cumul += entierCentimes(v.montantCentimes)
    solde = cumul < duCentimes ? null : solde ?? v
  }
  return solde
}
