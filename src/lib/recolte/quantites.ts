/**
 * Quantités de récolte VENTILÉES PAR UNITÉ.
 *
 * Depuis que le rendement peut s'exprimer en tiges, pièces ou bottes
 * (cf. `projection.ts`), un total de récolte n'est plus un nombre : c'est une
 * ventilation. Deux réflexes à interdire, et c'est le rôle de ce module.
 *
 * 1. Additionner des unités différentes. 12 kg de carottes plus 360 tiges de
 *    dahlia ne font pas 372 de quoi que ce soit.
 * 2. Ne garder que les kilos, ce qui fait disparaître silencieusement toute la
 *    production d'un maraîcher-fleuriste : c'était l'état livré le 2026-08-20,
 *    honnête mais muet — les écrans annonçaient « 0 kg attendu » à un compte
 *    dont le plan comptait treize semaines de récolte.
 *
 * Une ventilation vide vaut zéro et s'affiche `0 kg` : un compte sans récolte
 * lit une unité familière plutôt qu'un tiret.
 */

import { libelleUniteQuantite, type UniteQuantite } from './projection'

/** Quantités cumulées, une entrée par unité rencontrée. */
export type QuantiteParUnite = Partial<Record<UniteQuantite, number>>

/** Ordre d'affichage stable : les kilos d'abord, le reste dans l'ordre du type. */
const ORDRE_UNITES: readonly UniteQuantite[] = ['kg', 'tige', 'piece', 'botte']

/**
 * Ajoute une quantité à la ventilation, EN PLACE.
 *
 * Muter est ici le comportement voulu : ces accumulateurs sont remplis dans des
 * boucles sur plusieurs milliers de lignes (récoltes, cultures, périodes), et
 * recréer un objet à chaque tour n'apporterait rien qu'une pression mémoire.
 */
export function ajouterQuantite(
  acc: QuantiteParUnite,
  unite: UniteQuantite,
  quantite: number,
): QuantiteParUnite {
  if (!Number.isFinite(quantite) || quantite === 0) return acc
  acc[unite] = (acc[unite] ?? 0) + quantite
  return acc
}

/** Somme de plusieurs ventilations, sans toucher aux sources. */
export function fusionnerQuantites(
  ...ventilations: Array<QuantiteParUnite | null | undefined>
): QuantiteParUnite {
  const total: QuantiteParUnite = {}
  for (const ventilation of ventilations) {
    if (!ventilation) continue
    for (const unite of ORDRE_UNITES) {
      const valeur = ventilation[unite]
      if (valeur != null) ajouterQuantite(total, unite, valeur)
    }
  }
  return total
}

/**
 * Décimales d'un TOTAL ou d'une estimation, par unité. Une tige se compte :
 * « 359,4 tiges » n'est pas une précision, c'est une erreur de lecture.
 */
function decimales(unite: UniteQuantite): number {
  return unite === 'kg' ? 2 : 0
}

/** Arrondi métier, unité par unité. */
export function arrondirQuantites(acc: QuantiteParUnite): QuantiteParUnite {
  const arrondi: QuantiteParUnite = {}
  for (const unite of ORDRE_UNITES) {
    const valeur = acc[unite]
    if (valeur == null) continue
    const facteur = 10 ** decimales(unite)
    arrondi[unite] = Math.round(valeur * facteur) / facteur
  }
  return arrondi
}

/**
 * Cumul de ce qui a été réellement pesé : au gramme pour les kilos, comme les lots eux-mêmes. Arrondi au
 * centième, une pesée de 3,125 kg devenait « Déjà récolté : 3,13 kg », et le reste estimé d'une culture de
 * 15 kg tombait à 11,88 kg, soit 15,01 kg en tout (fiche du 2026-12-31). Les autres unités gardent leur arrondi.
 */
export function arrondirQuantitesPesees(acc: QuantiteParUnite): QuantiteParUnite {
  const arrondi: QuantiteParUnite = {}
  for (const unite of ORDRE_UNITES) {
    const valeur = acc[unite]
    if (valeur == null) continue
    const facteur = 10 ** (unite === 'kg' ? 3 : decimales(unite))
    arrondi[unite] = Math.round(valeur * facteur) / facteur
  }
  return arrondi
}

