/**
 * Lot d'arbres clos : arraché, mort ou vendu, il n'est plus sur le terrain. Sa
 * ligne reste, avec ses récoltes, ses travaux, ses traitements et son bois ; il
 * sort des effectifs, des tâches et des listes de saisie, et sa parcelle se
 * replante librement (`LotArbres.closLe`, dernier jour en place).
 *
 * Une saisie oubliée se note encore à sa vraie date : seul ce qui est daté
 * d'après la clôture est refusé. Le bois fait exception, il se débite souvent
 * après l'arrachage.
 *
 * Module pur, partagé par le serveur et les écrans.
 */
import { formatJourPiece } from '@/lib/facture-regles'
import { jourCivilStocke } from '@/lib/jour-civil'
import { ErreurVerger } from './erreur'

/** Filtre de base : lots encore sur le terrain. */
export const LOT_EN_PLACE = { closLe: null } as const

export interface LotCloturable {
  nom: string
  closLe?: Date | string | null
}

export function refusLotClos(lot: LotCloturable | null | undefined, date: Date | string): string | null {
  const clos = jourCivilStocke(lot?.closLe), jour = jourCivilStocke(date)
  if (!lot || !clos || !jour || jour <= clos) return null
  return `Le lot « ${lot.nom} » est clos depuis le ${formatJourPiece(clos)}. Datez cette saisie de ce jour-là au plus tard, ou rouvrez le lot dans Verger > Arbres.`
}

export function exigerLotEnPlace(lot: LotCloturable | null | undefined, date: Date | string) {
  const refus = refusLotClos(lot, date)
  if (refus) throw new ErreurVerger(refus, 409, 'date')
}
