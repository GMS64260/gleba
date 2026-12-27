/** Saisie d'une commande : mêmes règles à l'écran et au serveur. */
import { z } from 'zod'
import { UNITES_QUANTITE, type UniteQuantite } from '@/lib/recolte/projection'

export const STATUTS_COMMANDE = ['a_confirmer', 'confirmee', 'livree', 'annulee'] as const
export type StatutCommande = (typeof STATUTS_COMMANDE)[number]

export const LIBELLES_STATUT_COMMANDE: Record<StatutCommande, string> = {
  a_confirmer: 'À confirmer',
  confirmee: 'Confirmée',
  livree: 'Livrée',
  annulee: 'Annulée',
}

/** Une commande encore à honorer pèse sur les récoltes. */
export const estAHonorer = (statut: string): boolean => statut === 'a_confirmer' || statut === 'confirmee'

const jour = z
  .string()
  .regex(/^20\d\d-\d\d-\d\d$/, 'Indiquez la date de livraison')
  .refine((s) => {
    const d = new Date(`${s}T00:00:00Z`)
    return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(s)
  }, 'Cette date de livraison n’existe pas')

/** Bon encore à livrer : c'est lui qui passera la commande en livrée. */
export const bonALivrer = (bon: { statut: string } | null): boolean => bon?.statut === 'brouillon' || bon?.statut === 'emis'

export const contenuCommandeSchema = z.object({
  clientId: z.number('Choisissez un client').int().positive('Choisissez un client'),
  dateLivraison: jour,
  notes: z.string().trim().max(1000, 'Note trop longue (1 000 caractères au plus)').optional().nullable(),
  lignes: z
    .array(
      z.object({
        especeId: z.string().min(1).max(200).nullable(),
        produit: z.string().trim().max(120, 'Nom de produit trop long').default(''),
        quantite: z
          .number('Indiquez une quantité pour chaque produit')
          .finite()
          .positive('Indiquez une quantité supérieure à zéro')
          .max(1_000_000, 'Cette quantité est trop grande'),
        unite: z.enum(UNITES_QUANTITE as unknown as [UniteQuantite, ...UniteQuantite[]]),
      }).refine((l) => l.especeId || l.produit, 'Choisissez un produit sur chaque ligne'),
    )
    .min(1, 'Ajoutez au moins un produit')
    .max(50, 'Cinquante produits au plus par commande'),
})
export type ContenuCommande = z.infer<typeof contenuCommandeSchema>
