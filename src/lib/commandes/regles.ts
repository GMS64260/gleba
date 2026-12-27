/** Saisie d'une commande : mêmes règles à l'écran et au serveur. */
import { z } from 'zod'
import { UNITES_QUANTITE, libelleUniteQuantite, type UniteQuantite } from '@/lib/recolte/projection'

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

/** Une laitue ne se coupe pas : 1,5 s'enregistrait, puis s'affichait 2 (revue du 2026-12-27). */
const seCompteEnEntier = (l: { quantite: number; unite: UniteQuantite }) => l.unite === 'kg' || Number.isInteger(l.quantite)
/** Un poids se tient au gramme, comme le stock : en dessous, l'écran affichait « 0 kg ». */
const auGramme = (l: { quantite: number; unite: UniteQuantite }) => l.unite !== 'kg' || Math.abs(l.quantite * 1000 - Math.round(l.quantite * 1000)) < 1e-6

/** Quantités d'une commande que son bon ne livre pas, par unité. Une unité inconnue ne se compare pas. */
export function resteAServir(commande: readonly { quantite: number; unite: string }[], bon: readonly { quantite: number; unite: string }[]): { unite: UniteQuantite; quantite: number }[] {
  const uniteDe = (texte: string) => {
    const t = texte.trim().toLowerCase()
    return UNITES_QUANTITE.find((u) => [u, libelleUniteQuantite(u, 1), libelleUniteQuantite(u, 2)].includes(t))
  }
  const livre = new Map<UniteQuantite, number>()
  for (const l of bon) {
    const unite = uniteDe(l.unite)
    if (!unite) return []
    livre.set(unite, (livre.get(unite) ?? 0) + l.quantite)
  }
  return UNITES_QUANTITE.flatMap((unite) => {
    const demande = commande.reduce((s, l) => (l.unite === unite ? s + l.quantite : s), 0)
    const reste = Math.round((demande - (livre.get(unite) ?? 0)) * 1000) / 1000
    return reste > 0 ? [{ unite, quantite: reste }] : []
  })
}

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
      }).refine((l) => l.especeId || l.produit, 'Choisissez un produit sur chaque ligne')
        .refine(seCompteEnEntier, 'Les pièces, les bottes et les tiges se comptent : indiquez un nombre entier')
        .refine(auGramme, 'Un poids se note au gramme près, soit trois chiffres après la virgule'),
    )
    .min(1, 'Ajoutez au moins un produit')
    .max(50, 'Cinquante produits au plus par commande'),
})
export type ContenuCommande = z.infer<typeof contenuCommandeSchema>
