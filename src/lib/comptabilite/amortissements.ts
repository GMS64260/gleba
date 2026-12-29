/**
 * Amortissement d'un bien durable (évolution E66) : son prix se répartit sur sa
 * durée d'usage, au lieu de peser en entier l'année de l'achat.
 *
 * Linéaire, au prorata des jours depuis la mise en service, sur des mois de
 * 30 jours : cinq ans pleins donnent cinq parts égales. Le cumul se calcule d'un
 * coup à chaque date, et une dotation est l'écart entre deux cumuls : leur somme
 * vaut toujours la base, au centime.
 *
 * Module pur : montants en centimes entiers, jours en `AAAA-MM-JJ`.
 */
import { z } from 'zod'

export const NATURES_IMMOBILISATION = {
  materiel: { libelle: 'Matériel agricole', compte: '215400', amortissement: '281540', dureeMois: 84 },
  vehicule: { libelle: 'Véhicule', compte: '218200', amortissement: '281820', dureeMois: 60 },
  batiment: { libelle: 'Bâtiment', compte: '213100', amortissement: '281310', dureeMois: 240 },
  serre: { libelle: 'Tunnel, serre, installation', compte: '215100', amortissement: '281510', dureeMois: 120 },
  amenagement: { libelle: 'Aménagement, irrigation, clôture', compte: '212000', amortissement: '281200', dureeMois: 120 },
  plantation: { libelle: 'Plantation', compte: '212000', amortissement: '281200', dureeMois: 180 },
  informatique: { libelle: 'Informatique, bureau', compte: '218300', amortissement: '281830', dureeMois: 36 },
  terrain: { libelle: 'Terrain', compte: '211000', amortissement: null, dureeMois: null },
  autre: { libelle: 'Autre bien durable', compte: '218000', amortissement: '281800', dureeMois: 60 },
} as const satisfies Record<string, { libelle: string; compte: string; amortissement: string | null; dureeMois: number | null }>
export type NatureImmobilisation = keyof typeof NATURES_IMMOBILISATION
export const natureImmobilisation = (cle: string): NatureImmobilisation => (Object.hasOwn(NATURES_IMMOBILISATION, cle) ? (cle as NatureImmobilisation) : 'autre')

export const MOTIFS_SORTIE = { vente: 'Vendu', rebut: 'Mis au rebut', sinistre: 'Détruit ou volé' } as const
export type MotifSortie = keyof typeof MOTIFS_SORTIE

export interface BienDurable {
  base: number
  miseEnService: string
  /** `null` : le bien ne s'amortit pas (un terrain). */
  dureeMois: number | null
  /** Bien acquis avant Gleba : ce qui était déjà amorti ce jour-là, d'après les comptes d'alors. */
  reprise: { au: string; amorti: number } | null
  /** Jour de sortie : la dotation s'arrête, le bien quitte l'actif. */
  cedeLe: string | null
}

const lire = (jour: string) => jour.split('-').map(Number) as [number, number, number]
const lendemain = (jour: string) => new Date(Date.parse(jour) + 86_400_000).toISOString().slice(0, 10)
const finDeMois = ([a, m, j]: [number, number, number]) => j === new Date(Date.UTC(a, m, 0)).getUTCDate()

/** Jours de `du` à `au`, les deux compris, chaque mois comptant pour 30. */
export function jours360(du: string, au: string): number {
  if (au < du) return 0
  const d = lire(du), f = lire(au)
  return (f[0] - d[0]) * 360 + (f[1] - d[1]) * 30 + ((finDeMois(f) ? 30 : Math.min(30, f[2])) - Math.min(30, d[2])) + 1
}

/** Dernier jour amorti, bien gardé jusqu'au bout. */
export function finAmortissement(bien: Pick<BienDurable, 'miseEnService' | 'dureeMois'>): string | null {
  if (!bien.dureeMois) return null
  const [a, m, j] = lire(bien.miseEnService)
  const cible = new Date(Date.UTC(a, m - 1 + bien.dureeMois, 1)), dernier = new Date(Date.UTC(cible.getUTCFullYear(), cible.getUTCMonth() + 1, 0)).getUTCDate()
  return new Date(Date.UTC(cible.getUTCFullYear(), cible.getUTCMonth(), Math.min(j, dernier)) - 86_400_000).toISOString().slice(0, 10)
}

const lineaire = (base: number, jours: number, total: number) => (total <= 0 || jours >= total ? base : Math.round((base * Math.max(0, jours)) / total))

