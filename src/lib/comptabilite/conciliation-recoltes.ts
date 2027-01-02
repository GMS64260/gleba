import { disponibleCommercial } from '@/lib/commercial/stock-types'
import { ajouterQuantite, type QuantiteParUnite } from '@/lib/recolte/quantites'
import type { UniteQuantite } from '@/lib/recolte/projection'

export type RecolteConciliee = {
  statut: string
  unite: string | null
  quantite: number
  stockDisponibleCommercial?: number | null
  /**
   * Sorties du lot inscrites au journal, par nature (quantité nette, retours
   * déduits). Sans ce détail, toute la part sortie est dite « livré ».
   */
  sorties?: Record<string, number>
  /** Ce que la boutique a encore de ce lot (somme des produits liés, même unité) ; `null` : aucun produit suivi. */
  stockBoutique?: number | null
  /** Le stock du lot vit en boutique (`chargerIdsRecoltesHorsStock`) : son reste est celui de la boutique. */
  horsStock?: boolean
}

const uniteComparable = (unite: string) => unite.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

/**
 * Ce que la boutique a encore d'un lot, dans l'unité du lot. `null` quand elle n'en dit rien : aucun produit
 * lié, ou un produit sans stock suivi (illimité) ou vendu dans une autre unité. Lu par la conciliation, la
 * traçabilité et l'écran Récoltes, pour que les trois comptent le même lot de la même façon.
 */
export function stockBoutiqueDuLot(unite: string | null | undefined, produits: ReadonlyArray<{ stockDispo?: number | null; unite?: string | null }> | null | undefined): number | null {
  if (!produits?.length) return null
  const duLot = uniteComparable(unite ?? 'kg')
  let total = 0
  for (const p of produits) {
    if (p.stockDispo == null || uniteComparable(p.unite ?? '') !== duLot) return null
    total += p.stockDispo
  }
  return auGramme(total)
}

/**
 * Reste d'un lot en stock quand la boutique en tient une part (fiches du 2026-12-31). Une seule règle, pour
 * la conciliation et la traçabilité :
 * - lot dont le stock vit en boutique : son reste est celui de la boutique. La conciliation gardait « en
 *   stock » le kilo déjà vendu en boutique, qui ne ressortait dans aucune sortie ;
 * - lot dont une part seulement est confiée à la boutique : ce qui reste à la ferme PLUS ce que la boutique
 *   a encore. Confier 4,375 kg les classait « livrés » avant toute commande, et la traçabilité disait
 *   disparus les 6,125 kg restés à la ferme ;
 * - jamais plus que le poids récolté.
 */
export function resteAvecBoutique(r: { quantite: number; stockDisponibleCommercial?: number | null }, stockBoutique: number | null | undefined, horsStock: boolean): number {
  const aLaFerme = Math.max(0, disponibleCommercial(r))
  if (stockBoutique == null) return Math.min(r.quantite, aLaFerme)
  const enBoutique = Math.max(0, stockBoutique)
  return Math.min(r.quantite, horsStock ? enBoutique : aLaFerme + enBoutique)
}

/**
 * Poste de conciliation d'une sortie du journal. Les natures d'un lot lié à un
 * document reprennent les statuts d'un lot libre ; celles de la caisse s'y
 * rangent. Toute autre nature (livraison, vente au marché) reste « livré ».
 * Lu aussi par le cahier de culture, qui y prend les sorties hors vente.
 */
export const POSTE_PAR_NATURE: Readonly<Record<string, string>> = {
  perte: 'perte',
  don: 'don',
  consomme: 'consomme',
  ecart: 'ecart',
  caisse_perte: 'perte',
  caisse_don: 'don',
  caisse_personnel: 'consomme',
  caisse_transformation: 'transformé',
}

const auGramme = (q: number) => Math.round(q * 1000) / 1000

/**
 * Conciliation des récoltes de l'année : total récolté et répartition par poste.
 *
 * D388 — un bon de livraison sort du stock sans changer le statut du lot : il
 * réduit sa quantité disponible. Sommer `quantite` par statut laissait donc
 * « En stock » au total récolté après une livraison, alors que la table des
 * récoltes en stock avait bien baissé. La part livrée d'un lot en stock
 * devient un poste à part ; le total récolté, lui, ne bouge pas.
 *
 * Une perte ou un don sur un lot lié passe aussi par le journal, sans changer
 * le statut : avec `sorties`, cette part va au poste « perte » ou « don » au
 * lieu d'être dite « livré », dans la limite de ce qui manque au lot.
 */
export function concilierRecoltes(recoltes: RecolteConciliee[]) {
  const parStatut: Record<string, QuantiteParUnite> = {}
  const total: QuantiteParUnite = {}
  const poser = (statut: string, unite: UniteQuantite, q: number) => {
    if (q <= 0) return
    parStatut[statut] = ajouterQuantite(parStatut[statut] ?? {}, unite, q)
  }
  for (const r of recoltes) {
    const unite = (r.unite ?? 'kg') as UniteQuantite
    ajouterQuantite(total, unite, r.quantite)
    if (r.statut !== 'en_stock') { poser(r.statut, unite, r.quantite); continue }
    const disponible = resteAvecBoutique(r, r.stockBoutique, r.horsStock === true)
    poser('en_stock', unite, disponible)
    // Au gramme : une différence de flottants ne doit pas créer un poste « 0 kg ».
    let sorti = auGramme(r.quantite - disponible)
    // Ordre fixe : si le journal dépasse ce qui manque au lot, la répartition ne dépend pas de la base.
    for (const [nature, quantite] of Object.entries(r.sorties ?? {}).sort(([a], [b]) => a.localeCompare(b))) {
      const poste = POSTE_PAR_NATURE[nature]
      if (!poste || !(quantite > 0)) continue
      const part = Math.min(sorti, auGramme(quantite))
      poser(poste, unite, part)
      sorti = auGramme(sorti - part)
    }
    poser('livré', unite, sorti)
  }
  return { parStatut, total }
}
