/**
 * Commandes promises contre récoltes attendues, semaine par semaine (#14).
 *
 * Pour chaque produit et chaque unité (des bottes ne couvrent pas des kilos),
 * en avançant de semaine en semaine :
 *   - la récolte prévue de la semaine, et le stock pour la semaine en cours,
 *     couvrent d'abord les commandes de cette semaine ;
 *   - ce qui reste passe à la semaine suivante, mais la réponse n'est alors
 *     qu'un « si ça se garde » : des carottes attendent, une salade non, et
 *     Gleba ne connaît pas la durée de garde.
 *
 * Module PUR, partagé par le serveur et les tests.
 */
import type { UniteQuantite } from '@/lib/recolte/projection'

/** Semaine désignée par son lundi, « AAAA-MM-JJ ». */
export type Lundi = string

export type Quantite = { especeId: string; unite: UniteQuantite; quantite: number }
export type Engagement = Quantite & { lundi: Lundi; confirmee: boolean }
export type Apport = Quantite & { lundi: Lundi }

/** `couvert` ; `si_garde` : avec le surplus des semaines d'avant ; `manque`. */
export type Verdict = 'couvert' | 'si_garde' | 'manque'

export type BesoinSemaine = {
  especeId: string
  unite: UniteQuantite
  commande: number
  /** Part de `commande` pas encore confirmée par le client. */
  aConfirmer: number
  /** Récolte prévue cette semaine. */
  prevu: number
  /** Stock du moment, compté dans la semaine en cours seulement. */
  stock: number
  /** Surplus des semaines d'avant. */
  garde: number
  manque: number
  verdict: Verdict
}

const JOUR_MS = 86_400_000

export function lundiDe(jour: string): Lundi {
  const date = new Date(`${jour}T00:00:00Z`)
  return new Date(date.getTime() - ((date.getUTCDay() + 6) % 7) * JOUR_MS).toISOString().slice(0, 10)
}

/** Lundi de la semaine ISO `semaine` de l'année ISO `annee` (la semaine 1 contient le 4 janvier). */
export function lundiDeSemaineIso(annee: number, semaine: number): Lundi {
  const premier = Date.parse(`${lundiDe(`${annee}-01-04`)}T00:00:00Z`)
  return new Date(premier + (semaine - 1) * 7 * JOUR_MS).toISOString().slice(0, 10)
}

/** Année ISO d'une semaine : celle de son jeudi. */
export const anneeIso = (lundi: Lundi): number =>
  new Date(Date.parse(`${lundi}T00:00:00Z`) + 3 * JOUR_MS).getUTCFullYear()

/**
 * Une récolte étalée (tomates de juillet à septembre) se répartit à parts égales
 * entre ses semaines : rangée d'un bloc dans la première, elle promettait en
 * juillet ce qui ne se cueille qu'en septembre. `fin` : dernier jour de récolte.
 */
export function etalerRecolte(recolte: Apport, fin: string | null): Apport[] {
  const debut = Date.parse(`${recolte.lundi}T00:00:00Z`)
  const semaines = fin ? Math.round((Date.parse(`${lundiDe(fin)}T00:00:00Z`) - debut) / (7 * JOUR_MS)) + 1 : 1
  // Une fin saisie avant le début, ou des années plus tard, ne répartit rien.
  if (semaines <= 1 || semaines > 104) return [recolte]
  return Array.from({ length: semaines }, (_, i) => ({
    ...recolte,
    quantite: recolte.quantite / semaines,
    lundi: new Date(debut + i * 7 * JOUR_MS).toISOString().slice(0, 10),
  }))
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

/**
 * Besoins de chaque semaine qui porte une commande, dans l'ordre du temps. Une
 * commande en retard pèse sur la semaine en cours ; une récolte prévue dans une
 * semaine passée n'est plus comptée : si elle a eu lieu, elle est en stock.
 */
export function besoinsParSemaine(
  engagements: readonly Engagement[],
  apports: readonly Apport[],
  stocks: readonly Quantite[],
  semaineEnCours: Lundi,
): Map<Lundi, BesoinSemaine[]> {
  const produits = new Map<string, { especeId: string; unite: UniteQuantite; demandes: Map<Lundi, { total: number; aConfirmer: number }>; prevus: Map<Lundi, number>; stock: number }>()
  for (const e of engagements) {
    if (!(e.quantite > 0)) continue
    const lundi = e.lundi < semaineEnCours ? semaineEnCours : e.lundi
    const produit = produits.get(cle(e)) ?? { especeId: e.especeId, unite: e.unite, demandes: new Map(), prevus: new Map(), stock: 0 }
    produits.set(cle(e), produit)
    const demande = produit.demandes.get(lundi) ?? { total: 0, aConfirmer: 0 }
    demande.total += e.quantite
    if (!e.confirmee) demande.aConfirmer += e.quantite
    produit.demandes.set(lundi, demande)
  }
  // Un produit que personne n'a commandé n'intéresse pas cet écran.
  for (const a of apports) {
    if (a.lundi < semaineEnCours) continue
    const produit = produits.get(cle(a))
    if (produit) produit.prevus.set(a.lundi, (produit.prevus.get(a.lundi) ?? 0) + a.quantite)
  }
  for (const s of stocks) {
    const produit = produits.get(cle(s))
    if (produit) produit.stock += s.quantite
  }

  const semaines = new Map<Lundi, BesoinSemaine[]>()
  for (const produit of produits.values()) {
    let garde = 0
    const lundis = [...new Set([semaineEnCours, ...produit.demandes.keys(), ...produit.prevus.keys()])].sort()
    for (const lundi of lundis) {
      const demande = produit.demandes.get(lundi)
      const prevu = produit.prevus.get(lundi) ?? 0
      const stock = lundi === semaineEnCours ? produit.stock : 0
      const total = demande?.total ?? 0
      const { unite } = produit
      const manque = manquant(total - prevu - stock - garde, unite)
      if (demande) {
        const besoin: BesoinSemaine = {
          especeId: produit.especeId,
          unite,
          commande: auGramme(total),
          aConfirmer: auGramme(demande.aConfirmer),
          prevu: servable(prevu, unite),
          stock: servable(stock, unite),
          garde: servable(garde, unite),
          manque,
          verdict: manque > 0 ? 'manque' : manquant(total - prevu - stock, unite) > 0 ? 'si_garde' : 'couvert',
        }
        semaines.set(lundi, [...(semaines.get(lundi) ?? []), besoin])
      }
      garde = Math.max(0, garde + prevu + stock - total)
    }
  }
  return new Map([...semaines].sort(([a], [b]) => (a < b ? -1 : 1)))
}
