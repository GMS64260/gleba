/**
 * Un versement renvoyé avec la clé de son premier envoi, resté sans réponse.
 *
 * QA-186 : l'écran lisait tout refus reçu après une coupure comme « le premier envoi avait abouti », et
 * confirmait un virement qui n'existait pas. Le serveur seul sait ce que la clé a enregistré : il le dit
 * par un code, et tout autre refus garde son motif.
 */
import { CODE_ENVOI_ANNULE, DEJA_ENREGISTRE } from '@/lib/creation-cliente'
import { formatJourPiece } from '@/lib/facture-regles'
import { ErreurReglement } from './monnaie'
import type { DbReglement } from './cibles-reglement'

/** La clé a enregistré un versement, et cet envoi dit autre chose. `quoi` : ce qui est enregistré. */
export const refusDejaEnregistre = (quoi: string) => new ErreurReglement(
  `Le premier envoi avait bien été enregistré : ${quoi}. Celui-ci ne dit pas la même chose et n’est pas enregistré. Vérifiez ce versement avant d’en saisir un autre.`,
  409, DEJA_ENREGISTRE)

/** Enregistré puis annulé depuis : le renvoyer l'annonçait réussi sans rien écrire. */
export async function refuserEnvoiAnnule(db: DbReglement, userId: string, cles: string[]) {
  const annule = await db.reglement.findFirst({
    where: { userId, cleIdempotence: { in: cles }, annuleLe: { not: null } },
    select: { annuleLe: true, motifAnnulation: true },
  })
  if (annule) throw new ErreurReglement(
    `Ce versement avait bien été enregistré, puis il a été annulé le ${formatJourPiece(annule.annuleLe!)}${annule.motifAnnulation ? ` (« ${annule.motifAnnulation} »)` : ''}. Il n’est pas enregistré une seconde fois : s’il faut le refaire, saisissez-le de nouveau.`,
    409, CODE_ENVOI_ANNULE)
}
