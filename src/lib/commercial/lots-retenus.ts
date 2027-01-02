import type { Prisma } from '@prisma/client'
import { repereBlocage, type TypeLot } from '@/lib/blocage/blocage'
import { messagesBlocages } from '@/lib/blocage/blocage.server'
import { dateIsoFacture } from '@/lib/facture-regles'
import { formatNombre } from '@/lib/format-utils'
import { jourCivilStocke } from '@/lib/jour-civil'
import { chargerCatalogueDocument } from './catalogue-stock'
import { ErreurCommerciale } from './regles'
import { cleArticle, type ReferenceArticleStock } from './stock-types'

const LOTS_DESIGNES = ['recolte', 'fruit', 'bois', 'transforme', 'fromage'] as const satisfies readonly TypeLot[]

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
  lignes: readonly (ReferenceArticleStock & { description: string; quantite: number })[],
  jour: Date,
  { refus, suite }: { refus: string; suite: string },
): Promise<void> {
  const liees = lignes.flatMap((l) => (l.articleStockType && l.articleStockId ? [{ cle: `${l.articleStockType}:${l.articleStockId}`, type: l.articleStockType, id: l.articleStockId, description: l.description, quantite: l.quantite }] : []))
  if (!liees.length) return
  const catalogue = new Map((await chargerCatalogueDocument(userId, tx, jour)).map((a) => [cleArticle(a), a]))
  const motifs = new Map<string, string>()
  for (const l of liees) {
    const retenu = catalogue.get(l.cle)?.blocageDar
    if (retenu) motifs.set(l.cle, `« ${l.description} » : ${retenu.blocages.join(' ')}`)
  }
  // Bloqué, puis jeté ou périmé : le lot a quitté le catalogue, son blocage dit encore pourquoi il ne part pas.
  for (const type of LOTS_DESIGNES) {
    const absents = liees.filter((l) => l.type === type && !catalogue.has(l.cle))
    const messages = absents.length ? await messagesBlocages(tx, userId, type, absents.map((l) => l.id), jour) : new Map<string, string>()
    for (const l of absents) if (messages.has(l.id)) motifs.set(l.cle, `« ${l.description} » : ${messages.get(l.id)}`)
  }
  // Œufs et produits de la ruche se vendent sans désigner de lot : les bloqués sortent du disponible. C'est donc
  // ce qui reste à vendre qui dit si le document peut partir.
  for (const l of liees.filter((x, i) => ['oeufs', 'ruche'].includes(x.type) && liees.findIndex((y) => y.cle === x.cle) === i)) {
    const article = catalogue.get(l.cle), disponible = article?.disponible ?? 0
    if (liees.reduce((s, x) => s + (x.cle === l.cle ? x.quantite : 0), 0) <= disponible + 1e-6) continue
    const blocage = await tx.blocageLot.findFirst({
      where: { userId, leveLe: null, date: { lte: new Date(dateIsoFacture(jour)) }, ...(l.type === 'oeufs' ? { ponteId: { not: null } } : { ruche: { produit: l.id } }) },
      orderBy: [{ date: 'desc' }, { createdAt: 'desc' }], select: { date: true, motif: true },
    })
    if (blocage) motifs.set(l.cle, `« ${l.description} » : ${disponible > 0 ? `il n’en reste que ${formatNombre(disponible, 3)} ${article!.unite} à vendre` : 'il n’en reste plus à vendre'}. ${repereBlocage({ date: jourCivilStocke(blocage.date)!, motif: blocage.motif })}.`)
  }
  if (motifs.size) throw new ErreurCommerciale(`${refus}. ${[...motifs.values()].join(' ')} ${suite}`)
}
