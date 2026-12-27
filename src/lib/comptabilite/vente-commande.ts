/**
 * La vente d'une commande de boutique dans le temps : paiement, annulation et
 * remboursement, chacun à sa date (FB-H3EYZ2 et FB-UBVQAS, revue du 2026-12-24).
 *
 * - Un paiement confirmé dans la boutique s'écrivait à la date de la commande :
 *   un virement reçu en janvier entrait en banque en décembre. Il entre
 *   désormais au journal des règlements, le jour où il a été reçu.
 * - Annuler une commande supprimait sa recette : une vente de décembre, déjà
 *   déclarée, disparaissait du FEC, de la TVA et du chiffre d'affaires, sans
 *   trace en janvier. La recette reste désormais à sa date, et une écriture
 *   inverse datée du jour de l'annulation la compense (mêmes taux, même client,
 *   même compte).
 * - L'argent reçu pour une commande annulée reste au journal de sa vente. La
 *   vente ne valant plus rien, il devient une somme due au client (411
 *   créditeur), jusqu'au remboursement enregistré à sa propre date.
 *
 * Une réservation d'élevage s'annule et se rembourse par les mêmes fonctions
 * (`annulerVente`, `rembourserVente`, FB-IPJG9E) : voir `vente-reservation.ts`.
 *
 * Module public : les colonnes `contexteFiscal` et `totauxParTauxTva`
 * n'existent que dans le schéma de la zone privée. Elles sont reprises sans
 * être nommées dans un type (même règle que `devise-vente.ts`).
 */
import { randomUUID } from 'node:crypto'
import type { Prisma, VenteManuelle } from '@prisma/client'
import { cleMiroirReglement, cleSourceReglement, refAnnulationCommande, refIndemnite } from './cle-reglement'
import { montantRegleDossier, projeterEtatReglement, resoudreCibleReglement } from './cibles-reglement'
import { detailInverse, LIGNES_DETAIL, oppose } from './detail-vente'
import { avecDeviseVersee } from './devise-ecritures'
import { deviseCouranteExploitation } from './devise-reglement'
import { CONTEXTE_FISCAL_VENTE_DISPONIBLE, monnaieVente } from './devise-vente'
import { chargerSoldesReglements } from './lecture-reglements'
import { enCentimes, ErreurReglement, soldeReglement } from './monnaie'
import { chargerHistoriqueRegimeTva, regimeTvaAu } from './regime-tva-historique'
import { ajouterReglementTx, assurerDossier, chercherDossier } from './reglements'
import { schemaContexteFiscal } from './schema-contexte-fiscal'
import { ventilationEcritureFec } from './fec'
import { suiviReglementParCle } from './suivi-reglement-source'
import { factureSansTaxe } from '@/lib/territoires'

type Db = Prisma.TransactionClient
type ModeEncaissement = Parameters<typeof ajouterReglementTx>[3]['modeReglement']
type Commande = { id: number; userId: string; numero: string }
/** Ce que l'encaissement et l'annulation doivent savoir de la vente : une commande ici, un acompte ou un solde de réservation ailleurs. */
export type SourceVendue = {
  userId: string
  /** Début des clés de ses lignes au journal des règlements. */
  cle: string
  /** Numéro repris par l'annulation quand la vente n'a pas de pièce. */
  numero: string
  /** `sourceRef` de l'écriture inverse : une seule par vente, l'unicité est en base. */
  refAnnulation: string
  dejaRemboursee: string
  sansEncaissement: string
}
/** Somme reçue ou rendue : le jour, le mode et, si elle existe, la référence (chèque, virement). */
export type MouvementCommande = { date: Date; modeReglement: string; reference?: string | null }

/** « À crédit » ou aucun mode : ni la banque ni la caisse n'ont bougé. */
export const modeEncaisse = (mode: string | null | undefined) => (mode && mode !== 'À crédit' ? mode : null)

const sourceCommande = (c: Commande): SourceVendue => ({
  userId: c.userId, cle: `commande-boutique:${c.id}`, numero: c.numero, refAnnulation: refAnnulationCommande(c.id),
  dejaRemboursee: 'Cette commande est déjà remboursée.', sansEncaissement: SANS_ENCAISSEMENT,
})

/** Encaisse la totalité d'une commande au journal de sa vente, à la date réelle du paiement. */
export const encaisserVenteCommande = (db: Db, acteurId: string, commande: Commande, vente: { id: number; montant: number }, paiement: MouvementCommande) =>
  encaisserVente(db, acteurId, sourceCommande(commande), vente, paiement)

