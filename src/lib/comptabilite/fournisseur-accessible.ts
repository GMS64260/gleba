/**
 * Fournisseurs visibles d'une ferme : le catalogue partagé (`userId` NULL), tenu
 * par l'équipe Gleba, et ses propres fiches.
 *
 * Jusqu'au 2026-12-29 la table était commune à tous les comptes : une ferme ne
 * pouvait pas tenir son carnet, et une fiche née d'une dépense se montrait à
 * toutes les autres. Une fiche de ferme porte des coordonnées : elle ne se
 * partage pas, et celle d'un autre compte répond comme une fiche inexistante.
 * Toute référence reçue d'un appelant (dépense, variété, aliment) passe ici.
 */

import type { Prisma, PrismaClient } from '@prisma/client'
import prisma from '@/lib/prisma'

type Db = PrismaClient | Prisma.TransactionClient

/** Fragment `where` Prisma : fiches que le compte `userId` peut lire et citer. */
export function whereFournisseurAccessible(userId: string) {
  return { OR: [{ userId: null }, { userId }] }
}

export const MESSAGE_FOURNISSEUR_INACCESSIBLE = "Ce fournisseur n'existe pas ou n'est plus disponible."

/**
 * Fiche citable par le compte, ou null. `partageSeul` : une entrée du catalogue
 * commun (variété officielle) ne cite qu'une fiche commune, sinon elle montrerait
 * à toutes les fermes le fournisseur d'une seule.
 */
export async function fournisseurAccessible(
  userId: string,
  fournisseurId: string,
  { partageSeul = false, db = prisma }: { partageSeul?: boolean; db?: Db } = {},
): Promise<{ id: string; nom: string } | null> {
  return db.fournisseur.findFirst({
    where: { id: fournisseurId, ...(partageSeul ? { userId: null } : whereFournisseurAccessible(userId)) },
    select: { id: true, nom: true },
  })
}
