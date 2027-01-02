/**
 * Clé d'un envoi dont l'effet a été annulé : une sortie de stock notée au téléphone, réponse perdue, puis annulée au
 * bureau. Son mouvement est effacé, et avec lui la clé qui le rendait rejouable : réessayé à l'identique, l'envoi
 * retirait une seconde fois les bouteilles que l'on venait de remettre (fiche du 2027-01-01). La trace vit avec les
 * autres clés d'envoi (`creation-traces.ts`) : elle part avec le compte, sans table de plus.
 */
import type { Prisma } from '@prisma/client'
import { prefixeCreations } from './creation-traces'

type Db = Pick<Prisma.TransactionClient, 'genericCache'>
export { CODE_ENVOI_ANNULE } from '@/lib/creation-cliente'
/** Un téléphone resté hors connexion peut réessayer des jours plus tard. */
const DUREE_MS = 60 * 86_400_000
const cleDe = (userId: string, cle: string) => `${prefixeCreations(userId)}annulee:${cle}`

/** À appeler dans la transaction qui efface le mouvement. */
export async function noterEnvoiAnnule(tx: Db, userId: string, cle: string | null | undefined): Promise<void> {
  if (!cle) return
  const key = cleDe(userId, cle), expiresAt = new Date(Date.now() + DUREE_MS)
  await tx.genericCache.upsert({ where: { key }, create: { key, data: { annule: true }, expiresAt }, update: { expiresAt } })
}

export async function envoiAnnule(tx: Db, userId: string, cle: string): Promise<boolean> {
  return (await tx.genericCache.count({ where: { key: cleDe(userId, cle), expiresAt: { gt: new Date() } } })) > 0
}
