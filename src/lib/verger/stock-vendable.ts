/**
 * Stock de fruits du jour : ce qui est présent, ce qui ne peut pas se vendre et
 * pourquoi, ce que des commandes retiennent, ce qui reste à vendre. Un marché
 * emporte des kilos d'un lot précis. Une commande retient des fruits, pas un
 * lot : sa quantité se prend une seule fois, sur ce qui reste des lots
 * vendables, les plus anciens d'abord. Module pur.
 */
import { arrondiCentimes } from '@/lib/comptabilite/arrondi'
import { quantiteCanonique } from '@/lib/stocks/milliemes'
import { indisponibiliteLotVerger } from './disponibilite-lot'
import { resteLotRecolteArbre, type LotRecolteArbre } from './statut-recolte-arbre'

export interface LotAVendre extends Pick<LotRecolteArbre, 'date' | 'quantite' | 'statut' | 'stockDisponibleCommercial'> {
  id: number
  prixKg: number | null
  datePeremption?: Date | string | null
  /** Récolte faite avant la fin d'un délai imposé : la vente est refusée. */
  delaiAvantRecolte?: boolean
  /** Lot suspect, retiré de la vente (`src/lib/blocage`). */
  bloque?: boolean
  /** Fruits vendus ensemble (espèce et variété) et ce que la boutique en a promis. */
  groupeVente?: string | null
  promisBoutique?: number | null
  /** Kilos de ce lot emportés au marché, pas encore vendus ni rendus. */
  affecteMarche?: number | null
}

export type MotifIndisponible = 'perime' | 'bloque' | 'delai'
export interface DisponibiliteLot { present: number; marche: number; reserve: number; vendable: number; motif: MotifIndisponible | null }
export interface StockVendable {
  present: number
  perime: number
  sousDelai: number
  bloque: number
  marche: number
  reserve: number
  vendable: number
  /** Euros, sur les seuls lots vendables qui ont un prix. */
  valeur: number
  lotsSansPrix: number
  parLot: Map<number, DisponibiliteLot>
}

const instant = (d: Date | string) => new Date(d).getTime()

export function stockVendable(lots: readonly LotAVendre[], maintenant: Date = new Date()): StockVendable {
  const total: StockVendable = { present: 0, perime: 0, sousDelai: 0, bloque: 0, marche: 0, reserve: 0, vendable: 0, valeur: 0, lotsSansPrix: 0, parLot: new Map() }
  const promis = new Map<string, number>()
  for (const l of lots) if (l.groupeVente && l.promisBoutique) promis.set(l.groupeVente, l.promisBoutique)
  let centimes = 0
  for (const lot of [...lots].sort((a, b) => instant(a.date) - instant(b.date) || a.id - b.id)) {
    const present = quantiteCanonique(resteLotRecolteArbre(lot))
    const refus = indisponibiliteLotVerger(lot, maintenant)
    // Un lot daté après aujourd'hui n'est pas encore là : il se corrige, il ne se compte pas.
    if (present <= 0 || refus === 'avant_production') continue
    const motif = refus === 'perime' ? 'perime' : lot.bloque ? 'bloque' : lot.delaiAvantRecolte ? 'delai' : null
    const attendu = motif || !lot.groupeVente ? 0 : promis.get(lot.groupeVente) ?? 0
    const marche = motif ? 0 : Math.min(present, quantiteCanonique(lot.affecteMarche ?? 0))
    const libre = quantiteCanonique(present - marche)
    const reserve = Math.min(libre, attendu)
    if (reserve > 0) promis.set(lot.groupeVente!, quantiteCanonique(attendu - reserve))
    const vendable = motif ? 0 : quantiteCanonique(libre - reserve)
    total.parLot.set(lot.id, { present, marche, reserve, vendable, motif })
    total.present += present
    total.marche += marche
    total.reserve += reserve
    total.vendable += vendable
    if (motif === 'perime') total.perime += present
    if (motif === 'delai') total.sousDelai += present
    if (motif === 'bloque') total.bloque += present
    if (vendable > 0 && lot.prixKg == null) total.lotsSansPrix += 1
    centimes += arrondiCentimes(vendable * (lot.prixKg ?? 0))
  }
  for (const cle of ['present', 'perime', 'sousDelai', 'bloque', 'marche', 'reserve', 'vendable'] as const) total[cle] = quantiteCanonique(total[cle])
  total.valeur = centimes / 100
  return total
}
