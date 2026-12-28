import { formatNombre } from "@/lib/format-utils"

/**
 * Grammes à peser, à l'écran comme dans le fichier : au milligramme sous 1 g, au
 * centigramme sous 10 g, au décigramme au-delà. À une décimale, 47 graines de tomate
 * (0,134 g) se commandaient « 0,1 g » : il en manquait encore 12 après l'achat (QA
 * cmy7ph91g, 2026-12-28). Un besoin et une commande s'arrondissent au-dessus, un stock
 * au plus près ; rien de ce qui existe ne retombe à zéro (D352).
 */
export function arrondirGrammes(v: number, sens: "dessus" | "proche"): number {
  if (!(v > 0)) return 0
  const pas = v < 1 ? 1000 : v < 10 ? 100 : 10
  // Au millionième : un reste de calcul flottant n'ajoute pas un milligramme.
  const arrondi = sens === "dessus" ? Math.ceil(v * pas - 1e-6) : Math.round(v * pas)
  return Math.max(1, arrondi) / pas
}

/** « 0,135 g » : voir `arrondirGrammes`. */
export function formatGrammes(v: number, sens: "dessus" | "proche" = "dessus"): string {
  return `${formatNombre(arrondirGrammes(v, sens), 3)} g`
}
