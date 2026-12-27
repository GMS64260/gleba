import type { Prisma } from '@prisma/client'
import type { RefCible } from './cible'
import { ErreurVerger } from './erreur'

/**
 * Traitement prévu sur un lot, que l'on porte au registre avec toutes ses
 * mentions : la ligne du registre remplace la tâche, dans la même transaction.
 * Gardée, même soldée, la tâche se recochait et comptait une seconde fois ; elle
 * passait aussi pour un travail jamais fait. Un second envoi ne la trouve plus.
 */
export async function remplacerTraitementPrevu(tx: Prisma.TransactionClient, userId: string, brut: unknown, cible: RefCible): Promise<void> {
  const id = Number(brut)
  const prevu = cible.lotArbresId != null && Number.isInteger(id) && id > 0
    ? await tx.operationArbre.findFirst({ where: { id, userId, type: 'traitement', ...cible }, select: { fait: true } })
    : null
  if (!prevu) throw new ErreurVerger('Ce traitement prévu n’est plus dans Opérations pour ce lot. Il est peut-être déjà au registre : vérifiez-le avant de recommencer.', 404, 'operationPrevueId')
  if (prevu.fait) throw new ErreurVerger('Ce traitement est déjà coché fait dans Opérations : il compterait deux fois au registre. Décochez-le d’abord.', 409, 'operationPrevueId')
  await tx.operationArbre.delete({ where: { id, userId } })
}
