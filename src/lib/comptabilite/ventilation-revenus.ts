/**
 * Ventilation des revenus par module, calculée sur les MÊMES écritures que le
 * total comptable (`getKpiCompta`, src/lib/kpi/compta.ts) : les ventes
 * (`VenteManuelle` : saisies, miroirs automatiques des modules, ventes
 * boutique) et les factures émises ou payées, avoirs déduits.
 *
 * Ticket cmvflua2x (QA 2026-10-19) : le Compte de résultat ventilait les
 * revenus en relisant les tables métier brutes (ventes d'élevage, récoltes,
 * bois…) pendant que la carte Revenus additionnait ventes et factures. Une
 * facture saisie dans Factures sans vente métier n'entrait dans aucun module,
 * un avoir non plus, et une vente datée après le jour entrait dans les modules
 * sans entrer dans le total : un écart que le bandeau ne savait pas expliquer.
 * Les modules se calculent désormais sur les lignes du total, si bien que
 * leur somme EST le total, au centime.
 */

import { MODULES_COMPTA, bucketModuleCompta, ventilationVide, type ModuleCompta } from './modules'
import { repartirAvoirSurOrigine, type MontantAuTaux } from './repartition-avoir'

/** Part d'un atelier dans une vente ou une facture. */
export interface PartAtelier { module: ModuleCompta; montant: number }

/** Une vente comptée au total des revenus (une ligne `VenteManuelle`). */
export interface VenteAVentiler {
  montant: number
  module?: string | null
  categorie?: string | null
  /** Vente de plusieurs produits : part de chaque atelier d'où ils viennent, de somme `montant` (`ventes-en-ligne.ts`). */
  ateliers?: readonly PartAtelier[]
}

/** Ventes métier portées par une facture (comptes de ses relations). */
export interface VentesPorteesParFacture {
  ventesProduits?: number
  abattages?: number
  recoltesArbres?: number
  productionsBois?: number
  /** Récoltes du potager (`Recolte.factureId`, sans relation Prisma). */
  recoltes?: number
  commandesBoutique?: number
}

/** Une facture comptée au total des revenus. */
export interface FactureAVentiler {
  type: string
  totalTTC: number
  /**
   * Module de la vente métier que la facture porte, ou de ses lignes prises
   * dans les stocks (le plus fort s'il y en a plusieurs) ; pour un avoir, celui
   * de sa facture d'origine. `null` : facture saisie à la main, sans vente.
   */
  moduleSource: ModuleCompta | null
  /** Pièce de plusieurs ateliers : la part signée de chacun (`partsFacture`). */
  ateliers?: readonly PartAtelier[]
}

/** D'où vient le total : la somme des quatre rubriques est le total. */
export interface CompositionRevenus {
  /** Ventes saisies, miroirs automatiques et ventes boutique. */
  ventes: number
  /** Factures portant une vente métier (élevage, verger, potager, boutique). */
  facturesRattachees: number
  /** Factures saisies dans Factures sans vente métier : rangées en « Autre ». */
  facturesSansVente: number
  /** Avoirs (négatifs), déduits du module de leur facture d'origine. */
  avoirs: number
}

export interface VentilationRevenus {
  /** Total des revenus, au centime. */
  total: number
  /** Revenus par module ; leur somme est exactement `total`. */
  parModule: Record<ModuleCompta, number>
  composition: CompositionRevenus
}

function round2(n: number): number {
  return Math.round(n * 100) / 100
}

/**
 * Module d'une vente : son module métier quand il est connu ; sinon (boutique,
 * « general », ancienne saisie sans module) les légumes vont au maraîchage et
 * le reste en « Autre », comme le faisait la ventilation précédente.
 */
export function moduleDeVente(vente: Pick<VenteAVentiler, 'module' | 'categorie'>): ModuleCompta {
  const moduleMetier = bucketModuleCompta(vente.module)
  if (moduleMetier !== 'autre') return moduleMetier
  return (vente.categorie ?? '').trim().toLowerCase() === 'legumes' ? 'potager' : 'autre'
}

