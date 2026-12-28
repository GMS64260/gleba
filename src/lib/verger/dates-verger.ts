/** Dates des gestes du verger : un jour, entre un plancher connu et aujourd'hui. */
import { formatJourPiece } from '@/lib/facture-regles'
import { MESSAGE_REALISEE_FUTURE, apresDemain } from '@/lib/interventions/date-realisee'
import { jourCivilStocke } from '@/lib/jour-civil'
import { normaliserDateApi } from '@/lib/validations/date-api'
import { ErreurVerger } from './erreur'

const enDate = (jour: string) => new Date(`${jour}T00:00:00.000Z`)

/** `undefined` : absent du corps ; `null` : vidé. */
export function lireJour(valeur: unknown, champ: string): Date | null | undefined {
  if (valeur === undefined) return undefined
  if (valeur === null || valeur === '') return null
  const lu = normaliserDateApi(valeur)
  const jour = lu.ok && lu.value ? jourCivilStocke(lu.value) : null
  if (!jour) throw new ErreurVerger('Date invalide : saisissez une année sur quatre chiffres (par exemple 2026).', 400, champ)
  return enDate(jour)
}

/** Un geste réalisé : daté, au plus tard aujourd'hui, jamais avant `depuis`. */
export function lireJourFait(valeur: unknown, champ: string, depuis?: { date: Date | string | null | undefined; refus: (jour: string) => string }): Date {
  const date = lireJour(valeur, champ)
  if (!date) throw new ErreurVerger('Indiquez la date.', 400, champ)
  if (apresDemain(date)) throw new ErreurVerger(MESSAGE_REALISEE_FUTURE, 400, champ)
  const plancher = jourCivilStocke(depuis?.date)
  if (depuis && plancher && jourCivilStocke(date)! < plancher) throw new ErreurVerger(depuis.refus(formatJourPiece(plancher)), 400, champ)
  return date
}

export function lireTexte(valeur: unknown, champ: string, max = 200): string | null | undefined {
  if (valeur === undefined) return undefined
  if (valeur === null) return null
  if (typeof valeur !== 'string') throw new ErreurVerger('Texte invalide.', 400, champ)
  const texte = valeur.trim()
  if (texte.length > max) throw new ErreurVerger(`Ce texte dépasse ${max} caractères.`, 400, champ)
  return texte || null
}

export function lireEntierPositif(valeur: unknown, champ: string, quoi: string, max = 100_000): number {
  const n = typeof valeur === 'number' ? valeur : typeof valeur === 'string' && valeur.trim() ? Number(valeur) : NaN
  if (!Number.isInteger(n) || n < 1 || n > max) throw new ErreurVerger(`${quoi} : indiquez un nombre entier, de 1 à ${max.toLocaleString('fr-FR')}.`, 400, champ)
  return n
}
