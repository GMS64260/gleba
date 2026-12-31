import { SUITE_BLOCAGE, type VerdictDarLot } from '@/lib/phyto/delai-avant-recolte'

/**
 * Don ou consommation d'un lot pesé pendant un délai avant récolte.
 *
 * La mise en vente d'un tel lot est refusée ; son don passait sans un mot
 * depuis l'écran voisin (fiche du 2026-12-31). La sortie reste la décision de
 * la ferme, mais prise en le sachant : le serveur répond 409 avec ce code tant
 * que la demande ne porte pas `confirmerDar: true`, et la confirmation reste
 * écrite dans les notes du lot. Une perte ou une destruction se note sans cela.
 */
export const CODE_DAR_A_CONFIRMER = 'DAR_A_CONFIRMER'

const jourFr = (iso: string) => iso.slice(0, 10).split('-').reverse().join('/')

/** Les délais en cause, sans le blocage posé à la main (il a son propre refus) ni la phrase propre à la vente. */
export function delaisDuVerdict(verdict: Pick<VerdictDarLot, 'blocages' | 'retrait'>): string[] {
  return verdict.blocages.filter((message) => message !== verdict.retrait).map((message) => message.replace(` ${SUITE_BLOCAGE}`, ''))
}

/** Ce que l'écran montre avant d'enregistrer la sortie. */
export function messageDarAConfirmer(statut: 'don' | 'consomme', verdict: Pick<VerdictDarLot, 'blocages' | 'retrait'>): string {
  const geste = statut === 'don' ? 'le donner' : 'le consommer'
  return `Délai avant récolte en cours sur ce lot. ${delaisDuVerdict(verdict).join(' ')} Sa mise en vente serait refusée ; ${geste} reste votre décision, à confirmer. `
    + `Si la sortie a déjà eu lieu, confirmez pour l’enregistrer : elle restera notée sur le lot avec ce délai. Pour un lot à écarter, notez plutôt une perte.`
}

/** Les traitements en cause, les trois premiers nommés : la trace reste courte même après une longue série. */
function traitementsNommes(verdict: Pick<VerdictDarLot, 'traitements'>): string {
  const nommes = verdict.traitements.slice(0, 3).map((t) => `${t.produit.slice(0, 80)} du ${jourFr(t.dateTraitement)}, délai jusqu’au ${jourFr(t.finDelai)}`)
  const autres = verdict.traitements.length - nommes.length
  return nommes.join(' ; ') + (autres > 0 ? ` ; et ${autres} autre${autres > 1 ? 's' : ''}` : '')
}
const jourDeSaisie = (le: Date) => le.toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris' })

/** Une ligne dans les notes du lot : qui lira la traçabilité saura que la sortie a été confirmée en connaissant le délai. */
export function traceSortieSousDar(statut: 'don' | 'consomme', verdict: Pick<VerdictDarLot, 'traitements'>, le: Date): string {
  return `${statut === 'don' ? 'Don' : 'Consommation'} confirmé${statut === 'don' ? '' : 'e'} le ${jourDeSaisie(le)} pendant un délai avant récolte (${traitementsNommes(verdict)}).`
}

/** Lot déjà donné ou consommé dont la date de récolte est corrigée vers un jour du délai : la correction reste écrite. */
export function traceRecolteRedateeSousDar(verdict: Pick<VerdictDarLot, 'traitements'>, le: Date): string {
  return `Date de récolte corrigée le ${jourDeSaisie(le)} : elle tombe dans un délai avant récolte (${traitementsNommes(verdict)}).`
}

/** Les notes d'un lot avec une trace en fin : c'est le reste des notes, s'il déborde, qui cède sa place. */
export function avecTrace(notes: string | null | undefined, trace: string, maximum = 5000): string {
  return [(notes ?? '').slice(0, Math.max(0, maximum - trace.length - 3)), trace].filter(Boolean).join(' · ')
}