async function encaisserVente(db: Db, acteurId: string, source: SourceVendue, vente: { id: number; montant: number }, paiement: MouvementCommande, dejaAnnulee = false) {
  await ajouterReglementTx(db, source.userId, acteurId, {
    type: 'VenteManuelle', id: vente.id, montant: enCentimes(vente.montant) / 100, date: paiement.date,
    modeReglement: paiement.modeReglement as ModeEncaissement, reference: paiement.reference || undefined,
    cleIdempotence: `${source.cle}:paiement`,
    // La vente annulée ne vaut plus rien : ce qui avait été reçu s'inscrit sur son montant d'origine.
    ...(dejaAnnulee ? { regularisationHistorique: true } : {}),
  })
}

/** Propres à la recette d'origine : son identité, ses pièces et ses annotations ne passent pas à l'annulation. */
const NON_REPRIS = new Set(['id', 'createdAt', 'sourceId', 'sourceRef', 'pjUrl', 'notes', 'modeReglement'])

/** Montants d'une vente en sens inverse, ventilation par taux et contexte fiscal compris. */
export function montantsInverses(vente: object, date: Date): Record<string, unknown> {
  const v = vente as Record<string, unknown>
  const inverse: Record<string, unknown> = {}
  for (const champ of ['montant', 'montantHT', 'montantTVA']) if (typeof v[champ] === 'number') inverse[champ] = oppose(v[champ])
  if (v.totauxParTauxTva) inverse.totauxParTauxTva = Object.fromEntries(Object.entries(v.totauxParTauxTva as Record<string, Record<string, number>>)
    .map(([taux, t]) => [taux, Object.fromEntries(Object.entries(t).map(([cle, n]) => [cle, oppose(n)]))]))
  if (v.contexteFiscal) inverse.contexteFiscal = { ...(v.contexteFiscal as object), date: date.toISOString() }
  return inverse
}

/**
 * Régime et ventilation d'une vente qui ne les a pas figés (réservation
 * d'élevage), quand le régime a changé depuis : l'annulation les porte. Lue au
 * régime de sa propre date, celle d'une vente au réel annulée en franchise
 * laissait la TVA au crédit du compte et la prenait sur les produits (revue du
 * 2026-12-27). La base exige les deux ensemble. Une ancienne commande de
 * boutique attend, elle, que ses taux soient précisés.
 */
async function fiscaliteDeLaVente(db: Db, vente: VenteManuelle, dateAnnulation: Date): Promise<object> {
  if (!CONTEXTE_FISCAL_VENTE_DISPONIBLE || vente.sourceType === 'commande_boutique' || (vente as { contexteFiscal?: unknown }).contexteFiscal) return {}
  const ferme = await db.exploitation.findUnique({ where: { userId: vente.userId }, select: { regimeTva: true, territoire: true, devise: true } })
  if (!ferme) return {}
  const historique = await chargerHistoriqueRegimeTva(db, vente.userId)
  const regimeTva = regimeTvaAu(historique, vente.date, ferme.regimeTva)
  if (regimeTva === regimeTvaAu(historique, dateAnnulation, ferme.regimeTva)) return {}
  const [versee] = await avecDeviseVersee(vente.userId, [vente], deviseCouranteExploitation(ferme), db)
  const contexteFiscal = schemaContexteFiscal.safeParse({
    version: 1, territoire: ferme.territoire, date: vente.date.toISOString(), regimeTva,
    devise: monnaieVente(versee, deviseCouranteExploitation(ferme)),
  })
  if (!contexteFiscal.success) return {}
  // Sans taxe, le taux gardé sur l'écriture n'est qu'une valeur par défaut : tout est hors taxes, comme au FEC.
  const sansTaxe = factureSansTaxe(regimeTva)
  const ttc = enCentimes(vente.montant)
  const ht = vente.montantHT ?? vente.montant / (1 + vente.tauxTVA / 100)
  const tva = sansTaxe ? 0 : ventilationEcritureFec({ montant: vente.montant, ht, tva: vente.montantTVA ?? vente.montant - ht }, 'vente').tvaCentimes
  const montants = { ht: (ttc - tva) / 100, tva: tva / 100, ttc: ttc / 100 }
  const tauxTVA = sansTaxe ? 0 : vente.tauxTVA
  return {
    contexteFiscal: contexteFiscal.data, totauxParTauxTva: { [String(tauxTVA)]: montants }, tauxTVA,
    montant: montants.ttc, montantHT: montants.ht, montantTVA: montants.tva,
  }
}

