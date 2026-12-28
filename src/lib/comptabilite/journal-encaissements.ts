/**
 * Journal des encaissements (évolution E62) : ce que la ferme a reçu, au jour
 * où l'argent a bougé, pièce par pièce.
 *
 * Le relevé sert à préparer le micro-BA avec le comptable. Il ne calcule aucune
 * assiette fiscale : il montre des mouvements et dit ce qui reste incertain.
 *
 * Trois degrés de certitude, jamais additionnés sans le dire :
 * - `detaille` : un règlement daté est noté sur la pièce ;
 * - `declare` : la pièce est pointée payée, avec son mode ; le jour retenu est
 *   le sien (celui du paiement pour une facture) ;
 * - `a_qualifier` : il manque de quoi l'affirmer (mode, jour, remboursement).
 *
 * Module pur : montants en centimes entiers, dates en `AAAA-MM-JJ`.
 */
import { MODULES_COMPTA, MODULE_COMPTA_LABELS, type ModuleCompta } from './modules'
import type { Devise } from '@/lib/territoires'

export const NATURES_MOUVEMENT = { encaissement: 'Encaissement', acompte: 'Acompte', remboursement: 'Remboursement', rejet: 'Paiement rejeté' } as const
export type NatureMouvement = keyof typeof NATURES_MOUVEMENT
export const CERTITUDES = { detaille: 'Règlement noté', declare: 'Pointé payé', a_qualifier: 'À qualifier' } as const
export type Certitude = keyof typeof CERTITUDES
export const RAPPROCHEMENTS = { rapproche: 'Rapproché', a_rapprocher: 'À rapprocher', caisse: 'Espèces, en caisse', sans_detail: 'Sans règlement noté' } as const
export type Rapprochement = keyof typeof RAPPROCHEMENTS
/** `presumee` : aucun taux n'a été saisi, Gleba l'a déduit de la nature du produit. */
export const ETATS_TAXE = { connue: 'Connue', presumee: 'Présumée', inconnue: 'À préciser' } as const
export type EtatTaxe = keyof typeof ETATS_TAXE

export interface PartMouvement { module: ModuleCompta; ttc: number; taxe: number | null }

export interface MouvementRecette {
  id: string
  jour: string
  nature: NatureMouvement
  certitude: Certitude
  /** Ce qui manque, quand `certitude` vaut `a_qualifier`. */
  motif: string | null
  piece: string
  jourPiece: string | null
  origine: string
  libelle: string
  client: string | null
  mode: string | null
  /** `null` : devise historique inconnue. */
  monnaie: Devise | null
  ttc: number
  taxe: number | null
  etatTaxe: EtatTaxe
  ateliers: PartMouvement[]
  rapprochement: Rapprochement
  /** Compte et ligne du relevé, quand le mouvement est rapproché. */
  banque: string | null
}

/** Ce qu'une pièce dit d'elle-même ; montants TTC et taxe de toute la pièce. */
export interface PieceReglee {
  ttc: number
  taxe: number | null
  etatTaxe: EtatTaxe
  /** `taxe` : celle des lignes de l'atelier. Absente, la taxe de la pièce suit les montants. */
  ateliers: ReadonlyArray<{ module: ModuleCompta; montant: number; taxe?: number }>
  /** Plus petite somme de la monnaie, en centimes : 100 pour le franc CFP. */
  unite?: number
}

/** Répartit `total` au prorata de `poids`, au centime ou à l'unité donnée : le reste va aux plus grands restes. */
export function repartirCentimes(total: number, poids: readonly number[], unite = 1): number[] {
  if (unite !== 1 && total % unite === 0) return repartirCentimes(total / unite, poids).map((p) => p * unite)
  const somme = poids.reduce((n, p) => n + p, 0)
  if (!poids.length) return []
  if (somme === 0) return poids.map((_, i) => (i === 0 ? total : 0))
  const exacts = poids.map((p) => (total * p) / somme)
  const parts = exacts.map((x) => Math.trunc(x))
  let reste = total - parts.reduce((n, p) => n + p, 0)
  const pas = Math.sign(reste)
  const ordre = exacts.map((x, i) => [Math.abs(x - Math.trunc(x)), i] as const).sort((a, b) => b[0] - a[0] || a[1] - b[1])
  for (let k = 0; reste !== 0; k++, reste -= pas) parts[ordre[k % ordre.length][1]] += pas
  return parts
}

/** Part cumulée d'un montant de la pièce quand `recu` centimes sont entrés sur `ttc`. */
const cumul = (montant: number, recu: number, ttc: number, unite: number) => (ttc === 0 ? 0 : Math.round((montant * recu) / ttc / unite) * unite)

/**
 * Taxe et part de chaque atelier dans les mouvements successifs d'une pièce.
 *
 * Chaque mouvement vaut l'écart entre deux cumuls : une vente de 105,50 €
 * réglée en trois fois rend exactement ses 5,50 € de taxe et la part de chaque
 * atelier, quel que soit le nombre de versements. Un remboursement reprend sa
 * part de la même façon. La taxe d'un atelier est celle de ses lignes : du 5,5 %
 * et du 20 % sur la même facture ne se mélangent pas.
 */
