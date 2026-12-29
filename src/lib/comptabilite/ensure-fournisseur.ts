/**
 * QA 2026-05-15 — Bug #11 : une dépense nommant un fournisseur connu n'y était
 * pas rattachée. Le rattachement se fait par nom normalisé ; la création
 * automatique a été retirée le 2026-11-04 (voir ci-dessous).
 */

import type { Prisma, PrismaClient } from "@prisma/client"
import prisma from "@/lib/prisma"
import { normalizeReferentielKey } from "@/lib/normalize"
import { fournisseurAccessible, whereFournisseurAccessible } from "@/lib/comptabilite/fournisseur-accessible"

type Tx = PrismaClient | Prisma.TransactionClient

export interface EnsureFournisseurInput {
  /** Si déjà connu, on respecte le choix utilisateur. */
  fournisseurId?: string | null
  /** Nom (peut tomber du formulaire dépense rapide). */
  nom?: string | null
}

/**
 * Rattache une dépense à une fiche EXISTANTE : d'abord celles de la ferme, puis
 * le catalogue partagé. Renvoie l'`id` de la fiche, ou null : le nom saisi reste
 * alors porté par la dépense (`fournisseurNom`).
 *
 * Aucune fiche n'est créée ici. Jusqu'au 2026-11-04, un nom tapé dans une
 * dépense (« Jean Martin, voisin, foin ») ouvrait une fiche visible de toutes
 * les fermes. Les fiches sont maintenant propres à chaque ferme, mais un carnet
 * d'adresses se remplit parce qu'on le veut : une faute de frappe ou un achat
 * unique n'a pas à y laisser une entrée.
 */
export async function ensureFournisseurForUser(
  userId: string,
  input: EnsureFournisseurInput,
  tx: Tx = prisma
): Promise<string | null> {
  if (input.fournisseurId) return (await fournisseurAccessible(userId, input.fournisseurId, { db: tx }))?.id ?? null

  const nomNormalise = normalizeReferentielKey(input.nom ?? "")
  if (!nomNormalise) return null

  const candidats = await tx.fournisseur.findMany({
    where: {
      nomNormalise,
      // Une fiche partagée désactivée est sortie du catalogue ; la sienne, non.
      AND: [whereFournisseurAccessible(userId), { OR: [{ userId }, { actif: true }] }],
    },
    select: { id: true, userId: true },
  })
  return (candidats.find((f) => f.userId === userId) ?? candidats[0])?.id ?? null
}
