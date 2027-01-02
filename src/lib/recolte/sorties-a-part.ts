/**
 * Part d'un lot « en stock » sortie sans que son statut change : livrée par un
 * bon, facturée, vendue à la caisse, ou perdue et donnée depuis le journal.
 *
 * Le registre des récoltes rangeait un lot dans un onglet d'après son seul
 * statut, puis écartait les restes nuls de l'onglet Stock : un lot soldé par un
 * bon n'apparaissait nulle part, alors que Planification le comptait récolté
 * (fiche du 2026-12-31). Ces lignes le montrent dans Sorties, en lecture seule :
 * le mouvement se corrige sur son document. Module pur.
 */
import { concilierRecoltes } from '@/lib/comptabilite/conciliation-recoltes'
import type { UniteQuantite } from './projection'

export interface LotSuivi {
  id: number
  statut?: string | null
  unite: string | null
  quantite: number
  stockDisponibleCommercial?: number | null
  /** Lot dont le stock vit en boutique : sa baisse n'est pas une livraison. */
  horsStock?: boolean
  /** Part confiée à la boutique et pas encore vendue : elle n'est pas sortie non plus (fiche du 2026-12-31). */
  stockBoutique?: number | null
  /** Sorties du journal par nature, servies par `GET /api/recoltes`. */
  sorties?: Record<string, number>
}

export interface SortieAPart<T extends LotSuivi> { lot: T; poste: string; unite: UniteQuantite; quantite: number }

/** Libellé du poste d'une sortie à part, tel que le dit Comptabilité > Stocks. */
export const LIBELLES_SORTIE_A_PART: Readonly<Record<string, string>> = {
  'livré': 'Livré ou facturé',
  perte: 'Perte',
  don: 'Don',
  consomme: 'Conso perso',
  ecart: 'Écart d’inventaire',
  'transformé': 'Transformé',
}

/** Où en est un lot, dit entre parenthèses après son poids : « 0,25 kg (perte) ». */
export const posteDuLot = (statut: string | null): string =>
  !statut || statut === 'en_stock' ? 'en stock' : statut === 'vendu' ? 'vendu' : (LIBELLES_SORTIE_A_PART[statut] ?? statut).toLowerCase()

export function sortiesAPart<T extends LotSuivi>(lots: readonly T[]): SortieAPart<T>[] {
  return lots.flatMap((lot) => {
    if ((lot.statut && lot.statut !== 'en_stock') || lot.horsStock || lot.stockDisponibleCommercial == null) return []
    const { parStatut } = concilierRecoltes([{ statut: 'en_stock', unite: lot.unite, quantite: lot.quantite, stockDisponibleCommercial: lot.stockDisponibleCommercial, stockBoutique: lot.stockBoutique, sorties: lot.sorties }])
    return Object.entries(parStatut)
      .filter(([poste]) => poste !== 'en_stock')
      .flatMap(([poste, parUnite]) => Object.entries(parUnite).map(([unite, quantite]) => ({ lot, poste, unite: unite as UniteQuantite, quantite: quantite ?? 0 })))
      .filter((s) => s.quantite > 0)
  })
}
