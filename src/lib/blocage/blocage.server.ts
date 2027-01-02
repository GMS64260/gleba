/** Blocages de lots : lecture pour les gardes de vente, pose et levée. */
import type { Prisma } from '@prisma/client'
import { INCREMENT_VERSION } from '@/lib/api/version-fiche'
import { verrouillerAffectations } from '@/lib/commandes/verrou'
import prisma from '@/lib/prisma'
import { ErreurCommerciale } from '@/lib/commercial/regles'
import type { ArticleStockCommercial } from '@/lib/commercial/stock-types'
import { dateIsoFacture } from '@/lib/facture-regles'
import { todayLocalISO } from '@/lib/format-utils'
import { jourCivilStocke } from '@/lib/jour-civil'
import { VERDICT_DAR_LOT_RIEN, type VerdictDarLot } from '@/lib/phyto/delai-avant-recolte'
import { verrouillerStockCommercial } from '@/lib/stocks/verrou-commercial'
import { COLONNES, idTexte, messageBlocage, type BlocageActif, type RefLot, type TypeLot } from './blocage'
import { nomDuLot } from './nom-lot.server'

export type DbBlocage = Pick<Prisma.TransactionClient, 'blocageLot'>
/**
 * `derives` : seulement les blocages qui suivent le lot dans ce qu'on en a fait.
 * `le` : jour de la sortie. Livré lundi, bloqué mardi, noté mercredi : la sortie
 * a eu lieu. La refuser effaçait un destinataire de la liste à rappeler.
 */
export type OptionsBlocage = { derives?: boolean; le?: Date | null }
const poseAvant = (le?: Date | null) => (le ? { date: { lte: new Date(dateIsoFacture(le)) } } : {})

/** Blocages en cours parmi ces lots, par identifiant. Aucune requête sans lot. */
export async function chargerBlocages<Id extends string | number>(db: DbBlocage, userId: string, type: TypeLot, ids: readonly Id[], { derives, le }: OptionsBlocage = {}): Promise<Map<Id, BlocageActif>> {
  const uniques = [...new Set(ids)]
  if (!uniques.length) return new Map()
  const colonne = COLONNES[type]
  if (type === 'recolte') {
    // Une vente partielle ou une consommation scinde une récolte : ses parts
    // (`recolteOrigineId`) sont le même lot, elles suivent son blocage. Les
    // blocages actifs se comptent sur les doigts, pas les récoltes demandées :
    // le tri se fait ici.
    const demandees = new Set<unknown>(uniques)
    const actifs = await db.blocageLot.findMany({
      where: { userId, leveLe: null, ...poseAvant(le), recolteId: { not: null } },
      select: { date: true, motif: true, recolte: { select: { id: true, partsScindees: { select: { id: true } } } } },
    })
    return new Map(actifs.flatMap((b) => [b.recolte!, ...b.recolte!.partsScindees]
      .filter((r) => demandees.has(r.id))
      .map((r) => [r.id as Id, { date: jourCivilStocke(b.date)!, motif: b.motif }] as const)))
  }
  const actifs = await db.blocageLot.findMany({
    where: { userId, leveLe: null, ...poseAvant(le), [colonne]: { in: uniques }, ...(derives && { avecDerives: true }) },
    select: { date: true, motif: true, [colonne]: true },
  }) as unknown as ({ date: Date; motif: string } & Record<string, Id>)[]
  return new Map(actifs.map((b) => [b[colonne], { date: jourCivilStocke(b.date)!, motif: b.motif }]))
}

/**
 * Porte le blocage dans le verdict de délai avant récolte : boutique, caisse,
 * bons, factures et vente directe lisent déjà ce verdict, aucun canal n'est oublié.
 */
