/**
 * Recherche d'une espèce par le nom d'une de ses variétés visibles.
 *
 * Taper « Marmande » dans la liste des espèces ne trouvait rien : seul le nom
 * de l'espèce était cherché. L'API fournit désormais, pour chaque espèce, la
 * liste légère de ses variétés visibles (id et nom) ; le filtre est fait côté
 * client avec la même normalisation que les clés de variété (sans accents, sans
 * casse, tirets et ligatures repliés). Une variété officielle du seed n'a pas
 * de nom (`nom` NULL) : son id (« Tomate-Marmande ») est alors son libellé.
 */

import { normalizeVarieteName } from "@/lib/normalize"

export interface VarieteRecherchable {
  id: string
  nom: string | null
}

export interface EspeceRecherchable {
  id: string
  nom: string | null
  nomLatin?: string | null
  famille?: { id: string } | null
  varietesVisibles?: VarieteRecherchable[]
}

/** Vrai si la clé normalisée du texte contient celle de la recherche. */
function contient(texte: string | null | undefined, cle: string): boolean {
  return !!texte && normalizeVarieteName(texte).includes(cle)
}

function especeCorrespond(espece: EspeceRecherchable, cle: string): boolean {
  return (
    contient(espece.nom, cle) ||
    contient(espece.id, cle) ||
    contient(espece.nomLatin, cle) ||
    contient(espece.famille?.id, cle)
  )
}

function varieteCorrespondanteCle(espece: EspeceRecherchable, cle: string): VarieteRecherchable | null {
  return (
    espece.varietesVisibles?.find((v) => contient(v.nom, cle) || contient(v.id, cle)) ?? null
  )
}

/**
 * Première variété visible qui correspond à la saisie, ou null. Quand
 * l'espèce correspond d'elle-même (« tomate »), aucune variété n'est mise en
 * avant : toutes les variétés de la tomate portent « Tomate » dans leur id.
 */
export function varieteCorrespondante(espece: EspeceRecherchable, recherche: string): VarieteRecherchable | null {
  const cle = normalizeVarieteName(recherche)
  if (!cle || especeCorrespond(espece, cle)) return null
  return varieteCorrespondanteCle(espece, cle)
}

/**
 * Espèces qui correspondent à la saisie, par elles-mêmes ou par une de leurs
 * variétés (alors renvoyée dans `varieteTrouvee`). Saisie vide : tout, sans
 * variété mise en avant.
 */
export function filtrerEspecesParRecherche<T extends EspeceRecherchable>(
  especes: T[],
  recherche: string,
): Array<T & { varieteTrouvee: VarieteRecherchable | null }> {
  const cle = normalizeVarieteName(recherche)
  if (!cle) return especes.map((e) => ({ ...e, varieteTrouvee: null }))
  const retenues: Array<T & { varieteTrouvee: VarieteRecherchable | null }> = []
  for (const espece of especes) {
    if (especeCorrespond(espece, cle)) {
      retenues.push({ ...espece, varieteTrouvee: null })
      continue
    }
    const variete = varieteCorrespondanteCle(espece, cle)
    if (variete) retenues.push({ ...espece, varieteTrouvee: variete })
  }
  return retenues
}
