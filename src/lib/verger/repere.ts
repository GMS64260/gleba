/**
 * Repère de terrain d'un arbre : parcelle, rang, place. Facultatif, il se lit
 * sans GPS (« B-08 »), se cherche dans la liste et s'imprime sur l'étiquette.
 *
 * L'arbre arraché ou mort garde son repère : sa place devient vacante, et le
 * sujet qui l'y remplace est une nouvelle fiche, sans l'historique de l'ancien.
 */
import { ErreurVerger } from './erreur'

export interface Repere { rang?: string | null; place?: number | null }
interface ArbreRepere extends Repere { id: number; parcelleGeoId?: string | null; etat?: string | null; dateSuppression?: Date | string | null }

export const RANG_MAX = 20
export const PLACE_MAX = 9999

/** « B-08 », « rang B » ou « place 8 » ; `null` sans repère. */
export function repereCourt({ rang, place }: Repere): string | null {
  if (rang && place) return `${rang}-${String(place).padStart(2, '0')}`
  return rang ? `rang ${rang}` : place ? `place ${place}` : null
}

/** « rang B, place 8 » ; `null` sans repère. */
export function repereComplet({ rang, place }: Repere): string | null {
  return [rang ? `rang ${rang}` : null, place ? `place ${place}` : null].filter(Boolean).join(', ') || null
}

const vide = (v: unknown) => v === null || (typeof v === 'string' && !v.trim())

/** Rang et place d'un corps de requête : `undefined` = champ absent, `null` = vidé. */
export function lireRepere(corps: Record<string, unknown>): { rang: string | null | undefined; place: number | null | undefined } {
  let rang: string | null | undefined
  if (corps.rang !== undefined) {
    if (vide(corps.rang)) rang = null
    else if (typeof corps.rang !== 'string' && typeof corps.rang !== 'number') throw new ErreurVerger('Rang invalide.', 400, 'rang')
    else {
      rang = String(corps.rang).replace(/\s+/g, ' ').trim()
      if (rang.length > RANG_MAX) throw new ErreurVerger(`Le rang tient en ${RANG_MAX} caractères au plus, par exemple « B » ou « Nord 3 ».`, 400, 'rang')
    }
  }
  let place: number | null | undefined
  if (corps.place !== undefined) {
    if (vide(corps.place)) place = null
    else {
      place = Number(corps.place)
      if (!Number.isInteger(place) || place < 1 || place > PLACE_MAX) throw new ErreurVerger(`La place est un nombre entier, de 1 à ${PLACE_MAX}.`, 400, 'place')
    }
  }
  return { rang, place }
}

/** Même place : même parcelle, même rang (casse ignorée), même numéro. Sans numéro de place, rien à comparer. */
export function clePlace({ parcelleGeoId, rang, place }: Pick<ArbreRepere, 'parcelleGeoId' | 'rang' | 'place'>): string | null {
  return place ? `${parcelleGeoId ?? ''}|${(rang ?? '').trim().toLocaleLowerCase('fr')}|${place}` : null
}

const estRetire = (a: ArbreRepere) => a.etat === 'mort' || Boolean(a.dateSuppression)

/** Arbres vivants qui partagent une place avec un autre : la clé de la place, et ses occupants. */
export function placesEnDouble<A extends ArbreRepere>(arbres: readonly A[]): Map<string, A[]> {
  const occupants = new Map<string, A[]>()
  for (const arbre of arbres) {
    const cle = estRetire(arbre) ? null : clePlace(arbre)
    if (cle) occupants.set(cle, [...(occupants.get(cle) ?? []), arbre])
  }
  return new Map([...occupants].filter(([, a]) => a.length > 1))
}

/** Dernier occupant de chaque place qu'aucun arbre vivant n'occupe plus. `anciens` : tous ceux qui l'ont tenue, lui compris. */
export function placesVacantes<A extends ArbreRepere>(arbres: readonly A[]): (A & { anciens: number[] })[] {
  const occupees = new Set(arbres.flatMap((a) => (estRetire(a) ? [] : [clePlace(a)])))
  const vacantes = new Map<string, A & { anciens: number[] }>()
  for (const arbre of arbres) {
    const cle = estRetire(arbre) ? clePlace(arbre) : null
    if (!cle || occupees.has(cle)) continue
    const connu = vacantes.get(cle)
    const anciens = [...(connu?.anciens ?? []), arbre.id]
    vacantes.set(cle, { ...(connu && connu.id > arbre.id ? connu : arbre), anciens })
  }
  return [...vacantes.values()]
}

/** Numéros d'une série, dans l'ordre de passage : « à partir de 12, en descendant ». */
export function placesEnSerie(nombre: number, depart: number, sens: 1 | -1): number[] {
  return Array.from({ length: nombre }, (_, i) => depart + sens * i)
}

export function refusSerie(nombre: number, depart: number, sens: 1 | -1): string | null {
  if (!Number.isInteger(depart) || depart < 1 || depart > PLACE_MAX) return `La première place est un nombre entier, de 1 à ${PLACE_MAX}.`
  const derniere = depart + sens * (nombre - 1)
  if (derniere < 1) return `En descendant depuis ${depart}, la place ${derniere} n’existe pas : commencez au moins à ${nombre}.`
  return derniere > PLACE_MAX ? `La dernière place dépasserait ${PLACE_MAX}.` : null
}
