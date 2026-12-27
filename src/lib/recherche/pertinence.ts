import { normalizeReferentielKey } from "@/lib/normalize"

/** 0 le texte même, 1 il commence par la saisie, 2 un de ses mots, 3 la saisie est au milieu d'un mot. */
function rang(texte: string, cle: string): number {
  const normalise = normalizeReferentielKey(texte).replace(/'/g, " ")
  if (normalise === cle) return 0
  if (normalise.startsWith(cle)) return 1
  return normalise.includes(` ${cle}`) ? 2 : 3
}

/**
 * Les `n` lignes les plus proches de la saisie. Coupées par ordre alphabétique,
 * les huit premières pouvaient laisser dehors celle qu'on cherche : « rose »
 * s'arrêtait à Framboise et Groseillier. À rang égal, l'ordre reçu est gardé.
 */
export function plusProches<T>(lignes: readonly T[], saisie: string, texte: (ligne: T) => string, n: number): T[] {
  const cle = normalizeReferentielKey(saisie).replace(/'/g, " ")
  return lignes
    .map((ligne) => ({ ligne, rang: rang(texte(ligne), cle) }))
    .sort((a, b) => a.rang - b.rang)
    .slice(0, n)
    .map(({ ligne }) => ligne)
}
