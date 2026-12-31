/**
 * Lecture en base des apports d'une ferme : fertilisations du journal et
 * fertilisations importées, réunies (`apports.ts`).
 *
 * `Intervention.plancheId` n'a pas de clé étrangère et a porté des noms de
 * planche : la planche se résout par identifiant, puis par nom, puis par la
 * culture que l'intervention désigne. Seules les interventions faites comptent ;
 * une fertilisation seulement prévue n'a rien apporté.
 */
import type { Prisma, PrismaClient } from "@prisma/client"
import { anneeCivile } from "@/lib/jour-civil"
import { apportDIntervention, apportImporte, SELECT_FERTILISANT_LU, TYPE_FERTILISATION, type Apport } from "./apports"

type Db = Prisma.TransactionClient | PrismaClient

const MS_JOUR = 86_400_000

export interface FiltreApports {
  /** Année civile de l'apport. */
  annee?: number
  /** Première année civile retenue, comprise. */
  depuisAnnee?: number
  /** Ne garder que les apports de ces planches (identifiants). */
  plancheIds?: readonly string[]
}

/**
 * Borne sur l'instant stocké, élargie d'un jour de chaque côté : une date
 * écrite à minuit local tombe la veille en UTC (`src/lib/jour-civil.ts`).
 * L'année civile exacte est ensuite relue sur chaque ligne.
 */
function borneDates(filtre: FiltreApports): { gte?: Date; lt?: Date } | undefined {
  const debut = filtre.annee ?? filtre.depuisAnnee
  if (debut === undefined) return undefined
  return {
    gte: new Date(Date.UTC(debut, 0, 1) - MS_JOUR),
    ...(filtre.annee !== undefined ? { lt: new Date(Date.UTC(filtre.annee + 1, 0, 1) + MS_JOUR) } : {}),
  }
}

/** Apports de la ferme `userId`, du plus récent au plus ancien. */
export async function chargerApports(db: Db, userId: string, filtre: FiltreApports = {}): Promise<Apport[]> {
  const date = borneDates(filtre)
  const voulues = filtre.plancheIds ? new Set(filtre.plancheIds) : null

  const [planches, interventions, importees] = await Promise.all([
    db.planche.findMany({ where: { userId }, select: { id: true, nom: true } }),
    db.intervention.findMany({
      where: { userId, fait: true, type: { equals: TYPE_FERTILISATION, mode: "insensitive" }, ...(date ? { date } : {}) },
      select: {
        id: true, date: true, plancheId: true, cultureId: true,
        intrantNom: true, intrantQuantite: true, intrantUnite: true,
        fertilisant: { select: SELECT_FERTILISANT_LU },
      },
    }),
    db.fertilisation.findMany({
      where: { userId, ...(date ? { date } : {}), ...(voulues ? { plancheId: { in: [...voulues] } } : {}) },
      select: { id: true, date: true, plancheId: true, quantite: true, fertilisant: { select: SELECT_FERTILISANT_LU } },
    }),
  ])

  const parId = new Set(planches.map((p) => p.id))
  const parNom = new Map(planches.map((p) => [p.nom, p.id]))
  const resoudre = (reference: string | null) =>
    reference === null ? null : parId.has(reference) ? reference : parNom.get(reference) ?? null

  // Planche de la culture, pour une intervention notée sur une culture seule.
  const sansPlanche = interventions.filter((i) => resoudre(i.plancheId) === null && i.cultureId !== null)
  const cultures = sansPlanche.length === 0 ? [] : await db.culture.findMany({
    where: { userId, id: { in: [...new Set(sansPlanche.map((i) => i.cultureId as number))] } },
    select: { id: true, plancheId: true },
  })
  const plancheDeCulture = new Map(cultures.map((c) => [c.id, c.plancheId]))

  const apports = [
    ...interventions.map((i) =>
      apportDIntervention(i, resoudre(i.plancheId) ?? (i.cultureId !== null ? plancheDeCulture.get(i.cultureId) ?? null : null))),
    ...importees.map(apportImporte),
  ]

  return apports
    .filter((a) => {
      if (voulues && (a.plancheId === null || !voulues.has(a.plancheId))) return false
      const annee = anneeCivile(a.date)
      if (annee === null) return false
      if (filtre.annee !== undefined) return annee === filtre.annee
      return filtre.depuisAnnee === undefined || annee >= filtre.depuisAnnee
    })
    .sort((a, b) => b.date.getTime() - a.date.getTime() || a.cle.localeCompare(b.cle))
}
