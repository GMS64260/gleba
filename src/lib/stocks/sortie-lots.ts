/**
 * Sortie de stock d'une espèce répartie sur ses lots de récolte (modèle de
 * stock unique, lot 2, 2026-11-24).
 *
 * Une sortie saisie dans Consommations, par l'assistant ou le MCP (« 3 kg de
 * carottes donnés ») ne nomme pas de lot. Elle prend les lots LIBRES de
 * l'espèce, dans l'unité du stock, du plus ancien au plus récent (date du lot,
 * puis identifiant), et ne prend jamais un lot récolté après le jour de la
 * sortie. Un écart d'inventaire (comptage), lui, se prend sur les plus récents
 * d'abord : même convention que le catalogue de la caisse, qui donne le stock
 * aux plus anciens. Un don ou une consommation prend d'abord les lots encore à
 * date ce jour-là (`perimesEnDernier`) ; une perte garde l'ordre des dates. Un
 * lot pris en entier passe au statut de la sortie ; un lot
 * pris en partie est scindé : il GARDE son identité et le reste (et sa
 * réservation de marché éventuelle), une nouvelle ligne porte la part sortie,
 * avec le jour de sortie et le lien vers la consommation.
 *
 * Lots pris : ceux du stock de l'espèce (`chargerIdsRecoltesHorsStock`). D'un
 * lot réservé à un marché, seule la part non réservée sort (L4.1) ; le
 * déclencheur de la caisse fige son identité, pas sa quantité. Un lot déjà lié
 * à un bon, une facture ou une publication (`stockDisponibleCommercial`
 * renseigné, statut figé par `proteger_lot_commercial`) sort par le JOURNAL
 * des mouvements, comme au verger : son reste baisse, le mouvement garde la
 * nature de la sortie et la clé de la consommation ou du comptage.
 *
 * Ce qu'aucun lot ne couvre (part réservée au marché, lots récoltés après la
 * sortie) est rendu à l'appelant (`horsLots`) : une sortie de Consommations est
 * alors refusée, un comptage aussi (L4.1).
 *
 * À appeler dans une transaction qui tient déjà `verrouillerStockCommercial`.
 */
import { chargerBlocages } from '@/lib/blocage/blocage.server'
import { INCREMENT_VERSION } from '@/lib/api/version-fiche'
import type { Prisma } from '@prisma/client'
import { quantitesCaisse } from '@/lib/caisse/reservations'
import { chargerIdsRecoltesHorsStock } from '@/lib/stocks-helpers'
import { restituerAuLot } from '@/lib/stocks/milliemes-sql'
import { retirerDuStock } from '@/lib/stocks/milliemes'
import { jourSortie } from '@/lib/recolte/sortie-lot'
import { peremptionDepassee } from '@/lib/recolte/peremption'
import { disponibleDepuis } from '@/lib/commercial/solde-date'
import { dateIsoFacture } from '@/lib/facture-regles'
import { sansTraceSortie } from '@/lib/recolte/sortie-sous-dar'
import type { StatutSortieLot } from '@/lib/validations/recolte'
import type { UniteQuantite } from '@/lib/recolte/projection'

type Tx = Prisma.TransactionClient

const EPSILON = 1e-9
const auMillieme = (q: number) => Math.round(q * 1000) / 1000

export interface LotSorti {
  /** Ligne qui porte la part sortie : le lot lui-même s'il sort en entier. */
  id: number
  quantite: number
  /** Lot d'origine, resté en stock avec le reste, s'il a été scindé. */
  reliquatId: number | null
  /** Lot lié à un document : mouvement du journal qui porte la sortie. */
  mouvementId?: string
}

/** Le lot a été désigné par l'exploitant : le suivi d'un lot tient ce lien pour certain. */
export const SUFFIXE_LOT_DESIGNE = ':designe'
/** Clé du mouvement d'une sortie de lot lié : celle de sa consommation, ou de son comptage. */
export function cleSortieLot(consommationId: number | null, date: Date, lotId: number): string {
  return consommationId != null ? `consommation:${consommationId}:lot:${lotId}` : `comptage:${date.getTime()}:lot:${lotId}`
}

/**
 * Lots liés à un document qu'ont pris des sorties de Consommations, par sortie
 * (revue du 2026-12-19). Ils sortent par le journal des mouvements et ne
 * portent pas `consommationId` : comptée sur ce seul lien, une perte sur le
 * reste d'un bon de livraison affichait 0 lot.
 */
