import { z } from 'zod'
import { dateReelle } from './jour-reel'
import { isValidIdentifiant, TYPES_IDENTIFIANT, type TypeIdentifiant } from '@/lib/identification-animal'
import { caseInsensitiveEnum } from './case-insensitive-enum'
import { normaliserSexe, SEXES_ANIMAL } from '@/lib/elevage/sexe'

/**
 * Borne plausible pour une date d'animal (naissance / arrivée).
 * Bug éleveur 2026-07-21 — une faute de frappe d'année ("0204" au
 * lieu de "2024") passait sans contrôle et faussait la compta (dépense
 * d'achat datée en l'an 204). On rejette toute année hors [1990 ; année+1].
 * `null`/`undefined` restent valides (champ optionnel).
 */
export function isPlausibleAnimalDate(d: Date | null | undefined): boolean {
  if (d == null) return true
  if (Number.isNaN(d.getTime())) return false
  const y = d.getFullYear()
  return y >= 1990 && y <= new Date().getFullYear() + 1
}

// Source unique des orientations de production valides (Animal.orientationProduction).
export const ORIENTATIONS_PRODUCTION = ['lait', 'viande', 'laine', 'mixte'] as const
export type OrientationProduction = (typeof ORIENTATIONS_PRODUCTION)[number]

export const animalSchema = z
  .object({
    especeAnimaleId: z.string().min(1, 'Espèce animale requise'),
    lotId: z.number().int().nullable().optional(),
    identifiant: z.string().max(100).nullable().optional(),
    // PROMPT 19A — type d'identifiant pour validation regex
    typeIdentifiant: z.enum(TYPES_IDENTIFIANT).nullable().optional(),
    nom: z.string().max(100).nullable().optional(),
    race: z.string().max(100).nullable().optional(),
    raceAnimaleId: z.string().nullable().optional(),
    orientationProduction: z.enum(ORIENTATIONS_PRODUCTION).nullable().optional(),
    // Normalisé à l'écriture, jamais stocké tel quel : un `'f'` hérité était
    // invisible dans le formulaire (aucune option correspondante) et excluait
    // l'animal de la liste des mères. Voir `@/lib/elevage/sexe`.
    sexe: z
      .string()
      .max(20)
      .nullable()
      .optional()
      .transform((value, ctx) => {
        if (value === undefined || value === null) return value
        const normalise = normaliserSexe(value)
        if (normalise === undefined) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: `Sexe « ${value} » non reconnu (attendu : ${SEXES_ANIMAL.join(', ')})`,
          })
          return z.NEVER
        }
        return normalise
      }),
    dateNaissance: dateReelle().nullable().optional(),
    dateArrivee: dateReelle().optional(),
    provenance: z.string().max(200).nullable().optional(),
    // PROMPT 19A — exploitations origine/destination (registre élevage)
    nExploitationOrigine: z.string().max(50).nullable().optional(),
    nExploitationDestination: z.string().max(50).nullable().optional(),
    // DEV1 T1 — Résilient à la casse : 'vente', 'VENTE', 'Vente' → 'Vente'.
    motifSortie: caseInsensitiveEnum(['Vente', 'Mort', 'Abattage', 'Réforme', 'Don'] as const).nullable().optional(),
    statutSanitaire: z
      .array(z.string().trim().min(1).max(200))
      .max(20)
      .optional()
      .default([]),
    prixAchat: z.number().min(0).nullable().optional(),
    prixAchatInclusDansLot: z.boolean().optional().default(false),
    // Cartographie élevage — parcelle de rattachement (bétail en individuel).
    parcelleGeoId: z.string().nullable().optional(),
    statut: z.string().max(50).default('actif'),
    posX: z.number().nullable().optional(),
    posY: z.number().nullable().optional(),
    mereId: z.number().int().nullable().optional(),
    // PROMPT 18 — Père relié au cheptel (FK) + fallback texte si père externe
    pereId: z.number().int().nullable().optional(),
    pereIdentifiant: z.string().max(100).nullable().optional(),
    // PROMPT 28 — Mère externe / hors troupeau (fallback texte, ex. mère décédée)
    mereIdentifiant: z.string().max(100).nullable().optional(),
    poidsActuel: z.number().min(0).nullable().optional(),
    couleur: z.string().max(50).nullable().optional(),
    // PROMPT 24 — lactation longue (trait sans tarir)
    lactationLongue: z.boolean().optional(),
    notes: z.string().max(5000).nullable().optional(),
  })
  .refine(
    (d) => isValidIdentifiant(d.identifiant, (d.typeIdentifiant as TypeIdentifiant | null) ?? null),
    {
      message: "Identifiant invalide pour le type sélectionné",
      path: ['identifiant'],
    }
  )
  .refine((d) => isPlausibleAnimalDate(d.dateNaissance), {
    message: "Année de naissance invalide (attendu entre 1990 et l'an prochain)",
    path: ['dateNaissance'],
  })
  .refine((d) => isPlausibleAnimalDate(d.dateArrivee), {
    message: "Année d'arrivée invalide (attendu entre 1990 et l'an prochain)",
    path: ['dateArrivee'],
  })
