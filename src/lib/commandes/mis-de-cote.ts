/**
 * Lots de légumes mis de côté pour une commande, vus depuis une autre sortie
 * (revue du 2026-12-28). Le bon d'un second client prenait les kilos gardés
 * pour le premier sans un mot. L'exploitant reste maître de son stock : la
 * liste le dit, et la livraison demande de trancher (422).
 */
import type { Prisma } from '@prisma/client'
import { INCREMENT_VERSION } from '@/lib/api/version-fiche'
import { ErreurCommerciale } from '@/lib/commercial/regles'
import type { ArticleStockCommercial } from '@/lib/commercial/stock-types'
import { CODE_STOCK_MIS_DE_COTE } from '@/lib/elevage/lait-indisponible'
import { aujourdhuiPiece, dateIsoFacture } from '@/lib/facture-regles'
import { formatQuantite } from '@/lib/recolte/quantites'
import { recolteDeLigne } from './livraisons'
import { lireAHonorer, retenuDe, retirerLotsPerdus } from './service'
import { uniteConnue } from './stock-promis'

type Garde = { commandeId: string; clientNom: string; quantite: number }

export class ErreurStockMisDeCote extends ErreurCommerciale {
  readonly code = CODE_STOCK_MIS_DE_COTE
  constructor(message: string) { super(message, 422) }
}

const SELECT_LOT_GARDE = { id: true, unite: true, quantite: true, stockDisponibleCommercial: true, date: true, datePeremption: true, especeId: true, espece: { select: { nom: true } } } as const

/** Ce que les commandes à honorer gardent de chaque lot ; `sauf` : celle qu'on sert. */
async function lireGardes(db: Prisma.TransactionClient, userId: string, ids: readonly number[], sauf?: string | null) {
  if (!ids.length) return []
  const commandes = (await lireAHonorer(userId, aujourdhuiPiece(new Date()), db)).filter((c) => c.id !== sauf && c.retenus.some((r) => ids.includes(r.id)))
  if (!commandes.length) return []
  const lots = await db.recolte.findMany({
    where: { userId, id: { in: commandes.flatMap((c) => c.retenus.map((r) => r.id)).filter((id) => ids.includes(id)) } },
    select: SELECT_LOT_GARDE,
  })
  return lots.flatMap((l) => {
    const lot = { id: l.id, jusquAu: l.datePeremption ? dateIsoFacture(l.datePeremption) : null, recolteLe: dateIsoFacture(l.date) }
    const gardes: Garde[] = commandes.map((c) => ({ commandeId: c.id, clientNom: c.clientNom, quantite: retenuDe(c, lot) })).filter((g) => g.quantite > 0)
    return gardes.length ? [{ id: l.id, nom: l.espece.nom || l.especeId, unite: uniteConnue(l.unite), reste: l.stockDisponibleCommercial ?? l.quantite, gardes }] : []
  })
}

const enTexte = (gardes: Garde[], unite: ReturnType<typeof uniteConnue>) => gardes.map((g) => `${formatQuantite(g.quantite, unite)} pour ${g.clientNom}`).join(', ')

/** Au choix du stock : ce qu'un lot garde pour d'autres commandes. */
export async function signalerMisDeCote(db: Prisma.TransactionClient, userId: string, articles: ArticleStockCommercial[], sauf?: string | null): Promise<ArticleStockCommercial[]> {
  const gardes = new Map((await lireGardes(db, userId, articles.filter((a) => a.type === 'recolte').map((a) => Number(a.id)), sauf)).map((l) => [String(l.id), l]))
  return articles.map((a) => {
    const lot = a.type === 'recolte' ? gardes.get(a.id) : undefined
    return lot ? { ...a, avertissements: [...(a.avertissements ?? []), `Mis de côté dans ce lot : ${enTexte(lot.gardes, lot.unite)}.`] } : a
  })
}

