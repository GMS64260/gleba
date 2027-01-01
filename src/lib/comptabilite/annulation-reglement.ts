/**
 * Ce qu'une annulation de versement demandée par un écran vérifie avant d'écrire. Sans base : le verrou des
 * règlements est tenu par l'appelant, qui passe le versement relu sous ce verrou.
 *
 * Fiches du 2026-12-31 :
 * - la fenêtre d'annulation, restée ouverte, annulait un encaissement dont la référence et la note venaient
 *   d'être corrigées sur un autre poste (reçu vérifié), sans les montrer. La demande dit la référence et la
 *   note que la fenêtre montrait ; si elles ont changé, rien n'est annulé et le refus cite celles du moment ;
 * - deux annulations contradictoires du même chèque (erreur de saisie au bureau, paiement rejeté au
 *   téléphone) étaient toutes deux annoncées réussies, une seule étant prise en compte. Seule la redemande
 *   identique reste silencieuse ; une demande différente est refusée et dit le traitement enregistré.
 */
import { CODE_FICHE_CHANGEE } from '@/lib/api/etat-vu'
import { ErreurReglement } from './monnaie'

export const CODE_REGLEMENT_DEJA_ANNULE = 'REGLEMENT_DEJA_ANNULE'

/** Refus porteur d'un code : l'écran distingue « corrigé depuis » de « déjà annulé autrement ». */
export class RefusAnnulationReglement extends ErreurReglement {
  constructor(message: string, readonly code: string) {
    super(message, 409)
    this.name = 'RefusAnnulationReglement'
  }
}

export type NatureAnnulation = 'erreur' | 'rejet'
/** `referenceLue` et `notesLue` : ce que la fenêtre montrait du versement ; absents, rien n'est comparé. */
export interface DemandeAnnulation { motif: string; nature: NatureAnnulation; referenceLue?: string | null; notesLue?: string | null }

const DIT: Record<NatureAnnulation, string> = { erreur: 'erreur de saisie', rejet: 'paiement rejeté' }

/**
 * `true` : cette annulation est déjà enregistrée telle quelle, rien à faire. `false` : à enregistrer.
 * Lève `RefusAnnulationReglement` quand le versement n'est plus celui que la fenêtre montrait.
 */
export function controlerAnnulationDemandee(
  r: { annuleLe: Date | null; natureAnnulation?: string | null; motifAnnulation?: string | null; reference: string | null; notes: string | null },
  d: DemandeAnnulation,
): boolean {
  if (r.annuleLe) {
    // Annulé avant que la nature existe : c'était une erreur de saisie.
    const enregistree: NatureAnnulation = r.natureAnnulation === 'rejet' ? 'rejet' : 'erreur'
    if (enregistree === d.nature && (r.motifAnnulation ?? '').trim() === d.motif.trim()) return true
    throw new RefusAnnulationReglement(
      `Ce versement est déjà annulé comme ${DIT[enregistree]}${r.motifAnnulation ? `, avec le motif « ${r.motifAnnulation} »` : ''}. Votre demande (${DIT[d.nature]}) n’a pas été enregistrée : le premier choix est conservé.`,
      CODE_REGLEMENT_DEJA_ANNULE,
    )
  }
  if (d.referenceLue !== undefined && d.notesLue !== undefined
    && ((r.reference ?? null) !== (d.referenceLue || null) || (r.notes ?? null) !== (d.notesLue || null))) {
    throw new RefusAnnulationReglement(
      `Ce versement a été corrigé depuis l’ouverture de la fenêtre : ${r.reference ? `référence « ${r.reference} »` : 'sans référence'}, ${r.notes ? `note « ${r.notes} »` : 'sans note'}. Rien n’a été annulé : vérifiez-le, puis confirmez de nouveau si l’annulation est toujours voulue.`,
      CODE_FICHE_CHANGEE,
    )
  }
  return false
}
