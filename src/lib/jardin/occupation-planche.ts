import { nomCulture } from "@/components/garden/garden3d/detail"
import { culturesEnPlace, debutCulture3D } from "@/components/garden/garden3d/projection"
import type { Culture3D, Planche3D } from "@/components/garden/garden3d/types"
import { ecartJoursCivils } from "@/lib/dates/jours-civils"
import { jourCivilStocke, jourLocalISO } from "@/lib/jour-civil"
import { finCulture } from "@/lib/plan-croissance"
import { enumeration } from "./evenements-plan"

/** Culture qui a pu être en place ce jour-là, sans que rien ne le dise. */
function estIncertaine(c: Culture3D, jour: string, passe: boolean): boolean {
  if (!c.terminee) {
    // Jamais close : passé sa fin calculée, rien ne dit qu'elle soit partie.
    const fin = passe ? finCulture(c) : null
    return !!fin?.estimee && jour > jourCivilStocke(fin.date)!
  }
  // Une culture terminée n'est plus là aujourd'hui, sauf une vivace dont seule la fiche est close.
  if ((!passe && !c.vivaceContinue) || (c.jusque && jour > c.jusque)) return false
  const debut = debutCulture3D(c)
  // Sans mise en place datée, elle a pu être là avant sa dernière récolte.
  return debut && c.sortie ? jour > c.sortie : !debut || jour >= debut
}

/**
 * Cultures dont la présence ce jour-là reste inconnue, chacune nommée une
 * fois ; une espèce déjà dessinée ce jour-là n'en est pas. `planche` porte les
 * cultures de toute la campagne (`urlPlan3D`), pas celles d'un jour.
 */
export function culturesIncertaines(planche: Planche3D, date: Date, aujourdhui: Date): string[] {
  const jour = jourLocalISO(date)
  const passe = jour < jourLocalISO(aujourdhui)
  const noms = new Set(planche.cultures.filter(c => estIncertaine(c, jour, passe)).map(nomCulture))
  for (const c of culturesEnPlace(planche, date, aujourdhui)) noms.delete(nomCulture(c))
  return [...noms]
}

/** Fiche et survol d'une planche nue : la phrase dit toujours de quand elle parle. */
export function direSansCulture(date: Date, aujourdhui: Date): string {
  const jours = ecartJoursCivils(aujourdhui, date)
  if (jours === 0) return "Aucune culture en cours"
  return `Aucune culture ${jours < 0 ? "enregistrée" : "prévue"} à cette date`
}

/** `noms` : ceux de `culturesIncertaines`. */
export function direIncertaines(noms: readonly string[], date: Date, aujourdhui: Date): string {
  const pluriel = noms.length > 1
  const presence = ecartJoursCivils(aujourdhui, date) < 0
    ? `${pluriel ? "ont" : "a"} pu être en place à cette date`
    : `${pluriel ? "sont" : "est"} peut-être encore en place`
  return `Historique incomplet : ${enumeration.format(noms)} ${presence}.`
}
