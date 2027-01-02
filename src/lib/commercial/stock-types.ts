import { z } from 'zod'
import type { TraitementDarEnCours } from '@/lib/phyto/delai-avant-recolte'

export const TYPES_STOCK_COMMERCIAL = ['recolte', 'fruit', 'bois', 'boutique', 'oeufs', 'ruche', 'fromage', 'transforme'] as const
export type TypeStockCommercial = (typeof TYPES_STOCK_COMMERCIAL)[number]
export const champsArticleStock = {
  articleStockType: z.enum(TYPES_STOCK_COMMERCIAL).nullable().optional(),
  articleStockId: z.string().trim().min(1).max(120).nullable().optional(),
  /** Nom du stock affiché quand il a été choisi : contrôlé, jamais enregistré (`lot-de-document.ts`). */
  articleNom: z.string().max(500).nullable().optional(),
}
export interface ReferenceArticleStock { articleStockType?: string | null; articleStockId?: string | null }
export interface ArticleStockCommercial {
  type: TypeStockCommercial
  id: string
  nom: string
  categorie: string
  disponible: number | null
  unite: string
  prixTTC: number | null
  tauxTVA: number
  statutBio: string | null
  href: string
  dateLot?: string
  /** Numéro porté par l'étiquette du lot, cherché dans la liste mais absent du nom. */
  numLot?: string
  /** Regroupement des lots d'un même produit (type de fromage, espèce et variété de fruits) : la boutique le vend sans désigner le lot. */
  groupe?: string
  /** Pièces encore entières d'un lot de fromage sorti en partie au poids ; absent quand le compte fait foi. La boutique en ligne ne vend que celles-là. */
  piecesEntieres?: number
  avertissements?: string[]
  /**
   * Délai avant récolte légal en cours (verdict bloquant de
   * `src/lib/phyto/delai-avant-recolte.ts`) : le lot ne peut être ni livré,
   * ni facturé, ni préparé pour la caisse. `avertissements` garde tous les
   * messages, rappels informatifs compris, qui n'empêchent rien.
   */
  blocageDar?: { blocages: string[]; traitements: TraitementDarEnCours[] }
}
export function cleArticle(a: Pick<ArticleStockCommercial, 'type' | 'id'>) { return `${a.type}:${a.id}` }
/** Tout ce que l'écran doit dire d'un article, le motif de son blocage d'abord. */
export const messagesArticle = (a: Pick<ArticleStockCommercial, 'avertissements' | 'blocageDar'>) =>
  [...new Set([...(a.blocageDar?.blocages ?? []), ...(a.avertissements ?? [])])]
/**
 * Motif de blocage de la ligne d'un document, lu dans les stocks à la date de
 * la livraison : l'article peut y avoir été ajouté avant que la date change.
 */
export function blocageDeLigne(ligne: ReferenceArticleStock, stocks: readonly ArticleStockCommercial[]): string | null {
  if (!ligne.articleStockType || !ligne.articleStockId) return null
  return stocks.find((a) => a.type === ligne.articleStockType && a.id === ligne.articleStockId)?.blocageDar?.blocages.join(' ') ?? null
}
export function disponibleCommercial(lot: { quantite: number; stockDisponibleCommercial?: number | null }) {
  return lot.stockDisponibleCommercial ?? lot.quantite
}
/** Ces identifiants sont remappés lors du transfert d'un compte entre instances. */
export const MODELES_STOCK_COMMERCIAL: Record<string, string> = {
  // eslint-disable-next-line no-restricted-syntax -- noms de modèles Prisma, sans accent par construction
  recolte: 'Recolte', fruit: 'RecolteArbre', bois: 'ProductionBois', boutique: 'ProduitBoutique', fromage: 'LotFromage', transforme: 'LotTransforme',
}
export function stockEstDenombrable(unite: string) {
  return ['piece', 'pièce', 'pièces', 'unite', 'unité', 'unités', 'tige', 'tiges', 'botte', 'bottes', 'oeufs', 'œufs', 'boîte', 'douzaine', 'plateau', 'bouteille', 'bouteilles', 'pot', 'pots', 'bocal', 'bocaux', 'sachet', 'sachets'].includes(unite.toLowerCase())
}

export function quantiteBois(b: { volumeStere: number | null; volumeM3: number | null; poidsKg: number | null }) {
  return b.volumeStere != null ? { quantite: b.volumeStere, unite: 'stère' } : b.volumeM3 != null ? { quantite: b.volumeM3, unite: 'm³' } : { quantite: b.poidsKg ?? 0, unite: 'kg' }
}