/** Ce qu'on attend d'un bien suivi depuis sa mise en service : proposition pour une reprise. */
export const amortiTheorique = (bien: Pick<BienDurable, 'base' | 'miseEnService' | 'dureeMois'>, jour: string) =>
  bien.dureeMois ? lineaire(bien.base, jours360(bien.miseEnService, jour), bien.dureeMois * 30) : 0

/** Total amorti à la fin de ce jour. Après la sortie du bien, il ne bouge plus. */
export function amortiAu(bien: BienDurable, jour: string): number {
  if (!bien.dureeMois) return 0
  const au = bien.cedeLe && bien.cedeLe < jour ? bien.cedeLe : jour
  if (!bien.reprise) return amortiTheorique(bien, au)
  if (au <= bien.reprise.au) return bien.reprise.amorti
  // Repris en cours de vie : le reste se répartit sur les jours qui restent.
  const { au: repris, amorti } = bien.reprise, debut = bien.miseEnService > repris ? bien.miseEnService : lendemain(repris)
  return amorti + lineaire(bien.base - amorti, jours360(debut, au), jours360(debut, finAmortissement(bien)!))
}

/**
 * Un bien ne pèse jamais plus que son achat : quand la facture baisse, ou que sa TVA
 * devient récupérable, ses fiches se partagent ce qu'il en reste, au prorata.
 */
export function plafonnerSurAchat<T extends { base: number; depenseId: number | null }>(biens: readonly T[], retenus: ReadonlyMap<number, number>): T[] {
  const totaux = new Map<number, number>()
  for (const b of biens) if (b.depenseId !== null) totaux.set(b.depenseId, (totaux.get(b.depenseId) ?? 0) + b.base)
  const poses = new Map<number, { base: number; retenu: number }>()
  return biens.map((b) => {
    const plafond = b.depenseId === null ? undefined : retenus.get(b.depenseId), total = b.depenseId === null ? 0 : totaux.get(b.depenseId)!
    if (plafond === undefined || total <= plafond) return b
    const p = poses.get(b.depenseId!) ?? { base: 0, retenu: 0 }
    p.base += b.base
    // Cumul arrondi : la somme des parts redonne le plafond, au centime.
    const cumul = Math.round((plafond * p.base) / total), base = cumul - p.retenu
    p.retenu = cumul
    poses.set(b.depenseId!, p)
    return { ...b, base }
  })
}

/** Le bien est à l'actif ce jour-là : acquis (ou repris), et pas encore sorti. */
export const presentAu = (bien: BienDurable & { acquisLe: string }, jour: string) => (bien.reprise?.au ?? bien.acquisLe) <= jour && (!bien.cedeLe || bien.cedeLe > jour)

export interface AnneeAmortie { annee: number; dotation: number; amorti: number; net: number }

/** Dotation des comptes de `annee`, jusqu'à `au` compris s'il tombe dans l'année. Ce qui précède une reprise n'est pas à Gleba. */
export function dotation(bien: BienDurable, annee: number, au = `${annee}-12-31`): number {
  const fin = au < `${annee}-12-31` ? au : `${annee}-12-31`
  const veille = `${annee - 1}-12-31`, debut = bien.reprise && bien.reprise.au > veille ? bien.reprise.au : veille
  return fin <= debut ? 0 : amortiAu(bien, fin) - amortiAu(bien, debut)
}

/** Une ligne par année, de la mise en service (ou de la reprise) à la fin de la durée ou à la sortie. */
export function planAmortissement(bien: BienDurable): AnneeAmortie[] {
  const fin = finAmortissement(bien)
  if (!fin) return []
  const premiere = Number((bien.reprise ? lendemain(bien.reprise.au) : bien.miseEnService).slice(0, 4))
  const derniere = Number((bien.cedeLe && bien.cedeLe < fin ? bien.cedeLe : fin).slice(0, 4))
  return Array.from({ length: Math.max(0, derniere - premiere + 1) }, (_, i) => {
    const annee = premiere + i, amorti = amortiAu(bien, `${annee}-12-31`)
    return { annee, dotation: dotation(bien, annee), amorti, net: bien.base - amorti }
  })
}

/** Première année où le bien écrit dans les comptes : son usure, ou sa sortie. Un terrain gardé n'écrit rien. */
export function premiereAnneeEcrite(bien: BienDurable): number | null {
  const usure = planAmortissement(bien).find((a) => a.dotation > 0)?.annee ?? null
  return usure ?? (bien.cedeLe ? Number(bien.cedeLe.slice(0, 4)) : null)
}

