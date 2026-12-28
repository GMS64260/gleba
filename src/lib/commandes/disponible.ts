/**
 * Ce qui servira chaque commande, au jour promis (#14, évolution du 2026-12-27).
 *
 * Le bilan se faisait à la semaine : deux lots périmés le 28 couvraient encore
 * une livraison du 29. Ici, pour chaque produit et chaque unité, les commandes
 * confirmées se servent d'abord, dans l'ordre des livraisons, puis celles à
 * confirmer, qui restent une hypothèse. Chacune prend, dans l'ordre :
 *   1. les lots mis de côté pour elle ;
 *   2. les lots qui se vendent encore ce jour-là, le plus proche de sa date d'abord ;
 *   3. la récolte prévue la semaine de la livraison ;
 *   4. les lots sans date de péremption : Gleba ne sait pas s'ils se garderont ;
 *   5. ce qui reste des récoltes prévues les semaines d'avant, même réserve.
 * Aujourd'hui, un lot sans date est là : la question de sa garde ne se pose pas.
 *
 * Module PUR, partagé par le serveur et les tests.
 */
import type { UniteQuantite } from '@/lib/recolte/projection'
import { lundiDe, type Apport, type Lundi } from './couverture'

export type LotEnStock = {
  id: number
  especeId: string
  unite: UniteQuantite
  /** Reste du lot, net de ce que d'autres canaux ont promis. */
  libre: number
  /** Dernier jour de vente, « AAAA-MM-JJ » ; `null` : durée de garde inconnue. */
  jusquAu: string | null
}
export type DemandeDatee = {
  especeId: string
  unite: UniteQuantite
  quantite: number
  jour: string
  confirmee: boolean
  /** Lots mis de côté pour cette commande. */
  lots: { id: number; quantite: number }[]
}
/** `verifier` : couvert, mais par une marchandise dont la garde est inconnue. `hypothese` : seules les commandes à confirmer manqueraient. */
export type Verdict = 'couvert' | 'verifier' | 'hypothese' | 'manque'
export type BesoinJour = {
  especeId: string
  unite: UniteQuantite
  jour: string
  confirme: number
  aConfirmer: number
  stock: number
  recolte: number
  sansDate: number
  garde: number
  /** Encore en stock, mais plus vendable au jour de la livraison. */
  perime: { quantite: number; jusquAu: string } | null
  /** Pour les commandes confirmées. */
  manque: number
  /** En plus, si les commandes à confirmer se confirment. */
  manqueSiConfirme: number
  verdict: Verdict
}

/** Poussière des calculs en virgule flottante. */
const POUSSIERE = 1e-6
/** Au gramme pour un poids, comme la commande et le stock : au centième, il manquait 4 g sous « Couvert ». */
const auGramme = (n: number) => Math.round(n * 1000) / 1000
/** Ce qu'on peut servir : une demi-salade prévue n'en fait pas une. */
const servable = (n: number, unite: UniteQuantite) => (unite === 'kg' ? auGramme(n) : Math.floor(n + POUSSIERE))
/** Ce qui manque : pour une demi-salade, il en faut une de plus. */
const manquant = (n: number, unite: UniteQuantite) => Math.max(0, unite === 'kg' ? auGramme(n) : Math.ceil(n - POUSSIERE))
const cle = (q: { especeId: string; unite: string }) => `${q.unite}|${q.especeId}`

