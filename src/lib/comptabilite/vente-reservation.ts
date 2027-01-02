/**
 * Les recettes d'une réservation d'élevage (acompte, puis solde) quand elle est
 * annulée ou supprimée (FB-IPJG9E).
 *
 * Annuler les effaçait : un acompte de décembre, déjà déclaré, disparaissait du
 * FEC et de la TVA, sans trace en janvier. Elles gardent désormais leur date, et
 * le mécanisme des commandes de boutique (`vente-commande.ts`) les compense à la
 * date du jour. L'argent reçu est rendu, dû au client ou gardé par l'élevage.
 */
import type { Prisma, VenteManuelle } from '@prisma/client'
import { arrondiEuros } from './arrondi'
import { cleSourceReglement, cleMiroirReglement, refAnnulationVente, refIndemnite, venteAnnuleePar } from './cle-reglement'
import { chargerNetsVentesAnnulees, netVenteAnnulee } from './commandes-annulees'
import { chargerSoldesReglements } from './lecture-reglements'
import { enCentimes, ErreurReglement } from './monnaie'
import { chargerHistoriqueRegimeTva, collecteTvaAu } from './regime-tva-historique'
import { detacherVersementsAnnules, suiviReglementParCle } from './suivi-reglement-source'
import { annulerVente, modeEncaisse, rembourserVente, type MouvementCommande, type SourceVendue } from './vente-commande'

type Db = Prisma.TransactionClient
/** Rendue (jour et mode), due au client en attendant, ou gardée par l'élevage. */
export type SortArgentRecu = MouvementCommande | 'plus_tard' | 'garde'

const RIEN_A_RENDRE = 'Aucune somme reçue ne reste à rembourser pour cette réservation.'

/** Annulation demandée sans dire ce que devient l'argent reçu : l'écran pose la question. */
export class ErreurArgentRecu extends ErreurReglement {
  readonly code = 'REMBOURSEMENT_A_PRECISER'
  constructor(message: string, readonly montant: number, readonly modeRecuInconnu: boolean, readonly gardeEnIndemnite: boolean) {
    super(message, 400)
  }
}

/** Recettes d'une réservation, ou de toutes celles du compte, avec ce qui en a été reçu et ce qui reste à rendre (centimes). */
async function lireRecettes(db: Db, userId: string, reservationId?: string) {
  const ventes = await db.venteManuelle.findMany({
    where: { userId, auto: true, sourceType: 'reservation_elevage', ...(reservationId ? { sourceRef: { in: [`${reservationId}:acompte`, `${reservationId}:solde`] } } : {}) },
    orderBy: { id: 'asc' },
  })
  const recettes = ventes.filter((v) => !venteAnnuleePar(v))
  const soldes = await chargerSoldesReglements(userId, recettes.map((v) => cleMiroirReglement('vente', v)), db)
  const nets = await chargerNetsVentesAnnulees(db, userId, recettes)
  const lues = recettes.map((vente) => {
    const suivi = soldes.get(cleMiroirReglement('vente', vente))
    const net = netVenteAnnulee(nets, vente)
    const recu = suivi ? suivi.regleCentimes : vente.paye ? enCentimes(vente.montant) : 0
    return {
      vente, recu, id: vente.sourceRef!.slice(0, vente.sourceRef!.indexOf(':')),
      // Un acompte se saisit sans dire comment il a été payé : ni la banque ni la caisse ne l'ont reçu.
      modeInconnu: !suivi && vente.paye && !modeEncaisse(vente.modeReglement),
      aRendre: net === undefined ? 0 : Math.max(0, recu - net),
    }
  })
  if (!lues.some((r) => r.recu > 0)) return lues.map((r) => ({ ...r, enIndemnite: false }))
  const totauxRecus = new Map<string, number>()
  for (const { id, recu } of lues) totauxRecus.set(id, (totauxRecus.get(id) ?? 0) + recu)
  const prix = new Map((await db.reservationElevage.findMany({ where: { userId, id: { in: [...totauxRecus.keys()] } }, select: { id: true, montant: true } }))
    .map((r) => [r.id, enCentimes(r.montant ?? 0)]))
  const ferme = await db.exploitation.findUnique({ where: { userId }, select: { regimeTva: true } })
  const historique = await chargerHistoriqueRegimeTva(db, userId)
  return lues.map((r) => {
    const total = prix.get(r.id)
    return {
      ...r,
      // Gardée, une somme inférieure au prix (ou sans prix connu) devient une indemnité sans TVA :
      // celle de la recette est reprise. Le prix entier reste une vente ; sans TVA, rien n'est à reprendre.
      enIndemnite: r.recu > 0 && r.vente.tauxTVA > 0 && collecteTvaAu(historique, r.vente.date, ferme?.regimeTva)
        && (!total || totauxRecus.get(r.id)! < total),
    }
  })
}

