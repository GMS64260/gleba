/**
 * Ce qu'un apport d'engrais ou d'amendement pèse en azote, en phosphore et en
 * potasse.
 *
 * Convention, celle des étiquettes et des références françaises : les teneurs
 * du catalogue (`Fertilisant.n`, `.p`, `.k`) sont N, P2O5 et K2O, en % du
 * produit BRUT, tel qu'on l'épand. « 3-15-0 » sur un sac de farine d'os veut
 * dire 15 % de P2O5, soit 6,5 % de phosphore pur. Comparer un apport en
 * phosphore pur à un besoin en P2O5 fait apparaître un faux manque, du simple
 * au double : tout le calcul reste donc en N, P2O5 et K2O.
 *
 * Rien n'est arrondi ici (on arrondit à l'affichage, jamais avant une somme),
 * et un apport qu'on ne sait pas convertir vaut `null`, jamais zéro : un total
 * dit alors qu'il est partiel. Même règle que le compteur de cuivre
 * (`src/lib/phyto/cuivre.ts`).
 */

/** Teneurs d'un fertilisant, en % du produit brut : N, P2O5, K2O. */
export interface Teneurs {
  n: number | null
  p: number | null
  k: number | null
}

/** Kilos d'éléments apportés ; `null` pour un élément dont la teneur est inconnue. */
export interface ElementsKg {
  n: number | null
  p2o5: number | null
  k2o: number | null
}

export const ELEMENTS = ["n", "p2o5", "k2o"] as const
export type Element = (typeof ELEMENTS)[number]

/** Nom d'un élément tel qu'il s'écrit à l'écran et dans un export. */
export const LIBELLES_ELEMENTS: Record<Element, string> = { n: "N", p2o5: "P₂O₅", k2o: "K₂O" }
/** Le même, sans caractère hors ASCII, pour une colonne de CSV. */
export const LIBELLES_ELEMENTS_ASCII: Record<Element, string> = { n: "N", p2o5: "P2O5", k2o: "K2O" }

/**
 * Pourquoi le poids d'un apport ne se calcule pas :
 * - `sans_fertilisant` : intrant saisi librement, hors catalogue ;
 * - `sans_quantite` : quantité absente, nulle ou négative ;
 * - `unite` : unité sans équivalent en kilos (« unités », sacs, brouettes) ;
 * - `densite` : volume épandu d'un produit dont la densité n'est pas connue.
 */
export type RaisonNonCalcule = "sans_fertilisant" | "sans_quantite" | "unite" | "densite"

export const LIBELLES_NON_CALCULE: Record<RaisonNonCalcule, string> = {
  sans_fertilisant: "intrant hors catalogue",
  sans_quantite: "quantité non notée",
  unite: "unité sans équivalent en kilos",
  densite: "densité du produit inconnue",
}

type UniteConnue = "kg" | "g" | "t" | "l" | "m3"

/**
 * Unité d'intrant ramenée à une forme connue. Le formulaire enregistre « kg »,
 * « g », « T », « L », « m3 » et « unites » ; l'assistant et les imports écrivent
 * ce qu'on leur dicte (« litres », « tonnes », « m³ »).
 */
export function uniteConnue(unite: string | null | undefined): UniteConnue | null {
  const u = (unite ?? "").trim().toLowerCase().replace(/\.$/, "")
  if (u === "kg" || u === "kilo" || u === "kilos" || u === "kilogramme" || u === "kilogrammes") return "kg"
  if (u === "g" || u === "gramme" || u === "grammes") return "g"
  if (u === "t" || u === "tonne" || u === "tonnes") return "t"
  if (u === "l" || u === "litre" || u === "litres") return "l"
  if (u === "m3" || u === "m³") return "m3"
  return null
}

const positif = (v: number | null | undefined): v is number => typeof v === "number" && Number.isFinite(v) && v > 0

export interface Masse {
  /** Kilos de produit brut ; `null` quand ils ne se calculent pas. */
  kg: number | null
  raison: RaisonNonCalcule | null
}

/**
 * Poids d'un apport en kilos de produit brut. Un volume (litres, mètres cubes)
 * ne se convertit qu'avec la densité du produit, en kg par litre : un mètre
 * cube de compost pèse de 400 à 800 kg selon sa maturité, le supposer serait
 * inventer la moitié du résultat.
 */
export function masseKg(apport: { quantite: number | null | undefined; unite: string | null | undefined; densite?: number | null }): Masse {
  if (!positif(apport.quantite)) return { kg: null, raison: "sans_quantite" }
  const unite = uniteConnue(apport.unite)
  if (unite === "kg") return { kg: apport.quantite, raison: null }
  if (unite === "g") return { kg: apport.quantite / 1000, raison: null }
  if (unite === "t") return { kg: apport.quantite * 1000, raison: null }
  if (unite === null) return { kg: null, raison: "unite" }
  if (!positif(apport.densite)) return { kg: null, raison: "densite" }
  return { kg: apport.quantite * (unite === "m3" ? 1000 : 1) * apport.densite, raison: null }
}

const part = (kg: number | null, teneur: number | null | undefined): number | null =>
  kg === null || typeof teneur !== "number" || !Number.isFinite(teneur) || teneur < 0 ? null : (kg * teneur) / 100

/**
 * Kilos de N, P2O5 et K2O contenus dans `kg` de produit brut. Une teneur
 * absente donne `null` pour cet élément seulement : la cendre de bois, sans
 * azote connu, compte quand même pour sa potasse. Une teneur de 0 est un vrai
 * zéro.
 */
export function elementsKg(kg: number | null, teneurs: Teneurs | null | undefined): ElementsKg {
  return { n: part(kg, teneurs?.n), p2o5: part(kg, teneurs?.p), k2o: part(kg, teneurs?.k) }
}

/** Dose en grammes par mètre carré (10 g/m² = 100 kg/ha) ; `null` sans surface connue. */
export function gParM2(kg: number | null, surfaceM2: number | null | undefined): number | null {
  return kg === null || !positif(surfaceM2) ? null : (kg * 1000) / surfaceM2
}
