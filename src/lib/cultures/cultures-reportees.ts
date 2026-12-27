/**
 * Cultures d'une année passée encore en place aujourd'hui : ail d'automne,
 * poireaux d'hiver, vivaces.
 *
 * Une culture porte l'année de sa campagne. Au 1er janvier, les écrans de
 * l'année en cours ne lisaient plus que la nouvelle : « 0 culture en place »
 * et une liste vide, alors que ces planches étaient occupées. Compteurs et
 * liste prennent ces cultures ici, avec la règle commune (`estEnPlace`).
 */
import type { Prisma } from '@prisma/client'
import prisma from '@/lib/prisma'
import { estEnPlace, SELECT_EN_PLACE } from './en-place'

/** Annuelles de l'année précédente et vivaces plus anciennes, non closes : à filtrer par `estEnPlace`. */
export function whereCulturesPassees(userId: string, annee: number): Prisma.CultureWhereInput {
  return { userId, terminee: null, annee: { lt: annee }, OR: [{ annee: annee - 1 }, { espece: { vivace: true } }] }
}

/** Champs lus par `estEnPlace` pour ces cultures. */
export const SELECT_CULTURE_PASSEE = { ...SELECT_EN_PLACE, espece: { select: { vivace: true } } } as const

/** Identifiants des cultures reportées sur `annee` ; aucune si ce n'est pas l'année en cours. */
export async function idsCulturesReportees(userId: string, annee: number, maintenant: Date = new Date()): Promise<number[]> {
  if (maintenant.getFullYear() !== annee) return []
  const passees = await prisma.culture.findMany({
    where: whereCulturesPassees(userId, annee),
    select: { id: true, ...SELECT_CULTURE_PASSEE },
  })
  return passees.filter((c) => estEnPlace(c, maintenant)).map((c) => c.id)
}
