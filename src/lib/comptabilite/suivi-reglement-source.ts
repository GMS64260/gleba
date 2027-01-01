import { monnaieFacture } from './devise-reglement'
import { verrouillerReglements } from './verrou-reglements'
/** Adaptateur utilisé par les générateurs de miroirs, dans leur transaction. */
import type { Prisma } from '@prisma/client'
import { cleFacture, cleSourceReglement } from './cle-reglement'
import { resoudreCibleReglement } from './cibles-reglement'
import { enCentimes, entierCentimes, ErreurReglement } from './monnaie'
import { lireVersementsActifs, versementQuiSolde } from './versement-qui-solde'

type Db = Prisma.TransactionClient
export async function suiviReglementParCle(db: Db, userId: string, cle: string) {
  const lignes = await db.$queryRaw<Array<{ dossier_id: string; regle: bigint; actifs: bigint }>>`
    SELECT c.dossier_id, COALESCE((SELECT SUM(r.montant_centimes) FROM reglements r WHERE r.dossier_id = c.dossier_id AND r.user_id = ${userId} AND r.annule_le IS NULL), 0)::bigint AS regle,
      (SELECT COUNT(*) FROM reglements r WHERE r.dossier_id = c.dossier_id AND r.user_id = ${userId} AND r.annule_le IS NULL)::bigint AS actifs
    FROM cibles_reglement c WHERE c.user_id = ${userId} AND c.cle = ${cle}`
  const row = lignes[0]
  return row && typeof row.dossier_id === 'string'
    ? { dossierId: row.dossier_id, regle: entierCentimes(row.regle), actifs: Number(row.actifs ?? 0) }
    : null
}
/**
 * Versements de cette pièce annulés dans un autre exercice que celui de leur date. Le journal garde leur
 * écriture l'année du versement et leur extourne l'année de l'annulation (`fec.ts`) : la pièce supprimée,
 * plus rien ne justifiait ces lignes. Une vente de 2025, ses deux virements annulés en 2027 puis la vente
 * supprimée : 105,50 € restaient au crédit du client dans un exercice au bilan vide (fiche du 2026-12-31).
 * Même année que le journal : l'année civile de la date, lue comme lui.
 */
export async function annulationsSurDeuxExercices(db: Db, userId: string, cle: string): Promise<number> {
  const suivi = await suiviReglementParCle(db, userId, cle)
  if (!suivi) return 0
  const annules = await db.reglement.findMany({ where: { userId, dossierId: suivi.dossierId, annuleLe: { not: null } }, select: { date: true, annuleLe: true } })
  return annules.filter((r) => r.annuleLe!.getFullYear() !== r.date.getFullYear()).length
}
/**
 * Correction à la main qui ramène une pièce à zéro : elle ne justifierait plus le versement et son extourne,
 * comme supprimée. Une écriture automatique suit sa source et n'est pas jugée ici : la refuser ferait
 * échouer toute modification de la source (contre-relecture du 2027-01-01).
 */
export async function refuserMiseAZeroApresExtourne(db: Db, userId: string, cle: string, actuel: number, voulu: number, piece: string): Promise<void> {
  if (voulu > 0 || !(actuel > 0)) return
  if (await annulationsSurDeuxExercices(db, userId, cle)) throw new ErreurReglement(refusSuppressionApresExtourne(piece))
}
/** Refus de supprimer une pièce dont le journal garde un versement et son extourne dans deux exercices. */
export const refusSuppressionApresExtourne = (piece: string) =>
  `Un versement de ${piece} a été annulé une autre année que celle où il était daté : son écriture et son extourne restent au journal de ces deux années, et cette pièce les justifie. Elle ne peut être ni supprimée ni ramenée à zéro. Gleba ne propose pas encore d’écriture de régularisation pour l’annuler : conservez-la, et voyez avec votre comptable la façon de la solder.`

/**
 * Revue du 2026-10-29 : un dossier dont tous les versements sont annulés ne
 * suit plus aucun paiement. Pour supprimer la pièce, la ramener à 0 ou repasser
 * sa source en planifiée, il se comporte comme une pièce non suivie ; sinon
 * l'annulation de l'unique versement laissait la pièce dans une impasse.
 */
export async function suiviReglementActif(db: Db, userId: string, cle: string) {
  const suivi = await suiviReglementParCle(db, userId, cle)
  return suivi && suivi.actifs > 0 ? suivi : null
}
export async function synchroniserReglementSource(
  db: Db,
  userId: string,
  cle: string,
  montant: number,
) {
  const suivi = await suiviReglementParCle(db, userId, cle)
  if (!suivi) return {}
  const total = enCentimes(montant)
  // Sans versement actif, rien n'empêche d'effacer la pièce : son miroir disparaît.
  if (total <= 0 && !suivi.actifs) return {}
  if (total <= 0)
    throw new ErreurReglement(
      'Cette pièce possède un historique de règlements. Conservez sa référence et son journal au lieu d’effacer son montant.',
    )
  if (total < suivi.regle)
    throw new ErreurReglement(
      'Des règlements dépassent le nouveau montant. Enregistrez d’abord le remboursement ou annulez la saisie erronée dans Règlements.',
    )
  await db.dossierReglement.update({
    where: { id: suivi.dossierId, userId },
    data: { montantReferenceCentimes: BigInt(total) },
  })
  return { paye: suivi.regle >= total }
}
/**
 * `remboursementConfirme` : la marchandise est revenue et tout ce que le client
 * avait payé lui a été rendu (FB-0GSK8S). La vente s'annule ; ses paiements et
 * leur remboursement, qui se compensent, restent au journal.
 */