/** Ce que l'écran des réservations sait de leur comptabilité ; une réservation absente n'a aucune recette. */
export type EtatRecettes = {
  recettes: boolean; montantRecu: number; modeRecuInconnu: boolean; aRembourser: number
  /** Gardée par l'élevage, la somme reçue deviendrait une indemnité, sans TVA. */
  gardeEnIndemnite: boolean
}
export const SANS_RECETTE: EtatRecettes = { recettes: false, montantRecu: 0, modeRecuInconnu: false, aRembourser: 0, gardeEnIndemnite: false }

export async function etatsRecettesReservations(db: Db, userId: string, reservationId?: string): Promise<Map<string, EtatRecettes>> {
  const etats = new Map<string, EtatRecettes>()
  for (const { id, recu, modeInconnu, aRendre, enIndemnite } of await lireRecettes(db, userId, reservationId)) {
    const avant = etats.get(id) ?? SANS_RECETTE
    etats.set(id, {
      recettes: true,
      montantRecu: arrondiEuros(avant.montantRecu + recu / 100),
      modeRecuInconnu: avant.modeRecuInconnu || modeInconnu,
      aRembourser: arrondiEuros(avant.aRembourser + aRendre / 100),
      gardeEnIndemnite: avant.gardeEnIndemnite || enIndemnite,
    })
  }
  return etats
}

const sourceDe = (v: VenteManuelle): SourceVendue => ({
  userId: v.userId, cle: `reservation-elevage:${v.sourceRef}`, numero: `VM-${v.id}`, refAnnulation: refAnnulationVente(v)!,
  dejaRemboursee: RIEN_A_RENDRE, sansEncaissement: RIEN_A_RENDRE,
})

/** Part d'une vente, au même taux : HT au centime, TVA par différence. */
function partDe(vente: VenteManuelle, centimes: number): VenteManuelle {
  if (centimes === enCentimes(vente.montant)) return vente
  const montant = centimes / 100
  const montantHT = arrondiEuros(montant / (1 + vente.tauxTVA / 100))
  return { ...vente, montant, montantHT, montantTVA: arrondiEuros(montant - montantHT) }
}

/**
 * Annule les recettes d'une réservation qui vient de passer « annulée ». Sans
 * argent reçu, aucune réponse n'est demandée. `modeRecu` dit comment une somme
 * avait été reçue quand les comptes ne le savent pas : sans lui, elle ne
 * pourrait ni rester due au client, ni lui être rendue.
 */
export async function annulerRecettesReservation(db: Db, acteurId: string, userId: string, reservationId: string, argentRecu?: SortArgentRecu, modeRecu?: string) {
  const recettes = await lireRecettes(db, userId, reservationId)
  const montantRecu = recettes.reduce((s, r) => s + r.recu, 0) / 100
  const modeInconnu = recettes.some((r) => r.modeInconnu)
  const gardeEnIndemnite = recettes.some((r) => r.enIndemnite)
  if (montantRecu > 0 && argentRecu === undefined)
    throw new ErreurArgentRecu('De l’argent a été reçu pour cette réservation. Indiquez s’il est remboursé, à rembourser plus tard ou gardé par l’élevage.', montantRecu, modeInconnu, gardeEnIndemnite)
  if (modeInconnu && (argentRecu !== 'garde' || gardeEnIndemnite) && !modeRecu)
    throw new ErreurArgentRecu('Indiquez comment cette somme avait été reçue.', montantRecu, modeInconnu, gardeEnIndemnite)
  if (montantRecu <= 0 && typeof argentRecu === 'object') throw new ErreurReglement(RIEN_A_RENDRE)
  for (const { vente, recu, enIndemnite } of recettes) {
    // Gardée sans TVA à reprendre : la recette reste telle quelle. Seule s'annule la part d'un solde que le client n'a pas payée.
    if (argentRecu === 'garde' && !enIndemnite) await annulerVente(db, acteurId, sourceDe(vente), partDe(vente, enCentimes(vente.montant) - recu))
    else await annulerVente(db, acteurId, sourceDe(vente), { ...vente, modeReglement: modeEncaisse(vente.modeReglement) ?? modeRecu ?? null },
      recu > 0 && typeof argentRecu === 'object' ? argentRecu : undefined, argentRecu === 'garde' ? recu : 0)
  }
}

