/**
 * D'où vient une recette de l'élevage ? (évolution « marge par atelier »)
 * La vente dit parfois l'animal ou le lot ; sinon la production notée avant elle
 * désigne l'espèce. Une seule espèce possible : la recette lui revient. Plusieurs :
 * une proposition au prorata, comptée à part tant que personne ne l'a validée.
 * Module pur ; lecture en base : `marge-atelier.server.ts`.
 */
import { z } from 'zod'
import { repartirAuProrata } from '@/lib/comptabilite/categorie-fec'

export type ProduitElevage = 'oeufs' | 'lait' | 'fromage' | 'ruche' | 'viande' | 'animal'
/** `direct` : la saisie nomme l'animal ou le lot. `deduit` : une seule espèce possible. Les deux derniers attendent une décision. */
export type Lien = 'direct' | 'deduit' | 'valide' | 'propose' | 'inconnu'
export const LIBELLES_LIEN: Record<Lien, string> = { direct: 'Lien de la vente', deduit: 'Déduit', valide: 'Validé', propose: 'À valider', inconnu: 'À rattacher' }
/** Part en % d'une espèce, et de son lot quand un seul est en cause. `especeId` vide : commun à l'élevage. */
export interface PartEspece { especeId: string | null; lotId: number | null; part: number }
export interface Rattachement { lien: Lien; parts: PartEspece[]; raison: string }
/** Production d'une espèce un jour donné ; sans espèce, elle rend toute déduction incertaine. */
export interface Production { jour: number; especeId: string | null; lotId: number | null; quantite: number }

export const INCONNU: Rattachement = { lien: 'inconnu', parts: [], raison: 'Aucune production notée ne dit d’où vient ce produit.' }

const PRODUITS: Record<string, ProduitElevage> = {
  oeufs: 'oeufs', lait: 'lait', lait_cru: 'lait', fromage: 'fromage',
  transformation: 'fromage', transformations: 'fromage', produits_transformes: 'fromage',
  miel: 'ruche', cire: 'ruche', propolis: 'ruche', pollen: 'ruche', gelee_royale: 'ruche', autre_ruche: 'ruche', ruche: 'ruche', produits_ruche: 'ruche',
  viande: 'viande', animal_vivant: 'animal', animaux_vivants: 'animal',
}
/** « Produit transformé » peut être un fromage ou une terrine : jamais déduit, seulement proposé. */
const AMBIGUS = new Set(['transformation', 'transformations', 'produits_transformes'])
export const produitDe = (cle: string | null | undefined): ProduitElevage | null => (cle && Object.hasOwn(PRODUITS, cle) ? PRODUITS[cle] : null)
export const LIBELLES_PRODUIT: Record<ProduitElevage, string> = { oeufs: 'Œufs', lait: 'Lait', fromage: 'Fromage', ruche: 'Produits de la ruche', viande: 'Viande', animal: 'Animaux vivants' }

/** Jours de production qui alimentent une vente : on ne vend pas les œufs d'il y a un an. */
const FENETRE: Record<Exclude<ProduitElevage, 'animal'>, number> = { oeufs: 60, lait: 60, fromage: 365, ruche: 730, viande: 365 }
export const FENETRE_MAX = 730

/** Parts par espèce, au prorata des quantités ; le lot suit quand l'espèce n'en a qu'un dans ces lignes. */
export function partsDeProduction(sources: readonly Production[]): PartEspece[] {
  const parEspece = new Map<string, { lots: Set<number | null>; quantite: number }>()
  for (const s of sources) {
    if (!s.especeId) continue
    const e = parEspece.get(s.especeId) ?? { lots: new Set(), quantite: 0 }
    e.lots.add(s.lotId)
    e.quantite += Math.max(0, s.quantite)
    parEspece.set(s.especeId, e)
  }
  const especes = [...parEspece].filter(([, e]) => e.quantite > 0).sort(([a, x], [b, y]) => y.quantite - x.quantite || a.localeCompare(b))
  if (especes.length === 0) return []
  const parts = repartirAuProrata(100, especes.map(([, e]) => e.quantite))
  return especes.flatMap(([especeId, e], i) => (parts[i] > 0 ? [{ especeId, lotId: e.lots.size === 1 ? [...e.lots][0] : null, part: parts[i] }] : []))
}

/** Rattachement d'une vente sans animal ni lot, d'après ce que la ferme a produit avant elle. */
export function rattacherParProduction(cle: string | null | undefined, jour: number, productions: Record<Exclude<ProduitElevage, 'animal'>, readonly Production[]>): Rattachement {
  const produit = produitDe(cle)
  if (!produit || produit === 'animal') return INCONNU
  const toutes = productions[produit]
  const dansFenetre = toutes.filter((p) => p.jour <= jour && p.jour > jour - FENETRE[produit])
  const parts = partsDeProduction(dansFenetre)
  if (parts.length === 1 && !AMBIGUS.has(cle!) && dansFenetre.every((p) => p.especeId !== null)) return { lien: 'deduit', parts, raison: 'Seule espèce à en produire avant cette vente.' }
  if (parts.length > 0) return { lien: 'propose', parts, raison: parts.length > 1 ? 'Au prorata de ce que chaque espèce a produit avant cette vente.' : AMBIGUS.has(cle!) ? 'Le produit transformé ne dit pas sa matière première.' : 'Une partie de la production notée n’a ni lot ni animal.' }
  const autrefois = partsDeProduction(toutes)
  return autrefois.length > 0 ? { lien: 'propose', parts: autrefois, raison: 'Aucune production notée juste avant cette vente : d’après celles d’une autre période.' } : INCONNU
}

