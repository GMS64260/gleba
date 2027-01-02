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
 * Un arbre suivi seul obéit à la même règle depuis sa date de retrait.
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

export interface ArbreRetirable {
  nom: string
  etat?: string | null
  dateSuppression?: Date | string | null
}

/**
 * Arbre retiré : « Fait », resté affiché sur un téléphone, notait une greffe et
 * sa dépense le lendemain de l'arrachage (fiche du 2027-01-02). Ce qui a été
 * fait jusqu'au jour du retrait se note toujours. `prevu` : travail du programme
 * que l'on coche ou que l'on ajoute ; il a quitté les listes avec l'arbre, même
 * noté mort sans date.
 */
export function refusArbreRetire(arbre: ArbreRetirable | null | undefined, date: Date | string, prevu = false): string | null {
  const retrait = jourCivilStocke(arbre?.dateSuppression), jour = jourCivilStocke(date)
  if (!arbre) return null
  if (retrait) {
    return !jour || jour <= retrait ? null
      : `« ${arbre.nom} » a été retiré le ${formatJourPiece(retrait)}. Datez cette saisie de ce jour-là au plus tard ou, si la date de retrait est fausse, corrigez-la sur la fiche de l’arbre.`
  }
  return prevu && arbre.etat === 'mort' ? `« ${arbre.nom} » est classé mort. Notez sa date de retrait ou changez son état sur sa fiche, puis recommencez.` : null
}

/** Ce que lit `exigerCibleEnPlace` d'un arbre. */
export const SELECT_ARBRE_RETIRABLE = { nom: true, etat: true, dateSuppression: true } as const

/** L'arbre, ou le lot, est encore en place ce jour-là. Le refus porte aussi son dernier jour et le motif seul, pour l'écran qui propose ce jour-là. */
export function exigerCibleEnPlace(cible: { arbre?: ArbreRetirable | null; lotArbres?: LotCloturable | null }, date: Date | string, prevu = false) {
  const refus = refusLotClos(cible.lotArbres, date) ?? refusArbreRetire(cible.arbre, date, prevu)
  const dernierJour = jourCivilStocke(cible.lotArbres?.closLe ?? cible.arbre?.dateSuppression)
  if (refus) throw new ErreurVerger(refus, 409, 'date', undefined, dernierJour ? { dernierJour, motif: refus.split(' Datez cette saisie')[0] } : undefined)
}
