import { alertDialog } from '@/lib/global-dialog'
import { messageFromagesTouches, sortiesResumees, type SignalementFromages } from './message-fromages-ecartes'

/**
 * Affichage du champ `fromagesEcartes` des réponses de l'élevage : l'écriture
 * vient d'écarter une traite déjà transformée (revue du 2026-12-19). Une
 * fenêtre à fermer, pas une notification qui disparaît seule : c'est une alerte
 * sanitaire.
 */
const signalementDe = (corps: unknown): SignalementFromages | null => {
  const s = (corps as { fromagesEcartes?: SignalementFromages | null } | null)?.fromagesEcartes
  return typeof s?.message === 'string' && Array.isArray(s.lots) ? s : null
}

/**
 * Une seule alerte pour une ou plusieurs réponses, dans l'ordre reçu (import,
 * « Tout fait »). Un lot touché plusieurs fois n'y figure qu'une fois, dans son
 * dernier état : les précédents sont périmés. Toutes les sorties y sont citées,
 * sans limite (FB-2IIGEK : la septième commande restait sans numéro).
 */
export function signalerFromagesEcartes(...reponses: unknown[]): void {
  const signalements = reponses.flatMap((corps) => signalementDe(corps) ?? [])
  if (signalements.length === 0) return
  const lots = [...new Map(signalements.flatMap((s) => s.lots).map((l) => [l.lotFromageId, l])).values()]
  void alertDialog(signalements.length > 1 || sortiesResumees(lots) ? messageFromagesTouches(lots, { toutesLesSorties: true }) : signalements[0].message, {
    title: lots.length > 1 ? 'Fromages à vérifier' : 'Fromage à vérifier',
  })
}
