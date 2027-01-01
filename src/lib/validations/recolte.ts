/**
 * Schémas de validation Zod pour les Récoltes
 */

import { z } from 'zod'
import { dateReelle } from './jour-reel'

export const recolteSchema = z.object({
  especeId: z.string().min(1, "L'espèce est requise"),
  cultureId: z.number().int().min(1, "La culture est requise"),
  date: dateReelle().default(() => new Date()),
  quantite: z.number().min(0, "La quantité doit être positive"),
  datePeremption: dateReelle().nullable().optional(),
  notes: z.string().max(5000).nullable().optional(),
})

export const createRecolteSchema = recolteSchema
// Le défaut « aujourd'hui » de la création ne vaut pas en modification :
// `.partial()` le conservait, et un PUT sans date redatait la récolte du jour.
export const updateRecolteSchema = recolteSchema.extend({ date: dateReelle() }).partial()

/**
 * BUG-07 — Schéma PATCH pour les transitions de statut (vendu, perte, etc).
 * Quand `statut = 'vendu'`, on exige prix + date + client. Le PATCH côté
 * route applique aussi `safeParse` et renvoie 400 si la cohérence n'est pas
 * respectée. Le but : interdire qu'une « vente fantôme » se crée et fausse
 * tous les KPI (CA moyen, marge, etc.).
 */
// `ecart` (écart d'inventaire) est lu tel quel ; la route refuse de l'écrire à la main.
export const statutRecolteEnum = z.enum(['en_stock', 'vendu', 'consomme', 'perte', 'don', 'ecart', 'a_completer'])

/**
 * Sorties de stock hors vente : la partie sortie garde la ligne, le reste
 * redevient un lot en stock (même scission que la vente partielle).
 */
export const STATUTS_SORTIE_RECOLTE = ['perte', 'consomme', 'don'] as const
export type StatutSortieRecolte = (typeof STATUTS_SORTIE_RECOLTE)[number]
export const estSortieRecolte = (statut: unknown): statut is StatutSortieRecolte =>
  (STATUTS_SORTIE_RECOLTE as readonly unknown[]).includes(statut)

/**
 * Écart d'inventaire : la part qu'un comptage n'a pas retrouvée sort des lots
 * sous ce statut, distinct d'une perte (modèle de stock unique, L3). Jamais
 * saisi à la main : seul le comptage l'écrit, et seul un nouveau comptage le
 * corrige.
 */
export const STATUT_ECART_INVENTAIRE = 'ecart'
export type StatutSortieLot = StatutSortieRecolte | typeof STATUT_ECART_INVENTAIRE

export const recoltePatchSchema = z.object({
  statut: statutRecolteEnum.optional(),
  dateVente: dateReelle().nullable().optional(),
  prixKg: z.number().min(0).nullable().optional(),
  prixTotal: z.number().min(0).nullable().optional(),
  // Vente partielle : quantité réellement vendue (≤ quantité de la récolte).
  // Le reliquat reste en stock (la route PATCH scinde la récolte).
  quantiteVendue: z.number().positive().nullable().optional(),
  // Sortie partielle hors vente (perte, consommation personnelle, don) et son jour.
  quantiteSortie: z.number().positive().nullable().optional(),
  dateSortie: dateReelle().nullable().optional(),
  // Recolte.clientId est un Int en base (FK Client.id) — le front envoie un
  // number. L'ancien z.string() faisait échouer TOUT PATCH de vente avec un
  // client existant sélectionné (400 silencieux).
  clientId: z.number().int().nullable().optional(),
  clientNom: z.string().nullable().optional(),
  datePeremption: dateReelle().nullable().optional(),
  notes: z.string().max(5000).nullable().optional(),
  creerFacture: z.boolean().optional(),
}).superRefine((data, ctx) => {
  if (data.statut === 'vendu') {
    const aUnPrix =
      (data.prixKg !== undefined && data.prixKg !== null && data.prixKg > 0) ||
      (data.prixTotal !== undefined && data.prixTotal !== null && data.prixTotal > 0)
    if (!aUnPrix) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['prixKg'],
        message: 'Un prix (prix/kg ou prix total) est requis pour marquer comme vendu.',
      })
    }
    if (!data.dateVente) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['dateVente'],
        message: 'La date de vente est requise pour le statut « vendu ».',
      })
    }
    const aUnClient =
      typeof data.clientId === 'number' ||
      (typeof data.clientNom === 'string' && data.clientNom.length > 0)
    if (!aUnClient) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['clientNom'],
        message: 'Le client (id ou nom) est requis pour le statut « vendu ».',
      })
    }
  }
})
