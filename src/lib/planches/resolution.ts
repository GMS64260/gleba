/**
 * Résolution d'une planche depuis un paramètre d'URL.
 *
 * Règle du projet : on raisonne par identifiant technique, jamais par libellé
 * (cf. conventions). Les routes `/api/planches/[id]` et la fiche
 * `/maraichage/planches/[id]` adressaient historiquement la planche par son
 * `nom`. Conséquence directe : `updatePlancheSchema` retirait `nom` des champs
 * modifiables pour protéger le routage, donc une planche mal nommée le restait
 * définitivement — constaté le 2026-07-30 sur dix planches issues de
 * duplications en chaîne.
 *
 * On résout désormais par `id` en priorité, avec repli sur `nom` pour ne casser
 * ni les liens existants, ni les favoris, ni les appels encore basés sur le
 * libellé. Tout nouvel appel doit passer l'`id`.
 */

import type { Prisma, PrismaClient } from '@prisma/client'

type Tx = Prisma.TransactionClient | PrismaClient

/**
 * Traduit une référence d'URL en identifiant de planche.
 *
 * L'identifiant est tenté d'abord, le nom ensuite : la résolution reste
 * déterministe même si un utilisateur nommait une planche comme l'identifiant
 * d'une autre. Toujours borné à `userId`, aucune fuite inter-comptes.
 *
 * @returns l'`id` de la planche, ou `null` si rien ne correspond.
 */
export async function resoudreIdPlanche(
  tx: Tx,
  reference: string,
  userId: string
): Promise<string | null> {
  const parId = await tx.planche.findFirst({
    where: { id: reference, userId },
    select: { id: true },
  })
  if (parId) return parId.id

  const parNom = await tx.planche.findFirst({
    where: { nom: reference, userId },
    select: { id: true },
  })
  return parNom?.id ?? null
}

/**
 * Planche où une intervention a eu lieu. Le lieu enregistré passe avant celui de la culture, qui a pu changer de
 * planche depuis (fiche du 2027-01-01) ; celui de la culture ne sert qu'à défaut. Pas encore `faite`, sa planche
 * n'est qu'une prévision : elle suit la culture, et se fixe quand l'intervention est réalisée.
 *
 * QA cmv29i9ad : une planche qui n'existe plus affichait son identifiant brut (« cmv2987co… »), elle se dit
 * « Planche supprimée ». Un ancien nom stocké à la place de l'identifiant (avant le 2026-09-28) et disparu
 * depuis ne désigne plus rien de sûr : la planche de la culture le remplace, et sans elle il reste lisible.
 */
export function lieuIntervention<P extends { nom: string | null }>(
  reference: string | null, enregistree: P | null | undefined, deLaCulture: P | null | undefined, faite = true,
): P | { nom: string; ilot: null } | null {
  if (!faite && deLaCulture) return deLaCulture
  if (enregistree) return enregistree
  if (reference && /^c[a-z0-9]{24}$/.test(reference)) return { nom: 'Planche supprimée', ilot: null }
  return deLaCulture ?? (reference ? { nom: reference, ilot: null } : null)
}
