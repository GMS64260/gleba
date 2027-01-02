/**
 * Ce que la galerie des champignons montre : la vue, le lot, les six places de l'étagère.
 * Module pur : l'adresse de la page suffit à retrouver ce qui était affiché.
 */
import { assembler, bouquet, accessoire, exemples, stades, type Collection, type Lot, type Piece, type Stade } from "./catalogue"

export const VUES = { culture: "Culture", bouquet: "Bouquet", etagere: "Étagère" } as const
export type Vue = keyof typeof VUES

/** Places de l'étagère, dans l'ordre du catalogue : de bas en haut, puis de gauche à droite. */
export const PLACES = ["En bas à gauche", "En bas à droite", "Au milieu à gauche", "Au milieu à droite", "En haut à gauche", "En haut à droite"]

export interface Choix {
  vue: Vue
  /** Lot des vues Culture et Bouquet. */
  lot: Lot
  etagere: Lot[]
  /** Place de l'étagère dont on règle le lot. */
  place: number
}

/** Le lot que règlent les choix de la page. */
export const lotRegle = ({ vue, lot, etagere, place }: Choix) => vue === "etagere" ? etagere[place] : lot

/** Un bouquet seul n'a pas de support à montrer nu. */
export const stadesDe = (vue: Vue) => (Object.keys(stades) as Stade[]).filter(s => vue !== "bouquet" || s !== "nu")

/** Change la forme, le support ou le stade du lot réglé ; un support que la forme n'emploie pas cède la place au premier des siens. */
export function regler(collection: Collection, choix: Choix, change: Partial<Lot>): Choix {
  const lot = { ...lotRegle(choix), ...change }, { supports } = collection.formes.get(lot.espece)!
  if (!supports.includes(lot.support)) lot.support = supports[0]
  return choix.vue === "etagere" ? { ...choix, etagere: choix.etagere.map((l, i) => i === choix.place ? lot : l) } : { ...choix, lot }
}

export const passerA = (choix: Choix, vue: Vue): Choix =>
  ({ ...choix, vue, lot: vue === "bouquet" && choix.lot.stade === "nu" ? { ...choix.lot, stade: "maturite" } : choix.lot })

// ---- Adresse de la page -----------------------------------------------------

const ecrireLot = ({ espece, support, stade }: Lot) => [espece, support, stade].join(".")

/** Une adresse ancienne ou retouchée à la main ne doit pas empêcher la galerie de s'ouvrir. */
function lireLot(collection: Collection, texte: string | null | undefined): Lot | undefined {
  const [espece = "", support, stade = ""] = (texte ?? "").split("."), forme = collection.formes.get(espece)
  if (!forme) return
  return {
    espece,
    support: forme.supports.includes(support) ? support : forme.supports[0],
    stade: Object.hasOwn(stades, stade) ? stade as Stade : "maturite",
  }
}

export function lireAdresse(collection: Collection, params: Pick<URLSearchParams, "get">): Choix {
  const demandee = params.get("vue") ?? "", vue = Object.hasOwn(VUES, demandee) ? demandee as Vue : "culture"
  const premiere = collection.formes.has("pleurote-rose") ? "pleurote-rose" : [...collection.formes.keys()][0]
  const lots = (params.get("etagere") ?? "").split("_"), place = Number(params.get("place")) - 1
  return passerA({
    vue,
    lot: lireLot(collection, params.get("lot")) ?? lireLot(collection, premiere)!,
    etagere: exemples().map((exemple, i) => lireLot(collection, lots[i]) ?? lireLot(collection, ecrireLot(exemple)) ?? lireLot(collection, premiere)!),
    place: PLACES[place] ? place : 4,
  }, vue)
}

export function ecrireAdresse({ vue, lot, etagere, place }: Choix): string {
  const params = new URLSearchParams(vue === "etagere"
    ? { vue, place: String(place + 1), etagere: etagere.map(ecrireLot).join("_") }
    : { ...(vue !== "culture" && { vue }), lot: ecrireLot(lot) })
  return "?" + params
}

// ---- Ce que la scène dessine --------------------------------------------------

export type PieceMontree = Piece & { /** Place de l'étagère où elle se trouve. */ place?: number }

