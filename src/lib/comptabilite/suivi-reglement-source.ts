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
 * La pièce disparaît (supprimée, annulée, ramenée à zéro) alors que ses versements ont tous été annulés, et
 * l'un d'eux une autre année que celle de sa date.
 *
 * Le journal gardait le versement l'année de sa date et son extourne l'année de l'annulation : sans la pièce,
 * plus rien ne les justifiait. Une vente de 2025, ses deux virements annulés en 2027 puis la vente supprimée :
 * 105,50 € restaient au crédit du client dans un exercice au bilan vide (fiche du 2026-12-31).
 *
 * Un versement annulé pour erreur de saisie n'a jamais existé : la TVA ne le compte à aucune date. Son dossier
 * est donc détaché de la pièce, comme celui d'un paiement déclaré payé dont le détail est annulé
 * (`annulerReglement`) : le journal n'exporte plus ni le versement ni son extourne, et la saisie annulée reste
 * lisible dans le journal des encaissements. Annulées la même année, les deux lignes se compensent déjà :
 * rien à faire. Une facture du même dossier continue de les justifier : rien non plus.
 *
 * Rend la raison quand ce n'est pas possible : un paiement rejeté a bien eu lieu et reste au journal, et un
 * exercice clos ne se réécrit pas. L'appelant refuse alors la suppression, ou la laisse passer comme avant.
 */
export type VersementsGardes = 'rejet' | 'clos'
export async function detacherVersementsAnnules(db: Db, userId: string, cle: string): Promise<VersementsGardes | null> {
  const suivi = await suiviReglementParCle(db, userId, cle)
  if (!suivi || suivi.actifs > 0) return null
  const versements = await db.reglement.findMany({ where: { userId, dossierId: suivi.dossierId }, select: { date: true, annuleLe: true, natureAnnulation: true } })
  // Même lecture de l'année que le journal (`fec.ts`).
  if (!versements.some((r) => r.annuleLe && r.annuleLe.getFullYear() !== r.date.getFullYear())) return null
  const autres = await db.cibleReglement.findMany({ where: { userId, dossierId: suivi.dossierId, cle: { not: cle } }, select: { type: true, cle: true, reference: true } })
  for (const autre of autres) if (await pieceExiste(db, userId, autre)) return null
  if (versements.some((r) => r.natureAnnulation === 'rejet')) return 'rejet'
  const premiere = new Date(Math.min(...versements.map((r) => r.date.getTime())))
  // Une clôture dont le calcul a été abandonné ne verrouille plus rien au bout de dix minutes (même règle en base).
  const close = await db.clotureExercice.findFirst({
    where: { userId, fin: { gte: premiere }, OR: [{ statut: 'close' }, { statut: 'en_cours', closLe: { gt: new Date(Date.now() - 600_000) } }] }, select: { id: true },
  })
  if (close) return 'clos'
  await db.cibleReglement.deleteMany({ where: { userId, dossierId: suivi.dossierId } })
  return null
}
/** L'autre pièce du même dossier justifie encore ses versements : facture non annulée, écriture toujours là. */
async function pieceExiste(db: Db, userId: string, c: { type: string; cle: string; reference: string }): Promise<boolean> {
  const id = Number(c.reference)
  if (c.type === 'Facture') return (await db.facture.count({ where: { id, userId, statut: { not: 'annulee' } } })) > 0
  if (c.type === 'Emprunt') return (await db.emprunt.count({ where: { id, userId } })) > 0
  if (c.type === 'EcheanceEmprunt') return (await db.echeanceEmprunt.count({ where: { id, userId } })) > 0
  if (!c.cle.startsWith('[')) {
    return (c.type === 'DepenseManuelle' ? await db.depenseManuelle.count({ where: { id, userId } }) : await db.venteManuelle.count({ where: { id, userId } })) > 0
  }
  // Écriture automatique : son identifiant change à chaque régénération, sa clé métier non.
  const [nature, sourceType, mode, ref] = JSON.parse(c.cle) as string[]
  const where = { userId, auto: true, sourceType, ...(mode === 'ref' ? { sourceRef: ref } : { sourceId: Number(ref) }) }
  return (nature === 'vente' ? await db.venteManuelle.count({ where }) : await db.depenseManuelle.count({ where })) > 0
}
/** Refus quand le détachement est impossible (`detacherVersementsAnnules`). */
export const refusSansJustification = (piece: string, raison: VersementsGardes) =>
  `${raison === 'rejet'
    ? `Un versement de ${piece} a été rejeté par la banque : il a bien eu lieu, et le journal garde son écriture et son rejet.`
    : `Un versement de ${piece} est daté d’avant la clôture d’un exercice : son écriture y reste, même annulée depuis.`} Cette pièce la justifie. Elle ne peut être ni annulée, ni supprimée, ni ramenée à zéro : conservez-la, et voyez avec votre comptable la façon de la solder.`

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
  // Sans versement actif, rien n'empêche d'effacer la pièce : son miroir disparaît, et ses versements annulés
  // une autre année ne restent pas seuls au journal. Toutes les écritures automatiques passent ici.
  if (total <= 0 && !suivi.actifs) { await detacherVersementsAnnules(db, userId, cle); return {} }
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
  // Tous ses versements sont annulés : la source disparaît, ils ne restent pas seuls au journal. Un rejet ou un
  // exercice clos n'empêche pas de modifier la source, comme avant.
  if (!suivi) { await detacherVersementsAnnules(db, userId, cle); return }
  if (remboursementConfirme && suivi.regle === 0) return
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
