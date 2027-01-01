import type { Prisma } from '@prisma/client'
import { formatJourPiece } from '@/lib/facture-regles'
import { apresDemain } from '@/lib/interventions/date-realisee'
import { jourCivilStocke } from '@/lib/jour-civil'
import { ErreurVerger } from './erreur'

/** Date de clôture demandée : `undefined` si la requête n'en parle pas, `null` pour rouvrir le lot. */
export function lireClotureLot(valeur: unknown): Date | null | undefined {
  if (valeur === undefined) return undefined
  if (valeur === null || valeur === '') return null
  const jour = typeof valeur === 'string' ? jourCivilStocke(valeur) : null
  if (!jour) throw new ErreurVerger('Date de clôture invalide.', 400, 'closLe')
  return new Date(`${jour}T00:00:00.000Z`)
}

/**
 * Un lot ne se clôt ni dans l'avenir, ni avant sa plantation, ni avant ce qui y
 * a déjà été fait. À appeler sous le verrou que prennent aussi ces saisies.
 */
export async function exigerClotureCoherente(tx: Prisma.TransactionClient, userId: string, lot: { id: number; datePlantation: Date | null }, closLe: Date, { mouvements = false }: { mouvements?: boolean } = {}) {
  if (apresDemain(closLe)) throw new ErreurVerger('Un lot se clôt au plus tard aujourd’hui : datez la clôture du jour où il a été arraché.', 400, 'closLe')
  const jour = jourCivilStocke(closLe)!
  if (lot.datePlantation && jourCivilStocke(lot.datePlantation)! > jour) {
    throw new ErreurVerger(`Ce lot a été planté le ${formatJourPiece(lot.datePlantation)} : il ne peut pas être clos avant.`, 400, 'closLe')
  }
  const derniere = { where: { userId, lotArbresId: lot.id }, orderBy: { date: 'desc' }, select: { date: true } } as const
  const [recolte, operation, observation, mouvement] = await Promise.all([
    tx.recolteArbre.findFirst(derniere),
    tx.operationArbre.findFirst({ ...derniere, where: { ...derniere.where, fait: true } }),
    tx.observationSante.findFirst(derniere),
    // Pertes, ajouts et passages en fiches : demandés quand la clôture ou la
    // plantation change. Une correction porte le jour de sa saisie : elle ne compte pas.
    mouvements ? tx.mouvementLotArbres.findFirst({ ...derniere, where: { ...derniere.where, type: { not: 'correction' } } }) : null,
  ])
  const portees = ([['une récolte', recolte], ['un travail', operation], ['une observation', observation], ['un mouvement d’effectif', mouvement]] as const)
    .flatMap(([nom, ligne]) => (ligne && jourCivilStocke(ligne.date)! > jour ? [{ nom, date: ligne.date }] : []))
    .sort((a, b) => b.date.getTime() - a.date.getTime())
  if (portees.length) {
    throw new ErreurVerger(`Ce lot porte ${portees[0].nom} du ${formatJourPiece(portees[0].date)}. Clôturez-le à cette date ou après.`, 409, 'closLe')
  }
}