/** Sortie du bien : ce qu'il valait encore, et l'écart avec le prix reçu (hors taxe). */
export function resultatSortie(bien: BienDurable, prix: number) {
  const net = bien.cedeLe ? bien.base - amortiAu(bien, bien.cedeLe) : 0
  return { net, ecart: prix - net }
}

const jour = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date invalide.').refine((j) => !Number.isNaN(Date.parse(j)) && new Date(j).toISOString().slice(0, 10) === j, 'Date invalide.').refine((j) => j >= '1950-01-01' && j <= '2200-12-31', 'Date invalide.')
const montant = z.number({ error: 'Montant invalide.' }).finite().max(100_000_000, 'Montant trop grand.')
export const partsAteliersSchema = z.array(z.object({ atelier: z.enum(['potager', 'verger', 'elevage', 'autre']), part: z.number().positive('Une part doit dépasser zéro.').max(100) })).min(1).max(4)
  .refine((p) => Math.abs(p.reduce((s, x) => s + x.part, 0) - 100) < 0.011, 'Les parts des ateliers doivent faire 100 %.')
  .refine((p) => new Set(p.map((x) => x.atelier)).size === p.length, 'Le même atelier figure deux fois.')
export type PartsAteliers = z.infer<typeof partsAteliersSchema>
/** Parts gardées en base ; illisibles, tout va aux frais généraux. */
export const lirePartsAteliers = (json: unknown): PartsAteliers => { const lues = partsAteliersSchema.safeParse(json); return lues.success ? lues.data : [{ atelier: 'autre', part: 100 }] }

export const immobilisationSchema = z.object({
  libelle: z.string().trim().min(1, 'Nommez ce bien.').max(200),
  nature: z.enum(Object.keys(NATURES_IMMOBILISATION) as [NatureImmobilisation, ...NatureImmobilisation[]]),
  depenseId: z.number().int().positive().nullable(),
  montant: montant.positive('Le montant doit dépasser zéro.'),
  dateAcquisition: jour,
  miseEnService: jour,
  dureeMois: z.number().int('La durée se compte en mois entiers.').min(1, 'La durée doit dépasser zéro.').max(1200, 'Durée trop longue.').nullable(),
  reprise: z.object({ au: jour, amorti: montant.min(0, 'Ce montant ne peut pas être négatif.') }).nullable(),
  ateliers: partsAteliersSchema,
  notes: z.string().trim().max(2000).nullable(),
}).superRefine((b, ctx) => {
  const refuser = (path: string, message: string) => ctx.addIssue({ code: 'custom', path: [path], message })
  if (b.miseEnService < b.dateAcquisition) refuser('miseEnService', 'La mise en service ne peut pas précéder l’achat.')
  if (b.nature === 'terrain' ? b.dureeMois !== null : b.dureeMois === null) refuser('dureeMois', b.nature === 'terrain' ? 'Un terrain ne s’amortit pas.' : 'Indiquez sur combien de mois ce bien s’amortit.')
  if (b.reprise && b.reprise.amorti > b.montant) refuser('reprise', 'Le montant déjà amorti dépasse le prix du bien.')
  if (b.reprise && b.reprise.au < b.dateAcquisition) refuser('reprise', 'La reprise ne peut pas précéder l’achat.')
  const fin = b.dureeMois ? finAmortissement({ miseEnService: b.miseEnService, dureeMois: b.dureeMois }) : null
  if (b.reprise && fin && b.reprise.au >= fin && b.reprise.amorti < b.montant) refuser('reprise', 'À cette date, la durée est écoulée : tout le prix devrait être amorti. Vérifiez la durée ou le montant.')
})
export type ImmobilisationDemandee = z.infer<typeof immobilisationSchema>
export const sortieSchema = z.object({
  cedeLe: jour,
  motif: z.enum(Object.keys(MOTIFS_SORTIE) as [MotifSortie, ...MotifSortie[]]),
  /** Vente notée en comptabilité : son prix hors taxe fait foi. Absente, rien n'a été reçu. */
  venteId: z.number().int().positive().nullable(),
}).refine((s) => s.motif === 'vente' || s.venteId === null, { path: ['venteId'], message: 'Seul un bien vendu se relie à une vente.' })
export type SortieDemandee = z.infer<typeof sortieSchema>
