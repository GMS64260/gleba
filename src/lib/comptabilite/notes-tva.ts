/**
 * Ce que l'aide à la TVA dit de ses montants : les mêmes phrases à l'écran, dans
 * les exports et chez l'assistant. Elles annonçaient les règles du réel
 * simplifié à une ferme passée au réel normal, et taisaient les ventes que
 * l'ancienne aide avait déjà comptées à leur date (revue du 2026-12-28).
 */
import type { TvaPeriode } from '@/lib/kpi/tva'

type Aide = Pick<TvaPeriode, 'aLEncaissement' | 'enAttente' | 'dejaDeclarables'>

const jourFr = (jour: string) => jour.split('-').reverse().join('/')
/** Ventes citées une à une ; au-delà, leur nombre suffit. */
const MAX_CITEES = 10

export function notesEncaissement(tva: Aide, montant: (n: number) => string): string[] {
  const { aLEncaissement, enAttente, dejaDeclarables } = tva
  const notes: string[] = []
  if (aLEncaissement) notes.push('Au réel simplifié agricole, la TVA de vos ventes est due quand vos clients paient : ces montants suivent les paiements reçus sur la période, acomptes compris. La TVA de vos achats reste à leur date.')
  if (enAttente && enAttente.tva > 0) {
    const plusieurs = enAttente.nombre > 1
    notes.push(`${plusieurs ? `${enAttente.nombre} ventes ${aLEncaissement ? 'restent' : 'faites au réel simplifié restent'}` : `Une vente ${aLEncaissement ? 'reste' : 'faite au réel simplifié reste'}`} à encaisser en fin de période : ${montant(enAttente.tva)} de TVA à déclarer quand ${plusieurs ? 'ces sommes arriveront' : 'cette somme arrivera'}.`)
  }
  if (dejaDeclarables) {
    const { ventes } = dejaDeclarables, plusieurs = ventes.length > 1
    const citees = ventes.slice(0, MAX_CITEES).map((v) => `${v.libelle} du ${jourFr(v.date)} (${montant(v.tva)})`).join(', ')
    const reste = ventes.length - MAX_CITEES
    notes.push(`Ces montants comprennent ${montant(dejaDeclarables.tva)} de TVA sur ${plusieurs ? `${ventes.length} ventes d’avant cette période, payées` : 'une vente d’avant cette période, payée'} pendant : ${citees}${reste > 0 ? ` et ${reste} autre${reste > 1 ? 's' : ''}` : ''}. Jusqu’au 28 décembre 2026, Gleba comptait la TVA au jour de la vente : si vous l’aviez déjà déclarée ainsi, retirez-la.`)
  }
  if (aLEncaissement) notes.push('Une vente notée payée sans date de règlement est comptée au jour de la vente : enregistrez ses règlements si le paiement est venu plus tard.')
  return notes
}
