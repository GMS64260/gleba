import { blocagesFromages } from '@/lib/blocage/blocage.server'
import { lotsReservesCaisse, resteLot } from '@/lib/caisse/reservations'
import {verrouillerStockCommercial} from '@/lib/stocks/verrou-commercial'
import type { Prisma } from '@prisma/client'
import { EPSILON_KG, arrondirKg, poidsPiecesSansPeseeKg, stockLotFromage, type StockLotFromage } from './cave-fromage'
import { formatNombre } from '@/lib/format-utils'
import { dateIsoFacture, formatJourPiece } from '@/lib/facture-regles'
import { CONSEIL_RETOUR_POSTERIEUR } from '@/lib/commercial/solde-date'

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
  mouvements: ReadonlyArray<{ nbPieces: number; poidsKg: Prisma.Decimal | number | string | null; type?: string | null }>
}

/** Stock restant d'un lot lu en base : règle unique de `cave-fromage.ts`. */
export function stockDuLotFromage(lot: LotAvecSorties): StockLotFromage {
  return stockLotFromage(
    { nbPieces: lot.nbPieces, poidsTotalKg: Number(lot.poidsTotalKg) || 0 },
    lot.mouvements.map((m) => ({ nbPieces: m.nbPieces, poidsKg: Number(m.poidsKg) || 0, type: m.type })),
  )
}

