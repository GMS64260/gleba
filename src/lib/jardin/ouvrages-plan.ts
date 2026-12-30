/**
 * Bâtiments, serres et tunnels du plan : ce qu'ils sont et comment les nommer.
 * Sans React ni three.js : la vue 3D, l'élevage et le serveur lisent les mêmes règles.
 */

import { labelTypeObjet } from "@/lib/jardin/objets-plan"

export interface OuvragePlan {
  type: string
  nom?: string | null
  largeur: number
  longueur: number
}

/** Un objet « autre » prend la forme que son nom annonce : un abri à outils n'est pas une palette. */
export function typeOuvrage({ type, nom }: Pick<OuvragePlan, "type" | "nom">) {
  if (type !== "autre" || !nom) return type
  const n = nom.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
  if (/\bruche/.test(n)) return "ruche"
  return /\b(abris?|cabanes?|cabanons?|chalet|remise|atelier|garage|hangar|grange|poulailler|chevrerie|bergerie|etable|ecurie|clapier)\b/.test(n) ? "batiment" : type
}

/** Là où des animaux peuvent loger. */
export const TYPES_BATIMENT = ["batiment", "serre", "tunnel"] as const

export function estBatiment(o: Pick<OuvragePlan, "type" | "nom">) {
  return (TYPES_BATIMENT as readonly string[]).includes(typeOuvrage(o))
}

/** Objet assez grand pour qu'on y entre dans la vue 3D. */
export function estOuvrable(o: OuvragePlan) {
  const large = Math.min(o.largeur, o.longueur)
  return typeOuvrage(o) === "chassis" ? large > 0.3 : estBatiment(o) && large >= 0.75
}

const metres = (v: number) => v.toLocaleString("fr-FR", { maximumFractionDigits: 1 })

/** « 8 × 12 m ». */
export const mesuresOuvrage = ({ largeur, longueur }: Pick<OuvragePlan, "largeur" | "longueur">) =>
  `${metres(largeur)}\u00a0×\u00a0${metres(longueur)}\u00a0m`

/** « Hangar », ou « Serre 8 × 12 m » quand rien d'autre ne la distingue. */
export const nommerOuvrage = (o: OuvragePlan) => o.nom?.trim() || `${labelTypeObjet(typeOuvrage(o))} ${mesuresOuvrage(o)}`