async function ecritureInverse(db: Db, source: SourceVendue, vente: VenteManuelle, date: Date) {
  const vendue = { ...vente, ...(await fiscaliteDeLaVente(db, vente, date)) }
  const reprise = Object.fromEntries(Object.entries(vendue).filter(([champ, valeur]) => valeur !== null && !NON_REPRIS.has(champ)))
  return {
    ...reprise, ...montantsInverses(vendue, date), date,
    description: `Annulation · ${vente.description}`, numeroPiece: `${vente.numeroPiece ?? source.numero}-ANN`,
    // Jamais « à encaisser » : ce qui reste dû se lit sur la vente d'origine.
    sourceRef: source.refAnnulation, auto: true, paye: true,
  } as Prisma.VenteManuelleUncheckedCreateInput
}

/**
 * Somme gardée après le dédit du client : une indemnité, hors du champ de la TVA
 * (BOI-TVA-BASE-10-10-50, § 310). Ses versements restent sur la vente d'origine.
 */
const ecritureIndemnite = (source: SourceVendue, vente: VenteManuelle, date: Date, centimes: number): Prisma.VenteManuelleUncheckedCreateInput => ({
  userId: vente.userId, date, categorie: 'indemnite', journal: vente.journal, module: vente.module,
  description: `Somme gardée · ${vente.description}`, numeroPiece: `${vente.numeroPiece ?? source.numero}-IND`,
  montant: centimes / 100, montantHT: centimes / 100, montantTVA: 0, tauxTVA: 0,
  clientId: vente.clientId, clientNom: vente.clientNom,
  sourceType: vente.sourceType, sourceRef: refIndemnite(source.refAnnulation), auto: true, paye: true,
})

/**
 * Annule une vente : recette conservée, écriture inverse à la date du jour. La
 * commande, ou la réservation, porte déjà le statut « annulée ».
 *
 * Trois états d'encaissement :
 * - versements au journal : ils restent, et deviennent une somme due au client ;
 * - « payée » avec un mode, avant le journal : l'encaissement que le FEC plaçait
 *   à la date de la vente y est inscrit tel quel, pour que le remboursement ait
 *   sa contrepartie (les soldes de l'exercice de la vente ne changent pas) ;
 * - « payée » sans mode précisé : aucune banque ni caisse n'a bougé, la vente et
 *   son annulation se compensent, rien n'est à rembourser au journal.
 *
 * `garde` : centimes reçus que le vendeur garde en indemnité, au lieu de les rendre.
 */
export async function annulerVente(db: Db, acteurId: string, source: SourceVendue, vente: VenteManuelle, remboursement?: MouvementCommande, garde = 0) {
  // Commande offerte : rien n'a été vendu, rien à compenser.
  if (enCentimes(vente.montant) <= 0) {
    if (remboursement) throw new ErreurReglement(source.sansEncaissement)
    return
  }
  const pointee = vente.paye && !(await suiviReglementParCle(db, source.userId, cleMiroirReglement('vente', vente)))
  const mode = modeEncaisse(vente.modeReglement)
  const maintenant = new Date()
  // Mêmes ateliers, mêmes comptes et mêmes cultures que la vente (FB-D562BL).
  const lignes = await db.ligneVenteManuelle.findMany({ where: { venteId: vente.id }, ...LIGNES_DETAIL })
  // L'annulation d'abord : c'est elle qui fait de l'acompte d'une réservation une pièce du journal.
  // Un solde daté de sa livraison prévue n'est pas encore dans les comptes : elle n'y entre pas avant lui.
  const date = vente.date > maintenant ? vente.date : maintenant
  await db.venteManuelle.create({ data: { ...(await ecritureInverse(db, source, vente, date)), lignes: { create: detailInverse(lignes) } } })
  if (garde > 0) await db.venteManuelle.create({ data: ecritureIndemnite(source, vente, date, garde) })
  if (pointee && !mode) {
    if (remboursement) throw new ErreurReglement(source.sansEncaissement)
    return
  }
  if (pointee && mode) await encaisserVente(db, acteurId, source, vente, { date: vente.date > maintenant ? maintenant : vente.date, modeReglement: mode }, true)
  const cible = await resoudreCibleReglement(db, source.userId, { type: 'VenteManuelle', id: vente.id }, true)
  const dossier = await assurerDossier(db, source.userId, cible)
  // Le journal dit seul, désormais, ce qui a été reçu : retirer ses saisies ne
  // doit plus rendre à la vente son ancien pointage « payée sans détail ».
  await db.dossierReglement.update({ where: { id: dossier.id, userId: source.userId }, data: { historiqueDeclarePaye: false, datePaiementDeclaree: null, modePaiementDeclare: null } })
  if (remboursement) await rembourserVente(db, acteurId, source, vente, remboursement)
  else await projeterEtatReglement(db, source.userId, cible, dossier.id)
}

