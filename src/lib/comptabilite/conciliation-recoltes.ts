import { disponibleCommercial } from '@/lib/commercial/stock-types'
import { ajouterQuantite, type QuantiteParUnite } from '@/lib/recolte/quantites'
import type { UniteQuantite } from '@/lib/recolte/projection'

export type RecolteConciliee = {
  statut: string
  unite: string | null
  quantite: number
  stockDisponibleCommercial?: number | null
}

/**
 * Conciliation des récoltes de l'année : total récolté et répartition par poste.
 *
 * D388 — un bon de livraison sort du stock sans changer le statut du lot : il
 * réduit sa quantité disponible. Sommer `quantite` par statut laissait donc
 * « En stock » au total récolté après une livraison, alors que la table des
 * récoltes en stock avait bien baissé. La part livrée d'un lot en stock
 * devient un poste à part ; le total récolté, lui, ne bouge pas.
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
    const disponible = Math.min(r.quantite, Math.max(0, disponibleCommercial(r)))
    poser('en_stock', unite, disponible)
    // Au gramme : une différence de flottants ne doit pas créer un poste « 0 kg ».
    poser('livré', unite, Math.round((r.quantite - disponible) * 1000) / 1000)
  }
  return { parStatut, total }
}
