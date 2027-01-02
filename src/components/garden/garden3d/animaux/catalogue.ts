import type { Stature } from "@/lib/elevage/allures"
import { adresse, useIndex3D } from "../modeles"

/** Une bête du catalogue dans une attitude. Longueurs en mètres, comptées du point posé au sol. */
export interface Attitude {
  url: string
  /** Version légère, vue de loin ; à défaut la même. */
  loin: string
  avant: number
  arriere: number
  /** Demi-largeur. */
  cote: number
  hauteur: number
}
export type Attitudes = Readonly<Record<string, Attitude>>
/** « chevre/alpine » → stature → attitudes. */
export type Animaux3D = ReadonlyMap<string, Partial<Record<Stature, Attitudes>>>

const STATURES: readonly Stature[] = ["femelle", "male", "petit"]
const mesure = (v: unknown) => typeof v === "number" && v > 0 && v < 5

const DOSSIER = "/dl/plan-3d/animaux/"

/** Ne garde que des fichiers de ce dossier, aux dimensions plausibles. */
export function indexerAnimaux(index: Record<string, Partial<Record<Stature, Record<string, unknown>>>>): Animaux3D {
  const animaux = new Map<string, Partial<Record<Stature, Attitudes>>>()
  for (const [modele, statures] of Object.entries(index)) {
    const parStature: Partial<Record<Stature, Attitudes>> = {}
    for (const stature of STATURES) {
      const attitudes: Record<string, Attitude> = {}
      for (const [pose, ligne] of Object.entries(statures?.[stature] ?? {})) {
        if (!Array.isArray(ligne)) continue
        const [proche, loin, avant, arriere, cote, hauteur] = ligne, url = adresse(proche, DOSSIER)
        if (url && [avant, arriere, cote, hauteur].every(mesure)) attitudes[pose] = { url, loin: adresse(loin, DOSSIER) ?? url, avant, arriere, cote, hauteur }
      }
      if (Object.keys(attitudes).length) parStature[stature] = attitudes
    }
    if (Object.keys(parStature).length) animaux.set(modele, parStature)
  }
  return animaux
}

/** Sans catalogue, les bâtiments restent meublés et vides. */
const AUCUN: Animaux3D = new Map()

export const useAnimaux3D = (actif: boolean) => useIndex3D(DOSSIER, actif, indexerAnimaux, AUCUN)