export async function compterLotsDuJournal(
  db: Pick<Tx, 'mouvementStockCommercial'>,
  userId: string,
  consommationIds: number[],
): Promise<Map<number, number>> {
  const nombre = new Map<number, number>()
  if (!consommationIds.length) return nombre
  const demandees = new Set(consommationIds)
  const mouvements = await db.mouvementStockCommercial.findMany({
    where: { userId, recolteId: { not: null }, cleIdempotence: { startsWith: 'consommation:' } },
    select: { cleIdempotence: true },
  })
  for (const m of mouvements) {
    const id = Number(/^consommation:(\d+):lot:/.exec(m.cleIdempotence ?? '')?.[1])
    if (demandees.has(id)) nombre.set(id, (nombre.get(id) ?? 0) + 1)
  }
  return nombre
}

export interface SortieParLots {
  couvert: number
  horsLots: number
  /** Quantité que des lots bloqués retiennent. */
  retenu: number
  /** Quantité revenue en stock (retour, correction) après le jour de la sortie : pas encore là ce jour-là. */
  revenuApres: number
  lots: LotSorti[]
  /** Lots dont la sortie entame ce qu'une commande attend (`gardes`), et ce qu'il en reste. */
  entames: Array<{ id: number; reste: number }>
  /** Lots pris alors que leur date de péremption était passée au jour de la sortie (« AAAA-MM-JJ »). */
  perimes: Array<{ id: number; recolte: Date; peremption: string; quantite: number }>
  /** Quantité hors date, libre, que la sortie a laissée en stock ; `liee` : dans des lots liés à un document. */
  perimesLaisses: { quantite: number; liee: number }
  /** Quantité encore à date, libre, que la sortie a laissée : si elle prend du hors date, c'est qu'une commande la retient. */
  aDateLaisse: number
}

