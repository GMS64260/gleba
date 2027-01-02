import { CODE_ENVOI_ANNULE, envoiAnnule, noterEnvoiAnnule } from '@/lib/api/cle-annulee'
import { refusSortieBloquee } from '@/lib/blocage/blocage.server'
import { Prisma, type RecolteArbre, type ProductionBois } from '@prisma/client'
import prisma from '@/lib/prisma'
import { verrouillerStockCommercial } from '@/lib/stocks/verrou-commercial'
import { normaliserStock, plafonnerStock, quantiteCanonique, retirerDuStock, stockCouvre } from '@/lib/stocks/milliemes'
import { restituerAuLot } from '@/lib/stocks/milliemes-sql'
import { quantiteBois } from '@/lib/commercial/stock-types'
import { manqueALaDate, quandLeLotManque } from '@/lib/commercial/solde-date'
import { dateIsoFacture } from '@/lib/facture-regles'
import { invalidateKpi } from '@/lib/kpi/cache'
import { dateRecolteApi } from './creation-recolte'
import { ErreurVerger } from './erreur'
import { estSortieDeCloture } from './statut-recolte-arbre'
import { ErreurCommerciale } from '@/lib/commercial/regles'
import { formatNombre } from '@/lib/format-utils'
import { quantitesCaisse } from '@/lib/caisse/reservations'

type Lot = RecolteArbre | ProductionBois
type TypeLot = 'fruit' | 'bois'
type Tx = Prisma.TransactionClient
type Sortie = { id: string; nature: string; quantite: number; unite: string; date: Date }

/** Natures du journal physique saisies et annulées une à une : jamais un BL ni une facture. */
export const NATURES_SORTIE_VERGER: Record<TypeLot, readonly string[]> = { fruit: ['perte', 'consomme'], bois: ['utilise', 'perte'] }
/** Fruits utilisés par une transformation : annulés avec leur produit transformé. */
export const NATURE_TRANSFORMATION = 'transforme'
/** Tout le journal physique, comme les pertes pour le reliquat, la correction et le gel. */
const NATURES_PHYSIQUES: Record<TypeLot, readonly string[]> = { fruit: [...NATURES_SORTIE_VERGER.fruit, NATURE_TRANSFORMATION], bois: NATURES_SORTIE_VERGER.bois }
const EPSILON = 1e-6
// Le reliquat reste entre zéro et la production (contraintes CHECK de la base).
// L'arithmétique vient du helper partagé du stock commercial (`milliemes.ts`).
const borner = (reliquat: number, production: number) => plafonnerStock(Math.max(0, normaliserStock(reliquat)), production)
const filtreLot = (type: TypeLot, id: number) => (type === 'fruit' ? { fruitId: id } : { boisId: id })

/** Quantité et unité dans lesquelles les sorties d'un lot sont comptées. */
export function quantiteLotVerger(type: TypeLot, lot: Lot) {
  return type === 'fruit' ? { quantite: (lot as RecolteArbre).quantite, unite: 'kg' } : quantiteBois(lot as ProductionBois)
}

/**
 * Revue du 2026-10-29 : une perte sur un lot jamais livré rendait le reliquat
 * non nul et figeait le lot pour toujours (ni correction, ni suppression, ni
 * annulation). Seul un BL ou une facture fige désormais un lot, ou un reliquat
 * que ses sorties physiques n'expliquent pas (lot transféré, saisie ancienne) :
 * dans le doute, on conserve.
 */
export function lotVergerFige(
  production: { quantite: number; unite: string },
  stockDisponibleCommercial: number | null | undefined,
  sorties: { quantite: number; unite: string }[],
  livraisons: number,
) {
  if (stockDisponibleCommercial == null) return false
  if (livraisons > 0 || sorties.length === 0 || sorties.some(s => s.unite !== production.unite)) return true
  const total = sorties.reduce((n, s) => n + s.quantite, 0)
  return Math.abs(production.quantite - total - stockDisponibleCommercial) > EPSILON
}

/** Même verdict pour une liste : hors du journal physique du verger, un mouvement fige le lot comme une vente. */
export function lotVergerFigeEnListe(type: TypeLot, production: { quantite: number; unite: string }, stockDisponibleCommercial: number | null | undefined,
  horsLivraisons: { nature: string; quantite: number; unite: string }[], livraisons: number) {
  const physiques = horsLivraisons.filter(m => NATURES_PHYSIQUES[type].includes(m.nature))
  return lotVergerFige(production, stockDisponibleCommercial, physiques, livraisons + horsLivraisons.length - physiques.length)
}