export async function verifierSuppressionSourceReglee(db: Db, userId: string, cle: string, { remboursementConfirme = false } = {}) {
  const suivi = await suiviReglementActif(db, userId, cle)
  if (!suivi || (remboursementConfirme && suivi.regle === 0)) return
  // Une facture remplace la source au moment de la facturation ; le journal
  // de paiement reste sur le même dossier, sans dépendre du miroir supprimé.
  const facture = await db.cibleReglement.findFirst({
    where: { userId, dossierId: suivi.dossierId, type: 'Facture' },
    select: { id: true },
  })
  if (!facture)
    throw new ErreurReglement(
      'Cette pièce a des règlements. Régularisez-les avant d’annuler la vente ou la dépense.',
    )
}
export async function rattacherReglementsFacture(
  db: Db,
  userId: string,
  nature: 'vente' | 'depense',
  sourceType: string,
  sourceId: number,
  factureId: number,
) {
  await verrouillerReglements(db, userId)
  const suivi = await suiviReglementParCle(
    db,
    userId,
    cleSourceReglement(nature, sourceType, sourceId),
  )
  if (!suivi) return
  const f = await db.facture.findFirst({ where: { id: factureId, userId } })
  if (!f || f.type === 'avoir' || !['emise', 'payee'].includes(f.statut))
    throw new ErreurReglement('La facture de remplacement est introuvable ou invalide.')
  const dossier = await db.dossierReglement.findFirst({
    where: { id: suivi.dossierId, userId },
    select: { devise: true },
  })
  if (
    !dossier ||
    monnaieFacture(f.emetteurSnapshot, f.date) !== dossier.devise
  ) {
    // Tout y est annulé : ce journal d'une autre devise ne suit plus rien, il est détaché (FB-UNVER4).
    if (dossier && !suivi.actifs) {
      await db.cibleReglement.deleteMany({ where: { userId, dossierId: suivi.dossierId } })
      return
    }
    throw new ErreurReglement(
      'La devise de la facture ne correspond pas aux règlements déjà saisis. Conservez leurs montants dans leur devise d’origine.',
    )
  }
  if (enCentimes(f.totalTTC) < suivi.regle)
    throw new ErreurReglement('La facture est inférieure aux règlements déjà reçus.')
  const cle = cleFacture(f.id)
  const deja = await db.cibleReglement.findUnique({ where: { userId_cle: { userId, cle } } })
  if (deja && deja.dossierId !== suivi.dossierId)
    throw new ErreurReglement('Cette facture possède déjà un autre suivi de règlement.')
  await db.cibleReglement.upsert({
    where: { userId_cle: { userId, cle } },
    update: {},
    create: {
      userId,
      cle,
      type: 'Facture',
      reference: String(f.id),
      dossierId: suivi.dossierId,
    },
  })
  // La facture naît « payée » au jour de la vente, faute de mieux. Quand des
  // versements détaillés existent, ils disent quand elle l'a été : une vente du
  // 1er réglée le 20 s'imprimait « Payée le 1er » et son Factur-X la déclarait
  // déjà payée à l'émission (revue du 2026-12-19). Déjà rattachée, elle garde sa
  // date, et ses avoirs comptent dans ce qui reste dû.
  const { total, brut } = await resoudreCibleReglement(db, userId, { type: 'Facture', id: f.id })
  const solde = versementQuiSolde(await lireVersementsActifs(db, userId, suivi.dossierId), total, brut)
  await db.dossierReglement.update({
    where: { id: suivi.dossierId, userId },
    data: {
      montantReferenceCentimes: BigInt(enCentimes(f.totalTTC)),
      referencePiece: f.numero,
      datePiece: f.date,
      tiers: f.clientNom,
      libelle: f.objet || f.numero,
    },
  })
  await db.facture.update({
    where: { id: f.id, userId },
    data: {
      statut: solde ? 'payee' : 'emise',
      datePaiement: solde ? ((deja && f.datePaiement) || solde.date) : null,
    },
  })
}

type ChangementDeMode = { voulu: string | null | undefined; actuel: string | null | undefined }

/**
 * Un mode changé sur la pièce ne contredit pas celui d'un versement : la banque et
 * le FEC lisent le journal, l'écran montrait l'autre.
 */
export async function verifierModeDetaille(db: Db, userId: string, cle: string, { voulu, actuel }: ChangementDeMode) {
  if (!voulu || voulu === 'À crédit' || voulu === actuel) return
  const suivi = await suiviReglementParCle(db, userId, cle)
  if (suivi && (await lireVersementsActifs(db, userId, suivi.dossierId)).some((v) => v.modeReglement !== voulu))
    throw new ErreurReglement(
      'Ce paiement est détaillé dans Règlements, avec son mode. Pour le changer, annulez ce versement, puis notez-le de nouveau.',
    )
}

/** Un ancien booléen ne peut pas écraser un journal de versements détaillés, ni un mode le contredire. */
export async function verifierPointageDetaille(
  db: Db,
  userId: string,
  cle: string,
  montant: number,
  paye?: boolean,
  mode?: ChangementDeMode,
) {
  const suivi = await suiviReglementParCle(db, userId, cle)
  if (!suivi) return {}
  if (mode) await verifierModeDetaille(db, userId, cle, mode)
  const total = enCentimes(montant)
  if (typeof paye === 'boolean' && paye !== suivi.regle >= total)
    throw new ErreurReglement(
      'Cette pièce a un journal de règlements. Ajoutez ou corrigez ses versements depuis Règlements.',
    )
  return synchroniserReglementSource(db, userId, cle, montant)
}
