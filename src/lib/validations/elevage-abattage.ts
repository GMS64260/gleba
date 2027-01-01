import { z } from 'zod'
import { caseInsensitiveEnum } from './case-insensitive-enum'
import { dateReelle } from './jour-reel'

export const abattageSchema = z.object({
  animalId: z.number().int().nullable().optional(),
  lotId: z.number().int().nullable().optional(),
  date: dateReelle().optional(),
  quantite: z.number().int().min(1).default(1),
  poidsVif: z.number().min(0).nullable().optional(),
  poidsCarcasse: z.number().min(0).nullable().optional(),
  // DEV1 T1 — Résilient à la casse.
  destination: caseInsensitiveEnum(['auto_consommation', 'vente', 'don'] as const),
  prixVente: z.number().min(0).nullable().optional(),
  lieu: z.string().max(200).nullable().optional(),
  // N° de l'abattoir ou de l'établissement destinataire (déclaration de sortie).
  nEtablissementDestination: z.string().trim().max(100).nullable().optional(),
  notes: z.string().max(5000).nullable().optional(),
}).refine(
  data => data.animalId != null || data.lotId != null,
  { message: 'Animal ou lot requis', path: ['animalId'] }
)
