/**
 * Lien entre le travail « Récolte » et les récoltes pesées. Un même travail
 * peut donner plusieurs passages ; seule une quantité saisie entre en stock, et
 * une seule fois : relier une récolte existante n'ajoute rien.
 */
import type { Prisma } from '@prisma/client'
import { cleCible, type RefCible } from './cible'
import { ErreurVerger } from './erreur'

type Tx = Prisma.TransactionClient

const SELECT_RECOLTE = { id: true, date: true, quantite: true, statut: true, numLot: true, operationArbreId: true } as const

export async function travailDeRecolte(tx: Tx, userId: string, operationId: number) {
  const operation = Number.isInteger(operationId) && operationId > 0
    ? await tx.operationArbre.findFirst({ where: { id: operationId, userId }, select: { id: true, type: true, arbreId: true, lotArbresId: true, date: true } })
    : null
  if (!operation) throw new ErreurVerger('Ce travail de récolte n’existe plus.', 404, 'operationArbreId')
  if (operation.type !== 'recolte') throw new ErreurVerger('Ce travail n’est pas une récolte.', 400, 'operationArbreId')
  return operation
}

/** À la création d'une récolte : le travail doit porter sur le même arbre ou le même lot. */
export async function lienTravailRecolte(tx: Tx, userId: string, valeur: unknown, cible: RefCible): Promise<number | null> {
  if (valeur === undefined || valeur === null || valeur === '') return null
  const operation = await travailDeRecolte(tx, userId, Number(valeur))
  if (cleCible(operation) !== cleCible(cible)) throw new ErreurVerger('Ce travail de récolte porte sur un autre arbre : choisissez celui du travail, ou notez la récolte à part.', 409, 'arbreId')
  return operation.id
}

/** Récoltes déjà liées à ce travail, et celles du même arbre qui ne le sont à aucun. */
export async function recoltesDuTravail(tx: Tx, userId: string, operationId: number) {
  const operation = await travailDeRecolte(tx, userId, operationId)
  const memeCible = operation.lotArbresId !== null ? { lotArbresId: operation.lotArbresId } : { arbreId: operation.arbreId }
  const [liees, libres] = await Promise.all([
    tx.recolteArbre.findMany({ where: { userId, operationArbreId: operation.id }, select: SELECT_RECOLTE, orderBy: { date: 'desc' } }),
    tx.recolteArbre.findMany({ where: { userId, operationArbreId: null, ...memeCible }, select: SELECT_RECOLTE, orderBy: { date: 'desc' }, take: 30 }),
  ])
  return { liees, libres }
}

export async function lierRecolte(tx: Tx, userId: string, operationId: number, recolteId: number) {
  const operation = await travailDeRecolte(tx, userId, operationId)
  const recolte = Number.isInteger(recolteId) ? await tx.recolteArbre.findFirst({ where: { id: recolteId, userId }, select: { id: true, arbreId: true, lotArbresId: true, operationArbreId: true } }) : null
  if (!recolte) throw new ErreurVerger('Récolte introuvable.', 404, 'recolteId')
  if (cleCible(recolte) !== cleCible(operation)) throw new ErreurVerger('Cette récolte vient d’un autre arbre.', 409, 'recolteId')
  if (recolte.operationArbreId !== null && recolte.operationArbreId !== operation.id) throw new ErreurVerger('Cette récolte est déjà liée à un autre travail.', 409, 'recolteId')
  await tx.recolteArbre.update({ where: { id: recolte.id, userId }, data: { operationArbreId: operation.id } })
}

export async function delierRecolte(tx: Tx, userId: string, operationId: number, recolteId: number) {
  const { count } = await tx.recolteArbre.updateMany({ where: { id: recolteId, userId, operationArbreId: operationId }, data: { operationArbreId: null } })
  if (!count) throw new ErreurVerger('Cette récolte n’est pas liée à ce travail.', 404, 'recolteId')
}
