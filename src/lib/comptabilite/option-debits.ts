/**
 * Option pour le paiement de la TVA d'après les débits, datée comme le régime.
 *
 * Au réel simplifié agricole, elle décide du moment où la TVA se déclare : à la
 * date de la vente, ou quand le client paie. Lue sur la fiche d'aujourd'hui, la
 * cocher en janvier ramenait en décembre la TVA d'une vente impayée, dans une
 * année déjà déclarée ; la décocher la faisait déclarer deux fois (revue du
 * 2026-12-28). Sans changement noté, l'option de la fiche vaut depuis l'origine.
 */
import { ErreurRegimeTva, estJourIso, jourParisIso } from './regime-tva-historique'

/** `du` : jour civil `AAAA-MM-JJ` à partir duquel `option` vaut. */
export type ChangementOptionDebits = { du: string; option: boolean }

const jourFr = (jour: string) => jour.split('-').reverse().join('/')

export function lireHistoriqueOption(brut: unknown): ChangementOptionDebits[] {
  if (!Array.isArray(brut)) return []
  return brut
    .filter((c): c is ChangementOptionDebits => estJourIso((c as ChangementOptionDebits | null)?.du) && typeof (c as ChangementOptionDebits).option === 'boolean')
    .map(({ du, option }) => ({ du, option }))
    .sort((a, b) => a.du.localeCompare(b.du))
}

/** Option en vigueur à une date. Avant le premier changement noté, c'était l'inverse. */
export function optionDebitsAu(historique: readonly ChangementOptionDebits[], date: Date | string, courante: boolean | null | undefined): boolean {
  if (!historique.length) return courante === true
  const jour = typeof date === 'string' ? date : jourParisIso(date)
  let retenue = !historique[0].option
  for (const c of historique) if (c.du <= jour) retenue = c.option
  return retenue
}

/** Historique à enregistrer quand l'option change sur la fiche. `du` par défaut : aujourd'hui. */
export function noterChangementOption(historique: readonly ChangementOptionDebits[], option: boolean, du: string | undefined, maintenant = new Date()): ChangementOptionDebits[] {
  const aujourdhui = jourParisIso(maintenant), jour = du ?? aujourdhui
  const refuser = (message: string, status: 400 | 409 = 400) => new ErreurRegimeTva(message, status, 'optionTvaDebitsDateEffet')
  if (!estJourIso(jour)) throw refuser('Date de l’option invalide.')
  if (jour > aujourdhui) throw refuser('L’option ne peut pas prendre effet dans le futur. Enregistrez-la le jour venu.')
  const dernier = historique.at(-1)
  if (dernier && jour < dernier.du) throw refuser(`Cette option a déjà changé le ${jourFr(dernier.du)}. Choisissez une date postérieure.`, 409)
  const gardes = historique.filter((c) => c.du !== jour)
  // Deux changements le même jour : le second annule le premier.
  return dernier && dernier.du === jour ? gardes : [...gardes, { du: jour, option }]
}
