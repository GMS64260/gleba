/**
 * Lots de fromage que la boutique peut servir, et combien de pièces de chacun.
 *
 * Une seule règle pour la vitrine, la sortie d'une commande et la part gardée
 * pour les commandes déjà payées. Garder cette part sur un lot que la boutique
 * ne sert jamais laisserait paraître libre le seul lot capable de les servir.
 */
import type { Prisma } from '@prisma/client'
import type { ArticleStockCommercial } from '@/lib/commercial/stock-types'

/**
 * Pièces servies en ligne par identifiant de lot, dans l'ordre du catalogue
 * (du plus ancien au plus récent). Un lot qui contient du lait écarté n'est
 * jamais servi : une commande en ligne ne peut pas confirmer ; l'éleveur garde
 * la vente directe. Un lot bloqué non plus. D'un lot sorti en partie au poids, seules les pièces encore
 * entières sont servies : leur nombre est une estimation (`cave-fromage.ts`).
 * `auCompte` lit le compte de pièces à la place : à la livraison, où l'éleveur
 * a la pièce en main et confirme, et pour la part gardée aux commandes payées.
 */
export async function piecesFromageEnLigne(
  db: Pick<Prisma.TransactionClient, 'collecteLait'>,
  userId: string,
  catalogue: ReadonlyArray<ArticleStockCommercial>,
  auCompte = false,
): Promise<Map<string, number>> {
  const lots = catalogue.filter((a) => a.type === 'fromage' && a.groupe && !a.blocageDar && (a.disponible ?? 0) > 0)
  if (!lots.length) return new Map()
  const ecartes = new Set((await db.collecteLait.findMany({
    where: { userId, ecarteAttente: true, lotFromageId: { in: lots.map((a) => a.id) } },
    distinct: ['lotFromageId'], select: { lotFromageId: true },
  })).map((c) => c.lotFromageId))
  return new Map(lots.filter((a) => !ecartes.has(a.id)).map((a) => [a.id, Math.min(a.disponible ?? 0, auCompte ? Infinity : a.piecesEntieres ?? Infinity)]))
}
