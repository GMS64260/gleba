import type { Prisma } from '@prisma/client'

/** Clés `GenericCache` des créations rejouables d'une exploitation (`creation-rejouable.ts`). */
export const prefixeCreations = (userId: string) => `creation:${userId}:`

/** Efface les réponses gardées pour une exploitation : elles citent ses données. */
export async function oublierCreations(tx: Pick<Prisma.TransactionClient, 'genericCache'>, userId: string): Promise<void> {
  await tx.genericCache.deleteMany({ where: { key: { startsWith: prefixeCreations(userId) } } })
}
