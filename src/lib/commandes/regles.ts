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

export const jourLivraisonSchema = z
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
export type SuiviProduit = {
  especeId: string | null
  produit: string
  unite: UniteQuantite
  commande: number
  /** Parti avec un bon livré. */
  livre: number
  /** Sur un bon en brouillon ou émis, pas encore parti. */
  enBon: number
  /** Commandé et pas encore livré. */
  reste: number
  /** Reste qui n'est sur aucun bon. */
  aPreparer: number
}
export type LigneNonComparee = { produit: string; unite: string; quantite: number }
export type SuiviLivraison = { produits: SuiviProduit[]; nonComparees: LigneNonComparee[] }

/** « Carottes de Nantes » et « Carotte » : mêmes mots, au pluriel près, dans un sens ou dans l'autre. */
export function memeProduit(a: string, b: string): boolean {
  const mots = (texte: string) => normalizeReferentielKey(texte).split(/[^\p{L}\p{N}]+/u).filter(Boolean).map((m) => (m.length > 3 ? m.replace(/[sx]$/, '') : m))
  const [ma, mb] = [mots(a), mots(b)]
  const dans = (petit: string[], grand: string[]) => petit.length > 0 && petit.every((m) => grand.includes(m))
  return dans(ma, mb) || dans(mb, ma)
}

const uniteDe = (texte: string) => {
  const t = texte.trim().toLowerCase()
  return UNITES_QUANTITE.find((u) => [u, libelleUniteQuantite(u, 1), libelleUniteQuantite(u, 2)].includes(t))
}
const millieme = (n: number) => Math.round(n * 1000) / 1000

/**
 * Où en est une commande : par produit et par unité, le commandé, le livré, ce
 * qu'un bon attend et le reste.
 *
 * Vingt kilos de carottes ne servent pas dix kilos de carottes et dix de
 * tomates ; et une seule ligne en « cagette » faisait taire tout le contrôle :
 * un bon de 3 kg fermait une commande de 30 (contre-revue du 2026-12-28).
 * Une ligne de bon va au produit de son lot, sinon à celui qu'elle nomme, sinon
 * au seul produit commandé. Sans produit reconnu, elle sert ce qui manque dans
 * son unité. `nonComparees` : ce qui ne se déduit de rien, un lot d'une autre
 * espèce ou une autre unité. 27 kg de pommes de terre fermaient une commande de
 * carottes, et 5 kg livrés pour dix bottes disparaissaient sans un mot.
 */
export function suivreLivraison(commande: readonly LigneAServir[], livrees: readonly LigneAServir[], enBon: readonly LigneAServir[] = []): SuiviLivraison {
  const demandes: SuiviProduit[] = []
  for (const l of commande) {
    const unite = uniteDe(l.unite)
    if (!unite) continue
    const deja = demandes.find((d) => d.unite === unite && (l.especeId ? d.especeId === l.especeId : !d.especeId && memeProduit(d.produit, l.produit)))
    if (deja) deja.commande += l.quantite
    else demandes.push({ produit: l.produit, especeId: l.especeId ?? null, unite, commande: l.quantite, livre: 0, enBon: 0, reste: 0, aPreparer: 0 })
  }
  const unSeul = new Set(demandes.map((d) => d.especeId ?? d.produit)).size === 1
  const nonComparees: LigneNonComparee[] = []
  const verser = (lignes: readonly LigneAServir[], champ: 'livre' | 'enBon') => {
    const sansProduit = new Map<UniteQuantite, number>()
    for (const l of lignes) {
      const unite = uniteDe(l.unite)
      const deLespece = demandes.filter((d) => l.especeId && d.especeId === l.especeId)
      const visees = deLespece.length ? deLespece : demandes.filter((d) => memeProduit(d.produit, l.produit))
      const etrangere = !visees.length && !!l.especeId && demandes.every((d) => d.especeId)
      const cible = (visees.length ? visees : unSeul && !etrangere ? demandes : []).find((d) => d.unite === unite)
      if (cible) cible[champ] += l.quantite
      else if (unite && !visees.length && !etrangere && demandes.some((d) => d.unite === unite)) sansProduit.set(unite, (sansProduit.get(unite) ?? 0) + l.quantite)
      else nonComparees.push({ produit: l.produit, unite: unite ? libelleUniteQuantite(unite, l.quantite) : l.unite, quantite: l.quantite })
    }
    for (const d of demandes) {
      const libre = Math.min(Math.max(0, d.commande - d.livre - d.enBon), sansProduit.get(d.unite) ?? 0)
      if (libre <= 0) continue
      sansProduit.set(d.unite, sansProduit.get(d.unite)! - libre)
      d[champ] += libre
    }
  }
  verser(livrees, 'livre')
  verser(enBon, 'enBon')
  return {
    produits: demandes.map((d) => ({
      ...d,
      commande: millieme(d.commande),
      livre: millieme(d.livre),
      enBon: millieme(d.enBon),
      reste: Math.max(0, millieme(d.commande - d.livre)),
      aPreparer: Math.max(0, millieme(d.commande - d.livre - d.enBon)),
    })),
    nonComparees,
  }
}

/** Tout est parti : la commande se clôt d'elle-même. */
export const toutLivre = (suivi: SuiviLivraison): boolean => suivi.produits.some((p) => p.livre > 0) && suivi.produits.every((p) => p.reste === 0)

export const ETATS_PREPARATION = ['a_preparer', 'en_cours', 'prete'] as const
export type EtatPreparation = (typeof ETATS_PREPARATION)[number]
export const LIBELLES_PREPARATION: Record<EtatPreparation, string> = { a_preparer: 'À préparer', en_cours: 'En cours', prete: 'Prête' }

const texteCourt = (max: number, trop: string) => z.string().trim().max(max, trop).nullish().transform((t) => t || null)

/** Ce qu'on change sur une commande sans la ressaisir : son état, ou son jour quand le reste est reporté. */
export const suiteCommandeSchema = z.union([
  z.object({ statut: z.enum(STATUTS_COMMANDE), motif: texteCourt(300, 'Motif trop long (300 caractères au plus)') }),
  z.object({ dateLivraison: jourLivraisonSchema }),
])

export const preparationSchema = z.object({
  preparation: z.enum(ETATS_PREPARATION),
  responsable: texteCourt(80, 'Nom trop long (80 caractères au plus)'),
  lots: z.array(z.object({
    recolteId: z.number().int().positive(),
    quantite: z.number('Indiquez la quantité prise dans chaque lot').positive('Indiquez la quantité prise dans chaque lot').max(1_000_000),
    caisse: texteCourt(40, 'Nom de caisse trop long (40 caractères au plus)'),
    /** Espèce du lot à l'écran : corrigé depuis, il serait mis de côté pour un autre produit de la commande. */
    especeLue: z.string().max(200).optional(),
  })).max(100, 'Cent lots au plus par commande'),
})
export type ContenuPreparation = z.infer<typeof preparationSchema>

export const contenuCommandeSchema = z.object({
  clientId: z.number('Choisissez un client').int().positive('Choisissez un client'),
  dateLivraison: jourLivraisonSchema,
  notes: z.string().trim().max(1000, 'Note trop longue (1 000 caractères au plus)').optional().nullable(),
  tournee: texteCourt(60, 'Nom de tournée trop long (60 caractères au plus)'),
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
