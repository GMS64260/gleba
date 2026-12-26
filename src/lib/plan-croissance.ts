/**
 * « Plan vivant » : taille des éléments du plan 2D à une date donnée.
 *
 * Les cultures grandissent de la plantation à la maturité (dates réelles de
 * la culture, durées de l'ITP en repli), puis libèrent la planche après la
 * récolte. Les arbres croissent de l'envergure mesurée aujourd'hui vers leur
 * couronne adulte (envergureAdulte de l'arbre, sinon étalement de l'espèce).
 *
 * Toutes les fonctions sont pures : utilisées par l'éditeur ET testées.
 */

import { jourCivilStocke } from '@/lib/jour-civil'

const JOUR_MS = 24 * 3600 * 1000
const AN_MS = 365.25 * JOUR_MS

/** Durée de croissance par défaut quand l'ITP ne la donne pas (jours). */
export const DUREE_CULTURE_DEFAUT = 90
/** Durée de récolte par défaut après maturité (semaines). */
const DUREE_RECOLTE_DEFAUT_SEMAINES = 6
/** Taille relative minimale d'un jeune plant (reste visible dès la plantation). */
const CROISSANCE_MIN = 0.12
/** Années pour qu'un arbre nouvellement planté atteigne sa couronne adulte. */
const ANNEES_CROISSANCE_ARBRE = 10
/** Envergure supposée d'un arbre à la plantation (m). */
const ENVERGURE_PLANTATION = 0.6

export interface CultureCroissanceInput {
  dateSemis?: string | Date | null
  datePlantation?: string | Date | null
  dateRecolte?: string | Date | null
  finRecolte?: string | Date | null
  itp?: { dureeCulture?: number | null; dureeRecolte?: number | null } | null
  /**
   * `espece.vivace` : la culture reste en place après sa fenêtre de récolte
   * (fraisier, asperge, artichaut, rhubarbe…). Absent = annuelle.
   */
  espece?: { vivace?: boolean | null } | null
}

export interface ArbreCroissanceInput {
  envergure: number
  envergureAdulte?: number | null
  especeEtalement?: number | null
  datePlantation?: string | Date | null
}

/**
 * `a` tombe-t-il un jour civil strictement avant `b` ?
 *
 * Les dates de culture sont des jours (stockés à minuit UTC) ; la date
 * regardée est un instant du navigateur (curseur à minuit local, ou
 * maintenant). Comparer les instants décalait la présence d'un jour : à
 * Paris, une culture plantée le 20 n'apparaissait que le 21, et disparaissait
 * du plan le matin même de son dernier jour de récolte (équipe debug, D90).
 */
function jourAvant(a: Date, b: Date): boolean {
  const ja = jourCivilStocke(a)
  const jb = jourCivilStocke(b)
  return ja !== null && jb !== null ? ja < jb : a < b
}

function asDate(d: string | Date | null | undefined): Date | null {
  if (!d) return null
  const date = d instanceof Date ? d : new Date(d)
  return Number.isNaN(date.getTime()) ? null : date
}

function debutCulture(c: CultureCroissanceInput): Date | null {
  return asDate(c.datePlantation) ?? asDate(c.dateSemis)
}

function maturiteCulture(c: CultureCroissanceInput, debut: Date): Date {
  const recolte = asDate(c.dateRecolte)
  return recolte && recolte > debut
    ? recolte
    : new Date(debut.getTime() + (c.itp?.dureeCulture ?? DUREE_CULTURE_DEFAUT) * JOUR_MS)
}

/**
 * Dernier jour, inclus, où le plan montre une culture : la fin de récolte
 * saisie, sinon une fin calculée sur les durées de l'itinéraire (`estimee`).
 * `null` : rien ne la retire du plan (vivace, ou aucune date de mise en place).
 */
export function finCulture(c: CultureCroissanceInput): { date: Date; estimee: boolean } | null {
  const debut = debutCulture(c)
  if (!debut || c.espece?.vivace === true) return null
  const saisie = asDate(c.finRecolte)
  if (saisie && saisie > debut) return { date: saisie, estimee: false }
  const recolte = (c.itp?.dureeRecolte ?? DUREE_RECOLTE_DEFAUT_SEMAINES) * 7 * JOUR_MS
  return { date: new Date(maturiteCulture(c, debut).getTime() + recolte), estimee: true }
}

/**
 * Fraction de croissance [plancher..1] d'une culture à une date donnée,
 * ou null si la culture n'occupe pas la planche à cette date (avant la mise
 * en place, ou après la fin de récolte). Sans aucune date connue, la culture
 * est considérée en place à taille adulte (imports).
 *
 * Une VIVACE (`espece.vivace`) ne libère jamais sa planche par la fin d'une
 * fenêtre de récolte : elle grandit jusqu'à maturité puis reste à taille
 * adulte, année après année, tant que la culture n'est pas terminée. Avant ce
 * correctif (2026-09-02), un fraisier planté en 2023 et récolté le 5 mai
 * disparaissait du plan six semaines plus tard — la fin implicite de récolte
 * était prise pour la fin de la culture.
 */
export function croissanceCulture(c: CultureCroissanceInput, date: Date, plancher = CROISSANCE_MIN): number | null {
  const debut = debutCulture(c)
  if (!debut) return 1
  if (jourAvant(date, debut)) return null

  const fin = finCulture(c)
  // Présente jusqu'au soir de son dernier jour de récolte.
  if (fin && jourAvant(fin.date, date)) return null

  const maturite = maturiteCulture(c, debut)
  if (date >= maturite) return 1

  const f = (date.getTime() - debut.getTime()) / (maturite.getTime() - debut.getTime())
  return Math.max(plancher, Math.min(1, f))
}

/**
 * Envergure dessinée d'un arbre (m) à une date donnée.
 *
 * - À la date du jour : l'envergure mesurée, telle quelle.
 * - Dans le futur : croissance linéaire résiduelle vers la couronne adulte,
 *   calée sur l'âge de l'arbre (un jeune arbre a plus d'années de croissance
 *   devant lui qu'un arbre déjà établi).
 * - Dans le passé : interpolation entre l'envergure de plantation et la
 *   mesure actuelle ; avant la plantation, 0 (absent du plan).
 */
export function envergureArbreADate(
  arbre: ArbreCroissanceInput,
  date: Date,
  aujourdHui: Date = new Date()
): number {
  const adulte = arbre.envergureAdulte ?? arbre.especeEtalement ?? null
  const plantation = asDate(arbre.datePlantation)
  const dAnnees = (date.getTime() - aujourdHui.getTime()) / AN_MS

  if (dAnnees > 0) {
    if (!adulte || adulte <= arbre.envergure) return arbre.envergure
    const ageActuel = plantation
      ? Math.max(0, (aujourdHui.getTime() - plantation.getTime()) / AN_MS)
      : ANNEES_CROISSANCE_ARBRE / 2
    const anneesRestantes = Math.max(1, ANNEES_CROISSANCE_ARBRE - ageActuel)
    const f = Math.min(1, dAnnees / anneesRestantes)
    return arbre.envergure + (adulte - arbre.envergure) * f
  }

  if (!plantation) return arbre.envergure
  if (jourAvant(date, plantation)) return 0
  const total = aujourdHui.getTime() - plantation.getTime()
  if (total <= 0) return arbre.envergure
  const f = Math.max(0, Math.min(1, (date.getTime() - plantation.getTime()) / total))
  const initiale = Math.min(ENVERGURE_PLANTATION, arbre.envergure)
  return initiale + (arbre.envergure - initiale) * f
}
