import { z } from 'zod'
import { caseInsensitiveEnum } from './case-insensitive-enum'
import { modeReglementSchema } from './reglement'
import { dateReelle } from './jour-reel'

export const venteProduitTypeSchema = caseInsensitiveEnum([
  'oeufs',
  'viande',
  'animal_vivant',
  'lait',
  'fromage',
  'miel',
  'cire',
  'propolis',
  'pollen',
  'gelee_royale',
  'autre_ruche',
  'autre',
] as const)

// Bug cmp8rzcjc (Marc 2026-05-16) — une vente fantôme (animal inexistant,
// prix unitaire 0, statut Payé) pouvait être créée. On verrouille :
//  - prix unitaire > 0 sauf si paye=false (don/échantillon en attente)
//  - une vente payée à 0 € est rejetée (incohérent en compta)
//  - animalId, si fourni, est validé en API contre le cheptel
export const venteProduitSchema = z
  .object({
    date: dateReelle().optional(),
    // DEV1 T1 — Résilient à la casse.
    type: venteProduitTypeSchema,
    description: z.string().max(500).nullable().optional(),
    quantite: z.number().positive('La quantité doit être positive'),
    unite: z.string().min(1, 'Unité requise'),
    prixUnitaire: z.number().min(0, 'Le prix doit être positif ou nul'),
    client: z.string().max(200).nullable().optional(),
    destinationId: z.string().nullable().optional(),
    // Décision du 2026-10-30 : une vente démarre payée, comme avant le
    // 2026-10-28 ; `paye: false` en fait une vente à crédit. Absent, le statut
    // se déduit du mode : « À crédit » reste à encaisser.
    paye: z.boolean().optional(),
    modeReglement: modeReglementSchema,
    // Le taux par défaut dépend du produit et est appliqué par l'API. Il reste
    // facultatif ici pour préserver les appelants historiques.
    tauxTVA: z.number().min(0).max(100).optional(),
    animalId: z.number().int().nullable().optional(),
    // N° de l'exploitation de l'acheteur d'un animal vivant : exigé par la
    // déclaration de sortie, écrit sur la fiche dans la transaction de la vente.
    nExploitationDestination: z.string().max(50).nullable().optional(),
    // Review caprin 2026-07-21 — vente de fromage : lien vers le lot de
    // fabrication (traçabilité + décrément du stock de cave). Requis pour une
    // vente de type 'fromage' (contrôlé en API).
    lotFromageId: z.string().min(1).nullable().optional(),
    // Ticket cms1vqsqu — cession à titre gratuit (don / autoconsommation) :
    // seule justification acceptée d'un prix à 0 € pour un animal vivant.
    // Pas de colonne dédiée : l'API matérialise la convention « prixTotal 0 +
    // notes préfixées [Cession gratuite] ».
    cessionGratuite: z.boolean().optional().default(false),
    // Ticket cms1vqsqu — marqueur posé par le formulaire Ventes (VentesSubTab)
    // pour activer la validation stricte animal_vivant (prix > 0 ou cession
    // gratuite, acquéreur requis). Les appelants historiques (ex : bouton
    // « Vendre » de la fiche animal) ne l'envoient pas et restent fonctionnels.
    validationVente: z.boolean().optional(),
    // Bilan matière du lait (2026-11-03) : confirme une sortie qui dépasse le
    // lait collecté sur 7 jours (réponse 422 `LAIT_INDISPONIBLE`).
    confirmerLaitIndisponible: z.boolean().optional(),
    // Revue du 2026-12-19 : confirme la vente d'un fromage dont le lot contient
    // du lait écarté (réponse 422 `FROMAGE_LAIT_ECARTE`).
    confirmerLaitEcarte: z.boolean().optional(),
    // FB-YZENNB : confirme la vente d'un stock promis à des commandes en cours
    // de la boutique (réponse 422 `STOCK_PROMIS_BOUTIQUE`).
    confirmerStockPromis: z.boolean().optional(),
    notes: z.string().max(5000).nullable().optional(),
  })
  .transform((d) => ({ ...d, paye: d.paye ?? d.modeReglement !== 'À crédit' }))
  .refine((d) => !(d.paye && d.modeReglement === 'À crédit'), {
    message:
      'Une vente à crédit reste à encaisser : décochez « Vente payée » ou choisissez le mode du règlement reçu.',
    path: ['modeReglement'],
  })
  .refine((d) => !(d.paye === true && d.prixUnitaire === 0 && !d.cessionGratuite), {
    message:
      'Une vente payée ne peut pas avoir un prix unitaire nul (incohérent en comptabilité). Décochez « Vente payée » ou saisissez un prix.',
    path: ['prixUnitaire'],
  })
