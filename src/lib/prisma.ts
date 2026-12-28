/**
 * Client Prisma Singleton
 * Évite les connexions multiples en développement (hot-reload)
 */

import { Prisma, PrismaClient } from '@prisma/client'

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined
}

/** Codes que Prisma donne à ces erreurs quand il les lit au COMMIT ; une requête SQL les rendrait en P2010. */
const CODES_PRISMA: Record<string, string> = { '23505': 'P2002', '23503': 'P2003', '40001': 'P2034', '40P01': 'P2034' }

/** `null` : la transaction avait déjà échoué, et son auteur a choisi de rendre une réponse quand même. */
function refusAuCommit(e: unknown): unknown {
  if (!(e instanceof Prisma.PrismaClientKnownRequestError)) return e
  const sql = String(e.meta?.code ?? '')
  if (sql === '25P02') return null
  return CODES_PRISMA[sql] ? new Prisma.PrismaClientKnownRequestError(e.message, { code: CODES_PRISMA[sql], clientVersion: e.clientVersion, meta: e.meta }) : e
}

/**
 * Au COMMIT d'une transaction interactive, Prisma 5 rapporte un doublon ou un conflit, mais
 * tait toute autre erreur : un contrôle différé écrit dans la base (stock réservé au marché,
 * taxes d'une commande…) annulait tout, et l'appelant recevait sa réponse de succès
 * (mesuré le 2026-12-28). Les contrôles différés passent donc juste avant la validation.
 *
 * Le contrôle d'accès (`middleware.ts`) charge ce fichier dans l'environnement « edge », où
 * lire la moindre propriété du client lève une erreur : toutes les pages répondraient 500.
 * De même dans un navigateur, où aucun écran ne doit le charger (`navigateur-sans-base.invariants.test.ts`).
 */
function refusVisibles(client: PrismaClient): PrismaClient {
  if (process.env.NEXT_RUNTIME === 'edge' || typeof window !== 'undefined') return client
  const transaction = client.$transaction.bind(client) as (...args: unknown[]) => Promise<unknown>
  client.$transaction = ((geste: unknown, options?: unknown) => {
    if (typeof geste !== 'function') return transaction(geste, options)
    return transaction(async (tx: Prisma.TransactionClient) => {
      const resultat = await geste(tx)
      try {
        await tx.$executeRaw`SET CONSTRAINTS ALL IMMEDIATE`
      } catch (e) {
        const refus = refusAuCommit(e)
        if (refus) throw refus
      }
      return resultat
    }, options)
  }) as PrismaClient['$transaction']
  return client
}

export const prisma = globalForPrisma.prisma ?? refusVisibles(new PrismaClient({
  log: process.env.NODE_ENV === 'development' ? ['query', 'error', 'warn'] : ['error'],
}))

if (process.env.NODE_ENV !== 'production') {
  globalForPrisma.prisma = prisma
}

export default prisma