export async function sortirParLots(
  tx: Tx,
  userId: string,
  sortie: {
    especeId: string
    unite: UniteQuantite
    quantite: number
    /** Date enregistrée de la sortie (`instantSortie`). */
    date: Date
    statut: StatutSortieLot
    /** Sortie de Consommations qui prend les lots ; null pour un écart d'inventaire. */
    consommationId: number | null
    /** Écart d'inventaire : lots datés au plus tard à cet INSTANT (le comptage), pas au jour. */
    dateMax?: Date
    /** Lot désigné : la sortie ne touche que lui (perte d'un lot déjà livré en partie, bloqué ou non). */
    lotId?: number | null
    /** Ordre de prise : les plus anciens d'abord (défaut), ou les plus récents (écart d'inventaire). */
    ordre?: 'anciens' | 'recents'
    /** Ce que chaque lot garde pour des commandes : pris en dernier, et signalé (`entames`). */
    gardes?: ReadonlyMap<number, number>
    /** Don ou consommation : un lot hors date ne sort qu'à défaut de lots encore à date, et il est signalé (`perimes`). */
    perimesEnDernier?: boolean
  },
): Promise<SortieParLots> {
  const jour = jourSortie(sortie.date)
  const horsStock = await chargerIdsRecoltesHorsStock(userId, tx)
  const candidats = await tx.recolte.findMany({
    where: {
      userId,
      especeId: sortie.especeId,
      statut: 'en_stock',
      ...(horsStock.length > 0 && { id: { notIn: horsStock } }),
      ...(sortie.unite === 'kg' ? { OR: [{ unite: 'kg' }, { unite: null }] } : { unite: sortie.unite }),
    },
    orderBy: [{ date: 'asc' }, { id: 'asc' }],
    select: {
      id: true, quantite: true, unite: true, date: true, cultureId: true, especeId: true,
      datePeremption: true, statutBioSnapshot: true, notes: true, createdAt: true, stockDisponibleCommercial: true,
      recolteOrigineId: true,
    },
  })
  const reserves = candidats.length ? await quantitesCaisse(tx, userId) : new Map<string, number>()
  const reserveDe = (l: { id: number; unite: string | null }) => reserves.get(`recolte:${l.id}:${l.unite ?? 'kg'}`) ?? 0
  // Lot suivi par le journal : un retour enregistré après le jour de la sortie ne le remplissait pas
  // encore ce jour-là. Le don du 31 décembre ne prend pas ce qui est revenu le 1er (fiche du 2027-01-01).
  const plafondDate = new Map<number, number>()
  const journalises = sortie.dateMax || jour >= dateIsoFacture(new Date()) ? [] : candidats.filter((l) => l.stockDisponibleCommercial != null)
  if (journalises.length) {
    const mouvements = await tx.mouvementStockCommercial.findMany({ where: { userId, recolteId: { in: journalises.map((l) => l.id) } }, select: { recolteId: true, quantite: true, date: true } })
    for (const l of journalises) plafondDate.set(l.id, Math.max(0, disponibleDepuis(l.stockDisponibleCommercial!, mouvements.filter((m) => m.recolteId === l.id), jour)))
  }
  const reste = (l: { quantite: number; stockDisponibleCommercial: number | null }) => l.stockDisponibleCommercial ?? l.quantite
  const plafondDe = (l: { id: number }) => plafondDate.get(l.id) ?? Infinity
  // Une sortie d'espèce ne désigne pas de lot : elle ne prend jamais dans un lot
  // bloqué, qui se détruit depuis sa ligne de Récoltes > Stock. Un écart
  // d'inventaire, lui, compte tout.
  const bloques = sortie.consommationId == null || sortie.lotId != null ? new Map() : await chargerBlocages(tx, userId, 'recolte', candidats.map((l) => l.id), { le: sortie.date })
  const possibles = candidats.filter(
    (l) => (sortie.lotId == null || l.id === sortie.lotId) && (sortie.dateMax ? l.date <= sortie.dateMax : jourSortie(l.date) <= jour)
      && Math.min(reste(l) - reserveDe(l), plafondDe(l)) > EPSILON,
  )
  // Ce qui est libre aujourd'hui mais n'était pas encore revenu ce jour-là : le refus le dit.
  const revenuApres = auMillieme(candidats
    .filter((l) => (sortie.lotId == null || l.id === sortie.lotId) && jourSortie(l.date) <= jour)
    .reduce((n, l) => n + Math.max(0, reste(l) - reserveDe(l) - Math.max(0, plafondDe(l))), 0))
  const lots = possibles.filter((l) => !bloques.has(l.id))
  const retenu = auMillieme(possibles.filter((l) => bloques.has(l.id)).reduce((n, l) => n + Math.min(reste(l) - reserveDe(l), plafondDe(l)), 0))
  if (sortie.ordre === 'recents') lots.reverse()
  // Le lot périmé du 28 partait en don à la place de celui du 31, encore bon, et la fiche de don nommait
  // le mauvais lot (fiche du 2027-01-01). À date d'abord, chaque groupe gardant son ordre.
  const peremptionDe = new Map(lots.map((l) => [l.id, peremptionDepassee(l.datePeremption, sortie.date)]))
  if (sortie.perimesEnDernier) lots.sort((a, b) => Number(peremptionDe.get(a.id) != null) - Number(peremptionDe.get(b.id) != null))
  if (lots.length) {
    await tx.$queryRaw`SELECT id FROM recoltes WHERE id = ANY(${lots.map((l) => l.id)}::int[]) AND user_id = ${userId} FOR UPDATE`
  }

  // Ce qu'une commande attend dans un lot se prend en dernier : tant que le reste suffit, sa caisse est servie.
  // Un comptage à trois tiges prenait dans la caisse de six, et la commande restait « Prête » (fiche du 2027-01-01).
  const libreDe = (l: (typeof lots)[number]) => { const r = reserveDe(l); return r > EPSILON ? auMillieme(reste(l) - r) : reste(l) }
  const prises = new Map<number, number>(), entames: SortieParLots['entames'] = []
  let restant = sortie.quantite
  for (const menagerLesCaisses of sortie.gardes?.size ? [true, false] : [false]) {
    for (const lot of lots) {
      if (restant <= EPSILON) break
      const deja = prises.get(lot.id) ?? 0
      const dispo = auMillieme(Math.min(libreDe(lot) - (menagerLesCaisses ? sortie.gardes?.get(lot.id) ?? 0 : deja), plafondDe(lot) - deja))
      if (dispo <= EPSILON) continue
      const prise = restant + EPSILON < dispo ? auMillieme(restant) : dispo
      prises.set(lot.id, auMillieme(deja + prise))
      restant = auMillieme(restant - prise)
      if (!menagerLesCaisses && sortie.gardes?.get(lot.id)) entames.push({ id: lot.id, reste: auMillieme(reste(lot) - deja - prise) })
    }
  }
  const sortis: LotSorti[] = []
  for (const lot of lots) {
    const reserve = reserveDe(lot), prise = prises.get(lot.id) ?? 0
    if (prise <= EPSILON) continue
    const marque = { statut: sortie.statut, dateSortie: sortie.date, consommationId: sortie.consommationId }
    if (lot.stockDisponibleCommercial != null) {
      // Lot lié à un document : sortie par le journal. Un écart d'inventaire est
      // daté et saisi à l'instant du comptage qui l'a constaté.
      const mouvement = await tx.mouvementStockCommercial.create({
        data: {
          userId, nature: sortie.statut, recolteId: lot.id, articleStockType: 'recolte', articleStockId: String(lot.id),
          sourceNom: `Récolte #${lot.id}`, unite: lot.unite ?? 'kg', quantite: prise, date: sortie.date,
          cleIdempotence: `${cleSortieLot(sortie.consommationId, sortie.date, lot.id)}${sortie.lotId != null ? SUFFIXE_LOT_DESIGNE : ''}`,
          ...(sortie.consommationId == null ? { createdAt: sortie.date } : {}),
        },
        select: { id: true },
      })
      await tx.recolte.update({ where: { id: lot.id }, data: { stockDisponibleCommercial: retirerDuStock(lot.stockDisponibleCommercial, prise) } })
      sortis.push({ id: lot.id, quantite: prise, reliquatId: null, mouvementId: mouvement.id })
    } else if (reserve <= EPSILON && Math.abs(prise - lot.quantite) <= EPSILON) {
      await tx.recolte.update({ where: { id: lot.id }, data: marque })
      sortis.push({ id: lot.id, quantite: prise, reliquatId: null })
    } else {
      // La part sortie d'abord (hors stock), puis le lot réduit : le stock de
      // l'espèce ne passe jamais, entre deux écritures, sous ce qu'il vaudra à
      // la fin (les gardes de la caisse le contrôlent à chaque ligne). Même
      // date ET même instant de saisie que le lot : la part garde son histoire.
      const part = await tx.recolte.create({
        data: {
          userId, especeId: lot.especeId, cultureId: lot.cultureId, date: lot.date, createdAt: lot.createdAt,
          quantite: prise, unite: lot.unite, ...marque,
          datePeremption: lot.datePeremption, statutBioSnapshot: lot.statutBioSnapshot,
          notes: lot.notes ?? `Part sortie de la récolte #${lot.id}`,
          // Lignée : une part de la récolte saisie, pas une récolte de plus.
          recolteOrigineId: lot.recolteOrigineId ?? lot.id,
        },
        select: { id: true },
      })
      // La quantité est un champ de la fiche de récolte : sa version avance, pour
      // qu'un formulaire ouvert avant la sortie soit prévenu au lieu de réécrire
      // l'ancienne quantité (stock fantôme).
      await tx.recolte.update({ where: { id: lot.id }, data: { quantite: auMillieme(lot.quantite - prise), ...INCREMENT_VERSION } })
      sortis.push({ id: part.id, quantite: prise, reliquatId: lot.id })
    }
  }

  const horsLots = restant > EPSILON ? auMillieme(restant) : 0
  const laisseDe = (l: (typeof lots)[number]) => Math.max(0, Math.min(libreDe(l), plafondDe(l)) - (prises.get(l.id) ?? 0))
  const somme = (pris: typeof lots) => auMillieme(pris.reduce((n, l) => n + laisseDe(l), 0))
  const horsDate = lots.filter((l) => peremptionDe.get(l.id) != null)
  return {
    couvert: auMillieme(sortie.quantite - horsLots), horsLots, retenu, revenuApres, lots: sortis, entames,
    perimes: horsDate.map((l) => ({ id: l.id, recolte: l.date, peremption: peremptionDe.get(l.id)!, quantite: prises.get(l.id) ?? 0 })).filter((l) => l.quantite > EPSILON),
    perimesLaisses: { quantite: somme(horsDate), liee: somme(horsDate.filter((l) => l.stockDisponibleCommercial != null)) },
    aDateLaisse: somme(lots.filter((l) => peremptionDe.get(l.id) == null)),
  }
}

