import type { Prisma } from '@prisma/client'
import { croissanceCulture, type CultureCroissanceInput } from '@/lib/plan-croissance'

/**
 * Cultures montrées par le plan de jardin et l'accueil pour une année.
 *
 * Une culture d'hiver porte l'année de sa plantation : l'ail, les poireaux et
 * la mâche de l'automne disparaissaient du plan au 1er janvier, et leurs
 * planches passaient pour libres. On lit donc aussi l'année d'avant, puis
 * `estCultureDuPlan` écarte celles qui ont fini avant le 1er janvier.
 */
export function whereCulturesDuPlan(userId: string, annee: number) {
  return {
    userId,
    terminee: null,
    OR: [{ annee }, { annee: annee - 1 }, { espece: { vivace: true } }],
  } satisfies Prisma.CultureWhereInput
}

/** Champs lus par `estCultureDuPlan` et par `croissanceCulture`. */
export const SELECT_CULTURE_DU_PLAN = {
  annee: true,
  dateSemis: true,
  datePlantation: true,
  dateRecolte: true,
  finRecolte: true,
  itp: { select: { dureeCulture: true, dureeRecolte: true } },
  espece: { select: { vivace: true } },
} satisfies Prisma.CultureSelect

/** Culture de l'année, vivace, ou culture de l'année d'avant encore en terre. */
export function estCultureDuPlan(c: CultureCroissanceInput & { annee: number | null }, annee: number): boolean {
  if (c.annee !== annee - 1 || c.espece?.vivace) return true
  const debut = c.datePlantation ?? c.dateSemis
  // Sans date, rien ne dit qu'elle est encore en terre.
  if (!debut) return false
  const premierJanvier = new Date(annee, 0, 1)
  return new Date(debut) >= premierJanvier || croissanceCulture(c, premierJanvier) !== null
}
