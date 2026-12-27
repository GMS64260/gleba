/** Étiquette projetée à l'écran, en pixels, repérée par son centre. */
export interface BoiteEtiquette {
  id: string
  x: number
  y: number
  largeur: number
  hauteur: number
  /** Éloignement de la caméra : à défaut d'autre règle, la plus proche l'emporte. */
  distance: number
  /** À montrer avant les autres : planche qui manque d'eau. */
  prioritaire?: boolean
  /** Largeur sans le volume à apporter : le nom reste quand les deux ne tiennent pas. */
  largeurNom?: number
  /** Sa goutte d'arrosage peut rester seule, faute de place pour le texte. */
  reductible?: boolean
}

export type FormeEtiquette = "entiere" | "nom" | "goutte"

const MARGE = 3
/** Côté de la goutte seule. */
export const COTE_GOUTTE = 18

function seTouchent(a: BoiteEtiquette, b: BoiteEtiquette) {
  return Math.abs(a.x - b.x) < (a.largeur + b.largeur) / 2 + MARGE
    && Math.abs(a.y - b.y) < (a.hauteur + b.hauteur) / 2 + MARGE
}

/**
 * Étiquettes à montrer sans chevauchement (FB-9IASDD). La planche sélectionnée
 * passe toujours en premier, puis celles qui manquent d'eau, puis les
 * étiquettes déjà visibles, pour ne pas clignoter pendant une rotation, puis
 * les plus proches. Chaque planche à arroser garde d'abord sa goutte ; le nom
 * puis le volume ne s'y ajoutent que s'ils ne cachent aucune autre étiquette.
 */
export function etiquettesLisibles(
  boites: readonly BoiteEtiquette[],
  selection: string | null,
  visibles: Pick<ReadonlySet<string>, "has"> = new Set(),
): Map<string, FormeEtiquette> {
  const rang = (b: BoiteEtiquette) => b.id === selection ? 0 : (b.prioritaire ? 1 : 3) + (visibles.has(b.id) ? 0 : 1)
  const ordre = [...boites].sort((a, b) => rang(a) - rang(b) || a.distance - b.distance)
  const places = new Map<string, { boite: BoiteEtiquette; forme: FormeEtiquette }>()
  const poser = (boite: BoiteEtiquette, forme: FormeEtiquette) => {
    for (const [id, autre] of places) if (id !== boite.id && seTouchent(autre.boite, boite)) return false
    places.set(boite.id, { boite, forme })
    return true
  }
  const poserGoutte = (boite: BoiteEtiquette) => poser({ ...boite, largeur: COTE_GOUTTE, hauteur: COTE_GOUTTE }, "goutte")

  ordre.filter(b => b.id === selection).forEach(b => poser(b, "entiere"))
  ordre.filter(b => b.prioritaire && b.reductible && b.id !== selection).forEach(poserGoutte)
  for (const boite of ordre) {
    if (poser(boite, "entiere")) continue
    if (boite.largeurNom && poser({ ...boite, largeur: boite.largeurNom }, "nom")) continue
    if (boite.reductible && !places.has(boite.id)) poserGoutte(boite)
  }
  return new Map(ordre.flatMap(({ id }): [string, FormeEtiquette][] => {
    const place = places.get(id)
    return place ? [[id, place.forme]] : []
  }))
}
