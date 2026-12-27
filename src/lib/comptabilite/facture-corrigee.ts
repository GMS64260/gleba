import { projeterEtatReglement, resoudreCibleReglement, type DbReglement } from './cibles-reglement'
import { cleFacture } from './cle-reglement'
import { suiviReglementParCle } from './suivi-reglement-source'

/**
 * État d'une facture après l'émission ou l'annulation d'un de ses avoirs
 * (FB-8ZO1CU). Le net à payer change : ce que son journal a encaissé dit si
 * elle est réglée, elle et ses ventes, comme après un versement.
 *
 * À appeler sous le verrou des règlements, l'avoir déjà enregistré. Sans
 * journal, l'état pointé sur la facture reste tel quel.
 */
export async function projeterFactureCorrigee(db: DbReglement, userId: string, factureId: number) {
  const suivi = await suiviReglementParCle(db, userId, cleFacture(factureId))
  if (!suivi) return
  // « Payée » avant d'être détaillée, et plus aucun versement : son pointage fait foi (FB-URVLQZ).
  if (!suivi.actifs && await db.dossierReglement.count({ where: { id: suivi.dossierId, userId, historiqueDeclarePaye: true } })) return
  const facture = await db.facture.findFirst({ where: { id: factureId, userId }, select: { statut: true } })
  if (!facture || !['emise', 'payee'].includes(facture.statut)) return
  const cible = await resoudreCibleReglement(db, userId, { type: 'Facture', id: factureId }, true)
  await projeterEtatReglement(db, userId, cible, suivi.dossierId)
}
