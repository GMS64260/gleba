/** Une échéance de prêt prend ses charges (intérêts, assurance) le jour où elle tombe, payée ou non. */
import cron from 'node-cron'
import { ecrireChargesEchues } from './emprunts.server'

let planifie = false
export function initEcheancesEmprunt() {
  if (planifie || process.env.NEXT_PHASE === 'phase-production-build') return
  planifie = true
  const ecrire = () => { ecrireChargesEchues().catch((e: unknown) => console.warn('[emprunts] Échéances du jour différées :', e instanceof Error ? e.name : 'inconnue')) }
  // Toutes les heures : le jour change à minuit à Paris, et un redémarrage ne fait rien manquer.
  cron.schedule('7 * * * *', ecrire)
}
