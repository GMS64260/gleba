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
 * Module public : les colonnes `contexteFiscal` et `totauxParTauxTva`
 * n'existent que dans le schéma de la zone privée. Elles sont reprises sans
 * être nommées dans un type (même règle que `devise-vente.ts`).
 */
import { randomUUID } from 'node:crypto'
import type { Prisma, VenteManuelle } from '@prisma/client'
import { cleSourceReglement, refAnnulationCommande } from './cle-reglement'
import { montantRegleDossier, projeterEtatReglement, resoudreCibleReglement } from './cibles-reglement'
import { chargerSoldesReglements } from './lecture-reglements'
import { enCentimes, ErreurReglement } from './monnaie'
import { ajouterReglementTx, assurerDossier, chercherDossier } from './reglements'

type Db = Prisma.TransactionClient
type ModeEncaissement = Parameters<typeof ajouterReglementTx>[3]['modeReglement']
type Commande = { id: number; userId: string; numero: string }
/** Somme reçue ou rendue : le jour, le mode et, si elle existe, la référence (chèque, virement). */
export type MouvementCommande = { date: Date; modeReglement: string; reference?: string | null }

/** « À crédit » ou aucun mode : ni la banque ni la caisse n'ont bougé. */
const modeEncaisse = (mode: string | null | undefined) => (mode && mode !== 'À crédit' ? mode : null)

/** Encaisse la totalité d'une commande au journal de sa vente, à la date réelle du paiement. */
export async function encaisserVenteCommande(db: Db, acteurId: string, commande: Commande, vente: { id: number; montant: number }, paiement: MouvementCommande) {
  await ajouterReglementTx(db, commande.userId, acteurId, {
    type: 'VenteManuelle', id: vente.id, montant: enCentimes(vente.montant) / 100, date: paiement.date,
    modeReglement: paiement.modeReglement as ModeEncaissement, reference: paiement.reference || undefined,
    cleIdempotence: `commande-boutique:${commande.id}:paiement`,
  })
}

const oppose = (n: number) => (n === 0 ? 0 : -n)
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

function ecritureInverse(commande: Commande, vente: VenteManuelle, date: Date) {
  const reprise = Object.fromEntries(Object.entries(vente).filter(([champ, valeur]) => valeur !== null && !NON_REPRIS.has(champ)))
  return {
    ...reprise, ...montantsInverses(vente, date), date,
    description: `Annulation · ${vente.description}`, numeroPiece: `${vente.numeroPiece ?? commande.numero}-ANN`,
    // Jamais « à encaisser » : ce qui reste dû se lit sur la vente d'origine.
    sourceRef: refAnnulationCommande(commande.id), auto: true, paye: true,
  } as Prisma.VenteManuelleUncheckedCreateInput
}

/**
 * Annule la vente d'une commande : recette conservée, écriture inverse à la
 * date du jour. La commande porte déjà le statut « annulée ».
 *
 * Trois états d'encaissement :
 * - versements au journal : ils restent, et deviennent une somme due au client ;
 * - « payée » avec un mode, avant le journal : l'encaissement que le FEC plaçait
 *   à la date de la vente y est inscrit tel quel, pour que le remboursement ait
 *   sa contrepartie (les soldes de l'exercice de la vente ne changent pas) ;
 * - « payée » sans mode précisé : aucune banque ni caisse n'a bougé, la vente et
 *   son annulation se compensent, rien n'est à rembourser au journal.
 */
