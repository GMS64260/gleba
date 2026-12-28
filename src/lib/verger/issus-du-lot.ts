/**
 * Arbre passé en fiche depuis un lot : ce que le lot a reçu avant ce jour-là le
 * concerne encore (délai avant récolte, travaux déjà faits), ce qu'il reçoit
 * ensuite ne le concerne plus.
 */
import { startOfDay } from 'date-fns'
import type { LotArbres, Prisma } from '@prisma/client'
import { effetMouvement } from './mouvements-lot'
import type { TravailFait } from './recalcul-calendrier'

export interface LotEtSesFiches { arbresIssus: { id: number; createdAt: Date }[]; mouvements: { date: Date; createdAt: Date }[] }

/** À lire avec une ligne portée par un lot : les fiches demandées qui en sont issues, et ses passages en fiches. */
export const selectFichesIssues = (arbres: number[]) => ({ select: {
  arbresIssus: { where: { id: { in: arbres } }, select: { id: true, createdAt: true } },
  mouvements: { where: { type: 'individualisation' }, select: { date: true, createdAt: true }, orderBy: { id: 'asc' as const } },
} })

/**
 * Fiches dont l'arbre était encore dans le lot ce jour-là. La fiche naît dans la
 * même transaction que son passage, noté juste après elle ; sans passage
 * retrouvé (fiche importée), la ligne la concerne.
 */
export function fichesPresentes(lot: LotEtSesFiches | null | undefined, le: Date): Set<number> {
  const jour = startOfDay(le).getTime()
  return new Set((lot?.arbresIssus ?? []).flatMap((arbre) => {
    const passage = lot!.mouvements.find((m) => m.createdAt >= arbre.createdAt)
    return !passage || jour <= startOfDay(passage.date).getTime() ? [arbre.id] : []
  }))
}

const SELECT_TRAVAIL = { type: true, description: true, date: true, effectifConcerne: true } satisfies Prisma.OperationArbreSelect
const SELECT_MOUVEMENTS = { type: true, quantite: true, date: true, createdAt: true } satisfies Prisma.MouvementLotArbresSelect

/** Noté sur une partie du lot, un travail ne dit pas quels arbres l'ont reçu : ils le gardent tous à faire. */
function surToutLeLot(fait: { date: Date; effectifConcerne: number | null }, lot: { effectif: number; mouvements: { type: string; quantite: number; date: Date }[] }): boolean {
  if (fait.effectifConcerne === null) return true
  const depuis = lot.mouvements.filter((m) => startOfDay(m.date) > startOfDay(fait.date))
  return fait.effectifConcerne >= lot.effectif - depuis.reduce((s, m) => s + effetMouvement(m), 0)
}

/** Travaux que cet arbre a reçus dans son lot avant de passer en fiche. */
export async function travauxFaitsDansLeLot(tx: Pick<Prisma.TransactionClient, 'operationArbre'>, userId: string, arbreId: number): Promise<TravailFait[]> {
  const { arbresIssus } = selectFichesIssues([arbreId]).select
  const faits = await tx.operationArbre.findMany({
    where: { userId, fait: true, lotArbres: { arbresIssus: { some: { id: arbreId } } } },
    select: { ...SELECT_TRAVAIL, lotArbres: { select: { effectif: true, arbresIssus, mouvements: { select: SELECT_MOUVEMENTS, orderBy: { id: 'asc' } } } } },
  })
  return faits.filter((f) => {
    const lot = f.lotArbres!
    const passages = lot.mouvements.filter((m) => m.type === 'individualisation')
    return surToutLeLot(f, lot) && fichesPresentes({ ...lot, mouvements: passages }, f.date).has(arbreId)
  })
}

/** Travaux faits sur tout le lot jusqu'à ce jour : les arbres qui passent alors en fiches les ont reçus. */
export async function travauxDuLotJusquau(tx: Pick<Prisma.TransactionClient, 'operationArbre' | 'mouvementLotArbres'>, userId: string, lot: Pick<LotArbres, 'id' | 'effectif'>, jour: Date): Promise<TravailFait[]> {
  const [faits, mouvements] = await Promise.all([
    tx.operationArbre.findMany({ where: { userId, lotArbresId: lot.id, fait: true }, select: SELECT_TRAVAIL }),
    tx.mouvementLotArbres.findMany({ where: { userId, lotArbresId: lot.id }, select: SELECT_MOUVEMENTS }),
  ])
  return faits.filter((f) => startOfDay(f.date) <= startOfDay(jour) && surToutLeLot(f, { effectif: lot.effectif, mouvements }))
}