export const annulerVenteCommande = (db: Db, acteurId: string, commande: Commande, vente: VenteManuelle, remboursement?: MouvementCommande) =>
  annulerVente(db, acteurId, sourceCommande(commande), vente, remboursement)

/** Remboursement déclaré alors qu'aucune somme n'est entrée en banque ou en caisse : il n'est jamais ignoré. */
export const SANS_ENCAISSEMENT = 'Aucun encaissement n’est enregistré pour cette commande : il n’y a rien à rembourser dans vos comptes.'

/** Rend au client tout ce que le journal garde encore, au-delà de son montant, d'une vente annulée. */
export async function rembourserVente(db: Db, acteurId: string, source: SourceVendue, vente: { id: number }, remboursement: MouvementCommande) {
  const piece = { type: 'VenteManuelle' as const, id: vente.id }
  const cible = await resoudreCibleReglement(db, source.userId, piece, true)
  const dossier = await chercherDossier(db, source.userId, cible)
  const du = dossier ? await montantRegleDossier(db, source.userId, dossier.id) - cible.total : 0
  if (du <= 0) {
    const recu = dossier && await db.reglement.count({ where: { userId: source.userId, dossierId: dossier.id, annuleLe: null } })
    throw new ErreurReglement(recu ? source.dejaRemboursee : source.sansEncaissement)
  }
  await ajouterReglementTx(db, source.userId, acteurId, {
    ...piece, montant: du / 100, date: remboursement.date, remboursement: true,
    modeReglement: remboursement.modeReglement as ModeEncaissement, reference: remboursement.reference || undefined,
    // Le montant dû, relu sous verrou, empêche un second remboursement. Une clé
    // fixe interdirait d'en saisir un autre après l'annulation d'une erreur.
    cleIdempotence: `${source.cle}:remboursement:${randomUUID()}`,
  })
}

export const rembourserVenteCommande = (db: Db, acteurId: string, commande: Commande, vente: { id: number }, remboursement: MouvementCommande) =>
  rembourserVente(db, acteurId, sourceCommande(commande), vente, remboursement)

export type EncaissementCommande = {
  montantRecu: number; modeRecu: string | null; aRembourser: number
  /** Déjà rendu au client d'une commande annulée. */
  rembourse: number
  /** Annulée alors que son paiement était confirmé sans mode : aucun compte ne l'a reçu, mais le client a payé. */
  payeeSansMode: boolean
  /** Ce que le client doit encore : zéro dès que son paiement est confirmé, même sans mode précisé. */
  resteARegler: number
  /** Ses versements sont au journal des règlements : c'est là que le suivant se saisit. */
  detaille: boolean
}

/**
 * Ce que la banque et la caisse ont reçu pour chaque commande, remboursements
 * déduits, ce qu'il reste à régler, et ce qui reste dû au client d'une commande
 * annulée. Un paiement confirmé sans mode précisé compte pour zéro dans la somme
 * reçue : aucun compte ne l'a reçu.
 */
export async function encaissementsCommandes(
  db: Db, userId: string,
  commandes: readonly { id: number; statut: string; total: number; paiementStatut: string | null; venteManuelle: { montant: number; paye: boolean; modeReglement: string | null } | null }[],
): Promise<Map<number, EncaissementCommande>> {
  const cle = (id: number) => cleSourceReglement('vente', 'commande_boutique', id)
  const soldes = await chargerSoldesReglements(userId, commandes.filter((c) => c.venteManuelle).map((c) => cle(c.id)), db)
  return new Map(commandes.map((c) => {
    const vente = c.venteManuelle, solde = soldes.get(cle(c.id))
    const montantRecu = !vente ? 0 : solde ? solde.regleCentimes / 100 : vente.paye && modeEncaisse(vente.modeReglement) ? vente.montant : 0
    const reglee = c.statut === 'annulee' || c.paiementStatut === 'Confirmé'
    return [c.id, {
      montantRecu, modeRecu: montantRecu > 0 ? modeEncaisse(vente?.modeReglement) : null,
      // Une vente sans dossier n'a jamais été annulée avec de l'argent au journal.
      aRembourser: c.statut === 'annulee' && solde ? montantRecu : 0,
      rembourse: c.statut === 'annulee' && solde ? solde.rendusCentimes / 100 : 0,
      payeeSansMode: c.statut === 'annulee' && !solde && !!vente?.paye && vente.montant > 0,
      resteARegler: reglee ? 0 : soldeReglement(enCentimes(c.total), enCentimes(montantRecu)).resteAPayer,
      detaille: !!solde,
    }]
  }))
}