export async function annulerVenteCommande(db: Db, acteurId: string, commande: Commande, vente: VenteManuelle, remboursement?: MouvementCommande) {
  // Commande offerte : rien n'a été vendu, rien à compenser.
  if (enCentimes(vente.montant) <= 0) {
    if (remboursement) throw new ErreurReglement(SANS_ENCAISSEMENT)
    return
  }
  const piece = { type: 'VenteManuelle' as const, id: vente.id }
  const pointee = !(await chercherDossier(db, commande.userId, await resoudreCibleReglement(db, commande.userId, piece, true))) && vente.paye
  const mode = modeEncaisse(vente.modeReglement)
  if (pointee && mode) await encaisserVenteCommande(db, acteurId, commande, vente, { date: vente.date, modeReglement: mode })
  await db.venteManuelle.create({ data: ecritureInverse(commande, vente, new Date()) })
  if (pointee && !mode) {
    if (remboursement) throw new ErreurReglement(SANS_ENCAISSEMENT)
    return
  }
  const cible = await resoudreCibleReglement(db, commande.userId, piece)
  const dossier = await assurerDossier(db, commande.userId, cible)
  // Le journal dit seul, désormais, ce qui a été reçu : retirer ses saisies ne
  // doit plus rendre à la vente son ancien pointage « payée sans détail ».
  await db.dossierReglement.update({ where: { id: dossier.id, userId: commande.userId }, data: { historiqueDeclarePaye: false } })
  if (remboursement) await rembourserVenteCommande(db, acteurId, commande, vente, remboursement)
  else await projeterEtatReglement(db, commande.userId, cible, await montantRegleDossier(db, commande.userId, dossier.id))
}

/** Remboursement déclaré alors qu'aucune somme n'est entrée en banque ou en caisse : il n'est jamais ignoré. */
export const SANS_ENCAISSEMENT = 'Aucun encaissement n’est enregistré pour cette commande : il n’y a rien à rembourser dans vos comptes.'

/** Rend au client tout ce que le journal garde encore d'une commande annulée. */
export async function rembourserVenteCommande(db: Db, acteurId: string, commande: Commande, vente: { id: number }, remboursement: MouvementCommande) {
  const piece = { type: 'VenteManuelle' as const, id: vente.id }
  const dossier = await chercherDossier(db, commande.userId, await resoudreCibleReglement(db, commande.userId, piece, true))
  const du = dossier ? await montantRegleDossier(db, commande.userId, dossier.id) : 0
  if (du <= 0) {
    const recu = dossier && await db.reglement.count({ where: { userId: commande.userId, dossierId: dossier.id, annuleLe: null } })
    throw new ErreurReglement(recu ? 'Cette commande est déjà remboursée.' : SANS_ENCAISSEMENT)
  }
  await ajouterReglementTx(db, commande.userId, acteurId, {
    ...piece, montant: du / 100, date: remboursement.date, remboursement: true,
    modeReglement: remboursement.modeReglement as ModeEncaissement, reference: remboursement.reference || undefined,
    // Le montant dû, relu sous verrou, empêche un second remboursement. Une clé
    // fixe interdirait d'en saisir un autre après l'annulation d'une erreur.
    cleIdempotence: `commande-boutique:${commande.id}:remboursement:${randomUUID()}`,
  })
}

export type EncaissementCommande = { montantRecu: number; modeRecu: string | null; aRembourser: number }

/**
 * Ce que la banque et la caisse ont reçu pour chaque commande, remboursements
 * déduits, et ce qui reste dû au client d'une commande annulée. Un paiement
 * confirmé sans mode précisé compte pour zéro : aucun compte ne l'a reçu.
 */
export async function encaissementsCommandes(
  db: Db, userId: string,
  commandes: readonly { id: number; statut: string; venteManuelle: { montant: number; paye: boolean; modeReglement: string | null } | null }[],
): Promise<Map<number, EncaissementCommande>> {
  const cle = (id: number) => cleSourceReglement('vente', 'commande_boutique', id)
  const soldes = await chargerSoldesReglements(userId, commandes.filter((c) => c.venteManuelle).map((c) => cle(c.id)), db)
  return new Map(commandes.map((c) => {
    const vente = c.venteManuelle, solde = soldes.get(cle(c.id))
    const montantRecu = !vente ? 0 : solde ? solde.regleCentimes / 100 : vente.paye && modeEncaisse(vente.modeReglement) ? vente.montant : 0
    // Une vente sans dossier n'a jamais été annulée avec de l'argent au journal.
    return [c.id, { montantRecu, modeRecu: montantRecu > 0 ? modeEncaisse(vente?.modeReglement) : null, aRembourser: c.statut === 'annulee' && solde ? montantRecu : 0 }]
  }))
}
