import { lotsReservesCaisse, resteLot } from '@/lib/caisse/reservations'
import {verrouillerStockCommercial} from '@/lib/stocks/verrou-commercial'
import type { Prisma } from '@prisma/client'
import { EPSILON_KG, arrondirKg, poidsSortieKg, stockLotFromage, type StockLotFromage } from './cave-fromage'

export class StockFromageError extends Error {
  constructor(message: string, public readonly status = 409) {
    super(message)
    this.name = 'StockFromageError'
  }
}

/** Lot de cave tel que Prisma le rend (poids en Decimal), avec ses sorties. */
type LotAvecSorties = {
  nbPieces: number
  poidsTotalKg: Prisma.Decimal | number | string
  mouvements: ReadonlyArray<{ nbPieces: number; poidsKg: Prisma.Decimal | number | string | null }>
}

/** Stock restant d'un lot lu en base : règle unique de `cave-fromage.ts`. */
export function stockDuLotFromage(lot: LotAvecSorties): StockLotFromage {
  return stockLotFromage(
    { nbPieces: lot.nbPieces, poidsTotalKg: Number(lot.poidsTotalKg) || 0 },
    lot.mouvements.map((m) => ({ nbPieces: m.nbPieces, poidsKg: Number(m.poidsKg) || 0 })),
  )
}

/**
 * Verrouille un lot de fromage pour la durée de la transaction puis contrôle
 * son reliquat. Le verrou transactionnel PostgreSQL sérialise ventes et sorties
 * manuelles concurrentes visant le même lot.
 */
