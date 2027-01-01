/**
 * Mouvements d'un lot d'arbres : pertes, passages en fiches, ajouts et
 * corrections. `effectif` en est toujours le solde. Module pur, partagé par le
 * serveur et l'écran.
 *
 * Un lot vidé se clôt au jour du mouvement qui l'a vidé ; son historique reste.
 */
import { jourCivilStocke } from '@/lib/jour-civil'
import { ErreurVerger } from './erreur'

export const TYPES_MOUVEMENT_LOT = ['perte', 'individualisation', 'ajout', 'correction'] as const
export type TypeMouvementLot = (typeof TYPES_MOUVEMENT_LOT)[number]

export const LIBELLES_MOUVEMENT_LOT: Record<TypeMouvementLot, string> = {
  perte: 'Perte',
  individualisation: 'Passage en fiches',
  ajout: 'Ajout de plants',
  correction: 'Correction de l’effectif',
}

export const MOTIFS_PERTE = ['Non-reprise', 'Sécheresse', 'Gel', 'Gibier', 'Campagnols', 'Maladie', 'Casse ou vent', 'Arrachage', 'Autre'] as const

export interface MouvementLot { type: string; quantite: number }

/** Effet d'un mouvement sur l'effectif. Une correction porte son signe. */
export function effetMouvement({ type, quantite }: MouvementLot): number {
  return type === 'ajout' || type === 'correction' ? quantite : -quantite
}

export interface BilanLot { depart: number; pertes: number; individualises: number; ajouts: number; corrections: number; solde: number }

/** Départ, pertes, passages en fiches et solde. Le départ se déduit du solde : un lot d'avant ce suivi a le sien. */
export function bilanLot(effectif: number, mouvements: readonly MouvementLot[]): BilanLot {
  const total = (type: TypeMouvementLot) => mouvements.reduce((s, m) => s + (m.type === type ? m.quantite : 0), 0)
  const pertes = total('perte'), individualises = total('individualisation'), ajouts = total('ajout'), corrections = total('correction')
  return { depart: effectif + pertes + individualises - ajouts - corrections, pertes, individualises, ajouts, corrections, solde: effectif }
}

export interface MouvementLotDate extends MouvementLot { date: Date | string }

/**
 * Premier jour, à partir de `depuis`, où l'effectif passerait sous zéro, `null`
 * si jamais : une perte antidatée ne retire pas des arbres arrivés après elle
 * (5 arbres, 15 ajoutés le 10 octobre, perte de 12 le 25 septembre : 8 à la
 * fin, mais −7 en septembre ; revue du 2026-12-31). Le même jour, les entrées
 * comptent avant les sorties. Une correction positive vaut dès le départ : elle
 * porte le jour de sa saisie, pas celui où les arbres étaient là.
 */
export function jourEffectifNegatif(depart: number, mouvements: readonly MouvementLotDate[], depuis?: string): string | null {
  const parJour = new Map<string, number[]>()
  let solde = depart
  for (const m of mouvements) {
    const effet = effetMouvement(m)
    if (m.type === 'correction' && effet > 0) { solde += effet; continue }
    const jour = jourCivilStocke(m.date) ?? ''
    parJour.set(jour, [...(parJour.get(jour) ?? []), effet])
  }
  for (const jour of [...parJour.keys()].sort()) {
    solde += parJour.get(jour)!.reduce((s, e) => s + e, 0)
    if (solde < 0 && (!depuis || jour >= depuis)) return jour
  }
  return null
}

/**
 * Effectif du lot un jour donné, rejoué depuis son départ. Une récolte de
 * septembre se rapporte aux vingt arbres de septembre, pas aux quinze restés
 * après la perte d'octobre (revue du 2026-12-31). Le jour même d'un mouvement,
 * le plus grand des deux effectifs vaut : la cueillette a pu précéder la perte
 * ou suivre l'ajout.
 *
 * Une correction dit que le compte était faux depuis le début : elle vaut dès
 * le départ, dans les deux sens (un lot saisi à 200 puis corrigé à 20 n'a
 * jamais compté 200 arbres). Seule exception, la correction qui redonne des
 * arbres à un lot vidé : c'est une réouverture, elle compte à sa date. Sans
 * jour, le solde.
 */
export function effectifAu(effectif: number, mouvements: readonly MouvementLotDate[], jour: string | null | undefined): number {
  if (!jour) return effectif
  const journal = mouvements
    .map((m) => ({ effet: effetMouvement(m), correction: m.type === 'correction', jour: jourCivilStocke(m.date) ?? '' }))
    .sort((a, b) => (a.jour < b.jour ? -1 : a.jour > b.jour ? 1 : 0))
  let cours = effectif - journal.reduce((s, m) => s + m.effet, 0)
  let n = cours
  for (const m of journal) {
    const reouverture = m.correction && m.effet > 0 && cours <= 0
    cours += m.effet
    if (m.correction && !reouverture) n += m.effet
    else if (m.jour < jour || (m.jour === jour && m.effet > 0)) n += m.effet
  }
  return Math.max(0, n)
}

const pluriel = (n: number, mot: string) => `${n} ${mot}${n > 1 ? 's' : ''}`

/** « 20 au départ, 3 perdus, 17 passés en fiches, 0 en lot » */
export function phraseBilanLot(b: BilanLot): string {
  return [
    `${b.depart} au départ`,
    b.ajouts ? pluriel(b.ajouts, 'ajouté') : '',
    b.pertes ? pluriel(b.pertes, 'perdu') : '',
    b.individualises ? `${b.individualises} ${b.individualises > 1 ? 'passés en fiches' : 'passé en fiche'}` : '',
    b.corrections ? `correction ${b.corrections > 0 ? '+' : '−'}${Math.abs(b.corrections)}` : '',
    `${b.solde} en lot`,
  ].filter(Boolean).join(', ')
}

/** Nombre d'arbres saisi pour une perte ou un ajout. */
export function lireQuantiteMouvement(valeur: unknown, type: 'perte' | 'ajout', effectif: number): number {
  const n = typeof valeur === 'number' ? valeur : typeof valeur === 'string' && valeur.trim() ? Number(valeur) : NaN
  if (!Number.isInteger(n) || n <= 0) throw new ErreurVerger('Indiquez un nombre d’arbres entier, supérieur à zéro.', 400, 'quantite')
  if (type === 'perte' && n > effectif) throw new ErreurVerger(`Le lot ne compte plus que ${pluriel(effectif, 'arbre')} : la perte ne peut pas être de ${n}.`, 400, 'quantite')
  return n
}

/** Noms des fiches issues d'un lot : « Rang B 1 » à « Rang B 17 », en sautant ceux qui existent. */
export function nomsIndividuels(base: string, nombre: number, existants: Iterable<string>, premier = 1): string[] {
  const pris = new Set([...existants].map((n) => n.trim().toLocaleLowerCase('fr')))
  const noms: string[] = []
  const racine = base.trim()
  for (let i = premier; noms.length < nombre; i++) {
    const nom = `${racine} ${i}`
    if (!pris.has(nom.toLocaleLowerCase('fr'))) noms.push(nom)
  }
  return noms
}
