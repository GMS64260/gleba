import type { Prisma } from '@prisma/client'
import { chargerCatalogueDocument } from './catalogue-stock'
import { ErreurCommerciale } from './regles'
import { cleArticle, type ReferenceArticleStock } from './stock-types'

/**
 * Un lot bloqué depuis la préparation d'un document ne part pas sur la pièce qu'on fige.
 *
 * Fiche du 2027-01-02 : un bon en brouillon, son lot de radis bloqué ensuite. « Émettre » lui donnait son numéro
 * définitif et imprimait un bon de livraison complet, sans un mot du blocage ; seule la livraison le refusait,
 * une fois la pièce figée. Jugé au jour de livraison du document, comme à son enregistrement : livré lundi,
 * bloqué mardi, le bon se note encore mercredi. Rien n'est écrit : le brouillon reste modifiable.
 * À appeler sous le verrou du stock.
 */
export async function refuserLotsRetenus(
  tx: Prisma.TransactionClient,
  userId: string,
  lignes: readonly (ReferenceArticleStock & { description: string })[],
  jour: Date,
  { refus, suite }: { refus: string; suite: string },
): Promise<void> {
  const liees = lignes.filter((l) => l.articleStockType && l.articleStockId)
  if (!liees.length) return
  const catalogue = new Map((await chargerCatalogueDocument(userId, tx, jour)).map((a) => [cleArticle(a), a]))
  const motifs = new Map<string, string>()
  for (const l of liees) {
    const cle = `${l.articleStockType}:${l.articleStockId}`, retenu = catalogue.get(cle)?.blocageDar
    if (retenu && !motifs.has(cle)) motifs.set(cle, `« ${l.description} » : ${retenu.blocages.join(' ')}`)
  }
  if (motifs.size) throw new ErreurCommerciale(`${refus}. ${[...motifs.values()].join(' ')} ${suite}`)
}
