/**
 * Suivi d'un lot, de ses sources à ses destinataires. Module pur : types,
 * soldes et tableur. La lecture est dans `trace.server.ts`.
 */
import { formatNombre } from '@/lib/format-utils'
import type { RefLot } from './blocage'

/**
 * `certain` : la sortie désigne ce lot. `a_verifier` : Gleba a choisi le lot
 * (le plus ancien d'abord : œufs, ruche, commandes de la boutique, sorties de
 * Consommations) ou le lien passe par un produit de la boutique ; ce qui a été
 * remis peut venir d'un autre lot.
 */
export type Lien = 'certain' | 'a_verifier'
export type ClientTrace = { nom: string; email: string | null; telephone: string | null }

export interface LotTrace extends RefLot {
  nom: string
  date: string
  unite: string
  produit: number
  /** Encore sur place, y compris ce qu'une caisse a emporté. */
  restant: number
  /** Part du restant confiée à une caisse de marché. */
  enCaisse: number
  /** Quantité du lot d'origine passée dans celui-ci, ou `null`. */
  utilise: { quantite: number; unite: string } | null
}
export interface SortieTrace {
  cle: string
  /** `type:id` du lot sorti. */
  lot: string
  genre: 'vente' | 'autre'
  canal: string
  reference: string | null
  href: string | null
  date: string
  quantite: number
  unite: string
  client: ClientTrace | null
  lien: Lien
  /** Commande servie mais pas encore remise au client. */
  aRemettre: boolean
}
/** `possible` : la commande porte sur un stock partagé, qu'un autre lot peut servir. */
export interface PreparationTrace { cle: string; lot: string; canal: string; reference: string; href: string; quantite: number | null; unite: string; client: string | null; possible?: boolean }
export interface EvenementBlocage { id: string; type: RefLot['type']; nom: string; date: string; motif: string; auteur: string | null; avecDerives: boolean; leveLe: string | null; motifLevee: string | null; auteurLevee: string | null; lot: RefLot | null }
export interface TraceLot {
  lot: LotTrace
  sources: LotTrace[]
  derives: LotTrace[]
  sorties: SortieTrace[]
  preparations: PreparationTrace[]
  blocages: EvenementBlocage[]
  /** Messages des blocages en cours qui retiennent ces lots, par `type:id`. */
  retenus: Record<string, string>
  /** Ce que Gleba ne sait pas relier, en clair. */
  inconnus: string[]
  /** Le lecteur peut voir les clients (module Comptabilité ouvert). */
  clientsVisibles: boolean
}

const auMillieme = (n: number) => Math.round(n * 1000) / 1000

/** Ce qui est sorti d'un lot, et ce qu'aucune sortie n'explique. */
export function soldeLot(lot: Pick<LotTrace, 'type' | 'id' | 'produit' | 'restant'>, sorties: readonly Pick<SortieTrace, 'lot' | 'genre' | 'quantite'>[], transforme = 0) {
  const siennes = sorties.filter((s) => s.lot === `${lot.type}:${lot.id}`)
  const total = (genre: SortieTrace['genre']) => auMillieme(siennes.filter((s) => s.genre === genre).reduce((n, s) => n + s.quantite, 0))
  const vendu = total('vente'), autres = total('autre')
  return { vendu, autres, transforme: auMillieme(transforme), inexplique: auMillieme(lot.produit - lot.restant - vendu - autres - transforme) }
}

/** Destinataires connus, un par client, avec ce qu'ils ont reçu ; puis les ventes sans nom. */
export function regrouperDestinataires(sorties: readonly SortieTrace[]) {
  const connus = new Map<string, { client: ClientTrace; sorties: SortieTrace[] }>()
  const anonymes: SortieTrace[] = []
  for (const s of sorties) {
    if (s.genre !== 'vente') continue
    if (!s.client) { anonymes.push(s); continue }
    const cle = [s.client.nom, s.client.email ?? '', s.client.telephone ?? ''].join('|').toLowerCase()
    const deja = connus.get(cle)
    if (deja) deja.sorties.push(s)
    else connus.set(cle, { client: s.client, sorties: [s] })
  }
  return { connus: [...connus.values()].sort((a, b) => a.client.nom.localeCompare(b.client.nom, 'fr')), anonymes }
}

const jourFr = (iso: string) => iso.split('-').reverse().join('/')
/** Unités écrites en toutes lettres : « 1 œuf », « 26 pots ». Les symboles (kg, L) ne s'accordent pas. */
const accorder = (q: number, unite: string) => {
  const un = unite.replace(/^bocaux$/, 'bocal').replace(/^(\p{L}{3,})s$/u, '$1')
  return Math.abs(q) < 2 || !/^\p{L}{3,}$/u.test(un) ? un : un.endsWith('al') ? `${un.slice(0, -2)}aux` : `${un}s`
}
export const quantiteTrace = (q: number, unite: string) => `${formatNombre(q, 3)} ${accorder(q, unite)}`

/** Lignes du tableur : ce qui est retenu, à qui c'est parti, puis les ventes sans nom. */
export function lignesExport(t: TraceLot): unknown[][] {
  const lots = [t.lot, ...t.derives], nom = new Map(lots.map((l) => [`${l.type}:${l.id}`, l.nom]))
  const { connus, anonymes } = regrouperDestinataires(t.sorties)
  const lien = (l: Lien) => (l === 'certain' ? 'certain' : 'à vérifier')
  const ligne = (s: SortieTrace) => [jourFr(s.date), nom.get(s.lot) ?? '', s.canal, s.reference ?? '', s.quantite, s.unite, s.aRemettre ? 'à remettre' : 'remis', lien(s.lien)]
  return [
    [`Suivi du lot : ${t.lot.nom}`],
    ...t.blocages.map((b) => [`Bloqué le ${jourFr(b.date)} : ${b.motif}${b.leveLe ? `. Levé le ${jourFr(b.leveLe)} : ${b.motifLevee ?? ''}` : ''}`]),
    [],
    ['Lots concernés', 'Rôle', 'Produit', 'Encore sur place', 'Dont en caisse', 'Unité'],
    ...t.sources.map((l) => [l.nom, 'source', l.produit, l.restant, l.enCaisse, l.unite]),
    [t.lot.nom, 'lot suivi', t.lot.produit, t.lot.restant, t.lot.enCaisse, t.lot.unite],
    ...t.derives.map((l) => [l.nom, 'fabriqué avec ce lot', l.produit, l.restant, l.enCaisse, l.unite]),
    [],
    ['Destinataires connus', 'Courriel', 'Téléphone', 'Date', 'Lot', 'Canal', 'Référence', 'Quantité', 'Unité', 'État', 'Lien avec le lot'],
    ...connus.flatMap((c) => c.sorties.map((s) => [c.client.nom, c.client.email ?? '', c.client.telephone ?? '', ...ligne(s)])),
    [],
    ['Ventes sans nom', 'Date', 'Lot', 'Canal', 'Référence', 'Quantité', 'Unité', 'État', 'Lien avec le lot'],
    ...anonymes.map((s) => ['', ...ligne(s)]),
    [],
    ['Préparations ouvertes', 'Lot', 'Canal', 'Quantité', 'Unité', 'Client', 'Lien avec le lot'],
    ...t.preparations.map((p) => [p.reference, nom.get(p.lot) ?? '', p.canal, p.quantite ?? '', p.unite, p.client ?? '', lien(p.possible ? 'a_verifier' : 'certain')]),
    ...(t.inconnus.length ? [[], ['Ce que Gleba ne sait pas relier'], ...t.inconnus.map((i) => [i])] : []),
  ]
}
