/**
 * Nature d'un fertilisant : ce que le produit est. Elle range les fiches dans
 * les listes, dit si une quantité importée se lit en litres, et propose une
 * valeur de départ pour l'azote disponible la première année.
 *
 * Six identifiants stables. D'anciennes fiches portent encore un texte libre
 * (« Organique », « Minéral ») : il s'affiche tel quel.
 */
export const NATURES_FERTILISANT = [
  { id: "amendement_organique", libelle: "Amendement organique", exemples: "compost, fumier", nDisponiblePct: 15 },
  { id: "engrais_organique", libelle: "Engrais organique", exemples: "corne, sang séché, fientes en bouchons", nDisponiblePct: 65 },
  { id: "engrais_mineral", libelle: "Engrais minéral", exemples: "sulfate de potasse", nDisponiblePct: 100 },
  { id: "amendement_mineral", libelle: "Amendement minéral", exemples: "cendres, chaux, poudre de roche", nDisponiblePct: null },
  { id: "liquide", libelle: "Purin ou engrais liquide", exemples: "purin d’ortie, vinasse", nDisponiblePct: 60 },
  { id: "paillage", libelle: "Paillage", exemples: "paille, foin, BRF", nDisponiblePct: 0 },
] as const

export type NatureFertilisant = (typeof NATURES_FERTILISANT)[number]["id"]

export const IDS_NATURES = NATURES_FERTILISANT.map((n) => n.id) as [NatureFertilisant, ...NatureFertilisant[]]

/** Nature dont les quantités importées se lisent en litres. */
export const NATURE_LIQUIDE: NatureFertilisant = "liquide"

const PAR_ID = new Map<string, (typeof NATURES_FERTILISANT)[number]>(NATURES_FERTILISANT.map((n) => [n.id, n]))

/** « Engrais organique » ; l'ancien texte libre d'une fiche tel quel ; rien pour une nature absente. */
export function libelleNature(type: string | null | undefined): string {
  if (!type) return ""
  return PAR_ID.get(type)?.libelle ?? type
}

/**
 * Part de l'azote que la culture peut prélever l'année de l'apport, proposée
 * pour une nature, en %. Ordre de grandeur : un produit analysé, ou une saison
 * froide, peut s'en écarter de moitié. `null` quand la nature ne dit rien.
 */
export function nDisponibleParDefaut(type: string | null | undefined): number | null {
  const nature = type ? PAR_ID.get(type) : undefined
  return nature ? nature.nDisponiblePct : null
}
