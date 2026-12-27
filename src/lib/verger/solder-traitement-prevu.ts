import type { Prisma } from '@prisma/client'
import { formatJourPiece } from '@/lib/facture-regles'
import type { RefCible } from './cible'
import { ErreurVerger } from './erreur'

/**
 * Traitement prévu dans Opérations, que l'on porte au registre avec toutes ses
 * mentions : la tâche se solde dans la même transaction. Cochée en plus, elle
 * compterait une seconde fois au registre.
 */
export async function solderTraitementPrevu(tx: Prisma.TransactionClient, userId: string, brut: unknown, cible: RefCible, jour: Date): Promise<void> {
  const id = Number(brut)
  const prevu = Number.isInteger(id) && id > 0
    ? await tx.operationArbre.findFirst({ where: { id, userId, type: 'traitement', ...cible }, select: { fait: true, notes: true } })
    : null
  if (!prevu) throw new ErreurVerger('Le traitement prévu à solder n’existe plus sur cette cible. Fermez ce formulaire et rouvrez-le depuis Opérations.', 404, 'operationPrevueId')
  if (prevu.fait) throw new ErreurVerger('Ce traitement est déjà coché fait dans Opérations : il compterait deux fois au registre. Décochez-le d’abord.', 409, 'operationPrevueId')
  await tx.operationArbre.update({
    where: { id, userId },
    data: { abandonneeLe: new Date(), notes: [prevu.notes?.trim(), `Fait et noté au registre phytosanitaire le ${formatJourPiece(jour)}.`].filter(Boolean).join('\n') },
  })
}
