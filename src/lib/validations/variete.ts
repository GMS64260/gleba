/**
 * Schémas de validation Zod pour les Variétés
 */

import { z } from 'zod'
import { UNITES_PRIX_GRAINE } from '@/lib/semences/cout-semis'
import { partielSansDefauts } from './partiel'
import { jourDeComptage } from '@/lib/stocks/stock-variete'

export const varieteSchema = z.object({
  id: z.string().min(1, "Le nom de la variété est requis").max(100),
  especeId: z.string().min(1, "L'espèce est requise"),
  fournisseurId: z.string().nullable().optional(),
  semaineRecolte: z.number().int().min(1).max(52).nullable().optional(),
  dureeRecolte: z.number().int().min(1).max(52).nullable().optional(),
  // Période de floraison (2026-10-07) : même forme que la récolte.
  semaineFloraison: z.number().int().min(1).max(52).nullable().optional(),
  dureeFloraison: z.number().int().min(1).max(52).nullable().optional(),
  nbGrainesG: z.number().min(0).nullable().optional(),
  prixGraine: z.number().min(0).nullable().optional(),
  // Nulle : non précisée. Le prix se lit alors au kilo et le coût est dit estimé (FB-X7RLIX).
  unitePrixGraine: z.enum(UNITES_PRIX_GRAINE).nullable().optional(),
  // Stock de l'APPELANT (`UserStockVariete`), jamais une colonne de la variété :
  // les routes les séparent du catalogue (`separerStockVariete`). Ticket cmv29j6q7.
  stockGraines: z.number().min(0).nullable().optional(),
  stockNbGraines: z.number().int().min(0).max(2147483647, 'Le nombre de graines ne peut pas dépasser 2 147 483 647').nullable().optional(),
  stockPlants: z.number().int().min(0).nullable().optional(),
  dateStock: jourDeComptage().nullable().optional(),
  bio: z.boolean().default(false),
  description: z.string().max(5000).nullable().optional(),
})

export const createVarieteSchema = varieteSchema
/**
 * Mise à jour : l'`id` est la clé étrangère des cultures, le LIBELLÉ est
 * corrigeable (même raison que pour les espèces et les ITP). Renommage borné aux
 * variétés perso, où l'id est un cuid opaque. Sans le défaut `bio: false` : un
 * PUT qui ne parle pas de bio ne la change pas (revue Codex DATA-02).
 */
export const updateVarieteSchema = partielSansDefauts(varieteSchema)
  .omit({ id: true })
  .extend({ nom: z.string().min(1, 'Le nom de la variété est requis').max(100).optional() })