/** Entrées non nulles, dans l'ordre d'affichage. */
export function quantitesNonNulles(
  acc: QuantiteParUnite,
): Array<{ unite: UniteQuantite; quantite: number }> {
  const entrees: Array<{ unite: UniteQuantite; quantite: number }> = []
  for (const unite of ORDRE_UNITES) {
    const valeur = acc[unite]
    if (valeur != null && Math.abs(valeur) >= 10 ** -decimales(unite) / 2) {
      entrees.push({ unite, quantite: valeur })
    }
  }
  return entrees
}

/**
 * Une quantité et son unité, accordées et formatées en français.
 *
 * Un poids se lit au gramme, comme le stock le tient : au centième, un reste de
 * 9,715 kg s'annonçait « 9,72 kg », et vendre ce maximum affiché était refusé
 * (FB-SG53WS). Un total de pesées passe par `formatQuantitesPesees`, une estimation par `formatQuantiteParUnite`.
 */
export function formatQuantite(quantite: number, unite: UniteQuantite): string {
  const nombre = quantite.toLocaleString('fr-FR', {
    minimumFractionDigits: 0,
    maximumFractionDigits: unite === 'kg' ? 3 : 0,
  })
  return `${nombre} ${libelleUniteQuantite(unite, quantite)}`
}

/**
 * Bornes d'un champ de quantité récoltée, vendue ou sortie, à étaler sur un
 * `ChampNombre` : le gramme pour un poids, l'entier pour ce qui se compte. Ce
 * sont celles des routes ; un pas plus gros refusait un don de 1,25 kg.
 */
export function saisieQuantite(unite: UniteQuantite): { min: string; step?: string; entier?: boolean } {
  return unite === 'kg' ? { min: '0', step: '0.001' } : { min: '0', entier: true }
}

/** Une saisie doit se vérifier avant arrondi : 1 g ne peut pas se confirmer
 * « 0 kg ». Les très petites pesées restent lisibles en grammes. */
export function formatQuantiteSaisie(quantite: number, unite: UniteQuantite): string {
  const enGrammes = unite === 'kg' && quantite > 0 && quantite < 0.01
  const valeur = enGrammes ? quantite * 1000 : quantite
  return `${valeur.toLocaleString('fr-FR', { maximumSignificantDigits: 15 })} ${enGrammes ? 'g' : libelleUniteQuantite(unite, quantite)}`
}

/**
 * Ventilation lisible : « 12,5 kg + 360 tiges ».
 *
 * Le séparateur est un `+` et non une virgule : il dit que les termes ne se
 * confondent pas. Une ventilation vide rend « 0 kg ».
 */
export function formatQuantiteParUnite(acc: QuantiteParUnite): string {
  const entrees = quantitesNonNulles(arrondirQuantites(acc))
  if (entrees.length === 0) return formatQuantite(0, 'kg')
  return entrees.map(({ unite, quantite }) => formatQuantite(quantite, unite)).join(' + ')
}

/**
 * Total de quantités réellement pesées (récolté, en stock, vendu, livré, perdu) : au gramme, comme les lots.
 * Arrondis chacun au centième, 29,475 kg en stock, 7,875 vendus et 8,125 livrés faisaient 45,49 kg sous un
 * total de 45,48 (fiche du 2027-01-02). `formatQuantiteParUnite` reste celui des estimations.
 */
export function formatQuantitesPesees(acc: QuantiteParUnite): string {
  const pesees = arrondirQuantitesPesees(acc)
  const entrees = ORDRE_UNITES.flatMap((unite) => (pesees[unite] ? [formatQuantite(pesees[unite]!, unite)] : []))
  return entrees.length ? entrees.join(' + ') : formatQuantite(0, 'kg')
}

/**
 * Part en kilos d'une ventilation.
 *
 * Réservée aux calculs qui n'ont de sens qu'en poids (valorisation au kilo,
 * comparaison à un tonnage). Ne JAMAIS l'utiliser pour afficher un total :
 * c'est exactement le geste qui faisait disparaître les tiges.
 */
export function partKg(acc: QuantiteParUnite): number {
  return acc.kg ?? 0
}

/** La ventilation contient-elle autre chose que des kilos ? */
export function contientHorsKg(acc: QuantiteParUnite): boolean {
  return quantitesNonNulles(acc).some(({ unite }) => unite !== 'kg')
}