export async function avecBlocages(db: DbBlocage, userId: string, type: TypeLot, verdicts: Map<number, VerdictDarLot>, options: OptionsBlocage = {}): Promise<Map<number, VerdictDarLot>> {
  for (const [id, b] of await chargerBlocages(db, userId, type, [...verdicts.keys()].filter((id) => id > 0), options)) {
    const v = verdicts.get(id) ?? VERDICT_DAR_LOT_RIEN, retrait = messageBlocage(b)
    verdicts.set(id, { ...v, niveau: 'bloquant', retrait, blocages: [retrait, ...v.blocages], avertissements: [retrait, ...v.avertissements] })
  }
  return verdicts
}

type DbSources = DbBlocage & Pick<Prisma.TransactionClient, 'collecteLait' | 'mouvementStockCommercial'>

/** Motif qui retient ce lot pour un don, une consommation ou une transformation, ou `null`. Perte et destruction restent libres. */
export async function refusSortieBloquee(db: DbSources, userId: string, type: TypeLot, id: number | string, le?: Date | null): Promise<string | null> {
  return (await messagesBlocages(db, userId, type, [id], le)).get(String(id)) ?? null
}

/** Ce qui retient ces lots, sources comprises : la traite d'un fromage, les fruits d'un produit transformé. */
export async function messagesBlocages(db: DbSources, userId: string, type: TypeLot, ids: readonly (number | string)[], le?: Date | null): Promise<Map<string, string>> {
  if (type === 'fromage') return blocagesFromages(db, userId, ids.map(String), le)
  const cles: (number | string)[] = idTexte(type) ? ids.map(String) : ids.map(Number)
  const messages = new Map([...await chargerBlocages(db, userId, type, cles, { le })].map(([id, b]) => [String(id), messageBlocage(b)]))
  const restants = type === 'transforme' ? [...new Set(ids.map(Number))].filter((id) => !messages.has(String(id))) : []
  if (!restants.length) return messages
  const suivis = { leveLe: null, avecDerives: true, ...poseAvant(le) }
  const fruits = await db.mouvementStockCommercial.findMany({ where: { userId, transformationId: { in: restants }, fruit: { blocages: { some: suivis } } }, select: { transformationId: true, fruit: { select: { numLot: true, blocages: { where: suivis, select: { date: true, motif: true } } } } } })
  for (const { transformationId, fruit } of fruits) messages.set(String(transformationId), `Fruits${fruit!.numLot ? ` du lot ${fruit!.numLot}` : ''} : ${messageBlocage({ date: jourCivilStocke(fruit!.blocages[0].date)!, motif: fruit!.blocages[0].motif })}`)
  return messages
}

/** Fromages bloqués, eux-mêmes ou par une traite qui a servi à les faire. */
export async function blocagesFromages(db: DbBlocage & Pick<Prisma.TransactionClient, 'collecteLait'>, userId: string, ids: readonly string[], le?: Date | null): Promise<Map<string, string>> {
  const messages = new Map([...await chargerBlocages(db, userId, 'fromage', ids, { le })].map(([id, b]) => [id, messageBlocage(b)]))
  const restants = [...new Set(ids)].filter((id) => !messages.has(id))
  if (!restants.length) return messages
  const suivis = { leveLe: null, avecDerives: true, ...poseAvant(le) }
  const traites = await db.collecteLait.findMany({ where: { userId, lotFromageId: { in: restants }, blocages: { some: suivis } }, select: { lotFromageId: true, date: true, blocages: { where: suivis, select: { date: true, motif: true } } } })
  for (const t of traites) messages.set(t.lotFromageId!, `Lait de la traite du ${jourCivilStocke(t.date)!.split('-').reverse().join('/')} : ${messageBlocage({ date: jourCivilStocke(t.blocages[0].date)!, motif: t.blocages[0].motif })}`)
  return messages
}

const TYPES_CATALOGUE = ['recolte', 'fruit', 'bois', 'transforme', 'fromage'] as const

