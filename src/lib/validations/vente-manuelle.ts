import { z } from 'zod'
import { dateEcritureSchema } from '@/lib/exercices'
import { arrondiEuros } from '@/lib/comptabilite/arrondi'
import { REFUS_PAYEE_A_CREDIT } from '@/lib/comptabilite/encaissement-vente'
import { refusVentilationFournie } from '@/lib/comptabilite/ventilation-ttc'
import { modeReglementSchema } from './reglement'
import { pjUrlSchema } from './justificatif'
import { categorieDeLAutreSens } from '@/lib/comptabilite/plan-comptable-agricole'

const JOURNAUX = ['VE', 'AC', 'BQ', 'CA', 'OD'] as const

const venteManuelleBase = z.object({
  // Dans l'horizon des exercices : au-delà, l'écriture serait introuvable (D73).
  date: dateEcritureSchema.optional(),
  categorie: z.string().min(1, 'Catégorie requise')
    .refine((c) => !categorieDeLAutreSens(c, 'vente'), 'Cette catégorie est une catégorie de dépense : choisissez une catégorie de vente.'),
  description: z.string().min(1, 'Description requise').max(500),
  quantite: z.number().min(0).nullable().optional(),
  unite: z.string().max(50).nullable().optional(),
  prixUnitaire: z.number().min(0).nullable().optional(),
  tauxTVA: z.number().min(0).max(100).optional().default(5.5),
  // Au centime dès la saisie ; quantité et prix unitaire gardent leur précision (FB-88N2JL).
  montant: z.number().min(0, 'Montant requis').transform(arrondiEuros),
  montantHT: z.number().min(0).nullable().optional(),
  montantTVA: z.number().min(0).nullable().optional(),
  clientId: z.number().int().nullable().optional(),
  clientNom: z.string().max(200).nullable().optional(),
  module: z.string().max(50).nullable().optional(),
  // Payée sauf mention contraire ; « À crédit » la laisse à régler (voir la création).
  paye: z.boolean().optional(),
  notes: z.string().max(5000).nullable().optional(),
  // PROMPT 15A
  journal: z.enum(JOURNAUX).optional().default('VE'),
  modeReglement: modeReglementSchema,
  numeroPiece: z.string().max(50).nullable().optional(),
  pjUrl: pjUrlSchema,
})

/**
 * COM-02 (revue Codex du 2026-11-12) : HT et TVA fournis doivent être
 * cohérents avec le TTC et le taux (somme exacte au centime) ; absents, la
 * route les calcule. Une modification partielle se contrôle dans la route,
 * contre l'écriture relue sous verrou.
 */
export const createVenteManuelleSchema = venteManuelleBase.superRefine((v, ctx) => {
  const refus = refusVentilationFournie(v.montant, v.tauxTVA, v.montantHT, v.montantTVA)
  if (refus) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['montantTVA'], message: refus })
  if (v.paye && v.modeReglement === 'À crédit') ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['modeReglement'], message: REFUS_PAYEE_A_CREDIT })
}).transform((v) => ({ ...v, paye: v.paye ?? v.modeReglement !== 'À crédit' }))

export const updateVenteManuelleSchema = venteManuelleBase.partial().extend({
  id: z.number().int().min(1, 'ID requis'),
})