/** Sorties physiques et verdict de gel, à lire sous le verrou du stock de la ferme. */
export async function etatSortiesLotVerger(tx: Tx, userId: string, type: TypeLot, lot: Lot) {
  const production = quantiteLotVerger(type, lot)
  if (lot.stockDisponibleCommercial == null) return { fige: false, sorties: [] as Sortie[], total: 0, production }
  const mouvements: Sortie[] = await tx.mouvementStockCommercial.findMany({ where: { userId, ...filtreLot(type, lot.id) },
    select: { id: true, nature: true, quantite: true, unite: true, date: true } })
  const sorties = mouvements.filter(m => NATURES_PHYSIQUES[type].includes(m.nature))
  return {
    fige: lotVergerFige(production, lot.stockDisponibleCommercial, sorties, mouvements.length - sorties.length),
    sorties, total: sorties.reduce((n, s) => n + s.quantite, 0), production,
  }
}

/**
 * Reliquat d'un lot sans document après correction de sa production. La
 * nouvelle quantité doit couvrir les sorties enregistrées, dans leur unité,
 * et la production ne peut pas suivre la première d'entre elles.
 */
export function reliquatApresCorrection(etat: Awaited<ReturnType<typeof etatSortiesLotVerger>>,
  nouvelle: { quantite: number; unite: string; date: Date }) {
  if (nouvelle.unite !== etat.production.unite) {
    throw new ErreurVerger(`Les sorties de ce lot sont comptées en ${etat.production.unite}. Conservez cette mesure ou annulez d’abord ses sorties.`, 409)
  }
  if (nouvelle.quantite + EPSILON < etat.total) {
    throw new ErreurVerger(`La quantité doit couvrir les sorties déjà enregistrées (${formatNombre(etat.total, 3)} ${etat.production.unite}). Annulez d’abord une sortie depuis l’historique.`, 409, 'quantite')
  }
  const premiere = etat.sorties.reduce<Date | null>((min, s) => (!min || s.date < min ? s.date : min), null)
  if (premiere && dateIsoFacture(nouvelle.date) > dateIsoFacture(premiere)) {
    throw new ErreurVerger('Une sortie de ce lot est antérieure à cette date. Annulez-la d’abord ou choisissez une date plus ancienne.', 409, 'date')
  }
  return borner(retirerDuStock(nouvelle.quantite, etat.total), nouvelle.quantite)
}

/**
 * Kilos d'un lot de fruits emportés au marché : ils ne se vendent, ne se
 * transforment et ne sortent pas ailleurs tant que le marché n'est pas clos.
 * Sans ce contrôle, le refus venait de la base, sans message (erreur 500 ;
 * revue du 2026-12-31). `resteApres` : ce que le lot gardera après l'écriture.
 */
export async function exigerHorsMarche(tx: Tx, userId: string, fruitId: number,
  { disponible, resteApres, champ = 'quantite' }: { disponible: number; resteApres: number; champ?: string }) {
  const emporte = (await quantitesCaisse(tx, userId)).get(`fruit:${fruitId}:kg`) ?? 0
  if (emporte <= 0 || stockCouvre(resteApres, emporte)) return
  const libre = Math.max(0, normaliserStock(disponible - emporte))
  throw new ErreurVerger(
    `${formatNombre(emporte, 3)} kg de ce lot sont emportés au marché : ${libre > 0 ? `seuls ${formatNombre(libre, 3)} kg restent libres` : 'rien n’en reste libre'}. Rendez-les au stock depuis la préparation du marché, ou clôturez le marché.`,
    409, champ,
  )
}

/**
 * Appelé sous les verrous ferme puis lot. La clé protège les reprises réseau : `exigerLotLu` (le lot est-il encore
 * celui de la question ?) ne se juge qu'après elle, une sortie déjà notée puis renvoyée reste reconnue.
 */
