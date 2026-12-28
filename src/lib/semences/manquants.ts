/**
 * BUG-15 — Breakdown des besoins en semences par mode (graines vs caïeux).
 *
 * Permet d'aligner le header « X manquant + Y insuffisant » avec ce que
 * voit l'utilisateur dans les onglets de la page Semences (graines /
 * plants à produire / caïeux). Sans ça, un header « 8 manquant » mais
 * une liste « 6 graines » à l'écran donne un sentiment d'incohérence.
 */

import type { ModeSemis, StatutSemence } from './calcul'

export interface BesoinShape {
  mode: ModeSemis
  statut: StatutSemence
}

export interface ManquantsBreakdown {
  nbMissingGraines: number
  nbMissingCaieux: number
  nbLowGraines: number
  nbLowCaieux: number
}

function isCaieu(b: BesoinShape): boolean {
  return b.mode === 'bulbe_caieu' || b.mode === 'bouture'
}

export function computeManquantsBreakdown(besoins: BesoinShape[]): ManquantsBreakdown {
  let nbMissingGraines = 0
  let nbMissingCaieux = 0
  let nbLowGraines = 0
  let nbLowCaieux = 0
  for (const b of besoins) {
    if (b.statut === 'MISSING') {
      if (isCaieu(b)) nbMissingCaieux++
      else nbMissingGraines++
    } else if (b.statut === 'LOW') {
      if (isCaieu(b)) nbLowCaieux++
      else nbLowGraines++
    }
  }
  return { nbMissingGraines, nbMissingCaieux, nbLowGraines, nbLowCaieux }
}

/** « 3 références » : une ligne de l'écran (une espèce ou une variété), jamais des graines. */
export const accorderReferences = (n: number) => `${n} référence${n > 1 ? 's' : ''}`

/**
 * « 2 références sans stock, dont 1 en bulbilles · 1 référence en stock insuffisant ».
 *
 * Le résumé comptait des lignes et les nommait des graines : « 2 graine(s)
 * manquants » sous 357 graines à commander (fiche du 2026-12-27).
 */
export function phraseReferences(n: { nbMissing: number; nbLow: number; nbMissingCaieux?: number; nbLowCaieux?: number }): string {
  const partie = (nombre: number, caieux: number, etat: string) =>
    nombre > 0 ? [`${accorderReferences(nombre)} ${etat}${caieux > 0 && caieux < nombre ? `, dont ${caieux} en bulbilles ou tubercules` : ''}`] : []
  return [...partie(n.nbMissing, n.nbMissingCaieux ?? 0, 'sans stock'), ...partie(n.nbLow, n.nbLowCaieux ?? 0, 'en stock insuffisant')].join(' · ')
}
