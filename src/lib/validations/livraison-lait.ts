import { z } from 'zod'
import { dateReelle } from './jour-reel'

export const livraisonLaitSchema = z.object({
  date: dateReelle(),
  // Au centilitre, la précision enregistrée : 0,004 L devenait une livraison de 0 L.
  litres: z.coerce.number({ error: 'Volume livré illisible.' }).positive({ message: 'Le volume livré doit être supérieur à zéro.' })
    .refine((v) => Math.round(v * 100) > 0, { message: 'Volume trop petit : la livraison se saisit au centilitre près (0,01 L au moins).' }),
  laiterie: z.string().max(200).nullable().optional(),
  tb: z.coerce.number().min(0).max(100).nullable().optional(),
  tp: z.coerce.number().min(0).max(100).nullable().optional(),
  // Cellules/germes en ×10³/mL (milliers/mL). Plafond garde-fou : au-delà de
  // 20 000 (= 20 M/mL, invraisemblable) c'est presque sûrement une saisie en
  // valeur BRUTE (ex. 650000 au lieu de 650) — on rejette avec un message clair.
  cellules: z.coerce.number({ error: 'Cellules illisibles.' }).int({ message: 'Cellules : un nombre entier de milliers par mL (650 pour 650 000).' }).min(0, { message: 'Cellules : pas de valeur négative.' }).max(20000, { message: 'Cellules en milliers/mL (ex. 650 pour 650 000). Une valeur brute (> 20 000) est probablement une erreur d’unité.' }).nullable().optional(),
  germes: z.coerce.number({ error: 'Germes illisibles.' }).int({ message: 'Germes : un nombre entier de milliers par mL (25 pour 25 000).' }).min(0, { message: 'Germes : pas de valeur négative.' }).max(20000, { message: 'Germes en milliers/mL (ex. 25 pour 25 000). Une valeur brute (> 20 000) est probablement une erreur d’unité.' }).nullable().optional(),
  lipolyse: z.coerce.number().min(0).nullable().optional(),
  notes: z.string().max(2000).nullable().optional(),
  // Bilan matière du lait (2026-11-03) : confirme une livraison qui dépasse le
  // lait collecté sur 7 jours (réponse 422 `LAIT_INDISPONIBLE`).
  confirmerLaitIndisponible: z.boolean().optional(),
})
