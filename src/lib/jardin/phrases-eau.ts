/** Mots du manque d'eau, communs au plan 2D et à la vue 3D. */
import { formatNombre } from "@/lib/format-utils"
import type { BilanArrosage, CauseInconnue, EauPlanche, NiveauEau, PluiePlanche } from "./arrosage-plan"

export const LIBELLES_NIVEAU: Record<NiveauEau, string> = {
  bien: "Assez d'eau",
  surveiller: "À surveiller",
  arroser: "À arroser",
  critique: "Urgent",
}

export const LIBELLES_INCONNU: Record<CauseInconnue, string> = {
  "meteo-indisponible": "Météo indisponible",
  "sans-coordonnees": "Parcelle non située",
  "sans-dimensions": "Dimensions manquantes",
  "non-calcule": "Culture non calculée",
  exclue: "Hors arrosage",
  "sans-culture": "Sans culture",
}

export const EXPLICATIONS_INCONNU: Record<CauseInconnue, string> = {
  "meteo-indisponible": "La météo ne répond pas : on ne sait pas si cette planche manque d'eau. À revoir plus tard.",
  "sans-coordonnees": "Aucune parcelle n'est placée sur la carte : sans position, ni pluie ni besoin en eau.",
  "sans-dimensions": "Il manque la largeur ou la longueur : on ne sait pas combien d'eau apporter. À renseigner sur le plan 2D.",
  "non-calcule": "Gleba calcule les cultures déjà semées ou plantées qui demandent de l'eau, et celles que vous cochez « à irriguer ».",
  exclue: "Vous avez décoché « à irriguer » : cette planche ne compte pas dans l'arrosage.",
  "sans-culture": "Aucune culture en place aujourd'hui : besoin en eau inconnu.",
}

// Espaces insécables : ni unité ni « · » seuls en début de ligne.
const litres = (v: number, decimales = 0) => `${formatNombre(v, decimales)}\u00a0L`
const mm = (v: number) => `${formatNombre(v, 1)}\u00a0mm`
const pluriel = (n: number, mot: string) => `${formatNombre(n)} ${mot}${n > 1 ? "s" : ""}`
const SUITE = "\u00a0· "
const inconnuesAPart = (n: number) => pluriel(n, "inconnue").replace(" ", "\u00a0")
const minuscule = (phrase: string) => phrase.charAt(0).toLowerCase() + phrase.slice(1)

const manqueDEau = (eau: EauPlanche) => eau.niveau === "critique" || eau.niveau === "arroser"

/** Mention courte posée sur la planche, après son nom. Vide quand la goutte suffit. */
export function mentionEau(eau: EauPlanche): string {
  if (eau.niveau === null) return eau.inconnu === "exclue" ? "hors arrosage" : ""
  if (manqueDEau(eau)) return eau.litres === null ? "à arroser" : litres(eau.litres)
  if (eau.niveau === "bien") return ""
  return eau.pluieAttendue ? "pluie prévue" : "à surveiller"
}

/** Niveau lisible seul, sans légende à côté. */
export function titreEau({ niveau }: EauPlanche): string {
  if (niveau === null) return "Arrosage"
  return niveau === "critique" ? "Arrosage urgent" : LIBELLES_NIVEAU[niveau]
}

/** La même information en toutes lettres : infobulle et lecteur d'écran. Vide sans culture. */
export function phraseEtatEau(eau: EauPlanche): string {
  if (eau.niveau === null) {
    if (!eau.inconnu || eau.inconnu === "sans-culture") return ""
    return eau.inconnu === "exclue" ? LIBELLES_INCONNU.exclue : `Arrosage inconnu : ${minuscule(LIBELLES_INCONNU[eau.inconnu])}`
  }
  const etat = titreEau(eau)
  if (manqueDEau(eau)) return eau.litres === null ? etat : `${etat}, ${litres(eau.litres)}`
  return eau.pluieAttendue ? `${etat}, pluie prévue` : etat
}

/** Ce qu'il y a à faire, en tête de la fiche de la planche. */
export function conduiteEau(eau: EauPlanche): string {
  if (eau.niveau === null) return eau.inconnu ? LIBELLES_INCONNU[eau.inconnu] : ""
  if (!manqueDEau(eau)) return eau.pluieAttendue ? "Attendre la pluie annoncée" : "Rien à apporter aujourd'hui"
  if (eau.litres !== null) return `Apporter ${litres(eau.litres)}`
  return eau.litresParM2 ? `Apporter ${litres(eau.litresParM2, 1)} par m²` : "À arroser"
}

