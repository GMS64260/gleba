import { z } from 'zod'
import { MODES_REGLEMENT } from './reglement'
import { dateReelle } from './jour-reel'

export const cibleReglementSchema = z.object({
  type: z.enum(['Facture', 'VenteProduit', 'VenteManuelle', 'DepenseManuelle', 'Emprunt', 'EcheanceEmprunt']),
  id: z.coerce.number().int().positive(),
})
export type CibleDeReglement = z.infer<typeof cibleReglementSchema>
export const nouveauReglementSchema = cibleReglementSchema.extend({
  montant: z.union([z.number(), z.string().min(1).max(30)]),
  /** Devise dans laquelle l'écran montrait le montant ; absente, celle de la pièce. */
  devise: z.string().regex(/^[A-Z]{3}$/).optional(),
  // Un jour qui n'existe pas (31 septembre) était lu 1er octobre : le virement passait dans les
  // encaissements du trimestre suivant (fiche du 2026-12-31). Refusé, comme les autres saisies datées.
  date: dateReelle({ obligatoire: true }).pipe(z.date({ error: 'Date invalide.' }).min(new Date('1990-01-01'), 'Date invalide : trop ancienne.')),
  modeReglement: z
    .enum(MODES_REGLEMENT)
    .refine((v) => v !== 'À crédit', 'Un règlement doit avoir un mode de paiement effectif.'),
  reference: z.string().trim().max(200).optional(),
  notes: z.string().trim().max(2000).optional(),
  cleIdempotence: z.string().min(16).max(100),
  remboursement: z.boolean().optional(),
  regularisationHistorique: z.boolean().optional(),
  /** Pièce que la fenêtre montrait (`etatPiece` de la lecture) ; absent (ancien écran), rien n'est comparé. */
  etatVu: z.string().max(1000).optional(),
})
export const annulerReglementSchema = z.object({
  id: z.string().min(1).max(100),
  motif: z.string().trim().min(3).max(500),
  /** `erreur` : la saisie était fausse ; `rejet` : l'argent est venu puis reparti. */
  nature: z.enum(['erreur', 'rejet']).default('erreur'),
  /** Référence et note que la fenêtre d'annulation montrait ; absentes (ancien écran), rien n'est comparé. */
  referenceLue: z.string().nullable().optional(),
  notesLue: z.string().nullable().optional(),
})
/**
 * Correction en place d'un règlement : référence et note seulement. Tout autre
 * champ (montant, date, mode, pièce) est refusé : il change l'écriture, et
 * passe par l'annulation de la saisie puis une nouvelle saisie.
 */
export const corrigerReglementSchema = z
  .object({
    id: z.string().min(1).max(100),
    reference: z.string().trim().max(200),
    notes: z.string().trim().max(2000),
    // Valeurs que l'écran avait sous les yeux (contrôle d'une modification concurrente).
    referenceLue: z.string().nullable(),
    notesLue: z.string().nullable(),
  })
  .strict()
export const compteBancaireSchema = z.object({
  nom: z.string().trim().min(1).max(100),
  devise: z
    .string()
    .regex(/^[A-Z]{3}$/)
    .default('EUR'),
})
export const rapprochementSchema = z
  .object({
    operationId: z.string().min(1).max(100),
    partie: z.enum(['principal', 'frais']).default('principal'),
    reglementId: z.string().min(1).max(100).optional(),
    modeReglement: z
      .enum(MODES_REGLEMENT)
      .refine((v) => v !== 'À crédit')
      .optional(),
    cible: cibleReglementSchema.optional(),
    montant: z.union([z.number(), z.string().min(1).max(30)]).optional(),
    cleIdempotence: z.string().min(16).max(100),
    remboursement: z.boolean().optional(),
  })
  .refine(
    (v) => Boolean(v.reglementId) !== Boolean(v.cible),
    'Choisissez un règlement existant ou une pièce à régler.',
  )
