/** Saisie d'une commande : mêmes règles à l'écran et au serveur. */
import { z } from 'zod'
import { normalizeReferentielKey } from '@/lib/normalize'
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

type LigneAServir = { quantite: number; unite: string; produit: string; especeId?: string | null }
export type ResteAServir = { produit: string; unite: UniteQuantite; quantite: number }

/** « Carottes de Nantes » et « Carotte » : mêmes mots, au pluriel près, dans un sens ou dans l'autre. */
function memeProduit(a: string, b: string): boolean {
  const mots = (texte: string) => normalizeReferentielKey(texte).split(/[^\p{L}\p{N}]+/u).filter(Boolean).map((m) => (m.length > 3 ? m.replace(/[sx]$/, '') : m))
  const [ma, mb] = [mots(a), mots(b)]
  const dans = (petit: string[], grand: string[]) => petit.length > 0 && petit.every((m) => grand.includes(m))
  return dans(ma, mb) || dans(mb, ma)
}

/**
 * Ce qu'un bon ne livre pas de sa commande, produit par produit et par unité.
 *
 * Vingt kilos de carottes ne servent pas dix kilos de carottes et dix de
 * tomates ; et une seule ligne en « cagette » faisait taire tout le contrôle :
 * un bon de 3 kg fermait une commande de 30 (contre-revue du 2026-12-28).
 * Une ligne du bon va au produit de son lot, sinon à celui qu'elle nomme, sinon
 * au seul produit commandé. Sans produit reconnu, elle sert ce qui manque dans
 * son unité. `nonComparees` : ses lignes dans une unité que Gleba ne connaît pas.
 */
export function resteAServir(commande: readonly LigneAServir[], bon: readonly LigneAServir[]): { reste: ResteAServir[]; nonComparees: { produit: string; unite: string; quantite: number }[] } {
  const uniteDe = (texte: string) => {
    const t = texte.trim().toLowerCase()
    return UNITES_QUANTITE.find((u) => [u, libelleUniteQuantite(u, 1), libelleUniteQuantite(u, 2)].includes(t))
  }
  const demandes: (ResteAServir & { especeId?: string | null })[] = []
  for (const l of commande) {
    const unite = uniteDe(l.unite)
    if (!unite) continue
    const deja = demandes.find((d) => d.unite === unite && (l.especeId ? d.especeId === l.especeId : !d.especeId && memeProduit(d.produit, l.produit)))
    if (deja) deja.quantite += l.quantite
    else demandes.push({ produit: l.produit, especeId: l.especeId, unite, quantite: l.quantite })
  }
  const unSeul = new Set(demandes.map((d) => d.especeId ?? d.produit)).size === 1
  const vise = (l: LigneAServir) =>
    demandes.filter((d) => (l.especeId && d.especeId ? l.especeId === d.especeId : memeProduit(d.produit, l.produit)))
  const sansProduit = new Map<UniteQuantite, number>()
  const nonComparees: { produit: string; unite: string; quantite: number }[] = []
  for (const l of bon) {
    const unite = uniteDe(l.unite)
    if (!unite) {
      nonComparees.push({ produit: l.produit, unite: l.unite, quantite: l.quantite })
      continue
    }
    const visees = vise(l)
    const cible = (visees.length ? visees : unSeul ? demandes : []).find((d) => d.unite === unite)
    if (cible) cible.quantite -= l.quantite
    else if (!visees.length) sansProduit.set(unite, (sansProduit.get(unite) ?? 0) + l.quantite)
  }
  const reste: ResteAServir[] = []
  for (const d of demandes) {
    const libre = Math.min(Math.max(0, d.quantite), sansProduit.get(d.unite) ?? 0)
    if (libre > 0) sansProduit.set(d.unite, sansProduit.get(d.unite)! - libre)
    const quantite = Math.round((d.quantite - libre) * 1000) / 1000
    if (quantite > 0) reste.push({ produit: d.produit, unite: d.unite, quantite })
  }
  return { reste, nonComparees }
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