/**
 * Marque dans un catalogue de stock les lots bloqués que le verdict de délai ne
 * porte pas (bois, fromage…) : même champ `blocageDar`, donc mêmes refus en
 * boutique, en caisse, sur un bon et sur une facture. Les œufs et la ruche, vendus
 * sans désigner de lot, retirent les leurs du disponible.
 */
export async function marquerArticlesBloques<A extends { type: string; id: string; blocageDar?: ArticleStockCommercial['blocageDar'] }>(db: DbSources, userId: string, articles: A[], le?: Date | null): Promise<A[]> {
  const messages = new Map<string, string>()
  for (const type of TYPES_CATALOGUE) {
    const ids = articles.flatMap((a) => (a.type === type && !a.blocageDar ? [a.id] : []))
    for (const [id, m] of await messagesBlocages(db, userId, type, ids, le)) messages.set(`${type}:${id}`, m)
  }
  return articles.map((a) => {
    const message = messages.get(`${a.type}:${a.id}`)
    return message ? { ...a, blocageDar: { blocages: [message], traitements: [] } } : a
  })
}

const COLONNES_SORTIE = { oeufs: 'ponteId', ruche: 'rucheId', bois: 'boisId', transforme: 'lotTransformeId', fruit: 'fruitId', fromage: 'fromageId' } as const
type TypeSortie = keyof typeof COLONNES_SORTIE
/** Lots sortis pour une commande encore à remettre, et bloqués depuis. */
async function sortiesBloquees(db: DbSources, userId: string, commandeBoutiqueId: number, types: readonly TypeSortie[]): Promise<{ ligneId: number | null; message: string }[]> {
  const sorties = await db.mouvementStockCommercial.findMany({
    where: { userId, commandeBoutiqueId, origineRetourId: null, retour: null },
    select: { ligneCommandeBoutiqueId: true, sourceNom: true, ponteId: true, rucheId: true, boisId: true, lotTransformeId: true, fruitId: true, fromageId: true },
  })
  const resultat: { ligneId: number | null; message: string }[] = []
  for (const type of types) {
    const colonne = COLONNES_SORTIE[type]
    const blocages = await messagesBlocages(db, userId, type, sorties.flatMap((s) => s[colonne] ?? []))
    for (const s of sorties) {
      const message = blocages.get(String(s[colonne]))
      if (message) resultat.push({ ligneId: s.ligneCommandeBoutiqueId, message: `${s.sourceNom} : ${message}` })
    }
  }
  return resultat
}

/** Œufs, ruche, bois et produits transformés déjà sortis pour une commande et bloqués depuis, un message par lot. */
export async function blocagesDesSorties(db: DbSources, userId: string, commandeBoutiqueId: number): Promise<string[]> {
  return [...new Set((await sortiesBloquees(db, userId, commandeBoutiqueId, ['oeufs', 'ruche', 'bois', 'transforme'])).map((s) => s.message))]
}

/** Lignes d'une commande de la boutique servies sur un lot bloqué depuis : un autre lot du même stock peut les servir. */
export async function lignesSurLotBloque(db: DbSources, userId: string, commandeBoutiqueId: number): Promise<{ lignes: number[]; messages: string[] }> {
  const sorties = await sortiesBloquees(db, userId, commandeBoutiqueId, ['oeufs', 'ruche', 'fruit', 'fromage'])
  return { lignes: [...new Set(sorties.flatMap((s) => s.ligneId ?? []))], messages: [...new Set(sorties.map((s) => s.message))] }
}

/**
 * Les commandes qui gardent une part de cette récolte repassent « à préparer » : leur caisse est à l'écart, et
 * la feuille ouverte sur un autre poste doit se relire. Après la levée aussi : la caisse a été mise de côté du
 * départ, personne ne l'a remise en place. Ses kilos restent notés à son nom jusqu'à la prochaine préparation.
 * À appeler avant le verrou du stock : une livraison prend sa commande puis le stock, l'ordre inverse les
 * ferait s'attendre l'une l'autre.
 */
