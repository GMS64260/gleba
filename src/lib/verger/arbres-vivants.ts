import type { Prisma } from '@prisma/client'
import { debutDeJour } from '@/lib/operation-arbre-statut'
import { LOT_EN_PLACE } from './lot-clos'

/** Inventaire vivant ; un état non renseigné ne signifie pas « mort ».
 * L'archivage par état conserve la fiche et toutes ses traces en base.
 */
export function filtreArbresVivants(userId: string): Prisma.ArbreWhereInput {
  return {
    userId,
    dateSuppression: null,
    OR: [{ etat: null }, { etat: { not: 'mort' } }],
  }
}

/**
 * Travail encore à faire : sur un arbre vivant, ou sur un lot encore en place.
 * Filtrer par `arbre` seul écarterait en silence tout ce qui est prévu sur un rang.
 */
export function filtreCiblesVivantes(userId: string): Prisma.OperationArbreWhereInput {
  return { OR: [{ lotArbres: LOT_EN_PLACE }, { arbre: filtreArbresVivants(userId) }] }
}

/** Observations encore d'actualité : celles d'un lot clos restent dans son historique. */
export const filtreObservationsActuelles: Prisma.ObservationSanteWhereInput = { OR: [{ lotArbresId: null }, { lotArbres: LOT_EN_PLACE }] }

/** Les opérations soldées restent historiques, même sur un arbre mort.
 * Les autres sont conservées en base mais sortent des listes de travail.
 */
export function filtreOperationsArbresVisibles(userId: string): Prisma.OperationArbreWhereInput {
  return {
    userId,
    OR: [
      { fait: true },
      { abandonneeLe: { not: null } },
      filtreCiblesVivantes(userId),
    ],
  }
}

/** Même compteur de travail faisable pour la route et l'assistant. */
export function filtreOperationsArbresEnAttente(userId: string, maintenant: Date): Prisma.OperationArbreWhereInput {
  return {
    userId,
    AND: [filtreCiblesVivantes(userId)],
    fait: false,
    abandonneeLe: null,
    aConfirmer: false,
    datePrevue: { lte: maintenant },
    OR: [{ dateLimite: null }, { dateLimite: { gte: debutDeJour(maintenant) } }],
  }
}