/** Verrou d'un lot de cave pour la transaction, dans l'ordre commun à toutes les sorties et à tous les retours. */
export async function verrouillerLotFromage(tx: Prisma.TransactionClient, userId: string, lotFromageId: string) {
  await verrouillerStockCommercial(tx, userId)
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`gleba:fromage:${lotFromageId}`}))`
}

/**
 * Verrouille un lot de fromage pour la durée de la transaction puis contrôle
 * son reliquat. Le verrou transactionnel PostgreSQL sérialise ventes et sorties
 * manuelles concurrentes visant le même lot. Rend le poids à écrire sur la
 * sortie : 0 pour des pièces sans pesée d'un lot jamais sorti au poids, que
 * chaque lecture compte au poids moyen de fabrication.
 */
export async function verrouillerEtVerifierStockFromage(
  tx: Prisma.TransactionClient,
  userId: string,
  lotFromageId: string,
  nbPieces: number,
  poidsKg: number,
  sessionCaisseId?:string,
  poidsExplicite = false,
  /** Jour de la sortie : le lot doit la couvrir ce jour-là aussi. Absent pour une caisse, dont la vente est un fait passé. */
  date?: Date,
) {
  await verrouillerLotFromage(tx, userId, lotFromageId)

  const lot = await tx.lotFromage.findFirst({
    where: { id: lotFromageId, userId },
    include: { mouvements: { select: { nbPieces: true, poidsKg: true, type: true, date: true } } },
  })
  if (!lot) throw new StockFromageError('Lot de fromage introuvable dans votre cave.', 404)

  const physique = stockDuLotFromage(lot)
  const reserves = (await lotsReservesCaisse(tx, userId, sessionCaisseId)).filter(l => l.fromageId === lotFromageId)
  const reserve = reserves.reduce((q, l) => q + resteLot(l), 0)
  const poidsReserve = reserves.reduce((q, l) => q + Number((l.poidsMg ?? BigInt(0)) - (l.poidsConsommeMg ?? BigInt(0))) / 1_000_000, 0)
  const stock={...physique,restantPieces:Math.max(0,physique.restantPieces-reserve),restantKg:Math.max(0,arrondirKg(physique.restantKg-poidsReserve)),piecesEntieres:Math.max(0,physique.piecesEntieres-reserve)}
  // Pièces sans pesée d'un lot sorti en partie au poids, ou dont une part est au
  // marché : contrôlées et écrites au poids qu'elles prennent vraiment, comme par
  // un bon ou une commande. Au poids moyen de fabrication, la tomme restée à la
  // ferme dépassait d'un rien le poids libre, et sa vente était refusée.
  const sansPesee = !poidsExplicite && poidsKg === 0 && nbPieces > 0 && physique.suiviPoids && (physique.entame || poidsReserve > 0)
  const poidsASortirKg = sansPesee ? arrondirKg(poidsPiecesSansPeseeKg(stock, nbPieces)) : poidsKg
  // Plus aucun poids libre : le refus dit ce que ces pièces devraient peser.
  const poidsDemande = sansPesee && poidsASortirKg <= 0 ? arrondirKg((nbPieces * Number(lot.poidsTotalKg)) / lot.nbPieces) : poidsASortirKg
  const refus = refusStockFromage(stock, nbPieces, poidsDemande) ?? (date ? refusStockFromageALaDate(lot, nbPieces, poidsDemande, date) : null)
  if (refus) throw new StockFromageError(refus)

  return { lot, stock, poidsKg: poidsASortirKg }
}

const jourParis = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'Europe/Paris' })
const jourLisible = (d: Date) => d.toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris' })

/**
 * Refus d'une sortie de cave datée avant la fabrication du lot (jours civils à
 * Paris), `null` si elle passe. Vaut pour toutes les sorties : une perte ou un
 * don ne porte pas davantage qu'une vente sur un fromage qui n'existe pas.
 */
export function refusSortieAvantFabrication(lot: { dateFabrication: Date }, date: Date, sujet = 'la sortie'): string | null {
  if (jourParis(date) >= jourParis(lot.dateFabrication)) return null
  return `Ce lot a été fabriqué le ${jourLisible(lot.dateFabrication)} : ${sujet} ne peut pas être datée avant sa fabrication.`
}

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
  const avantFabrication = refusSortieAvantFabrication(lot, dateVente, 'la vente')
  if (avantFabrication) return avantFabrication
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
    return `Stock insuffisant : ${formatNombre(stock.restantKg, 3)} kg en cave, ${formatNombre(poidsKg, 3)} kg demandé(s).`
  }
  return null
}

/**
 * Refus d'une sortie antidatée que le lot ne couvrait pas ce jour-là, ou à un mouvement suivant : des pièces
 * livrées puis rendues le lendemain ne sortent pas en perte la veille (fiche du 2027-01-02). `null` sans retour
 * postérieur : le stock d'aujourd'hui décide alors seul.
 */
export function refusStockFromageALaDate(
  lot: Omit<LotAvecSorties, 'mouvements'> & { mouvements: ReadonlyArray<LotAvecSorties['mouvements'][number] & { date: Date }> },
  nbPieces: number, poidsKg: number, date: Date,
): string | null {
  const jour = dateIsoFacture(date), jourDe = (m: { date: Date }) => dateIsoFacture(m.date)
  const suivants = lot.mouvements.filter((m) => jourDe(m) > jour)
  if (!suivants.some((m) => m.nbPieces < 0 || Number(m.poidsKg) < 0)) return null
  for (const k of [jour, ...new Set(suivants.map(jourDe))].sort()) {
    const refus = refusStockFromage(stockDuLotFromage({ ...lot, mouvements: lot.mouvements.filter((m) => jourDe(m) <= k) }), nbPieces, poidsKg)
    if (refus) return `Au ${formatJourPiece(k)} : ${refus} ${CONSEIL_RETOUR_POSTERIEUR}`
  }
  return null
}

/**
 * Champs à écrire quand l'éleveur choisit lui-même l'état d'un lot : « écoulé »
 * garde l'état quitté pour un retour en stock, tout autre état efface cette
 * mémoire. Rien si l'état ne change pas.
 */
export function etatChoisiLotFromage(actuel: string, choisi: string | undefined): { etatAvantEcoule?: string | null } {
  if (choisi === undefined || choisi === actuel) return {}
  return { etatAvantEcoule: choisi === 'ecoule' ? actuel : null }
}

/** Dit à l'éleveur qu'un lot rendu en affinage attend sa décision avant d'être proposé en ligne. */
export const INFO_FROMAGE_REVENU_EN_AFFINAGE = 'Le lot est de retour en cave, en affinage. Marquez-le « Prêt » dans la cave quand il peut être vendu dans la boutique.'

/**
 * Recale l'état d'un lot après une écriture de sortie, sur la règle de stock
 * unique : une sortie qui épuise le lot le passe « écoulé » en notant l'état
 * quitté ; le retrait d'une sortie (vente annulée, mouvement supprimé, retour)
 * rend cet état au lot écoulé qui a de nouveau des pièces en cave.
 *
 * Revue du 2026-12-19 : annuler la vente complète d'un lot en affinage le
 * rendait « prêt », et la boutique proposait ses pièces sans que personne ait
 * décidé la fin de l'affinage. Lot épuisé avant que cet état soit noté : une
 * sortie du stock commercial (bon, facture, boutique, caisse) ne part que d'un
 * lot prêt, il le redevient (`etatParDefaut`). Une vente directe ou une perte
 * partent aussi d'un lot en affinage : il revient en affinage, et l'éleveur le
 * marque prêt lui-même.
 *
 * Renvoie l'état rendu au lot, `null` si son état n'a pas changé.
 */
export async function recalerEtatLotFromage(
  client: Pick<Prisma.TransactionClient, 'lotFromage'>,
  userId: string,
  lotFromageId: string,
  sens: 'sortie' | 'retour',
  etatParDefaut: 'pret' | 'affinage' = 'pret',
): Promise<string | null> {
  const lot = await client.lotFromage.findFirst({
    where: { id: lotFromageId, userId },
    include: { mouvements: { select: { nbPieces: true, poidsKg: true } } },
  })
  if (!lot) return null
  const { epuise } = stockDuLotFromage(lot)
  if (sens === 'sortie' && epuise && lot.etat !== 'ecoule') {
    await client.lotFromage.update({ where: { id: lot.id }, data: { etat: 'ecoule', etatAvantEcoule: lot.etat } })
    return 'ecoule'
  }
  if (sens === 'retour' && !epuise && lot.etat === 'ecoule') {
    const etat = lot.etatAvantEcoule ?? etatParDefaut
    await client.lotFromage.update({ where: { id: lot.id }, data: { etat, etatAvantEcoule: null } })
    return etat
  }
  return null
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
  /** Lot bloqué à la main, lui-même ou par une de ses traites (`src/lib/blocage`). */
  retrait: string | null
}

/**
 * Verdict des lots de fromage d'une sortie (revue du 2026-12-19) : DLC
 * dépassée au jour de Paris, lait écarté par un soin. Un lot d'un autre compte
 * est absent de la carte. Aucune requête sans lot.
 */
export async function verdictsLotsFromage(
  db: Pick<Prisma.TransactionClient, 'lotFromage' | 'collecteLait' | 'blocageLot'>,
  userId: string,
  lotIds: readonly string[],
  date: Date,
): Promise<Map<string, VerdictLotFromage>> {
  const ids = [...new Set(lotIds)]
  if (ids.length === 0) return new Map()
  const [lots, ecartees, retraits] = await Promise.all([
    db.lotFromage.findMany({ where: { userId, id: { in: ids } }, select: { id: true, numeroLot: true, typeFromage: true, dlc: true } }),
    db.collecteLait.findMany({ where: { userId, ecarteAttente: true, lotFromageId: { in: ids } }, select: { lotFromageId: true, quantiteLitres: true } }),
    blocagesFromages(db, userId, ids, date),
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
    retrait: retraits.get(l.id) ?? null,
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
