/**
 * Partager une charge commune entre ateliers (E65). La pièce reste unique : sa
 * TVA, son règlement et sa ligne au FEC ne changent pas, seule la lecture par
 * atelier se partage. Module pur ; lecture en base : `repartition-charges.server.ts`.
 *
 * Ce qui n'est pas affecté reste visible dans « Autre », avec les frais généraux :
 * une clé à 80 % laisse 20 % à personne. En heures et en surface, les valeurs
 * sont des poids : toute la charge se partage entre les ateliers cités.
 */
import { z } from 'zod'
import { repartirAuProrata } from './categorie-fec'
import { MODULES_COMPTA, ventilationVide, type ModuleCompta } from './modules'

export const BASES_REPARTITION = ['pourcentage', 'montant', 'heures', 'surface'] as const
export type BaseRepartition = (typeof BASES_REPARTITION)[number]
export const LIBELLES_BASE: Record<BaseRepartition, string> = { pourcentage: 'Pourcentage', montant: 'Montant', heures: 'Heures', surface: 'Surface' }
export const UNITES_BASE: Record<BaseRepartition, string> = { pourcentage: '%', montant: '', heures: 'h', surface: 'm²' }
/** « Autre » ne se choisit pas : c'est ce qui reste non affecté. */
export const ATELIERS_REPARTIS = ['potager', 'verger', 'elevage'] as const satisfies readonly ModuleCompta[]
export type PartCharge = { atelier: (typeof ATELIERS_REPARTIS)[number]; valeur: number }
export type CleRepartition = { base: BaseRepartition; parts: PartCharge[] }

const jour = z.string().regex(/^(19|20)\d{2}-\d{2}-\d{2}$/, 'Choisissez une date.')
  .refine((v) => !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().startsWith(v), 'Cette date n’existe pas.')
export const repartitionSchema = z.object({
  base: z.enum(BASES_REPARTITION),
  du: jour, au: jour,
  parts: z.array(z.object({ atelier: z.enum(ATELIERS_REPARTIS), valeur: z.number('Indiquez un nombre.').min(0, 'Une part ne peut pas être négative.').max(100_000_000, 'Ce nombre est trop grand.') })).max(ATELIERS_REPARTIS.length),
  motif: z.string().trim().max(300, 'Motif : 300 caractères au maximum.').nullish(),
}).superRefine((r, ctx) => {
  if (r.au < r.du) ctx.addIssue({ code: 'custom', path: ['au'], message: 'La fin de la période vient avant son début.' })
  if (new Set(r.parts.map((p) => p.atelier)).size !== r.parts.length) ctx.addIssue({ code: 'custom', path: ['parts'], message: 'Un atelier ne peut avoir qu’une part.' })
  if (!r.parts.some((p) => p.valeur > 0)) ctx.addIssue({ code: 'custom', path: ['parts'], message: 'Indiquez la part d’au moins un atelier.' })
  if (r.base === 'pourcentage' && somme(r.parts) > 100 + 1e-9) ctx.addIssue({ code: 'custom', path: ['parts'], message: 'Les parts dépassent 100 %.' })
})
/** Ce que l'écran rend quand la dépense n'était pas partagée à l'ouverture. */
export const AUCUN_PARTAGE = 'aucun'
export type RepartitionDemandee = z.infer<typeof repartitionSchema>

const somme = (parts: readonly { valeur: number }[]) => parts.reduce((s, p) => s + p.valeur, 0)

/**
 * La charge par atelier, dont la somme est exactement `montant`. Des montants fixés
 * qui dépassent la charge (pièce corrigée depuis) se réduisent à proportion :
 * `depasse` le dit à l'écran. `decimales` : 0 pour une monnaie sans centimes.
 */
export function repartirCharge(montant: number, { base, parts }: CleRepartition, decimales = 2): { parAtelier: Record<ModuleCompta, number>; depasse: boolean } {
  const total = somme(parts), absolu = Math.abs(montant)
  const depasse = base === 'montant' && total > absolu + 0.004
  const reste = base === 'pourcentage' ? Math.max(0, 100 - total) : base === 'montant' ? Math.max(0, absolu - total) : 0
  const parAtelier = ventilationVide(), poids = [...parts.map((p) => p.valeur), reste]
  if (poids.every((p) => p <= 0)) return { parAtelier: { ...parAtelier, autre: montant }, depasse }
  // `repartirAuProrata` partage en centimes : une monnaie sans centimes passe en unités.
  const echelle = decimales === 0 ? 100 : 1
  const tranches = repartirAuProrata(montant / echelle, poids).map((x) => Math.round(x * echelle * 100) / 100 || 0)
  parts.forEach((p, i) => { parAtelier[p.atelier] += tranches[i] })
  parAtelier.autre += tranches[parts.length]
  return { parAtelier, depasse }
}

/** Une charge en autant de lignes que d'ateliers qui la portent ; sans clé, elle reste entière dans le sien. */
export function lignesParAtelier<T extends { montant: number }>(charge: T, atelier: ModuleCompta, cle: CleRepartition | undefined, decimales = 2): (T & { atelier: ModuleCompta })[] {
  if (!cle) return [{ ...charge, atelier }]
  const { parAtelier } = repartirCharge(charge.montant, cle, decimales)
  return MODULES_COMPTA.filter((m) => parAtelier[m] !== 0).map((m) => ({ ...charge, montant: parAtelier[m], atelier: m }))
}

/** Relit la colonne JSON : une clé illisible ne partage rien, elle ne fait pas tomber un rapport. */
export function lireCle(r: { base: string; parts: unknown }): CleRepartition | undefined {
  const lue = z.object({ base: z.enum(BASES_REPARTITION), parts: z.array(z.object({ atelier: z.enum(ATELIERS_REPARTIS), valeur: z.number().min(0) })) }).safeParse(r)
  return lue.success ? lue.data : undefined
}
