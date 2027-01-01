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
 * le montant dû n'est pas atteint.
 *
 * Pièce ramenée à zéro par ses avoirs (`duCentimes` nul) : son premier acompte ne devient pas après coup
 * « le paiement ». 7,20 € payés en deux fois puis crédités et remboursés s'imprimaient « Payée le 31/12,
 * virement », jour du seul acompte de 3,17 € (fiche du 2026-12-31). Le jour retenu est celui où les
 * versements avaient atteint son montant d'avant avoirs (`brutCentimes`) ; si elle n'a jamais été payée
 * en entier, celui de la dernière somme reçue. La pièce reste payée : seuls le jour et le mode changent.
 */
export function versementQuiSolde<V extends VersementActif>(versements: readonly V[], duCentimes: number, brutCentimes: number = duCentimes): V | null {
  if (duCentimes <= 0) {
    const tries = [...versements].sort((a, b) => a.date.getTime() - b.date.getTime())
    // Le dernier versement qui a porté le cumul à ce montant : un remboursement suivi d'un nouveau paiement
    // reporte le jour, comme pour une pièce encore due (payée le 1er, remboursée le 5, repayée le 20 : le 20).
    let recu = 0
    let atteint: V | null = null
    if (brutCentimes > 0) for (const v of tries) {
      const avant = recu
      recu += entierCentimes(v.montantCentimes)
      if (avant < brutCentimes && recu >= brutCentimes) atteint = v
    }
    return atteint ?? tries.filter((v) => entierCentimes(v.montantCentimes) > 0).at(-1) ?? null
  }
  let cumul = 0
  let solde: V | null = null
  for (const v of [...versements].sort((a, b) => a.date.getTime() - b.date.getTime())) {
    cumul += entierCentimes(v.montantCentimes)
    solde = cumul < duCentimes ? null : solde ?? v
  }
  return solde
}
