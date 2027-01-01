/**
 * Lot de légumes mis de côté pour une commande encore à honorer : il ne se
 * supprime pas tant qu'elle l'attend.
 *
 * `DELETE /api/recoltes/[id]` le refuse déjà. L'annulation d'une récolte depuis
 * Tâches et la suppression d'une culture emportaient le lot, son affectation
 * partait en cascade, et la commande restait « Prête » sans plus aucune caisse
 * (fiche du 2026-12-31). Module sans dépendance sur le service des commandes :
 * il se lit depuis les cultures.
 */
import type { Prisma } from '@prisma/client'

/** La commande à honorer qui garde une part d'un de ces lots, ou `null`. Une affectation à zéro ne garde rien. */
export async function commandeQuiAttend(tx: Prisma.TransactionClient, userId: string, recolteIds: readonly number[]): Promise<{ clientNom: string } | null> {
  if (!recolteIds.length) return null
  return tx.commandeClient.findFirst({
    where: { userId, statut: { in: ['a_confirmer', 'confirmee'] }, affectations: { some: { recolteId: { in: [...recolteIds] }, quantite: { gt: 0 } } } },
    select: { clientNom: true },
    orderBy: { dateLivraison: 'asc' },
  })
}

/** Ce que l'écran affiche : où défaire la réservation avant de recommencer. */
export const messageLotReserve = (quoi: string, clientNom: string) =>
  `${quoi} est mise de côté pour la commande de ${clientNom}. Retirez-la d’abord de la feuille « Préparer les livraisons ».`
