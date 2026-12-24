import { jourCivilStocke, jourLocalISO } from "@/lib/jour-civil"

/** Les trois lectures du plan 2D partagent la même saison et le même encodage. */
export function urlPlanJardin(annee: number, parcelle: string | null): string {
  const params = new URLSearchParams({ annee: String(annee), parcelle: parcelle ?? "all" })
  return `/api/jardin?${params}`
}

// FB-USFJJD : les plans 2D et 3D portent « annee », « parcelle » et
// « date=AAAA-MM-JJ » dans l'adresse ; la saison est l'année de la date affichée.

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

function parametresPlan(parcelle: string | null | undefined, date: Date): URLSearchParams {
  return new URLSearchParams({
    annee: String(date.getFullYear()),
    parcelle: parcelle || "all",
    date: jourLocalISO(date),
  })
}

/** Lien 2D vers 3D, filtre « Non assigné » compris (équipe debug, D237). */
export function lienVue3D(parcelle: string | null | undefined, date: Date): string {
  return `/jardin/3d?${parametresPlan(parcelle, date)}`
}

/** Lien 3D vers 2D : même parcelle, même date. */
export function lienPlan2D(parcelle: string | null | undefined, date: Date): string {
  return `/jardin?${parametresPlan(parcelle, date)}`
}
