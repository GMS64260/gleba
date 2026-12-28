/**
 * Blocage d'un lot suspect (évolution du 2026-12-27) : le lot sort de la vente
 * sur tous les canaux, il n'est ni perdu ni détruit. Daté, motivé, puis levé
 * par un geste tracé. Module pur, partagé par le serveur et les écrans.
 */
import { z } from 'zod'
import type { ModuleId } from '@/lib/modules'

export const TYPES_LOT = ['recolte', 'fruit', 'bois', 'transforme', 'oeufs', 'ruche', 'fromage', 'lait'] as const
export type TypeLot = (typeof TYPES_LOT)[number]
/** Code de refus d'une sortie de lot bloqué. */
export const CODE_LOT_BLOQUE = 'LOT_BLOQUE'
export type RefLot = { type: TypeLot; id: string }
/** Module de l'exploitation à qui le lot appartient : un membre limité ne voit que les siens. */
export const MODULE_LOT = {
  recolte: 'maraichage', fruit: 'verger', bois: 'verger', transforme: 'verger', oeufs: 'elevage', ruche: 'elevage', fromage: 'elevage', lait: 'elevage',
} as const satisfies Record<TypeLot, ModuleId>
/** Colonne de `BlocageLot` qui désigne le lot. */
export const COLONNES = {
  recolte: 'recolteId', fruit: 'fruitId', bois: 'boisId', transforme: 'transformeId', oeufs: 'ponteId', ruche: 'rucheId', fromage: 'fromageId', lait: 'collecteId',
} as const satisfies Record<TypeLot, string>
export const LIBELLES_LOT: Record<TypeLot, string> = {
  recolte: 'Récolte', fruit: 'Récolte de fruits', bois: 'Bois', transforme: 'Produit transformé', oeufs: 'Ponte', ruche: 'Récolte de la ruche', fromage: 'Lot de fromage', lait: 'Collecte de lait',
}
/** Identifiants numériques, sauf la cave et la traite. */
export const idTexte = (type: TypeLot) => type === 'fromage' || type === 'lait'
export const cleLot = (l: RefLot) => `${l.type}:${l.id}`
export const hrefLot = (l: RefLot) => `/tracabilite/lot?type=${l.type}&id=${encodeURIComponent(l.id)}`

/** `null` : adresse ou corps de requête illisible. */
export function lireRefLot(type: unknown, id: unknown): RefLot | null {
  if (typeof type !== 'string' || !(TYPES_LOT as readonly string[]).includes(type) || typeof id !== 'string') return null
  const t = type as TypeLot
  return (idTexte(t) ? /^[a-z0-9-]{8,40}$/i.test(id) : /^[1-9]\d{0,9}$/.test(id) && Number(id) <= 2_147_483_647) ? { type: t, id } : null
}

const jourFr = (iso: string) => iso.split('-').reverse().join('/')
export type BlocageActif = { date: string; motif: string }
export const messageBlocage = (b: BlocageActif) => `Lot bloqué depuis le ${jourFr(b.date)} : ${b.motif.replace(/[.\s]+$/, '')}. Il ne peut sortir que pour une perte ou une destruction, tant que le blocage n’est pas levé. Une sortie faite avant ce jour se note à sa date.`
/** Dans une liste, à la place du raccourci de vente. */
export const repereBlocage = (b: BlocageActif) => `Lot bloqué depuis le ${jourFr(b.date)} : ${b.motif.replace(/[.\s]+$/, '')}`
/** Refus d'une vente au jour choisi ; `null` si elle a eu lieu avant le blocage. */
export const refusVenteBloquee = (b: BlocageActif | null | undefined, jourVente: string) => (b && jourVente >= b.date ? messageBlocage(b) : null)

const jour = z.string().regex(/^20\d{2}-\d{2}-\d{2}$/, 'Choisissez une date.')
  .refine((v) => !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().startsWith(v), 'Cette date n’existe pas.')
const motif = (vide: string) => z.string(vide).trim().min(3, vide).max(500, 'Motif : 500 caractères au maximum.')
export const bloquerSchema = z.object({ type: z.string(), id: z.string(), date: jour, motif: motif('Indiquez ce qui rend ce lot suspect.'), avecDerives: z.boolean().default(true) })
export const leverSchema = z.object({ date: jour, motif: motif('Indiquez pourquoi le lot peut repartir.') })
