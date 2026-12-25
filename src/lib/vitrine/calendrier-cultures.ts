/**
 * Calendrier des cultures montré sur les pages publiques.
 *
 * Résumé des itinéraires techniques INRAE déjà embarqués dans l'application
 * (`scripts/vitrine/calendrier-cultures.mjs`). Les semaines sont des semaines
 * ISO du Nord-Ouest ; la mise en mots reste volontairement large (« début
 * avril »), une semaine près n'aurait pas de sens au champ.
 */

import { semaineVersDate } from "@/lib/cultures/dates-itp"
import { libelleSemaine } from "@/lib/semaines-lisibles"

import donnees from "./calendrier-cultures.json"

export type Periode = [debut: number, fin: number]

export interface LieuCulture {
  lieu: "Plein champ" | "Sous abri"
  cycles: number
  mode: ("Semis" | "Plantation")[]
  pose: Periode[]
  recolte: Periode[]
  /** Semaines entre le début de la mise en place et le début de la récolte. */
  attente: Periode | null
}

export interface CultureCalendrier {
  nom: string
  espece: string
  lieux: LieuCulture[]
}

export const SOURCE_CALENDRIER = donnees.source
export const GROUPES_CALENDRIER = donnees.groupes as unknown as { groupe: string; cultures: CultureCalendrier[] }[]

export const MOIS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"] as const

/** Année de lecture des semaines : le jeudi ISO ne bouge que de quelques jours. */
const ANNEE = 2026

/** Mois (0 = janvier) du jeudi de la semaine ISO. */
function moisDeSemaine(semaine: number) {
  const jeudi = semaineVersDate(ANNEE, semaine)
  jeudi.setDate(jeudi.getDate() + 3)
  return jeudi.getMonth()
}

/** « de début avril à mi-mai », « mi-juin », « toute l'année ». */
export function enMots(periodes: Periode[]): string {
  return periodes
    .map(([d, f]) => {
      if (d === 1 && f === 52) return "toute l'année"
      const a = libelleSemaine(d, ANNEE), b = libelleSemaine(f, ANNEE)
      return a === b ? a : `de ${a} à ${b}`
    })
    .join(", puis ")
}

export const modeEnMots = (mode: LieuCulture["mode"]) =>
  mode.length === 0 ? "Mise en place" : mode.length === 2 ? "Semis ou plantation" : mode[0]

/** Semaines ISO dont le jeudi tombe dans le mois (0 = janvier). */
const SEMAINES_DU_MOIS = MOIS.map((_, m) => Array.from({ length: 52 }, (_, i) => i + 1).filter((s) => moisDeSemaine(s) === m))

const contient = ([d, f]: Periode, s: number) => (d <= f ? s >= d && s <= f : s >= d || s <= f)

/** Ce qui se met en place dans le mois, par lieu, par ordre alphabétique. */
export function misesEnPlace(mois: number, lieu: LieuCulture["lieu"]): CultureCalendrier[] {
  const semaines = SEMAINES_DU_MOIS[mois]
  return GROUPES_CALENDRIER.flatMap((g) => g.cultures)
    .filter((c) => c.lieux.some((l) => l.lieu === lieu && l.pose.some((p) => semaines.some((s) => contient(p, s)))))
    .sort((a, b) => a.nom.localeCompare(b.nom, "fr"))
}

/** Découpe une période en segments dessinables sur une barre de douze mois. */
export function segments([d, f]: Periode): { gauche: number; largeur: number }[] {
  const part = (a: number, b: number) => ({ gauche: ((a - 1) / 52) * 100, largeur: ((b - a + 1) / 52) * 100 })
  return d <= f ? [part(d, f)] : [part(d, 52), part(1, f)]
}

/** Nombre de cultures du calendrier, pour les titres. */
export const NB_CULTURES = GROUPES_CALENDRIER.reduce((n, g) => n + g.cultures.length, 0)
