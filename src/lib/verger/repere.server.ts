/** Occupants d'une même place : avertir d'un doublon, retrouver l'arbre remplacé. */
import type { Prisma } from '@prisma/client'
import { clePlace, repereCourt, type Repere } from './repere'

type Db = Pick<Prisma.TransactionClient, 'arbre'>
export interface OccupantPlace extends Repere {
  id: number
  nom: string
  espece: string | null
  variete: string | null
  parcelleGeoId: string | null
  etat: string | null
  datePlantation: Date | null
  dateSuppression: Date | null
  lotOrigineId: number | null
}

const SELECT = { id: true, nom: true, espece: true, variete: true, rang: true, place: true, parcelleGeoId: true, etat: true, datePlantation: true, dateSuppression: true, lotOrigineId: true } as const

/** Autres arbres, vivants ou retirés, inscrits à la même place. Le plus récent d'abord. */
export async function autresALaPlace(db: Db, userId: string, arbre: Repere & { id: number; parcelleGeoId: string | null }): Promise<OccupantPlace[]> {
  const cle = clePlace({ parcelleGeoId: arbre.parcelleGeoId, rang: arbre.rang, place: arbre.place })
  if (!cle) return []
  const memes = await db.arbre.findMany({
    where: { userId, parcelleGeoId: arbre.parcelleGeoId, place: arbre.place, id: { not: arbre.id } },
    select: SELECT,
    orderBy: { id: 'desc' },
  })
  return memes.filter((a) => clePlace(a) === cle)
}

const estRetire = (a: Pick<OccupantPlace, 'etat' | 'dateSuppression'>) => a.etat === 'mort' || Boolean(a.dateSuppression)

/** Lot dont venait l'arbre retiré de cette place : son remplaçant côtoie ce qui reste du lot, comme lui. */
export async function lotDuRemplace(db: Db, userId: string, arbre: Repere & { parcelleGeoId: string | null }): Promise<number | null> {
  const anciens = (await autresALaPlace(db, userId, { ...arbre, id: 0 })).filter(estRetire)
  return anciens.find((a) => a.lotOrigineId !== null)?.lotOrigineId ?? null
}

/** « La place B-08 est déjà celle de « Reinette 3 ». » ; `null` si l'arbre y est seul. N'empêche jamais d'enregistrer. */
export async function avertissementPlace(db: Db, userId: string, arbre: Repere & { id: number; parcelleGeoId: string | null; etat: string | null; dateSuppression?: Date | null }): Promise<string | null> {
  if (estRetire({ etat: arbre.etat, dateSuppression: arbre.dateSuppression ?? null })) return null
  const vivants = (await autresALaPlace(db, userId, arbre)).filter((a) => !estRetire(a))
  if (!vivants.length) return null
  const noms = vivants.slice(0, 3).map((a) => `« ${a.nom} »`).join(', ')
  return `La place ${repereCourt(arbre)} est déjà celle de ${noms}${vivants.length > 3 ? ` et ${vivants.length - 3} autre${vivants.length > 4 ? 's' : ''}` : ''}. Vérifiez le rang et le numéro, ou classez « mort » l’arbre remplacé.`
}
