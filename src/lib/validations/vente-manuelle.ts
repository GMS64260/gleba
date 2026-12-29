import { z } from 'zod'
import { dateEcritureSchema } from '@/lib/exercices'
import { arrondiDevise, arrondiEuros } from '@/lib/comptabilite/arrondi'
import { formatNombre } from '@/lib/format-utils'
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
 * Quantité × prix unitaire doit donner le total : 10 kg à 10,55 € faisaient
 * 220 €. L'écart admis est celui d'un prix unitaire lui-même arrondi au
 * centime (3 kg à 3,33 € pour 10 €) ; en francs Pacifique, un demi-franc.
 */
export function refusTotal(quantite: number | null | undefined, prixUnitaire: number | null | undefined, montant: number, devise: string | null = 'EUR'): string | null {
  if (!quantite || prixUnitaire == null) return null
  const attendu = arrondiDevise(quantite * prixUnitaire, devise)
  if (Math.abs(quantite * prixUnitaire - montant) <= Math.max(devise === 'XPF' ? 0.5 : 0.01, quantite * 0.005) + 1e-9) return null
  return `Le total ne correspond pas : ${formatNombre(quantite, 3)} × ${formatNombre(prixUnitaire, 4)} font ${formatNombre(attendu, 2)}, pas ${formatNombre(montant, 2)}. Corrigez la quantité, le prix unitaire ou le total.`
}

/**
 * COM-02 (revue Codex du 2026-11-12) : HT et TVA fournis doivent être
 * cohérents avec le TTC et le taux (somme exacte au centime) ; absents, la
 * route les calcule. Une modification partielle se contrôle dans la route,
 * contre l'écriture relue sous verrou.
 */
export const schemaCreationVenteManuelle = (devise: string | null = 'EUR') => venteManuelleBase.superRefine((v, ctx) => {
  const refus = refusVentilationFournie(v.montant, v.tauxTVA, v.montantHT, v.montantTVA)
  if (refus) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['montantTVA'], message: refus })
  const total = refusTotal(v.quantite, v.prixUnitaire, v.montant, devise)
  if (total) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['montant'], message: total })
  if (v.paye && v.modeReglement === 'À crédit') ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['modeReglement'], message: REFUS_PAYEE_A_CREDIT })
}).transform((v) => ({ ...v, montant: v.montantHT == null && v.montantTVA == null ? arrondiDevise(v.montant, devise) : v.montant, paye: v.paye ?? v.modeReglement !== 'À crédit' }))

export const createVenteManuelleSchema = schemaCreationVenteManuelle()

export const updateVenteManuelleSchema = venteManuelleBase.partial().extend({
  id: z.number().int().min(1, 'ID requis'),
})
