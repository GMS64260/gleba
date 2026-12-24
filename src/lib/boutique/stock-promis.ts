/**
 * Stock retenu par des commandes en cours de la boutique, qu'une autre sortie
 * vient de prendre (FB-YZENNB, revue du 2026-12-24).
 *
 * Un bon de livraison pour un second client prenait la seule tomme promise à
 * une commande en ligne, sans rien dire ; la commande ne pouvait plus être
 * livrée. L'éleveur reste maître de son stock (les œufs se renouvellent, une
 * livraison déjà faite se saisit après coup) : la sortie lui demande de
 * trancher (422), elle ne lui est pas interdite.
 */
import type { Prisma } from '@prisma/client'
import { chargerCatalogueStock } from '@/lib/commercial/catalogue-stock'
import { ErreurCommerciale } from '@/lib/commercial/regles'
import type { ArticleStockCommercial } from '@/lib/commercial/stock-types'
import { CODE_STOCK_PROMIS_BOUTIQUE } from '@/lib/elevage/lait-indisponible'
import { formatNombre } from '@/lib/format-utils'
import { cleStockLie, commandesRetenant, stockLieRetenu, TYPES_STOCK_LIE, type StockLie } from './stock-lie'
import { etatsStocksLiesDuCatalogue, type EtatStockLie } from './stock-lie-disponible'

/** `cle` : stock relié (`type:ref`) ; `reste` : ce que la boutique peut encore servir après la sortie. */
export interface StockPromis { cle: string; nom: string; unite: string; promis: number; reste: number }
/** Ce que la boutique a promis, et de quoi elle pouvait le servir avant la sortie. */
export interface PromessesBoutique { retenu: Map<string, number>; servable: Map<string, EtatStockLie> }

const quantite = (n: number, unite: string) => `${formatNombre(n, 3)} ${unite === 'pièce' && n > 1 ? 'pièces' : unite}`
const servable = async (tx: Prisma.TransactionClient, userId: string) => etatsStocksLiesDuCatalogue(tx, userId, await chargerCatalogueStock(userId, tx))

/** À lire avant la sortie ; `null` quand elle ne peut rien prendre de promis. */
export async function lirePromessesBoutique(tx: Prisma.TransactionClient, userId: string, typesSortis: ReadonlyArray<string | null | undefined>): Promise<PromessesBoutique | null> {
  if (!typesSortis.some((t) => (TYPES_STOCK_LIE as readonly string[]).includes(t ?? ''))) return null
  const retenu = await stockLieRetenu(tx, userId)
  return retenu.size ? { retenu, servable: await servable(tx, userId) } : null
}

/**
 * À appeler après la sortie, dans la même transaction : le refus l'annule. La
 * comparaison se fait sur le stock réellement sorti (lots, dates, pièces
 * entières), par stock et non par lot : une commande de tomme se sert sur
 * n'importe quel lot, en prendre un ne gêne que si les autres ne la couvrent
 * pas. Jamais pour une commande de la boutique, qui sort sa propre retenue.
 */
export async function controlerPromessesBoutique(tx: Prisma.TransactionClient, userId: string, avant: PromessesBoutique | null): Promise<void> {
  if (!avant) return
  const apres = await servable(tx, userId)
  const stocks = [...avant.retenu].flatMap(([cle, promis]): StockPromis[] => {
    const etat = avant.servable.get(cle), reste = apres.get(cle)?.disponible ?? 0
    return etat && reste < etat.disponible && reste < promis ? [{ cle, nom: etat.nom, unite: etat.unite, promis, reste }] : []
  })
  if (stocks.length) throw new ErreurStockPromis(stocks, await commandesRetenant(tx, userId, new Set(stocks.map((s) => s.cle))))
}

/** Au-delà, le message compte les commandes au lieu de les énumérer : elles sont toutes dans `details`. */
const COMMANDES_CITEES = 6

export class ErreurStockPromis extends ErreurCommerciale {
  readonly code = CODE_STOCK_PROMIS_BOUTIQUE
  constructor(readonly stocks: StockPromis[], readonly commandes: string[]) {
    const plusieurs = commandes.length > 1
    const qui = commandes.length > COMMANDES_CITEES ? `${commandes.length} commandes en cours de la boutique`
      : plusieurs ? `des commandes en cours de la boutique (${commandes.join(', ')})` : `la commande ${commandes[0] ?? 'en cours'} de la boutique`
    const detail = stocks.map((s) => `${s.nom} : ${quantite(s.promis, s.unite)} à garder, ${s.reste > 0 ? `il en resterait ${formatNombre(s.reste, 3)}` : 'il n’en resterait plus'}`).join(' ; ')
    super(`Ce stock est promis à ${qui}. ${detail}. Sans nouveau stock, ${plusieurs ? 'ces commandes ne pourront pas toutes être servies' : 'cette commande ne pourra pas être servie'}.`, 422)
  }
}

/** Corps HTTP du refus, `null` pour toute autre erreur. */
export function corpsRefusStockPromis(e: unknown): { status: number; corps: { error: string; code: string; details: { stocks: StockPromis[]; commandes: string[] } } } | null {
  return e instanceof ErreurStockPromis ? { status: e.status, corps: { error: e.message, code: e.code, details: { stocks: e.stocks, commandes: e.commandes } } } : null
}

/** Clé du stock que la boutique relie à cet article, `null` si elle ne le relie pas. */
const cleReliee = (a: Pick<ArticleStockCommercial, 'type' | 'id' | 'groupe'>): string | null => {
  const ref = a.type === 'fromage' ? a.groupe : a.id
  return ref && (TYPES_STOCK_LIE as readonly string[]).includes(a.type) ? cleStockLie({ type: a.type as StockLie['type'], ref }) : null
}

/** Le même stock, avec ce que la boutique en a déjà promis : le choix se fait en le sachant. */
export async function signalerStocksPromis(db: Prisma.TransactionClient, userId: string, catalogue: ArticleStockCommercial[]): Promise<ArticleStockCommercial[]> {
  if (!catalogue.some(cleReliee)) return catalogue
  const retenu = await stockLieRetenu(db, userId)
  return catalogue.map((a) => {
    const promis = retenu.get(cleReliee(a) ?? '') ?? 0
    if (!(promis > 0)) return a
    const message = `Promis à la boutique : ${quantite(promis, a.unite)}${a.type === 'fromage' ? `, tous lots de ${a.groupe} confondus` : ''}.`
    return { ...a, avertissements: [...(a.avertissements ?? []), message] }
  })
}
