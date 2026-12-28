import { CODE_LOT_BLOQUE } from '@/lib/blocage/blocage'
import { ErreurCommerciale } from './regles'
import { CODE_FROMAGE_DLC_DEPASSEE, CODE_FROMAGE_LAIT_ECARTE, CODE_FROMAGE_PIECES_ENTIERES } from '@/lib/elevage/lait-indisponible'
import { formatLaitEcarte } from '@/lib/elevage/message-fromages-ecartes'
import type { VerdictLotFromage } from '@/lib/elevage/stock-fromage'

/**
 * Sortie d'un lot de fromage par un bon de livraison, une facture, la
 * livraison d'une commande de la boutique ou la caisse (revue du 2026-12-19).
 *
 * - Lot bloqué (suspect, `src/lib/blocage`) : refus (409), jusqu'à la levée.
 * - DLC dépassée : refus (409), sans confirmation possible ; c'est une limite
 *   sanitaire.
 * - Lait écarté (temps d'attente d'un soin saisi après la fabrication) :
 *   décision du 2026-12-19, « confirmation partout » comme la
 *   vente d'élevage. Le refus 422 se lève par `confirmerLaitEcarte`.
 * - Pièces entières (livraison d'une commande de la boutique, lot sorti en
 *   partie au poids) : leur nombre est une estimation. Elle borne la vente en
 *   ligne, mais refuser la livraison bloquerait une tomme bien réelle : 422,
 *   levé par `confirmerPiecesEntieres`.
 */

const jourFrancais = (jour: string) => jour.split('-').reverse().join('/')

export { formatLaitEcarte }

export type LotFromageEnCause = { lotFromageId: string; nom: string; dlc?: string; collectes?: number; litres?: number }

export class ErreurFromageDlcDepassee extends ErreurCommerciale {
  readonly code = CODE_FROMAGE_DLC_DEPASSEE
  constructor(readonly lots: LotFromageEnCause[], message: string) { super(message, 409) }
}

/** Lot suspect bloqué à la main : aucun canal ne le vend, sans confirmation possible. */
export class ErreurFromageBloque extends ErreurCommerciale {
  readonly code = CODE_LOT_BLOQUE
  constructor(readonly lots: LotFromageEnCause[], message: string) { super(message, 409) }
}

export class ErreurLaitEcarteAConfirmer extends ErreurCommerciale {
  readonly code = CODE_FROMAGE_LAIT_ECARTE
  constructor(readonly lots: LotFromageEnCause[], message: string) { super(message, 422) }
}

/** `lots` : ceux dont les pièces entières sont estimées. `lignes` : ce que la commande demande et ce que l'estimation lui laisse. */
export class ErreurPiecesEntieresAConfirmer extends ErreurCommerciale {
  readonly code = CODE_FROMAGE_PIECES_ENTIERES
  constructor(readonly lots: LotFromageEnCause[], lignes: Array<{ nom: string; demande: number; disponible: number }>, avant = 'de livrer') {
    const detail = lignes.map((l) => `${l.nom} : ${l.demande} à livrer, ${l.disponible > 0 ? `environ ${l.disponible} disponible${l.disponible > 1 ? 's' : ''}` : 'aucune disponible'}`).join(' ; ')
    const sujet = lots.length > 1 ? `Les lots ${lots.map((l) => l.nom).join(', ')} sont sortis` : `Le lot ${lots[0]?.nom ?? 'de cette commande'} est sorti`
    super(`${sujet} de cave en partie au poids. D’après les poids notés, il n’y a plus assez de pièces entières pour cette commande (${detail}). Vérifiez en cave que vous avez bien ces pièces avant ${avant}.`, 422)
  }
}

// « le livrer », « l'emporter au marché », « les livrer ».
const objet = (verbe: string, pluriel: boolean) =>
  pluriel ? `les ${verbe}` : /^[aeiouyhâàéèêëîïôûù]/i.test(verbe) ? `l'${verbe}` : `le ${verbe}`

/**
 * Refuse la sortie (DLC dépassée), ou demande sa confirmation (lait écarté),
 * avant toute écriture. `refus` ouvre le message (« Livraison refusée ») ;
 * `verbe` termine la question (« avant de le livrer ») ; `suite` remplace le
 * conseil du refus de DLC (« sortez-le de la cave en perte ») quand les pièces
 * ne sont plus en cave.
 */
export function controlerSortieFromages(
  verdicts: Iterable<VerdictLotFromage>,
  ctx: { refus: string; verbe: string; confirmerLaitEcarte: boolean; suite?: string },
): void {
  const liste = [...verdicts]
  const bloques = liste.filter((v) => v.retrait)
  if (bloques.length > 0) {
    throw new ErreurFromageBloque(bloques.map((v) => ({ lotFromageId: v.lotFromageId, nom: v.nom })), `${ctx.refus}. ${bloques.map((v) => `${v.nom} : ${v.retrait}`).join(' ')}`)
  }
  const perimes = liste.filter((v) => v.dlcDepassee)
  if (perimes.length > 0) {
    const message = perimes.length === 1
      ? `${ctx.refus} : la date limite de consommation du lot ${perimes[0].nom} (${jourFrancais(perimes[0].dlcDepassee!)}) est dépassée. Ce lot ne peut plus être vendu : ${ctx.suite ?? 'sortez-le de la cave en perte.'}`
      : `${ctx.refus} : la date limite de consommation est dépassée pour les lots ${perimes.map((v) => `${v.nom} (${jourFrancais(v.dlcDepassee!)})`).join(', ')}. Ces lots ne peuvent plus être vendus : ${ctx.suite ?? 'sortez-les de la cave en perte.'}`
    throw new ErreurFromageDlcDepassee(perimes.map((v) => ({ lotFromageId: v.lotFromageId, nom: v.nom, dlc: v.dlcDepassee! })), message)
  }
  const ecartes = liste.filter((v) => v.laitEcarte)
  if (ecartes.length > 0 && !ctx.confirmerLaitEcarte) {
    const message = ecartes.length === 1
      ? `Le lot ${ecartes[0].nom} a été fabriqué avec ${formatLaitEcarte(ecartes[0].laitEcarte!)}, par exemple pour le temps d'attente d'un soin. Vérifiez ce lot avant de ${objet(ctx.verbe, false)}.`
      : `Les lots ${ecartes.map((v) => `${v.nom} (${formatLaitEcarte(v.laitEcarte!)})`).join(', ')} ont été fabriqués avec du lait écarté, par exemple pour le temps d'attente d'un soin. Vérifiez ces lots avant de ${objet(ctx.verbe, true)}.`
    throw new ErreurLaitEcarteAConfirmer(ecartes.map((v) => ({ lotFromageId: v.lotFromageId, nom: v.nom, ...v.laitEcarte! })), message)
  }
}

/** Corps HTTP d'un refus de sortie de fromage, `null` pour toute autre erreur. */
export function corpsRefusFromage(e: unknown): { status: number; corps: { error: string; code: string; details: { lots: LotFromageEnCause[] } } } | null {
  if (e instanceof ErreurFromageDlcDepassee || e instanceof ErreurFromageBloque || e instanceof ErreurLaitEcarteAConfirmer || e instanceof ErreurPiecesEntieresAConfirmer) {
    return { status: e.status, corps: { error: e.message, code: e.code, details: { lots: e.lots } } }
  }
  return null
}