/**
 * Rend au stock les lots qu'une consommation a sortis, à son annulation. Seuls
 * ceux qui portent encore son statut de sortie reviennent : un lot remis en
 * stock puis vendu entre-temps n'est pas touché. Le reste d'une scission reste
 * un lot distinct (comme après une vente partielle annulée).
 */
export async function rendreLotsConsommation(tx: Tx, userId: string, consommationId: number): Promise<number> {
  // La confirmation d'un don ou d'une consommation sous délai ne décrit plus un lot rendu au stock :
  // restée dans ses notes, elle le suivait jusqu'au registre de culture (contre-relecture du 2026-12-31).
  const tracees = await tx.recolte.findMany({
    where: { userId, consommationId, statut: { in: ['consomme', 'don'] }, notes: { contains: 'pendant un délai avant récolte' } },
    select: { id: true, notes: true },
  })
  const { count } = await tx.recolte.updateMany({
    where: { userId, consommationId, statut: { in: ['perte', 'consomme', 'don'] } },
    data: { statut: 'en_stock', dateSortie: null, consommationId: null },
  })
  for (const lot of tracees) {
    const notes = sansTraceSortie(lot.notes)
    if (notes !== lot.notes) await tx.recolte.update({ where: { id: lot.id }, data: { notes, ...INCREMENT_VERSION } })
  }
  // Lots liés à un document : le mouvement est retiré, sa quantité revient au reste.
  const mouvements = await tx.mouvementStockCommercial.findMany({
    where: { userId, recolteId: { not: null }, cleIdempotence: { startsWith: `consommation:${consommationId}:lot:` } },
    select: { id: true, recolteId: true, quantite: true },
  })
  for (const m of mouvements) {
    await tx.mouvementStockCommercial.delete({ where: { id: m.id } })
    await restituerAuLot(tx, userId, 'recolte', m.recolteId!, m.quantite)
  }
  return count + mouvements.length
}