/** Ateliers d'une vente et leur part : un seul, sauf pour un panier qui en mêle plusieurs. */
export function ateliersDeVente(vente: VenteAVentiler): readonly PartAtelier[] {
  return vente.ateliers?.length ? vente.ateliers : [{ module: moduleDeVente(vente), montant: Number(vente.montant) || 0 }]
}

/** Ateliers d'une facture et leur part, négative pour un avoir : même lecture que `ateliersDeVente`. */
export function ateliersDeFacture(facture: FactureAVentiler): readonly PartAtelier[] {
  if (facture.ateliers?.length) return facture.ateliers
  return [{ module: facture.moduleSource ?? 'autre', montant: (facture.type === 'avoir' ? -1 : 1) * (Number(facture.totalTTC) || 0) }]
}

/** Atelier le plus fort, celui qu'on affiche quand il n'en faut qu'un. */
export function atelierPrincipal(parts: readonly PartAtelier[]): ModuleCompta | undefined {
  return [...parts].sort((a, b) => Math.abs(b.montant) - Math.abs(a.montant))[0]?.module
}

/**
 * Part signée de chaque atelier dans une facture qui en mêle plusieurs, de
 * somme exactement égale à la pièce (FB-T6US3I). Vide quand toutes les lignes
 * viennent du même atelier. Un avoir rend à chacun sa part des lignes de la
 * facture corrigée, au même taux (`repartition-avoir.ts`) : `lignes` sont alors
 * celles de cette facture, `precedents` les avoirs émis avant lui sur elle.
 */
export function partsFacture(
  piece: { type: string; totalTTC: number; lignes: ReadonlyArray<MontantAuTaux> },
  lignes: ReadonlyArray<MontantAuTaux & { atelier: ModuleCompta }>,
  precedents: Parameters<typeof repartirAvoirSurOrigine>[2] = [],
): PartAtelier[] {
  if (new Set(lignes.map((l) => l.atelier)).size < 2) return []
  const avoir = piece.type === 'avoir'
  const montants = avoir ? repartirAvoirSurOrigine(piece, lignes, precedents) : lignes.map((l) => Number(l.montantTTC) || 0)
  const parModule = ventilationVide()
  lignes.forEach((l, i) => { parModule[l.atelier] += montants[i] })
  // Lignes sans aucun montant (pièce offerte) : rien à partager.
  if (MODULES_COMPTA.every((m) => parModule[m] === 0)) return []
  const parts = arrondirEnConservantLeTotal(parModule, MODULES_COMPTA, round2(Number(piece.totalTTC) || 0))
  return MODULES_COMPTA.flatMap((module) => (parts[module] ? [{ module, montant: (avoir ? -1 : 1) * parts[module] }] : []))
}

/** Module de la vente métier portée par une facture, `null` si elle n'en porte aucune. */
export function moduleDesVentesPortees(ventes: VentesPorteesParFacture): ModuleCompta | null {
  if ((ventes.ventesProduits ?? 0) > 0 || (ventes.abattages ?? 0) > 0) return 'elevage'
  if ((ventes.recoltesArbres ?? 0) > 0 || (ventes.productionsBois ?? 0) > 0) return 'verger'
  if ((ventes.recoltes ?? 0) > 0) return 'potager'
  if ((ventes.commandesBoutique ?? 0) > 0) return bucketModuleCompta('boutique')
  return null
}

/**
 * Arrondit chaque poste au centime en reportant le reste d'arrondi sur le
 * poste le plus fort : la somme des postes affichés égale le total arrondi.
 */
function arrondirEnConservantLeTotal<K extends string>(valeurs: Record<K, number>, cles: readonly K[], total: number): Record<K, number> {
  const out = {} as Record<K, number>
  for (const k of cles) out[k] = round2(valeurs[k])
  const reste = round2(total - cles.reduce((s, k) => s + out[k], 0))
  if (reste !== 0 && cles.length > 0) {
    const plusFort = cles.reduce((a, b) => (Math.abs(valeurs[b]) > Math.abs(valeurs[a]) ? b : a))
    out[plusFort] = round2(out[plusFort] + reste)
  }
  return out
}