/** Lots dont la sortie prend plus que ce qui n'est gardé pour personne. */
async function lotsEntames(tx: Prisma.TransactionClient, userId: string, lignes: readonly { articleStockType?: string | null; articleStockId?: string | null; quantite: number }[], sauf?: string | null) {
  const sorties = new Map<number, number>()
  for (const l of lignes) {
    const id = recolteDeLigne({ articleStockType: l.articleStockType ?? null, articleStockId: l.articleStockId ?? null })
    if (id !== null) sorties.set(id, (sorties.get(id) ?? 0) + l.quantite)
  }
  return (await lireGardes(tx, userId, [...sorties.keys()], sauf))
    .map((l) => ({ ...l, sortie: sorties.get(l.id)! }))
    .filter((l) => l.sortie > l.reste - l.gardes.reduce((s, g) => s + g.quantite, 0) + 1e-6)
}

/**
 * Commandes dont une sortie entame la caisse : leurs identifiants, et leurs clients pour le dire à l'écran.
 * `perdus` : lots que leurs nouvelles dates retirent de ces commandes.
 */
export type CaissesARefaire = { ids: string[]; clients: string[]; perdus?: { commandeId: string; recolteId: number }[] }

/**
 * Commandes qu'une sortie confirmée entame. Se lit AVANT d'écrire la sortie (ce qui est gardé se juge sur le
 * stock du moment), sans rien écrire : un refus venu ensuite (délai avant récolte, date, prix) ne doit pas
 * laisser une commande « à préparer » pour une vente qui n'a pas eu lieu (contre-relecture du 2027-01-01).
 */
export async function lireCaissesARefaire(
  tx: Prisma.TransactionClient,
  userId: string,
  lignes: readonly { articleStockType?: string | null; articleStockId?: string | null; quantite: number }[],
  { sauf }: { sauf?: string | null } = {},
): Promise<CaissesARefaire> {
  const gardes = (await lotsEntames(tx, userId, lignes, sauf)).flatMap((l) => l.gardes)
  return { ids: [...new Set(gardes.map((g) => g.commandeId))], clients: [...new Set(gardes.map((g) => g.clientNom))] }
}

/**
 * La sortie s'écrit : les commandes qu'elle entame repassent « à préparer », leur caisse est à refaire. À
 * appeler une fois tous les refus passés, dans la transaction de la sortie.
 * Fiche du 2026-12-31 : la commande restait « prête » avec une caisse de 6 kg sur un lot vendu en entier.
 * Un lot que ses dates excluent de la livraison quitte la caisse : la feuille annonçait 2 kg à porter et 2 kg
 * introuvables pour la même commande (fiche du 2027-01-01). Ce qu'un bon livré a déjà sorti y reste.
 */
export async function rendreAPreparer(tx: Prisma.TransactionClient, userId: string, { ids, perdus = [] }: CaissesARefaire): Promise<void> {
  if (!ids.length) return
  const retirees: string[] = []
  for (const id of new Set(perdus.map((p) => p.commandeId))) {
    if (await retirerLotsPerdus(tx, userId, id, perdus.filter((p) => p.commandeId === id).map((p) => p.recolteId))) retirees.push(id)
  }
  await tx.commandeClient.updateMany({
    where: { id: { in: [...ids] }, userId, OR: [{ preparation: { not: 'a_preparer' } }, { id: { in: retirees } }] },
    data: { preparation: 'a_preparer', ...INCREMENT_VERSION },
  })
}

/** Avant une sortie : elle ne prend ce qui est gardé pour une autre commande que sur confirmation. */
export async function controlerMisDeCote(
  tx: Prisma.TransactionClient,
  userId: string,
  lignes: readonly { articleStockType?: string | null; articleStockId?: string | null; quantite: number }[],
  { sauf, confirme }: { sauf?: string | null; confirme?: boolean },
): Promise<void> {
  if (confirme) return
  const pris = await lotsEntames(tx, userId, lignes, sauf)
  if (!pris.length) return
  throw new ErreurStockMisDeCote(`${pris.map((l) => `Dans ce lot de « ${l.nom} », vous avez mis de côté ${enTexte(l.gardes, l.unite)}. Cette sortie en prend une partie : il resterait ${formatQuantite(Math.max(0, Math.round((l.reste - l.sortie) * 1000) / 1000), l.unite)}.`).join(' ')} Prévoyez ensuite un autre lot pour ${pris.length > 1 || pris[0].gardes.length > 1 ? 'ces commandes' : 'cette commande'}.`)
}

