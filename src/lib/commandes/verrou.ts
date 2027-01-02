import type { Prisma } from '@prisma/client'

/** Le verrou de la feuille de préparation, à prendre avant celui de la commande et celui du stock (même ordre partout). */
export const verrouillerAffectations = (tx: Prisma.TransactionClient, userId: string) =>
  tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${`${userId}:affectations`}, 0))`