export async function sortirReliquatVerger(tx: Prisma.TransactionClient, userId: string, type: 'fruit' | 'bois',
  lot: Lot, saisie: Record<string, unknown>, exigerLotLu?: () => void) {
  const nature = String(saisie.statut)
  if (!NATURES_SORTIE_VERGER[type].includes(nature)) throw new ErreurVerger('Sortie invalide.')
  const cleIdempotence = saisie.cleIdempotence
  if (typeof cleIdempotence !== 'string' || cleIdempotence.length < 8 || cleIdempotence.length > 120) {
    throw new ErreurVerger('Actualisez la page avant d’enregistrer cette sortie.', 400)
  }
  const precedente = await tx.mouvementStockCommercial.findUnique({ where: { userId_cleIdempotence: { userId, cleIdempotence } } })
  if (precedente) {
    if (precedente.articleStockType !== type || precedente.articleStockId !== String(lot.id) || precedente.nature !== nature
      || (saisie.quantite !== undefined && (typeof saisie.quantite !== 'number' || quantiteCanonique(saisie.quantite) !== quantiteCanonique(precedente.quantite)))
      || ((saisie.notes !== undefined || saisie.destination !== undefined) && (saisie.notes ?? saisie.destination ?? null) !== precedente.notes)
      || (saisie.date !== undefined && dateRecolteApi(saisie.date, 'date')?.getTime() !== precedente.date.getTime())) throw new ErreurVerger('Cette référence désigne une autre sortie.', 409)
    return { ...lot, sortieStock: precedente }
  }
  if (await envoiAnnule(tx, userId, cleIdempotence)) {
    throw new ErreurVerger('Cette sortie avait bien été enregistrée, puis elle a été annulée depuis : elle n’est pas notée une seconde fois, et la quantité reste en stock. Si la sortie est réelle, enregistrez-la de nouveau.', 409, undefined, CODE_ENVOI_ANNULE)
  }
  if (lot.statut !== 'en_stock' || lot.factureId) throw new ErreurVerger('Seul un reliquat en stock peut sortir pour perte ou usage interne.', 409)
  exigerLotLu?.()
  const q = quantiteLotVerger(type, lot)
  const disponible = lot.stockDisponibleCommercial ?? q.quantite
  // Une seule quantité pour la garde, le débit et la trace : celle que l'annulation rendra.
  const quantite = typeof saisie.quantite === 'number' && Number.isFinite(saisie.quantite) && saisie.quantite > 0 ? quantiteCanonique(saisie.quantite)
    : saisie.quantite === undefined ? quantiteCanonique(disponible) : 0
  if (quantite <= 0 || !stockCouvre(disponible, quantite)) {
    throw new ErreurVerger('Indiquez une quantité positive inférieure ou égale au reliquat disponible.', 409, 'quantite')
  }
  const date = dateRecolteApi(saisie.date, 'date', new Date())!
  if (dateIsoFacture(date) < dateIsoFacture(lot.date) || dateIsoFacture(date) > dateIsoFacture(new Date())) {
    throw new ErreurVerger('La sortie doit être datée entre la production et aujourd’hui.', 400, 'date')
  }
  // Sortie antidatée : le lot devait la couvrir à sa date et depuis, pas seulement aujourd'hui.
  const manque = await manqueALaDate(tx, userId, type, lot.id, disponible, quantite, date)
  if (manque) {
    throw new ErreurVerger(
      `Ce lot n’avait que ${formatNombre(Math.max(0, manque.quantite), 3)} ${q.unite} ${quandLeLotManque(manque, date)} : son stock d’aujourd’hui lui est revenu ensuite, par un retour ou une correction. Datez cette sortie du jour de ce retour, ou d’après.`,
      409, 'date',
    )
  }
  const blocage = nature === 'perte' ? null : await refusSortieBloquee(tx, userId, type, lot.id, date)
  if (blocage) throw new ErreurVerger(blocage, 409)
  if (type === 'fruit') await exigerHorsMarche(tx, userId, lot.id, { disponible, resteApres: retirerDuStock(disponible, quantite) })
  const notes = saisie.notes ?? saisie.destination ?? null
  if (notes !== null && (typeof notes !== 'string' || notes.length > 2000)) throw new ErreurVerger('Notes invalides.', 400, 'notes')
  const updated = type === 'fruit'
    ? await tx.recolteArbre.update({ where: { id: lot.id, userId }, data: { stockDisponibleCommercial: retirerDuStock(disponible, quantite) } })
    : await tx.productionBois.update({ where: { id: lot.id, userId }, data: { stockDisponibleCommercial: retirerDuStock(disponible, quantite) } })
  const sortieStock = await tx.mouvementStockCommercial.create({ data: {
    userId, nature, cleIdempotence, notes, articleStockType: type, articleStockId: String(lot.id),
    sourceNom: lot.numLot ?? `${type === 'fruit' ? 'Récolte' : 'Bois'} #${lot.id}`, unite: q.unite, quantite, date,
    ...(type === 'fruit' ? { fruitId: lot.id } : { boisId: lot.id }),
  } })
  return { ...updated, sortieStock }
}

