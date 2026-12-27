/**
 * Calculs de la frise du plan 3D. Un « décalage » est un nombre de jours
 * civils depuis aujourd'hui, jamais un nombre de tranches de 24 h.
 */
import { getISOWeek, getISOWeekYear } from "date-fns"
import { decalerJoursCivils, ecartJoursCivils, rangJourAnnee } from "@/lib/dates/jours-civils"
import { ANNEE_PLAN_MAX, ANNEE_PLAN_MIN, dateDansAnnee } from "@/lib/jardin/url-plan"

export type Hemisphere = "nord" | "sud"
export type Saison = "hiver" | "printemps" | "ete" | "automne"

export const NOMS_SAISONS: Record<Saison, string> = {
  hiver: "Hiver", printemps: "Printemps", ete: "Été", automne: "Automne",
}
const SAISONS_NORD: Saison[] = ["hiver", "printemps", "ete", "automne"]

const MOIS = [
  ["Janvier", "Janv."], ["Février", "Févr."], ["Mars", "Mars"], ["Avril", "Avr."],
  ["Mai", "Mai"], ["Juin", "Juin"], ["Juillet", "Juil."], ["Août", "Août"],
  ["Septembre", "Sept."], ["Octobre", "Oct."], ["Novembre", "Nov."], ["Décembre", "Déc."],
]

/** Saison météorologique : au nord, l'hiver va de décembre à février. */
export function saisonDuJour(date: Date, hemisphere: Hemisphere = "nord"): Saison {
  const trimestre = Math.floor(((date.getMonth() + 1) % 12) / 3)
  return SAISONS_NORD[(trimestre + (hemisphere === "sud" ? 2 : 0)) % 4]
}

/** Rangs de jour inclus, 0 pour le 1er janvier. */
export interface TrancheSaison { saison: Saison; debut: number; fin: number }

/** L'année entière : la saison à cheval sur le nouvel an y a deux tranches. */
export function tranchesSaisons(annee: number, hemisphere: Hemisphere = "nord"): TrancheSaison[] {
  const tranches: TrancheSaison[] = []
  for (const { index, debut, jours } of moisDeLAnnee(annee)) {
    const saison = saisonDuJour(new Date(annee, index, 1), hemisphere)
    const fin = debut + jours - 1
    const derniere = tranches[tranches.length - 1]
    if (derniere?.saison === saison) derniere.fin = fin
    else tranches.push({ saison, debut, fin })
  }
  return tranches
}

/** `debut` : rang du 1er du mois dans l'année. */
export interface MoisFrise { index: number; nom: string; court: string; debut: number; jours: number }

export function moisDeLAnnee(annee: number): MoisFrise[] {
  return MOIS.map(([nom, court], index) => ({
    index, nom, court,
    debut: rangJourAnnee(new Date(annee, index, 1)),
    jours: new Date(annee, index + 1, 0).getDate(),
  }))
}

export function joursDansLAnnee(annee: number): number {
  return rangJourAnnee(new Date(annee, 11, 31)) + 1
}

/** `null` hors des années que lit le plan. */
function dansLesBornes(ancre: Date, decalage: number): number | null {
  const annee = decalerJoursCivils(ancre, decalage).getFullYear()
  return annee >= ANNEE_PLAN_MIN && annee <= ANNEE_PLAN_MAX ? decalage : null
}

export function decalageSemaines(ancre: Date, decalage: number, semaines: number): number | null {
  return dansLesBornes(ancre, decalage + 7 * semaines)
}

/** Même jour, même mois ; le 29 février mène au 1er mars d'une année ordinaire. */
export function decalageAnnees(ancre: Date, decalage: number, annees: number): number | null {
  const date = decalerJoursCivils(ancre, decalage)
  return dansLesBornes(ancre, ecartJoursCivils(ancre, dateDansAnnee(date, date.getFullYear() + annees)))
}

/** Le 15 du mois (0 à 11). */
export function decalageMois(ancre: Date, annee: number, mois: number): number {
  return ecartJoursCivils(ancre, new Date(annee, mois, 15))
}

/** Le jour de ce rang dans l'année. */
export function decalageRang(ancre: Date, annee: number, rang: number): number {
  return ecartJoursCivils(ancre, new Date(annee, 0, 1 + rang))
}

/** L'année est celle de la semaine : le 1er janvier 2027 est en semaine 53 de 2026. */
export function semaineISO(date: Date): { annee: number; semaine: number } {
  return { annee: getISOWeekYear(date), semaine: getISOWeek(date) }
}

/** Compté en jours pleins jusqu'à trois semaines, arrondi ensuite. */
export function delaiDit(jours: number): string {
  const n = Math.abs(jours)
  if (n === 0) return "aujourd'hui"
  if (n === 1) return jours > 0 ? "demain" : "hier"
  const mois = Math.round(n / 30.44)
  const duree = n < 21 ? `${n} jours`
    : n < 60 ? `${Math.round(n / 7)} semaines`
    : mois === 12 ? "1 an"
    : mois < 24 ? `${mois} mois`
    : `${Math.round(n / 365.25)} ans`
  return jours > 0 ? `dans ${duree}` : `il y a ${duree}`
}
