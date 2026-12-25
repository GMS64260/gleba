/**
 * Saisie d'un porte-greffe du référentiel : contrôles communs à la création
 * (POST /api/verger/porte-greffes) et à la modification (PUT …/[id]).
 *
 * Signalement du 2026-12-18 : un porte-greffe personnel n'avait jamais
 * d'espèce compatible (ni la création ni la modification n'écrivaient la
 * liaison `porte_greffe_especes`), or la fiche d'un arbre et l'assistant de
 * plantation ne proposent que les porte-greffes liés à l'espèce de l'arbre :
 * l'entrée créée n'apparaissait donc nulle part.
 */

import { chargerEspecesArbre, choisirEspeceArbre, type ClientEspeces } from "@/lib/verger/espece-arbre"

/** Au-delà, la saisie n'est plus un choix d'espèces mais une erreur d'appel. */
export const MAX_ESPECES_COMPATIBLES = 60

export type EspecesCompatiblesResolues =
  | { ok: true; especeIds: string[] }
  | { ok: false; erreur: string }

/**
 * Valide la liste reçue et la ramène aux clés du référentiel visibles par le
 * compte. Une espèce hors catalogue est refusée : la liaison est une clé
 * étrangère, et un porte-greffe lié à une espèce inconnue ne serait proposé
 * pour aucun arbre.
 *
 * Une clé exacte du référentiel est gardée telle quelle : l'écran envoie les
 * clés des cases cochées, et un compte peut avoir une espèce personnelle du
 * même nom qu'une officielle (le résolveur par nom préférerait la sienne, et
 * lierait à une espèce privée un porte-greffe proposé à la communauté). Seule
 * une saisie par nom passe par le résolveur de l'espèce d'un arbre.
 */
export async function resoudreEspecesCompatibles(
  client: ClientEspeces,
  userId: string,
  valeur: unknown,
): Promise<EspecesCompatiblesResolues> {
  if (!Array.isArray(valeur) || valeur.some((v) => typeof v !== "string")) {
    return { ok: false, erreur: "Les espèces compatibles doivent être une liste d'espèces." }
  }
  const saisies = [...new Set((valeur as string[]).map((v) => v.trim()).filter(Boolean))]
  if (saisies.length > MAX_ESPECES_COMPATIBLES) {
    return { ok: false, erreur: `Un porte-greffe accepte au plus ${MAX_ESPECES_COMPATIBLES} espèces compatibles.` }
  }
  if (saisies.length === 0) return { ok: true, especeIds: [] }
  const candidats = await chargerEspecesArbre(client, userId)
  const especeIds: string[] = []
  for (const saisie of saisies) {
    const cle = candidats.some((c) => c.id === saisie)
      ? saisie
      : choisirEspeceArbre(saisie, candidats, userId).especeId
    if (cle === null) {
      return {
        ok: false,
        erreur: `L'espèce « ${saisie} » n'est pas dans le référentiel des arbres. Ajoutez-la d'abord dans l'onglet Espèces.`,
      }
    }
    if (!especeIds.includes(cle)) especeIds.push(cle)
  }
  return { ok: true, especeIds }
}

/** Vigueur et précocité : entier de 1 à 5 (contrainte de la base). */
export function noteSurCinqValide(valeur: unknown): valeur is number {
  return typeof valeur === "number" && Number.isInteger(valeur) && valeur >= 1 && valeur <= 5
}

/** Sensibilités : liste de mots-clés courts, sans doublon. */
export function sensibilitesValides(valeur: unknown): valeur is string[] {
  return (
    Array.isArray(valeur) &&
    valeur.length <= 30 &&
    valeur.every((v) => typeof v === "string" && v.trim().length > 0 && v.length <= 60)
  )
}

/**
 * Une espèce retirée du référentiel entre le contrôle et l'écriture fait
 * échouer la clé étrangère de la liaison (Prisma P2003).
 */
export function estEspeceDisparue(err: unknown): boolean {
  return typeof err === "object" && err !== null && (err as { code?: unknown }).code === "P2003"
}

export const MESSAGE_ESPECE_DISPARUE =
  "Une des espèces choisies vient d'être retirée du référentiel. Rouvrez la fiche et recommencez."
