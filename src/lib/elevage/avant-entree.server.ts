/**
 * Un lot, ou un animal, ne produit rien et ne mange rien avant d'être là.
 *
 * Sept œufs datés de la veille de l'arrivée des poules entraient au stock vendable,
 * alors que la perte d'une poule le même jour était refusée ; de même, une distribution
 * retirait l'aliment du stock et sa charge s'imputait au lot absent (fiches du 2027-01-02).
 * Même comparaison, en jours civils, que pour une sortie (`chronologie.ts`) ; sans
 * date d'entrée connue, rien n'est contrôlé. À appeler dans la transaction qui écrit.
 */
import type { Prisma } from '@prisma/client'
import { jourAffiche, jourCivilStocke } from '@/lib/jour-civil'
import { debutPresence, motifSoinAvantNaissance, motifSortieAvantEntree } from './chronologie'
import { ErreurElevage } from './erreurs'

type Db = Prisma.TransactionClient
type Cible = { lotId?: number | null; animalId?: number | null }
type Entree = { dateArrivee?: Date | null; dateNaissance?: Date | null }

/**
 * Refuse (422) une collecte, une récolte ou une distribution datée d'avant l'entrée de sa cible. Ce
 * n'est pas un doute que l'on confirme : aucun forçage ne le lève. La cible est
 * verrouillée en partage, sinon son arrivée corrigée au même moment passait entre
 * le contrôle et l'écriture.
 */
export async function refuserAvantEntree(db: Db, userId: string, { lotId, animalId }: Cible, date: Date | string, evenement: string): Promise<void> {
  const refuser = (entree: Entree | undefined, sujet: string) => {
    const motif = entree && motifSortieAvantEntree(date, entree, { evenement, sujet })
    if (motif) throw new ErreurElevage(motif, 422, 'AVANT_ENTREE', { champ: 'date' })
  }
  if (lotId) refuser((await db.$queryRaw<Entree[]>`SELECT date_arrivee AS "dateArrivee" FROM lots_animaux WHERE id = ${lotId} AND user_id = ${userId} FOR SHARE`)[0], 'du lot')
  if (animalId) refuser((await db.$queryRaw<Entree[]>`SELECT date_arrivee AS "dateArrivee", date_naissance AS "dateNaissance" FROM animaux WHERE id = ${animalId} AND user_id = ${userId} FOR SHARE`)[0], "de l'animal")
}

type DateSoin = { date: Date | string | null | undefined; champ: 'date' | 'datePrevue' | 'dateRealisee'; quoi?: string }

/**
 * Refuse (422) un soin daté d'avant la naissance de son animal. « Identification » faite le 1er janvier sur une
 * agnelle née le 2 entrait au carnet et au registre d'élevage imprimé (fiche du 2027-01-02). Un lot n'a pas de
 * date de naissance : rien n'y est comparé. La fiche est verrouillée en partage, comme ci-dessus.
 */
export async function refuserSoinAvantNaissance(db: Db, userId: string, animalId: number | null | undefined, dates: readonly DateSoin[]): Promise<void> {
  if (!animalId || !dates.some((d) => d.date)) return
  const [animal] = await db.$queryRaw<Entree[]>`SELECT date_naissance AS "dateNaissance" FROM animaux WHERE id = ${animalId} AND user_id = ${userId} FOR SHARE`
  for (const { date, champ, quoi } of animal ? dates : []) {
    const motif = motifSoinAvantNaissance(date, animal, quoi)
    if (motif) throw new ErreurElevage(motif, 422, 'AVANT_NAISSANCE', { champ })
  }
}

/**
 * L'inverse : une entrée repoussée après ce qui est déjà noté. Seules comptent les
 * saisies que ce changement rendrait impossibles ; celles d'avant l'ancienne date
 * l'étaient déjà, et une entrée avancée se corrige toujours.
 */
export async function refuserEntreeApresProductions(db: Db, userId: string, cible: { lotId: number } | { animalId: number }, avant: Entree, finales: Entree): Promise<void> {
  const entree = debutPresence(finales), ancienne = debutPresence(avant)
  if (!entree || (ancienne && entree <= ancienne)) return
  // Un jour de marge : une saisie horodatée porte le jour local, pas le jour UTC.
  const where = { userId, ...cible, date: { lt: new Date(entree), ...(ancienne && { gte: new Date(Date.parse(ancienne) - 86_400_000) }) } }
  const lecture = { where, orderBy: { date: 'asc' }, select: { date: true } } as const
  const saisies: [string, { date: Date }[]][] = [
    ['Une collecte d’œufs est notée', await db.productionOeuf.findMany(lecture)],
    ['Une collecte de lait est notée', await db.collecteLait.findMany(lecture)],
    ['Une récolte de la ruche est notée', await db.productionRuche.findMany(lecture)],
    ['Une distribution d’aliment est notée', await db.consommationAliment.findMany(lecture)],
    // La sortie d'un animal suivi par sa fiche se compare déjà à son entrée (`refusDatesFiche`).
    ['Un abattage est noté', 'lotId' in cible ? await db.abattage.findMany({ ...lecture, where: { ...where, annule: false } }) : []],
  ]
  for (const [quoi, lignes] of saisies) {
    const genante = lignes.find(({ date }) => { const jour = jourCivilStocke(date)!; return jour < entree && (!ancienne || jour >= ancienne) })
    if (genante) {
      const champ = jourCivilStocke(finales.dateArrivee ?? null) ? 'dateArrivee' : 'dateNaissance'
      throw new ErreurElevage(`${quoi} sur ${'lotId' in cible ? 'ce lot' : 'cet animal'} le ${jourAffiche(genante.date)} : il était déjà là. Choisissez une ${champ === 'dateArrivee' ? 'arrivée' : 'naissance'} plus ancienne, ou corrigez d’abord cette saisie.`, 422, 'AVANT_ENTREE', { champ })
    }
  }
}
