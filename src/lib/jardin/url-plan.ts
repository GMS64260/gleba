import { jourCivilStocke, jourLocalISO } from "@/lib/jour-civil"

/** Les trois lectures du plan 2D partagent la même saison et le même encodage. */
export function urlPlanJardin(annee: number, parcelle: string | null): string {
  const params = new URLSearchParams({ annee: String(annee), parcelle: parcelle ?? "all" })
  return `/api/jardin?${params}`
}

/** Lecture du plan 3D : les cultures terminées en plus, pour montrer le passé. */
export function urlPlan3D(annee: number, parcelle: string | null): string {
  return `${urlPlanJardin(annee, parcelle)}&terminees=1`
}

// FB-USFJJD : les plans 2D et 3D portent « annee », « parcelle » et
// « date=AAAA-MM-JJ » dans l'adresse ; la saison est l'année de la date affichée.
// « arrosage=1 » y porte aussi le réglage du manque d'eau quand il est allumé.

/** Années lues par `/api/jardin` et proposées par le sélecteur de date 3D. */
export const ANNEE_PLAN_MIN = 2000
export const ANNEE_PLAN_MAX = 2200

/** Date (minuit local) du paramètre « date » ; `null` si absente ou invalide. */
export function lireDatePlan(valeur: string | null | undefined): Date | null {
  if (!valeur || !/^\d{4}-\d{2}-\d{2}$/.test(valeur) || !jourCivilStocke(valeur)) return null
  const [annee, mois, jour] = valeur.split("-").map(Number)
  if (annee < ANNEE_PLAN_MIN || annee > ANNEE_PLAN_MAX) return null
  return new Date(annee, mois - 1, jour)
}

/** Même jour et même mois dans une autre année (29 février : 1er mars, comme « +1 an »). */
export function dateDansAnnee(date: Date, annee: number): Date {
  const cible = new Date(date)
  cible.setFullYear(annee)
  return cible
}

const PARAM_ARROSAGE = "arrosage"

/** Réglage « Arrosage » demandé par l'adresse. Absent, le choix mémorisé vaut. */
export function lireArrosagePlan(params: Pick<URLSearchParams, "get">): boolean {
  return params.get(PARAM_ARROSAGE) === "1"
}

const PARAM_BATIMENT = "batiment"

/** Vue 3D ouverte sur un bâtiment du plan, montré en coupe. */
export const lienBatiment3D = (id: number) => `/jardin/3d?${PARAM_BATIMENT}=${id}`

/** Bâtiment que l'adresse de la vue 3D demande d'ouvrir. */
export function lireBatimentPlan(params: Pick<URLSearchParams, "get">): number | null {
  const id = Number(params.get(PARAM_BATIMENT))
  return Number.isSafeInteger(id) && id > 0 ? id : null
}

const PARAM_AJOUT = "ajouter"

/** Plan 2D ouvert sur l'ajout d'un bâtiment. */
export const LIEN_AJOUT_BATIMENT = `/jardin?${PARAM_AJOUT}=batiment`

/** Adresse sans sa demande d'ajout, à remplacer une fois celle-ci servie ; `null` si elle n'en porte pas. */
export function sansAjoutBatiment(recherche: string): string | null {
  const params = new URLSearchParams(recherche)
  if (params.get(PARAM_AJOUT) !== "batiment") return null
  params.delete(PARAM_AJOUT)
  return params.size ? `?${params}` : ""
}

function parametresPlan(parcelle: string | null | undefined, date: Date, arrosage: boolean): URLSearchParams {
  return new URLSearchParams({
    annee: String(date.getFullYear()),
    parcelle: parcelle || "all",
    date: jourLocalISO(date),
    ...(arrosage ? { [PARAM_ARROSAGE]: "1" } : {}),
  })
}

/** Lien 2D vers 3D, filtre « Non assigné » compris (équipe debug, D237). */
export function lienVue3D(parcelle: string | null | undefined, date: Date, arrosage = false): string {
  return `/jardin/3d?${parametresPlan(parcelle, date, arrosage)}`
}

/** Lien 3D vers 2D : même parcelle, même date, même réglage d'arrosage. */
export function lienPlan2D(parcelle: string | null | undefined, date: Date, arrosage = false): string {
  return `/jardin?${parametresPlan(parcelle, date, arrosage)}`
}

/** Ce que l'adresse doit dire du plan affiché. */
export interface VuePlan {
  /** Jour affiché, AAAA-MM-JJ. */
  jour: string
  aujourdhui: boolean
  arrosage: boolean
  /** Bâtiment ouvert dans la vue 3D : revenir sur la page le rouvre. Absent : l'adresse n'en change pas. */
  batiment?: number | null
}

/**
 * Paramètres d'adresse du plan affiché, `null` s'ils y sont déjà. La date du
 * jour ne s'écrit pas : un lien gardé d'une semaine sur l'autre rouvre
 * « aujourd'hui ». Les autres paramètres gardent leur place.
 */
export function rechercheDuPlan(recherche: string, { jour, aujourdhui, arrosage, batiment }: VuePlan): string | null {
  const params = new URLSearchParams(recherche)
  params.set("annee", jour.slice(0, 4))
  if (aujourdhui) params.delete("date")
  else params.set("date", jour)
  if (arrosage) params.set(PARAM_ARROSAGE, "1")
  else params.delete(PARAM_ARROSAGE)
  if (batiment) params.set(PARAM_BATIMENT, String(batiment))
  else if (batiment === null) params.delete(PARAM_BATIMENT)
  const suivante = `?${params}`
  return suivante === recherche ? null : suivante
}