/** Lot tel que sa fiche corrigée le laisse ; un champ absent ne change pas. */
export type LotCorrige = { id: number; quantite?: number; date?: Date; datePeremption?: Date | null }

/**
 * Correction d'une pesée dont une part attend une commande : poids ramené sous ce qui est mis de côté, récolte
 * redatée après la livraison, péremption ramenée avant elle. Rend la question à confirmer et les commandes à
 * refaire ; `null` quand ce qui est gardé reste servi. À lire avant d'écrire la correction, sans rien écrire.
 *
 * Fiche du 2027-01-01 : 10 kg pesés, 6 kg en caisse pour une commande prête, corrigés à 5 kg. La correction
 * passait, la commande restait « Prête » avec 6 kg sur un lot de 5. Ramener le lot à 6 kg, exactement ce qui
 * est gardé, ne demande rien ; une fiche déjà trop juste reste corrigeable sur ses autres champs.
 */
export async function correctionDeLotsGardes(tx: Prisma.TransactionClient, userId: string, lots: readonly LotCorrige[]): Promise<{ question: string; caisses: CaissesARefaire } | null> {
  const ids = lots.map((l) => l.id)
  const aujourdhui = aujourdhuiPiece(new Date())
  const commandes = (await lireAHonorer(userId, aujourdhui, tx)).filter((c) => c.retenus.some((r) => ids.includes(r.id)))
  if (!commandes.length) return null
  const atteintes: Garde[] = [], phrases: string[] = [], lotsPerdus: NonNullable<CaissesARefaire['perdus']> = []
  for (const lot of await tx.recolte.findMany({ where: { userId, id: { in: ids } }, select: SELECT_LOT_GARDE })) {
    const corrige = lots.find((l) => l.id === lot.id)!
    const peremption = corrige.datePeremption === undefined ? lot.datePeremption : corrige.datePeremption
    const vu = (date: Date, jusquAu: Date | null) => ({ id: lot.id, jusquAu: jusquAu ? dateIsoFacture(jusquAu) : null, recolteLe: dateIsoFacture(date) })
    const avant = vu(lot.date, lot.datePeremption), apres = vu(corrige.date ?? lot.date, peremption)
    // Porté ou non sur un bon qui attend, un lot périmé ou récolté trop tard ne se livre pas. Commande en retard :
    // elle partira aujourd'hui au plus tôt, pas à sa date.
    const sert = (c: (typeof commandes)[number], v: ReturnType<typeof vu>) =>
      retenuDe({ ...c, retenus: c.retenus.map((r) => ({ ...r, surBon: 0 })) }, v) > 0 && !(v.jusquAu !== null && v.jusquAu < aujourdhui)
    const gardes = commandes
      .map((c) => ({ commandeId: c.id, clientNom: c.clientNom, quantite: retenuDe(c, avant), encore: retenuDe(c, apres), perdue: sert(c, avant) && !sert(c, apres), surBon: (c.retenus.find((r) => r.id === lot.id)?.surBon ?? 0) > 0 }))
      .filter((g) => g.quantite > 0)
    const unite = uniteConnue(lot.unite), nom = lot.espece.nom || lot.especeId
    const baisse = corrige.quantite === undefined ? 0 : lot.quantite - corrige.quantite
    const reste = (lot.stockDisponibleCommercial ?? lot.quantite) - baisse
    const perdues = gardes.filter((g) => g.perdue)
    const servies = gardes.filter((g) => !perdues.includes(g))
    if (perdues.length) phrases.push(`Dans ce lot de « ${nom} », vous avez mis de côté ${enTexte(perdues, unite)}. Avec ces dates, il ne pourra plus servir ${perdues.length > 1 ? 'ces livraisons' : 'cette livraison'} et en sera retiré.`)
    // Le bon garde sa ligne : rien ne le disait, et la feuille comptait encore ces kilos en stock.
    const surBon = [...new Set(perdues.filter((g) => g.surBon).map((g) => g.clientNom))]
    if (surBon.length) phrases.push(`Il figure encore sur un bon de livraison en attente pour ${surBon.join(', ')} : annulez ce bon, ou supprimez-le s’il est en brouillon, puis refaites-le avec un autre lot.`)
    if (baisse > 0 && servies.reduce((n, g) => n + g.encore, 0) > reste + 1e-6) {
      phrases.push(`Dans ce lot de « ${nom} », vous avez mis de côté ${enTexte(servies, unite)}. Après cette correction, il n’y resterait que ${formatQuantite(Math.max(0, Math.round(reste * 1000) / 1000), unite)}.`)
      atteintes.push(...servies)
    }
    atteintes.push(...perdues)
    lotsPerdus.push(...perdues.map((g) => ({ commandeId: g.commandeId, recolteId: lot.id })))
  }
  if (!phrases.length) return null
  const caisses = { ids: [...new Set(atteintes.map((g) => g.commandeId))], clients: [...new Set(atteintes.map((g) => g.clientNom))], perdus: lotsPerdus }
  return { caisses, question: `${phrases.join(' ')} ${caisses.ids.length > 1 ? 'Si vous confirmez, ces commandes seront à préparer de nouveau.' : 'Si vous confirmez, cette commande sera à préparer de nouveau.'}` }
}