export async function verrouillerEtVerifierStockFromage(
  tx: Prisma.TransactionClient,
  userId: string,
  lotFromageId: string,
  nbPieces: number,
  poidsKg: number,
  sessionCaisseId?:string,
  poidsExplicite = false,
) {
  await verrouillerStockCommercial(tx,userId)
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`gleba:fromage:${lotFromageId}`}))`

  const lot = await tx.lotFromage.findFirst({
    where: { id: lotFromageId, userId },
    include: { mouvements: { select: { nbPieces: true, poidsKg: true } } },
  })
  if (!lot) throw new StockFromageError('Lot de fromage introuvable dans votre cave.', 404)

  const physique = stockDuLotFromage(lot)
  const reserves = (await lotsReservesCaisse(tx, userId, sessionCaisseId)).filter(l => l.fromageId === lotFromageId)
  const reserve = reserves.reduce((q, l) => q + resteLot(l), 0)
  const poidsReserve = reserves.reduce((q, l) => q + Number((l.poidsMg ?? BigInt(0)) - (l.poidsConsommeMg ?? BigInt(0))) / 1_000_000, 0)
  const stock={...physique,restantPieces:Math.max(0,physique.restantPieces-reserve),restantKg:Math.max(0,arrondirKg(physique.restantKg-poidsReserve))}
  const moyenne = physique.suiviPoids ? Number(lot.poidsTotalKg) / lot.nbPieces : null
  const sortiBrut = lot.mouvements.reduce((q, m) => q + poidsSortieKg({ nbPieces: m.nbPieces, poidsKg: Number(m.poidsKg) || 0 }, moyenne), 0)
  const poidsImplicite = moyenne === null ? 0 : arrondirKg(arrondirKg(sortiBrut + nbPieces * moyenne) - arrondirKg(sortiBrut))
  const poidsDemande = poidsKg > 0 || poidsExplicite ? poidsKg
    : poidsReserve > 0 && nbPieces > 0 ? poidsImplicite : 0
  const refus = refusStockFromage(stock, nbPieces, poidsDemande)
  if (refus) throw new StockFromageError(refus)

  return { lot, stock }
}

const jourParis = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'Europe/Paris' })
const jourLisible = (d: Date) => d.toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris' })

/**
 * Refus d'une VENTE de fromage que sa date interdit, null si elle passe : une
 * vente datée avant la fabrication du lot, ou après sa date limite de
 * consommation (DLC, limite sanitaire). Comparaison au jour, à Paris.
 *
 * Volontairement limité à ces deux cas (revue du 2026-11-11) : la DLUO
 * dépassée et l'état « affinage » ne bloquent pas la vente directe tant que la
 * règle métier n'est pas tranchée. Les sorties pour perte ou don ne passent
 * pas par ici : un lot périmé doit pouvoir sortir de la cave.
 */
export function refusVenteFromage(
  lot: { dateFabrication: Date; dlc: Date | null },
  dateVente: Date,
): string | null {
  const jour = jourParis(dateVente)
  if (jour < jourParis(lot.dateFabrication)) {
    return `Ce lot a été fabriqué le ${jourLisible(lot.dateFabrication)} : la vente ne peut pas être datée avant sa fabrication.`
  }
  if (lot.dlc && dlcDepassee(lot.dlc, dateVente)) {
    return `La date limite de consommation de ce lot (${jourLisible(lot.dlc)}) est dépassée à la date de la vente : il ne peut plus être vendu. Sortez-le de la cave en perte.`
  }
  return null
}

/**
 * Jour « AAAA-MM-JJ » de la DLC quand elle est dépassée à `date`, `null`
 * sinon. Jours comparés à Paris : une DLC du 19 permet de vendre jusqu'au 19 à
 * minuit, heure de Paris. Règle unique des canaux de vente du fromage.
 */
export function dlcDepassee(dlc: Date | null, date: Date): string | null {
  if (!dlc) return null
  const limite = jourParis(dlc)
  return jourParis(date) > limite ? limite : null
}

/** Message de refus d'une sortie qui dépasse le stock, null si elle passe. */
export function refusStockFromage(stock: StockLotFromage, nbPieces: number, poidsKg: number): string | null {
  if (nbPieces > stock.restantPieces) {
    return `Stock insuffisant : ${stock.restantPieces} pièce(s) en cave, ${nbPieces} demandée(s).`
  }
  if (poidsKg > stock.restantKg + EPSILON_KG) {
    return `Stock insuffisant : ${stock.restantKg} kg en cave, ${poidsKg} kg demandé(s).`
  }
  return null
}

/**
 * Recale l'état d'un lot après une écriture de sortie, sur la règle de stock
 * unique : une sortie qui épuise le lot le passe « écoulé » ; le retrait d'une
 * sortie (vente annulée, mouvement supprimé) rend « prêt » un lot écoulé qui a
 * de nouveau des pièces en cave.
 */
export async function recalerEtatLotFromage(
  client: Pick<Prisma.TransactionClient, 'lotFromage'>,
  userId: string,
  lotFromageId: string,
  sens: 'sortie' | 'retour',
) {
  const lot = await client.lotFromage.findFirst({
    where: { id: lotFromageId, userId },
    include: { mouvements: { select: { nbPieces: true, poidsKg: true } } },
  })
  if (!lot) return
  const { epuise } = stockDuLotFromage(lot)
  if (sens === 'sortie' && epuise && lot.etat !== 'ecoule') {
    await client.lotFromage.update({ where: { id: lot.id }, data: { etat: 'ecoule' } })
  } else if (sens === 'retour' && !epuise && lot.etat === 'ecoule') {
    await client.lotFromage.update({ where: { id: lot.id }, data: { etat: 'pret' } })
  }
}

/**
 * Lait écarté contenu dans un lot de fromage.
 *
 * Revue du 2026-12-19 : un soin saisi après coup écarte une traite déjà
 * transformée (son temps d'attente lait couvre le jour de la traite), mais la
 * vente du fromage ne relisait jamais ses collectes : elle passait sans rien
 * signaler. La vente d'élevage demande désormais une confirmation ; elle ne
 * bloque pas (la règle de blocage reste une décision ouverte).
 */
export interface LaitEcarteDuLot {
  collectes: number
  litres: number
}

/** Résumé de collectes écartées, `null` s'il n'y en a pas. */
export function resumerLaitEcarte(ecartees: ReadonlyArray<{ quantiteLitres: unknown }>): LaitEcarteDuLot | null {
  if (ecartees.length === 0) return null
  const litres = Math.round(ecartees.reduce((total, c) => total + Number(c.quantiteLitres), 0) * 100) / 100
  return { collectes: ecartees.length, litres }
}

export async function laitEcarteDuLot(
  client: { collecteLait: { findMany(args: { where: { userId: string; lotFromageId: string; ecarteAttente: true }; select: { quantiteLitres: true } }): Promise<{ quantiteLitres: unknown }[]> } },
  userId: string,
  lotFromageId: string,
): Promise<LaitEcarteDuLot | null> {
  const ecartees = await client.collecteLait.findMany({
    where: { userId, lotFromageId, ecarteAttente: true },
    select: { quantiteLitres: true },
  })
  return resumerLaitEcarte(ecartees)
}

/** Ce qui décide de la sortie d'un lot de fromage, lu au moment où il part. */
export interface VerdictLotFromage {
  lotFromageId: string
  /** Libellé d'affichage, jamais une clé. */
  nom: string
  /** DLC dépassée à la date de la sortie (« AAAA-MM-JJ »), sinon `null`. */
  dlcDepassee: string | null
  laitEcarte: LaitEcarteDuLot | null
}

/**
 * Verdict des lots de fromage d'une sortie (revue du 2026-12-19) : DLC
 * dépassée au jour de Paris, lait écarté par un soin. Un lot d'un autre compte
 * est absent de la carte. Aucune requête sans lot.
 */
export async function verdictsLotsFromage(
  db: Pick<Prisma.TransactionClient, 'lotFromage' | 'collecteLait'>,
  userId: string,
  lotIds: readonly string[],
  date: Date,
): Promise<Map<string, VerdictLotFromage>> {
  const ids = [...new Set(lotIds)]
  if (ids.length === 0) return new Map()
  const [lots, ecartees] = await Promise.all([
    db.lotFromage.findMany({ where: { userId, id: { in: ids } }, select: { id: true, numeroLot: true, typeFromage: true, dlc: true } }),
    db.collecteLait.findMany({ where: { userId, ecarteAttente: true, lotFromageId: { in: ids } }, select: { lotFromageId: true, quantiteLitres: true } }),
  ])
  const parLot = new Map<string, Array<{ quantiteLitres: unknown }>>()
  for (const c of ecartees) {
    if (c.lotFromageId) parLot.set(c.lotFromageId, [...(parLot.get(c.lotFromageId) ?? []), c])
  }
  return new Map(lots.map((l) => [l.id, {
    lotFromageId: l.id,
    nom: `${l.typeFromage} · ${l.numeroLot}`,
    dlcDepassee: dlcDepassee(l.dlc, date),
    laitEcarte: resumerLaitEcarte(parLot.get(l.id) ?? []),
  }]))
}

export function messageFromageLaitEcarte(a: LaitEcarteDuLot): string {
  const traites = a.collectes > 1 ? `${a.collectes} traites écartées` : 'une traite écartée'
  return `Ce fromage a été fabriqué avec ${traites} (${String(a.litres).replace('.', ',')} L), par exemple pour le temps d'attente d'un soin. Vérifiez ce lot avant de le vendre.`
}

/** Levée dans la transaction de vente ; la route la rend en 422 confirmable. */
export class FromageLaitEcarteError extends Error {
  constructor(readonly alerte: LaitEcarteDuLot) {
    super(messageFromageLaitEcarte(alerte))
    this.name = 'FromageLaitEcarteError'
  }
}