/** Besoins de chaque jour de livraison, dans l'ordre du temps. Une commande en retard pèse sur aujourd'hui. */
export function disponibleParJour(
  demandes: readonly DemandeDatee[],
  lots: readonly LotEnStock[],
  apports: readonly Apport[],
  aujourdhui: string,
): BesoinJour[] {
  const enCours = lundiDe(aujourdhui)
  const besoins = new Map<string, BesoinJour>()
  const produits = new Map<string, DemandeDatee[]>()
  for (const d of demandes) {
    if (!(d.quantite > 0)) continue
    produits.set(cle(d), [...(produits.get(cle(d)) ?? []), { ...d, jour: d.jour < aujourdhui ? aujourdhui : d.jour }])
  }
  for (const [produit, siennes] of produits) {
    const stock = lots.filter((l) => cle(l) === produit).map((l) => ({ ...l, reste: Math.max(0, l.libre) }))
    // Une récolte prévue dans une semaine passée n'est plus comptée : si elle a eu lieu, elle est en stock.
    const recoltes = new Map<Lundi, number>()
    for (const a of apports) if (cle(a) === produit && a.lundi >= enCours) recoltes.set(a.lundi, (recoltes.get(a.lundi) ?? 0) + a.quantite)

    const ordre = [...siennes].sort((a, b) => Number(b.confirmee) - Number(a.confirmee) || (a.jour < b.jour ? -1 : a.jour > b.jour ? 1 : 0))
    // Mis de côté d'abord, pour tout le monde : une autre commande ne prend pas ce lot.
    const reserves = ordre.map((d) => {
      let voulu = d.quantite
      return d.lots.flatMap(({ id, quantite }) => {
        const lot = stock.find((l) => l.id === id)
        // Périmé avant la livraison (commande reportée) : il revient aux autres.
        const pris = lot && (lot.jusquAu === null || lot.jusquAu >= d.jour) ? Math.min(lot.reste, quantite, voulu) : 0
        if (!lot || pris <= 0) return []
        lot.reste -= pris
        voulu -= pris
        return [pris]
      })
    })

    ordre.forEach((d, i) => {
      const lundi = lundiDe(d.jour)
      const seVend = (l: { jusquAu: string | null }) => l.jusquAu !== null && l.jusquAu >= d.jour
      let voulu = d.quantite
      const pris = { stock: 0, recolte: 0, sansDate: 0, garde: 0 }
      const prendreAuStock = (source: 'stock' | 'sansDate', candidats: typeof stock) => {
        for (const lot of candidats) {
          const part = Math.min(voulu, lot.reste)
          lot.reste -= part
          voulu -= part
          pris[source] += part
        }
      }
      const prendreARecolter = (source: 'recolte' | 'garde', semaine: Lundi) => {
        const part = Math.min(voulu, recoltes.get(semaine) ?? 0)
        recoltes.set(semaine, (recoltes.get(semaine) ?? 0) - part)
        voulu -= part
        pris[source] += part
      }
      for (const part of reserves[i]) {
        voulu -= part
        pris.stock += part
      }
      const dates = stock.filter(seVend).sort((a, b) => (a.jusquAu! < b.jusquAu! ? -1 : 1))
      const sansDate = stock.filter((l) => l.jusquAu === null)
      prendreAuStock('stock', d.jour === aujourdhui ? [...dates, ...sansDate] : dates)
      prendreARecolter('recolte', lundi)
      prendreAuStock('sansDate', sansDate)
      for (const semaine of [...recoltes.keys()].filter((s) => s < lundi).sort()) prendreARecolter('garde', semaine)

      const id = `${d.jour}|${produit}`
      const b = besoins.get(id) ?? { especeId: d.especeId, unite: d.unite, jour: d.jour, confirme: 0, aConfirmer: 0, stock: 0, recolte: 0, sansDate: 0, garde: 0, perime: null, manque: 0, manqueSiConfirme: 0, verdict: 'couvert' as Verdict }
      b[d.confirmee ? 'confirme' : 'aConfirmer'] += d.quantite
      b[d.confirmee ? 'manque' : 'manqueSiConfirme'] += voulu
      for (const source of ['stock', 'recolte', 'sansDate', 'garde'] as const) b[source] += pris[source]
      if (!b.perime) {
        const passes = stock.filter((l) => l.jusquAu !== null && l.jusquAu < d.jour && l.reste > POUSSIERE)
        if (passes.length) b.perime = { quantite: servable(passes.reduce((s, l) => s + l.reste, 0), d.unite), jusquAu: passes.map((l) => l.jusquAu!).sort().at(-1)! }
      }
      besoins.set(id, b)
    })
  }
  return [...besoins.values()]
    .map((b): BesoinJour => {
      const { unite } = b
      const manque = manquant(b.manque, unite)
      const manqueSiConfirme = Math.max(0, manquant(b.manque + b.manqueSiConfirme, unite) - manque)
      return {
        ...b,
        confirme: auGramme(b.confirme),
        aConfirmer: auGramme(b.aConfirmer),
        stock: servable(b.stock, unite),
        recolte: servable(b.recolte, unite),
        sansDate: servable(b.sansDate, unite),
        garde: servable(b.garde, unite),
        manque,
        manqueSiConfirme,
        verdict: manque > 0 ? 'manque' : manqueSiConfirme > 0 ? 'hypothese' : b.sansDate + b.garde > POUSSIERE ? 'verifier' : 'couvert',
      }
    })
    .sort((a, b) => (a.jour < b.jour ? -1 : a.jour > b.jour ? 1 : 0))
}