/** Montant signé partagé au centime. Sans part, rien : la ligne reste à rattacher. */
export function partagerMontant(montant: number, parts: readonly PartEspece[], decimales = 2): (PartEspece & { montant: number })[] {
  if (parts.length === 0) return []
  // `repartirAuProrata` compte en centimes : une monnaie sans centimes passe en unités.
  const echelle = decimales === 0 ? 100 : 1, montants = repartirAuProrata(montant / echelle, parts.map((p) => p.part))
  return parts.map((p, i) => ({ ...p, montant: Math.round(montants[i] * echelle * 100) / 100 || 0 }))
}

export const estCompte = (lien: Lien) => lien === 'direct' || lien === 'deduit' || lien === 'valide'

/** Recette ou charge de l'élevage, rattachée. La clé suit la vente d'origine : sa facture, son avoir et son annulation la partagent. */
export interface LigneElevage {
  cle: string
  sens: 'recette' | 'charge'
  jour: string
  libelle: string
  canal: string
  /** Produit vendu ou poste de charge, pour regrouper à l'écran. */
  famille: string
  montant: number
  rattachement: Rattachement
  valide: { par: string | null; le: string } | null
}

export interface GroupeARattacher { id: string; sens: LigneElevage['sens']; famille: string; canaux: string[]; nb: number; montant: number; rattachement: Rattachement; cles: string[] }

const cents = (n: number) => Math.round(n * 100)
/** Lignes en attente d'une décision, réunies quand elles partagent le même produit et la même proposition. */
export function grouperARattacher(lignes: readonly LigneElevage[]): GroupeARattacher[] {
  const groupes = new Map<string, GroupeARattacher>(), nets = new Map<string, number>(), cumuls = new Map<string, Map<string, PartEspece & { montant: number }>>()
  for (const l of lignes) nets.set(l.cle, (nets.get(l.cle) ?? 0) + cents(l.montant))
  for (const l of lignes) {
    // Une commande annulée en entier ne laisse rien à rattacher.
    if (estCompte(l.rattachement.lien) || nets.get(l.cle) === 0) continue
    // La proposition au prorata change d'un jour à l'autre : les espèces et la raison font le groupe, pas les pourcentages.
    const id = JSON.stringify([l.sens, l.famille, l.rattachement.lien, l.rattachement.raison, l.rattachement.parts.map((p) => p.especeId).sort()])
    const g = groupes.get(id) ?? { id, sens: l.sens, famille: l.famille, canaux: [], nb: 0, montant: 0, rattachement: l.rattachement, cles: [] }
    if (!g.canaux.includes(l.canal)) g.canaux.push(l.canal)
    if (!g.cles.includes(l.cle)) g.cles.push(l.cle)
    g.nb += 1
    g.montant = (cents(g.montant) + cents(l.montant)) / 100
    groupes.set(id, g)
    const cumul = cumuls.get(id) ?? new Map<string, PartEspece & { montant: number }>()
    for (const p of partagerMontant(l.montant, l.rattachement.parts)) {
      const cle = `${p.especeId}:${p.lotId}`
      cumul.set(cle, { ...p, montant: (cumul.get(cle)?.montant ?? 0) + p.montant })
    }
    cumuls.set(id, cumul)
  }
  // Chaque ligne sera validée avec ses propres parts : le groupe montre ce que leur somme donne, pas les parts de la première.
  for (const g of groupes.values()) {
    const parts = [...cumuls.get(g.id)!.values()].filter((p) => cents(p.montant) !== 0).sort((a, b) => Math.abs(b.montant) - Math.abs(a.montant))
    if (parts.length < 2 || !parts.every((p) => Math.sign(p.montant) === Math.sign(parts[0].montant))) continue
    const pourcents = repartirAuProrata(100, parts.map((p) => Math.abs(p.montant)))
    g.rattachement = { ...g.rattachement, parts: parts.map(({ especeId, lotId }, i) => ({ especeId, lotId, part: pourcents[i] })) }
  }
  return [...groupes.values()].sort((a, b) => Math.abs(b.montant) - Math.abs(a.montant))
}

export const affectationSchema = z.object({
  annee: z.number().int().min(2000).max(2200),
  cles: z.array(z.string().min(3).max(200)).min(1, 'Choisissez au moins une ligne.').max(5000, 'Trop de lignes à la fois.'),
  /** Absent : chaque ligne garde sa proposition. `null` : la décision est retirée. */
  parts: z.array(z.object({ especeId: z.string().min(1).max(200).nullable(), lotId: z.number().int().positive().nullable(), part: z.number().positive('Une part doit dépasser zéro.').max(100) })).min(1).max(20).nullable().optional(),
}).superRefine((d, ctx) => {
  if (!d.parts) return
  if (Math.abs(d.parts.reduce((s, p) => s + p.part, 0) - 100) > 0.011) ctx.addIssue({ code: 'custom', path: ['parts'], message: 'Les parts doivent faire 100 %.' })
  if (new Set(d.parts.map((p) => `${p.especeId}:${p.lotId}`)).size !== d.parts.length) ctx.addIssue({ code: 'custom', path: ['parts'], message: 'Le même atelier figure deux fois.' })
})
export type AffectationDemandee = z.infer<typeof affectationSchema>