const RUBRIQUES = ['ventes', 'facturesRattachees', 'facturesSansVente', 'avoirs'] as const

/**
 * Ventile les revenus par module. Invariant : Σ `parModule` = Σ `composition`
 * = `total` = Σ ventes + Σ factures − Σ avoirs (au centime).
 */
export function ventilerRevenus(ventes: readonly VenteAVentiler[], factures: readonly FactureAVentiler[]): VentilationRevenus {
  const parModule = ventilationVide()
  const composition: CompositionRevenus = { ventes: 0, facturesRattachees: 0, facturesSansVente: 0, avoirs: 0 }

  for (const v of ventes) {
    for (const part of ateliersDeVente(v)) parModule[part.module] += part.montant
    composition.ventes += Number(v.montant) || 0
  }
  for (const f of factures) {
    const estAvoir = f.type === 'avoir'
    const montant = (estAvoir ? -1 : 1) * (Number(f.totalTTC) || 0)
    for (const part of ateliersDeFacture(f)) parModule[part.module] += part.montant
    if (estAvoir) composition.avoirs += montant
    else if (f.moduleSource) composition.facturesRattachees += montant
    else composition.facturesSansVente += montant
  }

  const total = round2(MODULES_COMPTA.reduce((s, k) => s + parModule[k], 0))
  return {
    total,
    parModule: arrondirEnConservantLeTotal(parModule, MODULES_COMPTA, total),
    composition: arrondirEnConservantLeTotal(composition, RUBRIQUES, total),
  }
}

/** Devise d'un groupe de revenus ; `null` : devise historique non déterminable. */
export type MonnaieRevenu = 'EUR' | 'XPF' | null

/** Revenus d'une seule devise, ventilés par module comme `ventilerRevenus`. */
export interface VentilationRevenusDevise extends VentilationRevenus {
  monnaie: MonnaieRevenu
  /** Nombre d'écritures (ventes et pièces) de ce groupe. */
  count: number
}

/**
 * Ventile les revenus par devise PUIS par module, sans jamais additionner
 * deux devises ni réétiqueter une pièce avec la devise courante de la ferme
 * (ADV dev-170 : une facture et son avoir en EUR sur une ferme passée en XPF
 * s'affichaient « Total 53 F »). Chaque devise garde l'invariant de
 * `ventilerRevenus` : Σ parModule = total. Ordre stable : EUR, XPF, inconnue.
 * Sans aucune écriture, un seul groupe à zéro dans `deviseVide`.
 */
export function ventilerRevenusParDevise<V extends VenteAVentiler, F extends FactureAVentiler>(
  ventes: readonly V[],
  factures: readonly F[],
  monnaieVente: (v: V) => MonnaieRevenu,
  monnaieFacture: (f: F) => MonnaieRevenu,
  deviseVide: MonnaieRevenu,
): VentilationRevenusDevise[] {
  const groupes = new Map<MonnaieRevenu, { ventes: V[]; factures: F[] }>()
  const groupe = (m: MonnaieRevenu) => {
    let g = groupes.get(m)
    if (!g) groupes.set(m, (g = { ventes: [], factures: [] }))
    return g
  }
  for (const v of ventes) groupe(monnaieVente(v)).ventes.push(v)
  for (const f of factures) groupe(monnaieFacture(f)).factures.push(f)
  if (groupes.size === 0) groupe(deviseVide)
  const rang = (m: MonnaieRevenu) => (m === 'EUR' ? 0 : m === 'XPF' ? 1 : 2)
  return [...groupes]
    .sort(([a], [b]) => rang(a) - rang(b))
    .map(([monnaie, g]) => ({ monnaie, count: g.ventes.length + g.factures.length, ...ventilerRevenus(g.ventes, g.factures) }))
}
