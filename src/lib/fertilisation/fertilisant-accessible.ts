/**
 * Fertilisants visibles d'une ferme : le catalogue Gleba (`userId` NULL), tenu
 * par l'équipe, et ses propres fiches (« mon compost », le sac de la coopérative).
 *
 * Jusqu'au 2026-12-31 la table était commune à tous les comptes. La fiche d'une
 * autre ferme répond comme une fiche inexistante. Toute référence reçue d'un
 * appelant (intervention, stock, import) passe ici.
 */
import type { Prisma, PrismaClient } from "@prisma/client"

type Db = PrismaClient | Prisma.TransactionClient

/** Fragment `where` Prisma : fiches que le compte `userId` peut lire et citer. */
export function whereFertilisantAccessible(userId: string) {
  return { OR: [{ userId: null }, { userId }] }
}

export interface FicheFertilisant {
  id: string
  nom: string
  /** Vrai pour une fiche de la ferme, faux pour une fiche du catalogue Gleba. */
  personnel: boolean
  /** Faux pour une fiche retirée des listes de choix ; ses apports restent comptés. */
  actif: boolean
}

/** Fiche que le compte voit, ou `null` : fiche inconnue, ou d'une autre ferme. */
export async function ficheFertilisant(db: Db, userId: string, id: string): Promise<FicheFertilisant | null> {
  const fiche = await db.fertilisant.findFirst({
    where: { id, ...whereFertilisantAccessible(userId) },
    select: { id: true, nom: true, userId: true, actif: true },
  })
  return fiche ? { id: fiche.id, nom: fiche.nom, personnel: fiche.userId === userId, actif: fiche.actif } : null
}
