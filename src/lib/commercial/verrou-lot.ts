import {quantitesCaisse} from '@/lib/caisse/reservations'
import type { Prisma } from '@prisma/client'
import { ErreurCommerciale } from './regles'
import { verrouillerStockCommercial } from '@/lib/stocks/verrou-commercial'

/** Clé d'un lot de légumes dans `quantitesCaisse`. */
export const cleReserveRecolte = (lot: { id: number; unite: string | null }) => `recolte:${lot.id}:${lot.unite ?? 'kg'}`

/** Pourquoi ce lot ne se vend ni ne se supprime directement ; `null` s'il est libre. */
export function raisonLotRetenu(
  lot: { stockDisponibleCommercial: number | null },
  { reserve, enBoutique }: { reserve: boolean; enBoutique: boolean },
): string | null {
  if (reserve) return 'Cette récolte est réservée à un marché. Terminez son affectation avant de modifier le lot ou de le publier en boutique.'
  if (enBoutique) return 'Cette récolte est suivie dans votre boutique, même hors ligne : son stock se corrige dans Vente en ligne > Produits.'
  if (lot.stockDisponibleCommercial != null) return 'Ce lot est lié à un document commercial ou à votre boutique, qui gardent son historique. Son reste se vend par un bon de livraison, une perte se note avec le bouton « Perte » de Récoltes > Stock, et son stock se corrige par un comptage.'
  return null
}

/** Même verrou que la mise en boutique : une lecture ancienne ne peut pas revendre son lot. */
export async function verrouillerRecolteLibre(tx: Prisma.TransactionClient, userId: string, id: number) {
  await verrouillerStockCommercial(tx, userId)
  await tx.$queryRaw`SELECT id FROM recoltes WHERE id = ${id} AND user_id = ${userId} FOR UPDATE`
  const lot = await tx.recolte.findFirst({ where: { id, userId }, include: { espece: true, culture: { include: { variete: true } } } })
  if (!lot) throw new ErreurCommerciale('Récolte introuvable', 404)
  const raison = raisonLotRetenu(lot, {
    reserve: Boolean((await quantitesCaisse(tx, userId)).get(cleReserveRecolte(lot))),
    enBoutique: await tx.produitBoutique.count({ where: { userId, recolteId: id } }) > 0,
  })
  if (raison) throw new ErreurCommerciale(raison, 409)
  return lot
}