/** Lots d'une espèce qui gardent une part pour des commandes : pour une sortie ou un comptage qui ne désigne pas de lot. */
export type GardesEspece = Awaited<ReturnType<typeof lireGardes>>
export async function gardesDeLEspece(tx: Prisma.TransactionClient, userId: string, especeId: string): Promise<GardesEspece> {
  // Sans commande à honorer, rien à lire de plus.
  if (!(await tx.commandeClient.count({ where: { userId, statut: { in: ['a_confirmer', 'confirmee'] } } }))) return []
  return lireGardes(tx, userId, (await tx.recolte.findMany({ where: { userId, especeId, statut: 'en_stock' }, select: { id: true } })).map((l) => l.id))
}
export const quantitesGardees = (gardes: GardesEspece): Map<number, number> =>
  new Map(gardes.map((l) => [l.id, Math.round(l.gardes.reduce((n, g) => n + g.quantite, 0) * 1000) / 1000]))

/** Question d'une sortie ou d'un comptage qui entame des caisses, et les commandes à refaire si l'on confirme. */
export function questionCaissesEntamees(gardes: GardesEspece, entames: ReadonlyArray<{ id: number; reste: number }>, geste: 'ce comptage' | 'cette sortie'): { question: string; caisses: CaissesARefaire } | null {
  const touches = gardes.flatMap((l) => { const e = entames.find((x) => x.id === l.id); return e ? [{ ...l, apres: e.reste }] : [] })
  if (!touches.length) return null
  const atteintes = touches.flatMap((l) => l.gardes), ids = [...new Set(atteintes.map((g) => g.commandeId))]
  return {
    caisses: { ids, clients: [...new Set(atteintes.map((g) => g.clientNom))] },
    question: `${touches.map((l) => `Dans un lot de « ${l.nom} », vous avez mis de côté ${enTexte(l.gardes, l.unite)}. Après ${geste}, il n’y resterait que ${formatQuantite(Math.max(0, l.apres), l.unite)}.`).join(' ')} Si vous confirmez, ${ids.length > 1 ? 'ces commandes seront' : 'cette commande sera'} à préparer de nouveau.`,
  }
}