export interface Montage {
  fines: PieceMontree[]
  /** Les mêmes en version légère, montrées tant que les fines n'arrivent pas. */
  legeres: PieceMontree[]
  /** Pièces sur lesquelles se règle le cadre, quand ce ne sont pas celles qu'on montre. */
  repere?: PieceMontree[]
  /** Tant qu'elle ne change pas, la caméra reste où on l'a laissée. */
  cadre: string
  /** Azimut et hauteur de la caméra (degrés). */
  angle: [number, number]
}

function pieces(collection: Collection, { vue, lot, etagere, place }: Choix, loin: boolean, epargner: boolean): PieceMontree[] {
  if (vue === "bouquet" && lot.stade !== "nu") return [bouquet(collection, lot.espece, lot.stade, loin)]
  if (vue !== "etagere") return assembler(collection, lot, loin)
  const plateaux = collection.supports.get("etagere")?.emplacements.plateau ?? []
  return [accessoire(collection, "etagere", loin), ...etagere.slice(0, plateaux.length).flatMap((l, i) =>
    assembler(collection, l, loin || epargner && i !== place, undefined, plateaux[i]).map(p => ({ ...p, place: i })))]
}

/** Côté d'où chaque forme se montre le mieux. */
const ANGLES: Record<string, [number, number]> = {
  "paris-blanc": [18, 20], "paris-brun": [18, 18], shiitake: [-21, 18],
  "pleurote-gris": [-24, 21], "pleurote-jaune": [15, 25], "pleurote-rose": [-19, 18],
  "pleurote-panicaut": [18, 13], "pholiote-peuplier": [29, 13], nameko: [-11, 23],
  "shimeji-brun": [13, 14], "shimeji-blanc": [17, 15], enoki: [22, 8],
  "hydne-herisson": [25, 11], maitake: [13, 22], "oreille-bois": [-19, 21], morille: [19, 13],
}
const ANGLES_SUPPORT: Record<string, [number, number]> = {
  buche: [-27, 19], planche: [23, 26], caissette: [-24, 27], bloc: [-28, 19], sac: [-31, 14], paille: [18, 19], flacon: [24, 14],
}
const ANGLE: [number, number] = [24, 19]

function angleDe(collection: Collection, { vue, lot }: Choix): [number, number] {
  if (vue === "etagere") return [-21, 14]
  if (vue === "bouquet") return ANGLES[lot.espece] ?? ANGLE
  // Un bouquet qui sort du flanc de la bûche se regarde de l'autre côté que celui qui pousse dessus.
  if (lot.support === "buche" && collection.formes.get(lot.espece)?.implantation === "avant") return ANGLE
  return ANGLES_SUPPORT[lot.support] ?? ANGLE
}

/** `epargner` : sur un téléphone, seule la place réglée de l'étagère se charge en détail. */
export function monter(collection: Collection, choix: Choix, epargner = false): Montage {
  const { vue, lot } = choix
  return {
    fines: pieces(collection, choix, false, epargner),
    legeres: pieces(collection, choix, true, epargner),
    // D'un stade à l'autre, le cadre reste celui de la maturité : on voit le bouquet grandir.
    repere: vue === "culture" && lot.stade !== "maturite" ? pieces(collection, { ...choix, lot: { ...lot, stade: "maturite" } }, true, epargner) : undefined,
    cadre: vue === "etagere" ? vue : [vue, lot.espece, vue === "culture" ? lot.support : lot.stade].join("."),
    angle: angleDe(collection, choix),
  }
}

/** Règle graduée : la plus longue mesure ronde qui tient dans `place` pixels. */
export function graduer(metresParPixel: number, place: number): { pixels: number; libelle: string } {
  const longueur = metresParPixel * place, base = 10 ** Math.floor(Math.log10(longueur))
  const pas = base * ([5, 2, 1].find(x => x * base <= longueur) ?? 1)
  const [unite, k] = pas >= 1 ? ["m", 1] : pas >= 0.01 ? ["cm", 100] : ["mm", 1000] as const
  return { pixels: pas / metresParPixel, libelle: `${(pas * k).toLocaleString("fr-FR", { maximumFractionDigits: 2 })} ${unite}` }
}