/** Précisions sous la conduite à tenir : dose, passages, échéance. */
export function precisionsEau(eau: EauPlanche): string[] {
  const precisions: string[] = []
  if (eau.niveau === null) {
    if (eau.inconnu) precisions.push(EXPLICATIONS_INCONNU[eau.inconnu])
    if (eau.dansLaTournee && eau.litresParM2) precisions.push(`Vos tâches du jour demandent ${litres(eau.litresParM2, 1)} par m².`)
    return precisions
  }
  if (manqueDEau(eau)) {
    const dose = eau.litres !== null && eau.litresParM2 ? `Soit ${litres(eau.litresParM2, 1)} par m²` : null
    const passages = eau.passages >= 2 ? `en ${eau.passages} passages espacés de quelques heures` : null
    if (dose) precisions.push(`${[dose, passages].filter(Boolean).join(", ")}.`)
    else if (passages) precisions.push(`${passages.charAt(0).toUpperCase()}${passages.slice(1)}.`)
    if (eau.litres === null) precisions.push("Donnez la largeur et la longueur de la planche pour connaître le volume.")
    return precisions
  }
  if (eau.joursAvantArrosage) {
    precisions.push(`À arroser dans environ ${pluriel(eau.joursAvantArrosage, "jour")}, d'après les prévisions.`)
  }
  if (eau.niveau === "surveiller" && eau.litres !== null) precisions.push(`Pour refaire le plein dès maintenant : ${litres(eau.litres)}.`)
  return precisions
}

export function phraseDernierArrosage(joursSansEau: number | null): string {
  if (joursSansEau === null) return "Aucun noté"
  if (joursSansEau === 0) return "Aujourd'hui"
  return joursSansEau === 1 ? "Hier" : `Il y a ${formatNombre(joursSansEau)} jours`
}

export const phraseMm = mm

const RIEN_ANNONCE = "Rien de notable d'ici 5\u00a0jours"

export function phrasePluieAnnoncee(pluie: PluiePlanche): string {
  const { annoncee48h, annoncee5j } = pluie
  const bientot = annoncee48h >= 1 ? `${mm(annoncee48h)} d'ici 48\u00a0h` : null
  // Le cumul à 5 jours ne se répète pas quand il n'ajoute rien.
  const ensuite = annoncee5j >= 1 && annoncee5j > annoncee48h + 1 ? `${mm(annoncee5j)} d'ici 5\u00a0jours` : null
  return [bientot, ensuite].filter(Boolean).join(", ") || RIEN_ANNONCE
}

/** Pluie de la semaine et des jours à venir, en une phrase. */
export function phrasePluie(pluie: PluiePlanche): string {
  const annoncee = phrasePluieAnnoncee(pluie)
  return `Pluie : ${mm(pluie.recue7j)} en 7\u00a0jours. ${annoncee === RIEN_ANNONCE ? "" : "Annoncée : "}${annoncee}.`
}

/** Planches cultivées dont le besoin n'est pas connu, celles que le plan marque « ? ». */
export function nombreInconnues({ inconnues }: BilanArrosage): number {
  return inconnues["meteo-indisponible"].length + inconnues["sans-coordonnees"].length
    + inconnues["sans-dimensions"].length + inconnues["non-calcule"].length
}

/** L'essentiel en une ligne : ce qu'il y a à arroser, ou pourquoi on ne sait pas. */
export function phraseBilanEau(bilan: BilanArrosage): string {
  const { aArroser, totalLitres, comptes, inconnues, planches, sansVolume } = bilan
  if (aArroser.length) {
    // Les Tâches comptent aussi les planches sans dimensions : les dire ici.
    return [
      `${pluriel(aArroser.length, "planche")} à arroser`, totalLitres && litres(totalLitres), sansVolume.length && inconnuesAPart(sansVolume.length),
    ].filter(Boolean).join(SUITE)
  }
  const horsTaches = [...planches.values()].filter(eau => manqueDEau(eau)).length
  if (horsTaches) return `${pluriel(horsTaches, "planche")} en manque d'eau, hors de vos tâches`
  if (sansVolume.length) return `Arrosage inconnu : ${pluriel(sansVolume.length, "planche")} sans dimensions`
  const aRevoir = nombreInconnues(bilan)
  if (comptes.bien + comptes.surveiller) {
    return `Rien à arroser aujourd'hui${aRevoir ? SUITE + inconnuesAPart(aRevoir) : ""}`
  }
  if (inconnues["meteo-indisponible"].length) return "Arrosage inconnu : météo indisponible"
  if (inconnues["sans-coordonnees"].length) return "Arrosage inconnu : parcelle non située"
  if (inconnues["sans-dimensions"].length) return "Arrosage inconnu : dimensions manquantes"
  if (inconnues["non-calcule"].length) return "Aucune culture calculée sur ce plan"
  return "Aucune culture à arroser sur ce plan"
}
