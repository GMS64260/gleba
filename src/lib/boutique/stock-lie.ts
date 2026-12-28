/**
 * Produit de la boutique relié à un stock du verger ou de l'élevage.
 *
 * Le produit ne tient pas de second compteur : son disponible se lit dans le
 * stock lié, converti par le conditionnement (quantité de l'unité du stock par
 * unité vendue : une douzaine d'œufs = 12 pièces, un pot de 500 g de miel =
 * 0,5 kg). Le lien et le conditionnement sont figés sur la ligne à la
 * commande ; la sortie passe par le stock commercial, comme un bon de livraison.
 */
import type { Prisma } from '@prisma/client'
import { PRODUITS_RUCHE } from '@/lib/elevage/produits-ruche'
import { stockEstDenombrable } from '@/lib/commercial/stock-types'

/**
 * Stocks que la boutique sait vendre aujourd'hui (FIFO natif). `fromage` :
 * la référence est le type de fromage de la cave (« Tomme »), servi sur ses
 * lots prêts du plus ancien au plus récent, à la pièce. `fruit` : l'espèce et
 * la variété de l'arbre (`cleFruits`), servies au kilo sur les récoltes du
 * verger, de la plus ancienne à la plus récente.
 */
export const TYPES_STOCK_LIE = ['oeufs', 'ruche', 'fromage', 'fruit'] as const
/**
 * Stocks qui se vendent aussi « à produire ». Les autres attendent un écran qui
 * montre ces besoins : une commande sans stock n'apparaîtrait nulle part.
 */
export const TYPES_A_PRODUIRE: readonly string[] = ['oeufs', 'ruche']
export const REF_FROMAGE_MAX = 100
const REF_FRUITS_MAX = 120
export type TypeStockLie = (typeof TYPES_STOCK_LIE)[number]
export interface StockLie { type: TypeStockLie; ref: string; conditionnement: number }
export interface ChampsStockLie { stockLieType: string | null; stockLieRef: string | null; stockLieConditionnement: number | null }

/**
 * Façon de vendre un produit relié :
 *  - `stock` : indexé sur le stock réel, la vitrine ne propose que ce qui reste ;
 *  - `a_produire` : commandable sans limite ; le stock sort à la livraison, une
 *    fois la production faite, et la commande ne retient rien d'ici là.
 */
export const MODES_STOCK_LIE = ['stock', 'a_produire'] as const
export type ModeStockLie = (typeof MODES_STOCK_LIE)[number]
/** Mode enregistré ; toute valeur absente ou inconnue vaut le stock réel, le plus prudent. */
export function lireModeStockLie(mode: unknown): ModeStockLie { return mode === 'a_produire' ? 'a_produire' : 'stock' }
export function validerModeStockLie(mode: unknown): ModeStockLie {
  if (mode === undefined || mode === null) return 'stock'
  if (typeof mode !== 'string' || !(MODES_STOCK_LIE as readonly string[]).includes(mode)) throw new ErreurStockLie('Choisissez de vendre le stock réel ou de vendre à produire.', 'stockLieMode')
  return mode as ModeStockLie
}

export const CONDITIONNEMENT_MAX = 1_000_000
const MILLI = 1000

export class ErreurStockLie extends Error {
  constructor(message: string, public champ = 'stockLie') { super(message); this.name = 'ErreurStockLie' }
}

/** Fruits d'un arbre tels qu'on les vend : espèce et variété, sinon le nom de l'arbre. */
export function libelleFruits(arbre: { nom: string; espece?: string | null; variete?: string | null }): string {
  const espece = arbre.espece?.trim(), variete = arbre.variete?.trim()
  return espece ? (variete ? `${espece} · ${variete}` : espece) : arbre.nom.trim() || 'Fruits du verger'
}
/** Référence du stock de fruits : « pommier » et « Pommier » sont le même stock. */
export function cleFruits(libelle: string): string {
  return libelle.trim().replace(/\s+/g, ' ').toLocaleLowerCase('fr-FR').slice(0, REF_FRUITS_MAX)
}
/** Référence du stock que la boutique relie à cet article ; `null` si elle ne le relie pas. */
export function refStockLie(a: { type: string; id: string; groupe?: string }): string | null {
  if (!(TYPES_STOCK_LIE as readonly string[]).includes(a.type)) return null
  if (a.type === 'fromage') return a.groupe || null
  if (a.type === 'fruit') return a.groupe ? cleFruits(a.groupe) : null
  return a.id
}

export function cleStockLie(lie: Pick<StockLie, 'type' | 'ref'>) { return `${lie.type}:${lie.ref}` }

/** Lien enregistré sur un produit ou figé sur une ligne ; `null` s'il n'y en a pas ou s'il est illisible. */
export function lireStockLie(o: ChampsStockLie): StockLie | null {
  if (!o.stockLieType || !o.stockLieRef || o.stockLieConditionnement == null) return null
  if (!(TYPES_STOCK_LIE as readonly string[]).includes(o.stockLieType)) return null
  if (!Number.isFinite(o.stockLieConditionnement) || o.stockLieConditionnement <= 0) return null
  return { type: o.stockLieType as TypeStockLie, ref: o.stockLieRef, conditionnement: o.stockLieConditionnement }
}

