import type { Prisma } from '@prisma/client'
import { ErreurStockLie } from './stock-lie'

/** Litres de lait cru de l'exploitation contenus dans une unité vendue. */
export const LAIT_CRU_LITRES_MAX = 1000

/** `null` retire le lien. Refuse tout ce qui n'est pas un volume au millilitre près. */
export function validerLaitCruLitres(brut: unknown): number | null {
  if (brut === null) return null
  if (typeof brut !== 'number' || !Number.isFinite(brut) || brut <= 0 || brut > LAIT_CRU_LITRES_MAX) {
    throw new ErreurStockLie('Indiquez le volume de lait cru contenu dans une unité vendue, en litres (par exemple 1 pour une bouteille d’un litre, 0,5 pour un demi-litre).', 'laitCruLitres')
  }
  if (Math.abs(Math.round(brut * 1000) - brut * 1000) > 1e-6) throw new ErreurStockLie('Le volume se saisit au millilitre près au plus.', 'laitCruLitres')
  return Math.round(brut * 1000) / 1000
}

/** Volume d'une ligne de commande, arrondi au millilitre. */
export const litresLaitCruLigne = (l: { quantite: number; laitCruLitres: number | null }) =>
  l.laitCruLitres == null ? 0 : Math.round(l.quantite * l.laitCruLitres * 1000) / 1000

/**
 * Déclare qu'un produit de la boutique vend du lait cru de l'exploitation, ou
 * retire cette déclaration (`null`). Le produit garde son compteur propre :
 * le lait n'est pas un stock, ses ventes sont relues dans le bilan matière.
 * Les commandes déjà passées gardent le volume figé sur leurs lignes.
 */
export async function declarerLaitCruProduit(tx: Prisma.TransactionClient, userId: string, produitId: number, brut: unknown) {
  await tx.$queryRaw`SELECT id FROM produits_boutique WHERE id=${produitId} AND user_id=${userId} FOR UPDATE`
  const produit = await tx.produitBoutique.findFirst({ where: { id: produitId, userId } })
  if (!produit) throw new ErreurStockLie('Produit introuvable.', 'introuvable')
  const litres = validerLaitCruLitres(brut)
  if (litres != null && produit.stockLieType) throw new ErreurStockLie('Ce produit est déjà relié à un stock de l’élevage ou du verger : retirez ce lien avant de le déclarer en lait cru.')
  if (litres != null && produit.recolteId) throw new ErreurStockLie('Ce produit vend une récolte du maraîchage : créez un autre produit pour vendre du lait cru.')
  return tx.produitBoutique.update({ where: { id: produitId }, data: { laitCruLitres: litres } })
}
