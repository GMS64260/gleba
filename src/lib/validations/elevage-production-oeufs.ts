import { z } from 'zod'
import { dateReelle } from './jour-reel'

export const productionOeufsSchema = z.object({
  lotId: z.number().int().nullable().optional(),
  animalId: z.number().int().nullable().optional(),
  date: dateReelle().optional(),
  quantite: z.number().int().min(1, 'Quantité ≥ 1'),
  casses: z.number().int().min(0).default(0),
  sales: z.number().int().min(0).default(0),
  calibre: z.string().max(50).nullable().optional(),
  notes: z.string().max(5000).nullable().optional(),
  /**
   * BUG #2 (audit Julien 15/05/2026) — Override explicite quand l'éleveur
   * saisit une quantité supérieure au plafond `effectif × marge_espèce`.
   * Permet par exemple les jours de rattrapage (collecte 2 jours d'un
   * coup) sans contourner silencieusement la validation.
   */
  overrideCoherence: z.boolean().optional(),
}).refine(
  data => data.lotId != null || data.animalId != null,
  { message: 'Lot ou animal requis', path: ['lotId'] }
).refine(
  // Casses et œufs souillés sont compris dans la collecte (équipe debug, D195).
  data => data.casses + data.sales <= data.quantite,
  { message: 'Casses et œufs souillés sont compris dans la quantité collectée : leur total ne peut pas la dépasser.', path: ['casses'] }
)
