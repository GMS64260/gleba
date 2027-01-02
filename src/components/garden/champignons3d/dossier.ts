import { useIndex3D } from "../garden3d/modeles"
import { lireCatalogue, type Collection } from "./catalogue"

/** Dossier servi des champignons, à part de ceux des plantes et des animaux ; les vignettes sont dans `miniatures/`. */
export const CHAMPIGNONS = "/dl/plan-3d/champignons/"

/** Clé longue du catalogue : « shiitake », « support-buche ». */
export const miniature = (cle: string) => `${CHAMPIGNONS}miniatures/${cle}.webp`

/** Rendu quand le catalogue ne vient pas, ou n'est pas lisible. */
const ABSENTE: Collection = { formes: new Map(), supports: new Map(), noms: new Map() }

/** La collection servie : `undefined` tant qu'elle est attendue, sans aucune forme si elle manque. */
export const useCollection = () => useIndex3D(CHAMPIGNONS, true, lireCatalogue, ABSENTE)