export function champsStockLie(lie: StockLie | null): ChampsStockLie {
  return { stockLieType: lie?.type ?? null, stockLieRef: lie?.ref ?? null, stockLieConditionnement: lie?.conditionnement ?? null }
}

function nombre(v: unknown): number {
  return typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v.trim().replace(',', '.')) : NaN
}

/**
 * Valide le lien saisi par le producteur. `uniteStock` est l'unité réelle du
 * stock (catalogue) : un stock dénombrable ne se vend que par conditionnements
 * entiers, sinon une vente sortirait une fraction d'œuf.
 */
export function validerStockLie(brut: unknown, uniteStock?: string): StockLie | null {
  if (brut === null || brut === undefined) return null
  if (typeof brut !== 'object') throw new ErreurStockLie('Stock lié invalide.')
  const { type, ref, conditionnement } = brut as Record<string, unknown>
  if (typeof type !== 'string' || !(TYPES_STOCK_LIE as readonly string[]).includes(type))
    throw new ErreurStockLie('Choisissez le stock à vendre : œufs, produit de la ruche, fromage de la cave ou fruits du verger.')
  const saisie = typeof ref === 'string' ? ref.trim() : ''
  const reference = type === 'oeufs' ? 'stock' : type === 'fruit' ? cleFruits(saisie) : saisie
  if (type === 'ruche' && !(PRODUITS_RUCHE as readonly string[]).includes(reference))
    throw new ErreurStockLie('Choisissez le produit de la ruche à vendre.')
  if (type === 'fromage' && (!reference || reference.length > REF_FROMAGE_MAX))
    throw new ErreurStockLie('Choisissez le fromage de la cave à vendre.')
  if (type === 'fruit' && !reference) throw new ErreurStockLie('Choisissez les fruits du verger à vendre.')
  const c = nombre(conditionnement)
  if (!Number.isFinite(c) || c <= 0 || c > CONDITIONNEMENT_MAX || Math.abs(c * MILLI - Math.round(c * MILLI)) > 1e-6)
    throw new ErreurStockLie('Conditionnement : indiquez la quantité de stock contenue dans une unité vendue (par exemple 12 pour une douzaine d’œufs, 0,5 pour un pot de 500 g).', 'stockLieConditionnement')
  const arrondi = Math.round(c * MILLI) / MILLI
  if ((type === 'oeufs' || type === 'fromage' || (uniteStock && stockEstDenombrable(uniteStock))) && !Number.isInteger(arrondi))
    throw new ErreurStockLie('Ce stock se compte en unités entières : le conditionnement doit être un nombre entier.', 'stockLieConditionnement')
  return { type: type as TypeStockLie, ref: reference, conditionnement: arrondi }
}

/**
 * Répartit une quantité sur des lots, du premier au dernier (ordre du
 * catalogue : le plus ancien d'abord). `null` si les lots ne la couvrent pas :
 * une ligne ne sort jamais à moitié.
 */
export function repartirFifo(lots: Array<{ id: string; disponible: number }>, demande: number): Array<{ id: string; quantite: number }> | null {
  let reste = Math.round(demande * MILLI)
  if (!(reste > 0)) return null
  const parts: Array<{ id: string; quantite: number }> = []
  for (const lot of lots) {
    if (reste <= 0) break
    const pris = Math.min(reste, Math.max(0, Math.round(lot.disponible * MILLI)))
    if (pris <= 0) continue
    parts.push({ id: lot.id, quantite: pris / MILLI })
    reste -= pris
  }
  return reste > 0 ? null : parts
}

/** Quantité à sortir du stock pour une quantité vendue, au millième. */
export function quantiteStockLie(quantiteVendue: number, conditionnement: number): number {
  return Math.round(quantiteVendue * conditionnement * MILLI) / MILLI
}

/** Pas de vente proposés, en millièmes d'unité vendue, du plus fin au plus gros. */
const PAS_DE_VENTE = [1, 5, 10, 50, 100, 250, 500, 1000]

/**
 * Plus petit pas de quantité vendue que le stock sait sortir : il en faut au
 * moins un millième d'unité de stock, ou une pièce entière. En dessous, la
 * sortie s'arrondissait à zéro : la commande était acceptée, puis impossible à
 * préparer (signalement du 2026-12-27).
 */
export function pasStockLie(conditionnement: number, stockDenombrable: boolean): number {
  const contenu = Math.round(conditionnement * MILLI)
  const pas = PAS_DE_VENTE.find((p) => (stockDenombrable ? (p * contenu) % (MILLI * MILLI) === 0 : p * contenu >= MILLI))
  return (pas ?? MILLI) / MILLI
}

