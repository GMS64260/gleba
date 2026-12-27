import { z } from 'zod'
import { finDuJourEnCours } from '@/lib/commercial/dates-stock'
import { MODES_ENCAISSEMENT } from './reglement'

/** Jour où l'argent a bougé, « AAAA-MM-JJ », aujourd'hui au plus tard. */
export const dateMouvementSchema = z
  .string({ error: 'Indiquez la date.' })
  .transform((jour, ctx) => {
    const refuser = (message: string) => {
      ctx.addIssue({ code: 'custom', message })
      return z.NEVER
    }
    const date = new Date(`${jour}T00:00:00.000Z`)
    // `2027-02-30` deviendrait le 2 mars : une date saisie se relit telle quelle.
    if (!/^\d{4}-\d{2}-\d{2}$/.test(jour) || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== jour || date < new Date('1990-01-01')) return refuser('Date invalide.')
    return date > finDuJourEnCours() ? refuser('La date ne peut pas être dans le futur.') : date
  })

/** Mode par lequel l'argent a réellement bougé. */
export const modeMouvementSchema = (message: string) =>
  z.string({ error: message }).refine((m) => (MODES_ENCAISSEMENT as readonly string[]).includes(m), message)

/** Somme rendue au client d'une vente annulée : commande de boutique, réservation d'élevage. */
export const mouvementClientSchema = z.object({
  date: dateMouvementSchema,
  modeReglement: modeMouvementSchema('Indiquez comment le client a été remboursé.'),
  reference: z.string({ error: 'Référence invalide.' }).trim().max(200, 'Référence trop longue (200 caractères au plus).').optional(),
}, { error: 'Indiquez si le client a été remboursé, à quelle date et comment.' })
