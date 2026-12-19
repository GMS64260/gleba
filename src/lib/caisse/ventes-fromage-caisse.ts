import type { Prisma } from '@prisma/client'
import type { VenteDirecteFromage } from '@/lib/elevage/economie-lait-ventes'

/**
 * Stub public. La caisse de marché n'est pas distribuée : sur gleba.fr, ce
 * module rend les fromages vendus au marché (quantité et montant net du
 * ticket) pour le bilan Économie du lait (voir docs/private-stubs.md). Sans
 * elle, aucun ticket n'existe.
 */
export const chargerVentesCaisseFromage: (db: Prisma.TransactionClient, userId: string, lotIds: string[]) => Promise<VenteDirecteFromage[]> = async () => []