async function rendreCaissesAPreparer(tx: Prisma.TransactionClient, userId: string, recolteId: number): Promise<number[]> {
  await verrouillerAffectations(tx, userId)
  const lots = (await tx.recolte.findMany({ where: { userId, OR: [{ id: recolteId }, { recolteOrigineId: recolteId }] }, select: { id: true } })).map((r) => r.id)
  // Mis de côté, ou seulement porté par un bon qui n'est pas parti.
  await tx.commandeClient.updateMany({
    where: { userId, statut: { in: ['a_confirmer', 'confirmee'] }, OR: [
      { affectations: { some: { recolteId: { in: lots } } } },
      { bons: { some: { statut: { in: ['brouillon', 'emis'] }, lignes: { some: { articleStockType: 'recolte', articleStockId: { in: lots.map(String) } } } } } },
    ] },
    data: { preparation: 'a_preparer', ...INCREMENT_VERSION },
  })
  return lots
}

export async function bloquerLot(userId: string, auteur: string | null, lot: RefLot, demande: { date: string; motif: string; avecDerives: boolean }): Promise<{ id: string }> {
  if (demande.date > todayLocalISO()) throw new ErreurCommerciale('Un blocage ne se date pas dans le futur.', 400)
  return prisma.$transaction(async (tx) => {
    // Une part de récolte scindée se bloque avec toute sa récolte.
    const racine = lot.type === 'recolte' ? (await tx.recolte.findFirst({ where: { id: Number(lot.id), userId }, select: { recolteOrigineId: true } }))?.recolteOrigineId : null
    const colonne = COLONNES[lot.type], id = idTexte(lot.type) ? lot.id : racine ?? Number(lot.id)
    if (lot.type === 'recolte') await rendreCaissesAPreparer(tx, userId, Number(id))
    // Même verrou que toutes les sorties : aucune vente ne passe pendant la pose.
    await verrouillerStockCommercial(tx, userId)
    const nom = await nomDuLot(tx, userId, lot)
    if (!nom) throw new ErreurCommerciale('Lot introuvable.', 404)
    if (await tx.blocageLot.count({ where: { userId, leveLe: null, [colonne]: id } })) throw new ErreurCommerciale('Ce lot est déjà bloqué.', 409)
    return tx.blocageLot.create({ data: { userId, auteur, nom, type: lot.type, date: new Date(demande.date), motif: demande.motif, avecDerives: demande.avecDerives, [colonne]: id } as Prisma.BlocageLotUncheckedCreateInput, select: { id: true } })
  })
}

export async function leverBlocage(userId: string, auteur: string | null, id: string, demande: { date: string; motif: string }): Promise<{ caissesReduites: string[] }> {
  if (demande.date > todayLocalISO()) throw new ErreurCommerciale('Une levée ne se date pas dans le futur.', 400)
  return prisma.$transaction(async (tx) => {
    const vise = await tx.blocageLot.findFirst({ where: { id, userId, leveLe: null }, select: { recolteId: true } })
    const lots = vise?.recolteId != null ? await rendreCaissesAPreparer(tx, userId, vise.recolteId) : []
    await verrouillerStockCommercial(tx, userId)
    const b = await tx.blocageLot.findFirst({ where: { id, userId } })
    if (!b) throw new ErreurCommerciale('Blocage introuvable.', 404)
    if (b.leveLe) throw new ErreurCommerciale('Ce blocage est déjà levé.', 409)
    if (demande.date < jourCivilStocke(b.date)!) throw new ErreurCommerciale('La levée ne peut pas précéder le blocage.', 400)
    await tx.blocageLot.update({ where: { id }, data: { leveLe: new Date(demande.date), motifLevee: demande.motif, auteurLevee: auteur } })
    // Chargé ici : les commandes lisent elles-mêmes les blocages.
    return { caissesReduites: lots.length ? await (await import('@/lib/commandes/service')).recalerApresLevee(tx, userId, lots) : [] }
  })
}
