/**
 * Planches illustrées des fiches publiques : la même plante à chaque stade,
 * dessinée avec les modèles du plan 3D (`scripts/vitrine/film/herbier.mjs`).
 * L'index dit quelles espèces en ont une ; les autres s'en passent.
 */

import donnees from "./herbier.json"

type Entree = { slug: string; cycle: "annee" | "culture"; stades: [nom: string, hauteurCm: number][] }

const HERBIER = donnees as unknown as Record<string, Entree | undefined>

const LIBELLES: Record<string, string> = {
  levee: "Levée", pousse: "Pousse", reprise: "Reprise", turion: "Turion", jeune: "Jeune plant", stolons: "Stolons",
  vegetatif: "Croissance", feuilles: "En feuilles", feuillage: "En feuilles", floraison: "Floraison", nouaison: "Nouaison",
  "fruit-vert": "Fruits verts", grossissement: "Grossissement", formation: "Formation", adulte: "Plante adulte", maturite: "À maturité",
  repos: "Repos d'hiver", bourgeons: "Bourgeons", debourrement: "Débourrement", jeunes_feuilles: "Jeunes feuilles", ete: "Été", automne: "Automne",
}

export interface PlancheHerbier {
  /** Grande planche : une case par stade, toutes de même largeur. */
  planche: string
  vignette: string
  largeur: number
  hauteur: number
  /** « annee » : un arbre au fil des saisons ; « culture » : un semis jusqu'à la récolte. */
  cycle: Entree["cycle"]
  stades: { nom: string; hauteur: string }[]
}

/** « 5 cm », « 1,2 m ». */
function hauteurLisible(cm: number) {
  if (cm < 100) return `${Math.max(1, Math.round(cm))} cm`
  return `${(Math.round(cm / 10) / 10).toLocaleString("fr-FR")} m`
}

export function plancheDe(especeId: string): PlancheHerbier | null {
  const e = HERBIER[especeId]
  if (!e) return null
  return {
    planche: `/referentiel/planches/${e.slug}-stades.webp`,
    vignette: `/referentiel/planches/${e.slug}.webp`,
    largeur: e.stades.length * 240,
    hauteur: 270,
    cycle: e.cycle,
    stades: e.stades.map(([nom, cm]) => ({ nom: LIBELLES[nom] ?? nom, hauteur: hauteurLisible(cm) })),
  }
}

export const vignetteDe = (especeId: string) => {
  const e = HERBIER[especeId]
  return e ? `/referentiel/planches/${e.slug}.webp` : null
}
