/**
 * Variété du référentiel désignée par `arbres.variete`.
 *
 * `arbres.variete` est un libellé : l'id d'une variété officielle (qui est son
 * nom lisible), ou le texte choisi ou saisi dans le champ Variété. Une variété
 * personnelle a pour id un cuid et porte son libellé dans `nom` : lue par son
 * seul id, elle n'était jamais retrouvée, et la matrice de pollinisation
 * ignorait les floraisons saisies sur elle (signalement QA du 2026-10-19).
 *
 * Règle de résolution :
 *   1. l'id exact (variété officielle, ou cuid choisi dans la liste) ;
 *   2. sinon le libellé, à la casse, aux accents et à la ponctuation près
 *      (`normalizeVarieteName`), PARMI les variétés de l'espèce de l'arbre
 *      (`especeId`, à défaut le libellé `espece`) ; priorité à la variété
 *      personnelle de l'utilisateur, puis à l'officielle, puis à une partagée.
 * Sans espèce connue, seul l'id exact fait foi : un même nom de variété existe
 * dans plusieurs espèces.
 *
 * Migration envisagée, non faite : une colonne `arbres.variete_id` (FK
 * `varietes.variete`, ON DELETE SET NULL) remplirait ce rôle par identifiant.
 */

import { normalizeReferentielKey, normalizeVarieteName } from "@/lib/normalize"
import { visibiliteReferentiel } from "@/lib/referentiel-communaute"
import { choisirEspeceArbre, type EspeceCandidate } from "./espece-arbre"

export interface VarieteCandidate {
  id: string
  nom: string | null
  nomNormalise: string | null
  especeId: string
  userId: string | null
}

export interface ArbreVarieteSaisie {
  variete: string | null
  especeId?: string | null
  espece?: string | null
}

const cleVariete = (v: VarieteCandidate) =>
  v.nomNormalise || normalizeVarieteName(v.nom?.trim() || v.id)

/** Choisit la variété désignée par l'arbre parmi les candidates (sans accès base). */
export function choisirVarieteArbre<V extends VarieteCandidate>(
  arbre: ArbreVarieteSaisie,
  candidats: readonly V[],
  userId: string,
): V | null {
  const saisie = arbre.variete?.trim()
  if (!saisie) return null

  const parId = candidats.find((v) => v.id === saisie)
  if (parId) return parId

  const especes = new Set(
    [arbre.especeId, arbre.espece]
      .map((e) => (e ? normalizeReferentielKey(e) : ""))
      .filter(Boolean),
  )
  if (especes.size === 0) return null
  const cle = normalizeVarieteName(saisie)
  if (!cle) return null

  const rang = (v: V) => (v.userId === userId ? 0 : v.userId == null ? 1 : 2)
  const correspondants = candidats
    .filter((v) => especes.has(normalizeReferentielKey(v.especeId)) && cleVariete(v) === cle)
    .sort((a, b) => rang(a) - rang(b))
  return correspondants[0] ?? null
}

/**
 * Filtre Prisma des variétés candidates pour un lot d'arbres : visibles de
 * l'utilisateur (officielles, partagées, les siennes) et désignées par id ou
 * par libellé normalisé. Le choix final se fait par `choisirVarieteArbre`.
 */
export function whereVarietesCandidates(arbres: readonly ArbreVarieteSaisie[], userId: string) {
  const saisies = [
    ...new Set(arbres.map((a) => a.variete?.trim()).filter((v): v is string => Boolean(v))),
  ]
  const cles = [...new Set(saisies.map((s) => normalizeVarieteName(s)).filter(Boolean))]
  return {
    AND: [
      visibiliteReferentiel(userId),
      { OR: [{ id: { in: saisies } }, { nomNormalise: { in: cles } }] },
    ],
  }
}

/** Libellé à proposer dans le champ Variété d'un arbre : le nom affiché, jamais un cuid. */
export function libelleVarieteOption(v: { id: string; nom?: string | null }): string {
  return v.nom?.trim() || v.id
}

/** Espèce désignée par une saisie : son identifiant au catalogue, à défaut le texte normalisé. */
export function cleEspeceSaisie(saisie: string | null | undefined, especes: EspeceCandidate[], userId: string): string {
  const texte = saisie?.trim()
  if (!texte) return ""
  return choisirEspeceArbre(texte, especes, userId).especeId ?? normalizeReferentielKey(texte)
}

/**
 * Variétés à proposer pour une espèce : celles du référentiel, et celles déjà
 * saisies sur des arbres de la MÊME espèce. Un prunier ne propose plus les
 * pommes du verger. Sans espèce choisie, tout est proposé.
 */
export function varietesAProposer({ espece, referentiel, arbres, especes, userId }: {
  espece: string | null | undefined
  referentiel: readonly { id: string; nom?: string | null; especeId: string }[]
  arbres: readonly { variete: string | null; espece: string | null; especeId?: string | null }[]
  especes: EspeceCandidate[]
  userId: string
}): string[] {
  const cle = cleEspeceSaisie(espece, especes, userId)
  // Une espèce revient sur beaucoup d'arbres : elle n'est résolue qu'une fois.
  const cles = new Map<string, string>()
  const cleArbre = (a: { espece: string | null; especeId?: string | null }) => {
    if (a.especeId) return a.especeId
    const texte = a.espece ?? ""
    if (!cles.has(texte)) cles.set(texte, cleEspeceSaisie(texte, especes, userId))
    return cles.get(texte)!
  }
  return [...new Set([
    ...referentiel.filter((v) => !cle || v.especeId === cle).map(libelleVarieteOption),
    ...arbres.filter((a) => !cle || cleArbre(a) === cle).map((a) => a.variete?.trim()).filter((v): v is string => Boolean(v)),
  ])]
}

/**
 * L'espèce a changé depuis que la variété a été choisie, et rien ne dit que
 * cette variété existe chez la nouvelle : l'écran demande de la confirmer.
 */
export function varieteAConfirmer({ variete, choisiePour, espece, proposees, especes, userId }: {
  variete: string | null | undefined
  /** Espèce affichée quand la variété a été choisie, ou enregistrée. */
  choisiePour: string | null | undefined
  espece: string | null | undefined
  proposees: readonly string[]
  especes: EspeceCandidate[]
  userId: string
}): boolean {
  const nom = variete?.trim()
  const avant = cleEspeceSaisie(choisiePour, especes, userId)
  const apres = cleEspeceSaisie(espece, especes, userId)
  if (!nom || !avant || !apres || avant === apres) return false
  const cle = normalizeVarieteName(nom)
  return !proposees.some((v) => normalizeVarieteName(v) === cle)
}
