/**
 * Recherche d'une espèce par le nom d'une de ses variétés visibles.
 *
 * Taper « Marmande » dans la liste des espèces ne trouvait rien : seul le nom
 * de l'espèce était cherché. L'API fournit désormais, pour chaque espèce, la
 * liste légère de ses variétés visibles (id et nom) ; le filtre est fait côté
 * client avec la même normalisation que les clés de variété (sans accents, sans
 * casse, tirets et ligatures repliés). Une variété officielle du seed n'a pas
 * de nom (`nom` NULL) : son id (« Tomate-Marmande ») est alors son libellé.
 *
 * Le nom d'une variété n'est cherché qu'à partir d'un début de mot (après un
 * espace, un tiret, une apostrophe ou en tête) : « marma » trouve Marmande,
 * « mande » non, et « poire » ne rattache pas une espèce à une variété qui
 * contient « poire » au milieu d'un mot. Le nom de l'espèce, lui, reste cherché
 * par sous-chaîne comme avant.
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
  famille?: { id: string; nomFr?: string | null } | null
  varietesVisibles?: VarieteRecherchable[]
}

/** Vrai si la clé normalisée du texte contient celle de la recherche. */
function contient(texte: string | null | undefined, cle: string): boolean {
  return !!texte && normalizeVarieteName(texte).includes(cle)
}

/**
 * Vrai si la clé normalisée du texte contient celle de la recherche au début
 * d'un mot. La normalisation a déjà fait des tirets des espaces.
 */
function contientDebutDeMot(texte: string | null | undefined, cle: string): boolean {
  if (!texte) return false
  const normalise = ` ${normalizeVarieteName(texte).replace(/'/g, " ")}`
  return normalise.includes(` ${cle.replace(/'/g, " ")}`)
}

/** Vrai si la saisie est vide ou commence un mot du libellé de la variété. */
export function varieteCorrespondRecherche(libelle: string, saisie: string): boolean {
  const cle = normalizeVarieteName(saisie)
  return !cle || contientDebutDeMot(libelle, cle)
}

function especeCorrespond(espece: EspeceRecherchable, cle: string): boolean {
  return (
    contient(espece.nom, cle) ||
    contient(espece.id, cle) ||
    contient(espece.nomLatin, cle) ||
    contient(espece.famille?.id, cle) ||
    contient(espece.famille?.nomFr, cle)
  )
}

function varieteCorrespondanteCle(espece: EspeceRecherchable, cle: string): VarieteRecherchable | null {
  return (
    espece.varietesVisibles?.find((v) => contientDebutDeMot(v.nom, cle) || contientDebutDeMot(v.id, cle)) ?? null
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
 * Rang de pertinence : 0 espèce dont un mot commence par la saisie, 1 espèce
 * trouvée par une variété, 2 espèce dont le nom contient la saisie au milieu
 * d'un mot.
 */
function rang(espece: EspeceRecherchable, cle: string, parVariete: boolean): number {
  if (parVariete) return 1
  const debut = [espece.nom, espece.id, espece.nomLatin, espece.famille?.id, espece.famille?.nomFr].some((t) => contientDebutDeMot(t, cle))
  return debut ? 0 : 2
}

/**
 * Espèces qui correspondent à la saisie, par elles-mêmes ou par une de leurs
 * variétés (alors renvoyée dans `varieteTrouvee`), les débuts de mot d'abord
 * (tri stable : l'ordre d'origine est gardé à rang égal). Saisie vide : tout,
 * sans variété mise en avant.
 */
export function filtrerEspecesParRecherche<T extends EspeceRecherchable>(
  especes: T[],
  recherche: string,
): Array<T & { varieteTrouvee: VarieteRecherchable | null }> {
  const cle = normalizeVarieteName(recherche)
  if (!cle) return especes.map((e) => ({ ...e, varieteTrouvee: null }))
  const retenues: Array<{ ligne: T & { varieteTrouvee: VarieteRecherchable | null }; rang: number }> = []
  for (const espece of especes) {
    if (especeCorrespond(espece, cle)) {
      retenues.push({ ligne: { ...espece, varieteTrouvee: null }, rang: rang(espece, cle, false) })
      continue
    }
    const variete = varieteCorrespondanteCle(espece, cle)
    if (variete) retenues.push({ ligne: { ...espece, varieteTrouvee: variete }, rang: rang(espece, cle, true) })
  }
  return retenues.sort((a, b) => a.rang - b.rang).map((r) => r.ligne)
}