/** La quantité vendue est un multiple du pas que le stock sait sortir. */
export function respectePasStockLie(quantite: number, pas: number): boolean {
  return Math.round(quantite * MILLI) % Math.round(pas * MILLI) === 0
}

/**
 * Nombre d'unités de vente encore commandables : stock disponible moins ce que
 * les commandes en cours retiennent, divisé par le conditionnement. Une unité
 * vendue à la pièce ne se propose qu'entière.
 */
export function commandableStockLie(disponibleStock: number, retenu: number, conditionnement: number, uniteVenteEntiere: boolean): number {
  const reste = Math.round(disponibleStock * MILLI) - Math.round(retenu * MILLI)
  if (!(reste > 0) || !(conditionnement > 0)) return 0
  const unites = reste / Math.round(conditionnement * MILLI)
  return uniteVenteEntiere ? Math.floor(unites + 1e-9) : Math.floor(unites * MILLI + 1e-6) / MILLI
}

type DbLignes = Pick<Prisma.TransactionClient, 'ligneCommandeBoutique'>

/** Lignes dont la quantité est promise au client et encore dans le stock. */
const lignesQuiRetiennent = (userId: string) => ({
  // Une vente « à produire » promet une production à venir, pas le stock
  // présent : seules les lignes « stock réel » retiennent.
  AND: [{ OR: [{ stockLieMode: null }, { stockLieMode: 'stock' }] }],
  stockLieType: { not: null },
  // Une commande livrée ne retient plus rien : si sa sortie n'a pas pu se
  // faire (reprise sans stock), l'écart est au journal, pas dans la vitrine.
  commande: { userId, statut: { notIn: ['annulee', 'livree'] } },
  mouvementsStock: { none: { origineRetourId: null } },
}) satisfies Prisma.LigneCommandeBoutiqueWhereInput

/** Numéros des commandes en cours qui retiennent l'un de ces stocks (`type:ref`), de la plus ancienne à la plus récente. */
export async function commandesRetenant(db: DbLignes, userId: string, cles: ReadonlySet<string>): Promise<string[]> {
  if (!cles.size) return []
  const lignes = await db.ligneCommandeBoutique.findMany({
    where: lignesQuiRetiennent(userId),
    select: { stockLieType: true, stockLieRef: true, stockLieConditionnement: true, commande: { select: { numero: true } } },
    orderBy: [{ commande: { createdAt: 'asc' } }, { id: 'asc' }],
  })
  return [...new Set(lignes.flatMap((l) => {
    const lie = lireStockLie(l)
    return lie && cles.has(cleStockLie(lie)) ? [l.commande.numero] : []
  }))]
}

/**
 * Stock retenu par les commandes en cours, par stock lié (unité du stock) :
 * lignes reliées de commandes ni annulées ni livrées dont la sortie n'a pas
 * encore eu lieu. Une commande payée restée sans stock continue de retenir sa quantité.
 */
export async function stockLieRetenu(db: DbLignes, userId: string, avant?: { id: number; createdAt: Date }): Promise<Map<string, number>> {
  return quantitesParStock(db, {
    // `avant` : seulement les commandes passées avant celle-ci. La retenue
    // suit l'ordre des commandes : quand le stock ne couvre plus toutes les
    // retenues, la plus ancienne sort quand même, au lieu que chacune bloque
    // sur la retenue des autres.
    ...(avant ? { OR: [{ commande: { createdAt: { lt: avant.createdAt } } }, { commande: { createdAt: avant.createdAt, id: { lt: avant.id } } }] } : {}),
    ...lignesQuiRetiennent(userId),
  })
}

/**
 * Stock que d'autres clients, déjà prévenus, viendront prendre : lignes « à
 * produire » des commandes « prêtes », qui ne retiennent rien. Sans elles, deux
 * clients étaient invités à retirer les mêmes œufs.
 */
export function stockLieAnnonce(db: DbLignes, userId: string, saufCommandeId: number): Promise<Map<string, number>> {
  return quantitesParStock(db, {
    stockLieMode: 'a_produire', stockLieType: { not: null },
    commande: { userId, statut: 'prete', id: { not: saufCommandeId } },
    mouvementsStock: { none: { origineRetourId: null } },
  })
}

async function quantitesParStock(db: DbLignes, where: Prisma.LigneCommandeBoutiqueWhereInput): Promise<Map<string, number>> {
  const lignes = await db.ligneCommandeBoutique.findMany({
    where,
    select: { quantite: true, stockLieType: true, stockLieRef: true, stockLieConditionnement: true },
  })
  const retenu = new Map<string, number>()
  for (const l of lignes) {
    const lie = lireStockLie(l)
    if (!lie) continue
    const cle = cleStockLie(lie)
    retenu.set(cle, Math.round(((retenu.get(cle) ?? 0) + quantiteStockLie(l.quantite, lie.conditionnement)) * MILLI) / MILLI)
  }
  return retenu
}
