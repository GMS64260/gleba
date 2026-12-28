import type { Prisma } from '@prisma/client'

/**
 * Devis et bons d'une facture annulée : ils redeviennent facturables. Restés
 * liés à elle, une nouvelle facturation rendait la pièce annulée et la
 * livraison n'était plus jamais facturée (revue du 2026-12-27). Une facture qui
 * porte une sortie de stock ne s'annule pas : aucun mouvement n'est concerné.
 */
export async function libererDocumentsFactures(tx: Prisma.TransactionClient, userId: string, factureId: number) {
  await tx.documentCommercial.updateMany({ where: { userId, factureId }, data: { factureId: null } })
}

/** Le document lu tel qu'il compte : une facture annulée avant cette règle ne le facture plus. */
export function sansFactureAnnulee<D extends { factureId: number | null; facture?: { statut: string } | null }>(d: D): D {
  return d.facture?.statut === 'annulee' ? { ...d, factureId: null, facture: null } : d
}
