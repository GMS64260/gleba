/** Étiquette projetée à l'écran, en pixels, repérée par son centre. */
export interface BoiteEtiquette {
  id: string
  x: number
  y: number
  largeur: number
  hauteur: number
  /** Éloignement de la caméra : à défaut d'autre règle, la plus proche l'emporte. */
  distance: number
}

const MARGE = 3

function seTouchent(a: BoiteEtiquette, b: BoiteEtiquette) {
  return Math.abs(a.x - b.x) < (a.largeur + b.largeur) / 2 + MARGE
    && Math.abs(a.y - b.y) < (a.hauteur + b.hauteur) / 2 + MARGE
}

/**
 * Étiquettes à montrer sans chevauchement (FB-9IASDD). La planche sélectionnée
 * passe toujours en premier, puis les étiquettes déjà visibles, pour ne pas
 * clignoter pendant une rotation, puis les plus proches.
 */
export function etiquettesLisibles(
  boites: readonly BoiteEtiquette[],
  selection: string | null,
  visibles: ReadonlySet<string> = new Set(),
): Set<string> {
  const rang = (b: BoiteEtiquette) => b.id === selection ? 0 : visibles.has(b.id) ? 1 : 2
  const placees: BoiteEtiquette[] = []
  for (const boite of [...boites].sort((a, b) => rang(a) - rang(b) || a.distance - b.distance)) {
    if (!placees.some(placee => seTouchent(placee, boite))) placees.push(boite)
  }
  return new Set(placees.map(b => b.id))
}
