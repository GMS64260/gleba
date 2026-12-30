/** Placer des bêtes sur une parcelle et ajouter un bâtiment, sans passer par le plan : ce que les écrans envoient. */
import { z } from 'zod'

import { PLACEMENT_MAX } from '@/lib/elevage/placement-max'
import { TYPES_BATIMENT } from '@/lib/jardin/ouvrages-plan'

/** Identifiant entier d'une ligne PostgreSQL. */
const id = z.number().int().positive().max(2_147_483_647)

/** `depuis` : la parcelle où l'écran montrait la bête. Si elle a changé, rien n'est écrit. */
const cible = z.object({ id, depuis: z.string().min(1).nullable() })

export const placementSchema = z.object({
  /** Parcelle d'arrivée ; nulle pour retirer de la carte. */
  parcelleId: z.string().min(1).nullable(),
  lots: z.array(cible).max(PLACEMENT_MAX).default([]),
  animaux: z.array(cible).max(PLACEMENT_MAX).default([]),
}).refine((d) => d.lots.length + d.animaux.length > 0, { message: 'Choisissez au moins un lot ou un animal.' })

const metres = z.number().min(0.3).max(500)
export const ajoutBatimentSchema = z.object({
  nom: z.string().trim().max(100).default(''),
  type: z.enum(TYPES_BATIMENT),
  largeur: metres,
  longueur: metres,
  parcelleId: z.string().min(1).nullable(),
  /** Lots qui y logent. */
  lots: z.array(id).max(500).default([]),
})

export type Placement = z.input<typeof placementSchema>
export type AjoutBatiment = z.input<typeof ajoutBatimentSchema>
