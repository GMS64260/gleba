import type { Prisma } from '@prisma/client'
import { repereBlocage, type BlocageActif, type TypeLot } from '@/lib/blocage/blocage'
import { chargerBlocages, messagesBlocages } from '@/lib/blocage/blocage.server'
import { computeStockOeufsParLots } from '@/lib/elevage/stock-oeufs-lots'
import { calculerStocksRuche } from '@/lib/elevage/stock-ruche'
import { dateIsoFacture } from '@/lib/facture-regles'
import { formatNombre } from '@/lib/format-utils'
import { chargerCatalogueDocument } from './catalogue-stock'
import { finJourLivraison } from './dates-stock'
import { ErreurCommerciale } from './regles'
import { cleArticle, type ArticleStockCommercial, type ReferenceArticleStock } from './stock-types'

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
  // Produit de la boutique fait d'une récolte : bloquée puis périmée ou vendue, il a quitté le catalogue lui aussi.
  const enLigne = liees.filter((l) => l.type === 'boutique' && !catalogue.has(l.cle))
  if (enLigne.length) {
    const produits = await tx.produitBoutique.findMany({ where: { userId, id: { in: enLigne.map((l) => Number(l.id)) }, recolteId: { not: null } }, select: { id: true, recolteId: true } })
    const messages = await messagesBlocages(tx, userId, 'recolte', produits.map((p) => p.recolteId!), jour)
    for (const p of produits) {
      const message = messages.get(String(p.recolteId)), ligne = enLigne.find((l) => Number(l.id) === p.id)!
      if (message) motifs.set(ligne.cle, `« ${ligne.description} » : ${message}`)
    }
  }
  for (const [cle, motif] of await manquesParBlocage(tx, userId, liees, catalogue, jour)) motifs.set(cle, motif)
  if (motifs.size) throw new ErreurCommerciale(`${refus}. ${[...motifs.values()].join(' ')} ${suite}`)
}

/**
 * Œufs et produits de la ruche se vendent sans désigner de lot : les bloqués sortent du disponible. Un document
 * n'est retenu que s'il en manque et qu'il en reste de bloqués ; une rupture ordinaire se règle à la livraison,
 * comme avant, et un départ à venir compte sur les pontes qui viendront.
 */
async function manquesParBlocage(tx: Prisma.TransactionClient, userId: string, liees: readonly { cle: string; type: string; id: string; description: string; quantite: number }[], catalogue: ReadonlyMap<string, ArticleStockCommercial>, jour: Date): Promise<Map<string, string>> {
  const motifs = new Map<string, string>()
  if (dateIsoFacture(jour) > dateIsoFacture(new Date())) return motifs
  for (const l of liees) {
    if ((l.type !== 'oeufs' && l.type !== 'ruche') || motifs.has(l.cle)) continue
    const article = catalogue.get(l.cle), disponible = article?.disponible ?? 0
    const demande = liees.reduce((s, x) => s + (x.cle === l.cle ? x.quantite : 0), 0)
    if (demande <= disponible + 1e-6) continue
    const retenu = l.type === 'oeufs' ? await oeufsBloques(tx, userId, jour) : await rucheBloquee(tx, userId, l.id, jour)
    if (!retenu) continue
    motifs.set(l.cle, `« ${l.description} » : il en faut ${formatNombre(demande, 3)} et il n’en reste que ${formatNombre(disponible, 3)} à vendre, sans compter ${formatNombre(retenu.quantite, 3)} de bloqué. ${reperes(retenu.blocages)}`)
  }
  return motifs
}

/** Chaque blocage en cause, du plus ancien au plus récent, sans répéter le même. */
const reperes = (blocages: readonly BlocageActif[]) =>
  [...new Set([...blocages].sort((a, b) => a.date.localeCompare(b.date)).map((b) => `${repereBlocage(b)}.`))].join(' ')

/** Œufs qui se vendraient sans le blocage de leur ponte. */
async function oeufsBloques(tx: Prisma.TransactionClient, userId: string, jour: Date): Promise<{ quantite: number; blocages: BlocageActif[] } | null> {
  const lots = (await computeStockOeufsParLots(userId, jour, tx)).data.filter((l) => l.statut === 'bloque_lot' && l.statutHorsRetrait === 'commercialisable')
  const blocages = [...(await chargerBlocages(tx, userId, 'oeufs', lots.map((l) => l.id), { le: jour })).values()]
  return blocages.length ? { quantite: lots.reduce((s, l) => s + l.restant, 0), blocages } : null
}

/** Même chose pour un produit de la ruche, dans l'unité où il se vend. */
async function rucheBloquee(tx: Prisma.TransactionClient, userId: string, produit: string, jour: Date): Promise<{ quantite: number; blocages: BlocageActif[] } | null> {
  const recoltes = await tx.productionRuche.findMany({ where: { userId, produit, date: { lte: finJourLivraison(jour) }, blocages: { some: { leveLe: null } } }, include: { mouvementsStock: { select: { quantite: true } } } })
  const blocages = await chargerBlocages(tx, userId, 'ruche', recoltes.map((r) => r.id), { le: jour })
  const retenues = recoltes.filter((r) => blocages.has(r.id) && r.quantite - r.mouvementsStock.reduce((s, m) => s + m.quantite, 0) > 1e-6)
  const quantite = calculerStocksRuche(retenues).find((s) => s.produit === produit)?.disponible ?? 0
  return quantite > 0 ? { quantite, blocages: retenues.map((r) => blocages.get(r.id)!) } : null
}