export function repartirMouvements(piece: PieceReglee, montants: readonly number[]): Array<{ taxe: number | null; ateliers: PartMouvement[] }> {
  const parts = piece.ateliers.length ? piece.ateliers : [{ module: 'autre' as ModuleCompta, montant: piece.ttc }]
  const poids = parts.map((p) => p.montant), unite = piece.unite ?? 1
  const poidsTaxe = parts.every((p) => p.taxe !== undefined) && parts.some((p) => p.taxe !== 0) ? parts.map((p) => p.taxe!) : poids
  let recu = 0
  return montants.map((ttc) => {
    const avant = recu
    recu += ttc
    const ecarts = (debut: number, fin: number, selon: readonly number[]) => { const a = repartirCentimes(debut, selon, unite); return repartirCentimes(fin, selon, unite).map((v, i) => v - a[i]) }
    const taxeAvant = piece.taxe === null || (piece.ttc === 0 && piece.taxe !== 0) ? null : cumul(piece.taxe, avant, piece.ttc, unite)
    const taxeApres = taxeAvant === null ? null : cumul(piece.taxe!, recu, piece.ttc, unite), taxe = taxeAvant === null ? null : taxeApres! - taxeAvant
    const ttcs = ecarts(avant, recu, poids), taxes = taxeAvant === null ? null : ecarts(taxeAvant, taxeApres!, poidsTaxe)
    return { taxe, ateliers: parts.map((p, i) => ({ module: p.module, ttc: ttcs[i], taxe: taxes ? taxes[i] : null })).filter((p) => p.ttc !== 0 || !!p.taxe || parts.length === 1) }
  })
}

/** Ne garde d'un mouvement que ce qui revient à un atelier ; `null` s'il n'y est pour rien. */
export function partAtelier(m: MouvementRecette, module: ModuleCompta | null): MouvementRecette | null {
  if (!module) return m
  const part = m.ateliers.find((a) => a.module === module)
  return part ? { ...m, ttc: part.ttc, taxe: part.taxe, ateliers: [part] } : null
}

export interface SousTotal { cle: string; libelle: string; nombre: number; ttc: number; taxe: number; /** TTC des mouvements dont la taxe n'est pas connue : ils ne sont pas dans `ht`. */ ttcSansTaxe: number; ht: number }
export interface TotauxDevise {
  monnaie: Devise | null
  /** Encaissements et acomptes, moins remboursements et rejets, hors mouvements à qualifier. */
  recu: SousTotal
  encaisse: number
  rendu: number
  aQualifier: SousTotal
  parAtelier: SousTotal[]
  parMode: SousTotal[]
  parMois: SousTotal[]
  parNature: SousTotal[]
}

const vide = (cle: string, libelle: string): SousTotal => ({ cle, libelle, nombre: 0, ttc: 0, taxe: 0, ttcSansTaxe: 0, ht: 0 })
function ajouter(t: SousTotal, ttc: number, taxe: number | null) {
  t.nombre++
  t.ttc += ttc
  if (taxe === null) t.ttcSansTaxe += ttc
  else { t.taxe += taxe; t.ht += ttc - taxe }
}

/** Sous-totaux, une devise après l'autre. Les mouvements à qualifier n'entrent que dans leur propre total. */
export function totaliser(mouvements: readonly MouvementRecette[]): TotauxDevise[] {
  const groupes = new Map<Devise | null, MouvementRecette[]>()
  for (const m of mouvements) groupes.set(m.monnaie, [...(groupes.get(m.monnaie) ?? []), m])
  const rang = (d: Devise | null) => (d === 'EUR' ? 0 : d === 'XPF' ? 1 : 2)
  return [...groupes].sort(([a], [b]) => rang(a) - rang(b)).map(([monnaie, lignes]) => {
    const recu = vide('recu', 'Reçu'), aQualifier = vide('a_qualifier', CERTITUDES.a_qualifier)
    const ateliers = new Map<string, SousTotal>(), modes = new Map<string, SousTotal>(), mois = new Map<string, SousTotal>(), natures = new Map<string, SousTotal>()
    const poser = (index: Map<string, SousTotal>, cle: string, libelle: string, ttc: number, taxe: number | null) => {
      const t = index.get(cle) ?? vide(cle, libelle)
      index.set(cle, t)
      ajouter(t, ttc, taxe)
    }
    let encaisse = 0, rendu = 0
    for (const m of lignes) {
      if (m.certitude === 'a_qualifier') { ajouter(aQualifier, m.ttc, m.taxe); continue }
      ajouter(recu, m.ttc, m.taxe)
      if (m.ttc >= 0) encaisse += m.ttc
      else rendu -= m.ttc
      for (const a of m.ateliers) poser(ateliers, a.module, MODULE_COMPTA_LABELS[a.module], a.ttc, a.taxe)
      poser(modes, m.mode ?? '', m.mode ?? 'Mode non noté', m.ttc, m.taxe)
      poser(mois, m.jour.slice(0, 7), m.jour.slice(0, 7), m.ttc, m.taxe)
      poser(natures, m.nature, NATURES_MOUVEMENT[m.nature], m.ttc, m.taxe)
    }
    const ordreNatures = Object.keys(NATURES_MOUVEMENT)
    return {
      monnaie, recu, encaisse, rendu, aQualifier,
      parAtelier: MODULES_COMPTA.flatMap((k) => ateliers.get(k) ?? []),
      parMode: [...modes.values()].sort((a, b) => b.ttc - a.ttc || a.libelle.localeCompare(b.libelle, 'fr')),
      parMois: [...mois.values()].sort((a, b) => a.cle.localeCompare(b.cle)),
      parNature: [...natures.values()].sort((a, b) => ordreNatures.indexOf(a.cle) - ordreNatures.indexOf(b.cle)),
    }
  })
}