/** Rend au client ce qui lui reste dû d'une réservation annulée. */
export async function rembourserReservation(db: Db, acteurId: string, userId: string, reservationId: string, remboursement: MouvementCommande) {
  const dues = (await lireRecettes(db, userId, reservationId)).filter((r) => r.aRendre > 0)
  if (!dues.length) throw new ErreurReglement(RIEN_A_RENDRE)
  for (const { vente } of dues) await rembourserVente(db, acteurId, sourceDe(vente), vente, remboursement)
}

/** Une réservation livrée revient en arrière : son solde quitterait les comptes. Refusé s'il est payé ou d'une année passée. */
export async function verifierRetourLivraison(db: Db, userId: string, reservationId: string) {
  const solde = await db.venteManuelle.findFirst({ where: { userId, auto: true, sourceType: 'reservation_elevage', sourceRef: `${reservationId}:solde` }, select: { paye: true, date: true } })
  if (!solde) return
  const annee = solde.date.getFullYear()
  const etat = solde.paye ? 'est payé' : annee < new Date().getFullYear() ? `est dans vos comptes de ${annee}` : null
  if (etat) throw new ErreurReglement(`Le solde de cette réservation ${etat} : elle reste livrée. Si la vente n’a pas eu lieu, annulez la réservation.`)
}

/**
 * Retire les recettes d'une réservation que l'on supprime. Refusé dès que de
 * l'argent a été reçu, même rendu depuis.
 *
 * Une recette d'une année passée ne s'efface jamais : la créance sortait des
 * comptes de cette année sans contrepartie (revue du 2026-12-27). Il faut
 * d'abord annuler la réservation ; sa recette et l'écriture inverse, datée du
 * jour de l'annulation, restent alors dans les comptes sans elle.
 */
export async function supprimerRecettesReservation(db: Db, acteurId: string, userId: string, reservation: { id: string; statut: string }) {
  const cetteAnnee = new Date().getFullYear()
  const passee = (e: { date: Date }) => e.date.getFullYear() < cetteAnnee
  const recettes = await lireRecettes(db, userId, reservation.id)
  const gardees: string[] = []
  for (const { vente } of recettes) {
    const suivi = await suiviReglementParCle(db, userId, cleMiroirReglement('vente', vente))
    if (suivi ? suivi.actifs > 0 : vente.paye)
      throw new ErreurReglement(reservation.statut === 'annulee'
        ? 'Cette réservation annulée porte une somme reçue, qui reste dans vos comptes : elle ne se supprime pas.'
        : `De l’argent a été reçu pour cette réservation : annulez-la au lieu de la supprimer.${passee(vente) ? '' : ' Si l’acompte a été saisi par erreur, remettez-le d’abord à 0.'}`)
    if (!passee(vente) || enCentimes(vente.montant) === 0) continue
    const annee = vente.date.getFullYear()
    if (reservation.statut !== 'annulee')
      throw new ErreurReglement(`Cette réservation est dans vos comptes de ${annee} : annulez-la au lieu de la supprimer. L’annulation sera datée d’aujourd’hui.`)
    const refAnnulation = refAnnulationVente(vente)!
    const ecritures = await db.venteManuelle.findMany({
      where: { userId, auto: true, sourceType: 'reservation_elevage', sourceRef: { in: [refAnnulation, refIndemnite(refAnnulation)] } },
      select: { id: true, date: true, montant: true, sourceRef: true },
    })
    const inverse = ecritures.find((e) => e.sourceRef === refAnnulation)
    const compensee = !!inverse && enCentimes(inverse.montant) === -enCentimes(vente.montant)
    const figee = ecritures.find((e) => passee(e) && (e.sourceRef !== refAnnulation || !compensee))
    if (figee) throw new ErreurReglement(`Cette réservation annulée est dans vos comptes de ${figee.date.getFullYear()} : elle ne se supprime pas.`)
    if (!compensee) {
      // Somme gardée, retirée depuis du journal : la recette n'avait pas été annulée en entier.
      if (inverse) await db.venteManuelle.delete({ where: { id: inverse.id, userId } })
      await annulerVente(db, acteurId, sourceDe(vente), vente)
    }
    gardees.push(vente.sourceRef!, refAnnulation)
  }
  const refs = [`${reservation.id}:acompte`, `${reservation.id}:solde`].flatMap((sourceRef) => {
    const annulation = refAnnulationVente({ sourceType: 'reservation_elevage', sourceRef })!
    return [sourceRef, annulation, refIndemnite(annulation)]
  }).filter((ref) => !gardees.includes(ref))
  for (const ref of refs) await detacherVersementsAnnules(db, userId, cleSourceReglement('vente', 'reservation_elevage', ref, true))
  await db.venteManuelle.deleteMany({ where: { userId, auto: true, sourceType: 'reservation_elevage', sourceRef: { in: refs } } })
}