/** Verrou du lot après celui de la ferme, puis sa lecture : null s'il n'est pas à ce compte. */
export async function verrouillerLotVerger(tx: Tx, userId: string, type: TypeLot, id: number): Promise<Lot | null> {
  const table = type === 'fruit' ? 'recoltes_arbres' : 'production_bois'
  await tx.$queryRaw(Prisma.sql`SELECT id FROM ${Prisma.raw(table)} WHERE id = ${id} AND user_id = ${userId} FOR UPDATE`)
  return type === 'fruit'
    ? tx.recolteArbre.findUnique({ where: { id, userId } })
    : tx.productionBois.findUnique({ where: { id, userId } })
}

/**
 * Supprime une sortie physique et rend sa quantité au lot verrouillé : un lot
 * sans plus aucun mouvement redevient libre comme avant sa première sortie.
 * La restitution passe par le helper SQL partagé `restituerAuLot`.
 */
export async function restituerSortieVerger(tx: Tx, userId: string, type: TypeLot, lot: Lot, sortie: { id: string; quantite: number }) {
  await tx.mouvementStockCommercial.delete({ where: { id: sortie.id } })
  const restants = await tx.mouvementStockCommercial.count({ where: { userId, ...filtreLot(type, lot.id) } })
  // Plafond lu en SQL sur la production brute (ADV45) : jamais `lot.quantite`
  // relu par le modèle, arrondi à 15 chiffres au-dessus d'une production héritée.
  // Un retour au-delà de la production est refusé (STOCK_RETOUR_EXCEDENT) : même
  // message, statut 409, sous la forme d'erreur que gèrent les routes du verger.
  const modifies = await restituerAuLot(tx, userId, type, lot.id, sortie.quantite, { jamaisEntameVautProduction: true, liberer: restants === 0 })
    .catch((erreur: unknown) => { throw erreur instanceof ErreurCommerciale ? new ErreurVerger(erreur.message, erreur.status) : erreur })
  if (!modifies) throw new ErreurVerger('Lot introuvable.', 404)
  return type === 'fruit'
    ? tx.recolteArbre.findUniqueOrThrow({ where: { id: lot.id, userId } })
    : tx.productionBois.findUniqueOrThrow({ where: { id: lot.id, userId } })
}

/**
 * Annule une perte, une consommation ou un usage interne : la quantité revient
 * au reliquat (`restituerSortieVerger`). Mêmes verrous que la sortie (ferme
 * puis lot). La sortie est désignée par son identifiant : une reprise réseau
 * la trouve déjà retirée et ne restitue rien une seconde fois.
 */
export async function annulerSortieVerger(type: TypeLot, userId: string, id: number, sortieId: string) {
  if (!Number.isInteger(id) || id <= 0) throw new ErreurVerger('ID invalide.')
  if (typeof sortieId !== 'string' || !sortieId || sortieId.length > 120) throw new ErreurVerger('Sortie invalide.')
  const resultat = await prisma.$transaction(async tx => {
    await verrouillerStockCommercial(tx, userId)
    const lot = await verrouillerLotVerger(tx, userId, type, id)
    if (!lot) throw new ErreurVerger('Lot introuvable.', 404)
    const sortie = await tx.mouvementStockCommercial.findFirst({ where: { id: sortieId, userId } })
    if (!sortie) return { ...lot, sortieAnnulee: null, dejaAnnulee: true }
    if ((type === 'fruit' ? sortie.fruitId : sortie.boisId) !== id) throw new ErreurVerger('Cette référence désigne une autre sortie.', 409)
    if (sortie.nature === NATURE_TRANSFORMATION) {
      throw new ErreurVerger('Ces fruits ont servi à un produit transformé. Annulez la transformation depuis Productions > Produits transformés.', 409)
    }
    if (estSortieDeCloture(sortie.nature)) {
      throw new ErreurVerger('Cette sortie vient de la clôture d’un marché, qui est définitive : elle ne s’annule pas depuis le verger. Consultez le bilan de ce marché dans la caisse.', 409)
    }
    if (!NATURES_SORTIE_VERGER[type].includes(sortie.nature) || sortie.documentId || sortie.factureId) {
      throw new ErreurVerger('Ce mouvement vient d’un bon de livraison ou d’une facture. Utilisez Retour en stock sur le document.', 409)
    }
    const updated = await restituerSortieVerger(tx, userId, type, lot, sortie)
    await noterEnvoiAnnule(tx, userId, sortie.cleIdempotence)
    return { ...updated, sortieAnnulee: { id: sortie.id, nature: sortie.nature, quantite: sortie.quantite, unite: sortie.unite }, dejaAnnulee: false }
  })
  invalidateKpi(userId)
  return resultat
}
