import type { Prisma } from '@prisma/client'

export type LotEnCaisse = { type: string; id: string; quantite: number; unite: string; marche: string; reference: string }

/**
 * Stub public. La caisse de marché n'est pas distribuée : sur gleba.fr, ce
 * module rend les quantités d'un lot encore affectées à une caisse ouverte
 * (voir docs/private-stubs.md). Sans elle, aucun lot n'est emporté.
 */
export const chargerLotsEnCaisse: (db: Prisma.TransactionClient, userId: string, lots: ReadonlyArray<{ type: string; id: string }>) => Promise<LotEnCaisse[]> = async () => []

export type TicketCaisse = { numero: string; client: { nom: string; email: string | null; telephone: string | null } | null }

/** Ticket de chaque sortie faite à la caisse, avec le client qu'il nomme, par identifiant de mouvement. */
export const chargerTicketsCaisse: (db: Prisma.TransactionClient, userId: string, mouvementIds: string[]) => Promise<Map<string, TicketCaisse>> = async () => new Map()
