import type { Prisma } from '@prisma/client'

/** Clés `GenericCache` des créations rejouables d'une exploitation (`creation-rejouable.ts`). */
export const prefixeCreations = (userId: string) => `creation:${userId}:`

/**
 * Oublie la réponse gardée pour un enregistrement que l'on vient de supprimer.
 * Rejouée après une réponse perdue, elle annonçait « déjà enregistré » pour une
 * pesée supprimée entre-temps, et l'écran ajoutait son poids au cumul sans rien
 * créer (contre-revue du 2026-12-31). `chemin` : celui de la route de création.
 */
export async function oublierCreationDe(tx: Pick<Prisma.TransactionClient, 'genericCache'>, userId: string, chemin: string, id: number): Promise<void> {
  await tx.genericCache.deleteMany({ where: { key: { startsWith: `${prefixeCreations(userId)}${chemin}:` }, data: { path: ['reponse', 'corps', 'id'], equals: id } } })
}

/** Efface les réponses gardées pour une exploitation : elles citent ses données. */
export async function oublierCreations(tx: Pick<Prisma.TransactionClient, 'genericCache'>, userId: string): Promise<void> {
  await tx.genericCache.deleteMany({ where: { key: { startsWith: prefixeCreations(userId) } } })
}
