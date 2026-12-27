import type { Prisma } from '@prisma/client'
import type { MarcheDeCloture, VenteCommercialeVerger } from '@/lib/verger/suivi-commercial-types'

/**
 * Stub public. La caisse de marché n'est pas distribuée : sur gleba.fr, ce
 * module rend au verger les fruits et le bois vendus au marché, et le marché
 * d'origine d'un don ou d'une perte de clôture (voir docs/private-stubs.md).
 * Sans elle, aucun ticket ni aucune clôture n'existe.
 */
export const chargerVentesCaisseVerger: (db: Prisma.TransactionClient, userId: string, nature: 'fruit' | 'bois', ids: number[]) => Promise<{ lotId: number; vente: VenteCommercialeVerger }[]> = async () => []

/** Marché de chaque sortie de clôture, par identifiant de mouvement. */
export const chargerMarchesDeCloture: (db: Prisma.TransactionClient, userId: string, mouvementIds: string[]) => Promise<Map<string, MarcheDeCloture>> = async () => new Map()
