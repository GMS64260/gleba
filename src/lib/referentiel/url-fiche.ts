/**
 * Adresse publique d'une fiche du référentiel : `/referentiel/vegetaux/<slug>`.
 *
 * L'identifiant d'une espèce officielle est son nom (« Céleri branche »,
 * « Dachine (taro) ») et il servait tel quel dans l'adresse : espaces, accents,
 * parenthèses et apostrophes encodés en `%20`, `%C3%A9`… Le slug est calculé
 * depuis cet identifiant, jamais depuis le libellé affiché : l'identifiant d'une
 * espèce officielle ne se renomme pas (refus de `PUT /api/especes/[id]`) et
 * celui d'une espèce partagée par un membre est un cuid, que la règle laisse
 * intact. L'adresse reste donc stable sans colonne en base.
 *
 * Ne pas changer la règle sans rediriger les adresses déjà publiées : elles
 * sont dans le sitemap et dans l'index des moteurs de recherche.
 */

const BASE_FICHE = "/referentiel/vegetaux"

/** Minuscules, sans accent ni ligature, tout autre signe remplacé par un tiret. */
export function slugFicheVegetal(id: string): string {
  return id
    .replace(/œ/gi, "oe")
    .replace(/æ/gi, "ae")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
}

/**
 * Dernier segment de l'adresse. Un identifiant sans aucun caractère latin
 * donnerait un slug vide : il garde alors son identifiant encodé.
 */
export function segmentFicheVegetal(id: string): string {
  return slugFicheVegetal(id) || encodeURIComponent(id)
}

/**
 * Chemin de la fiche d'une espèce, à partir de son identifiant. `suite` porte
 * la requête et l'ancre éventuelles (`?section=…#communaute-fiche`).
 */
export function cheminFicheVegetal(id: string, suite = ""): string {
  return `${BASE_FICHE}/${segmentFicheVegetal(id)}${suite}`
}

/** Décode un segment d'adresse sans lever sur un `%` isolé. */
export function decoderSegmentFiche(segment: string): string {
  try {
    return decodeURIComponent(segment)
  } catch {
    return segment
  }
}

export type FicheResolue = {
  id: string
  /** Faux quand l'adresse demandée n'est pas celle de la fiche : à rediriger. */
  canonique: boolean
}

/**
 * Retrouve l'espèce publique visée par un segment d'adresse.
 *
 * `idExact` dit si le segment est l'identifiant d'une espèce publique (ancienne
 * adresse, ou identifiant déjà égal à son slug). À défaut, le segment est
 * comparé au slug de chaque espèce publique ; deux identifiants de même slug
 * (« Echalote » et « Échalote ») se départagent toujours de la même façon :
 * catalogue officiel d'abord, puis ordre des identifiants.
 */
export function resoudreFicheVegetal(
  segment: string,
  idExact: boolean,
  especesPubliques: ReadonlyArray<{ id: string; userId: string | null }>,
): FicheResolue | null {
  const candidates = especesPubliques
    // Comparaison sur la forme décodée : le segment reçu l'est déjà, et le repli
    // encodé d'un identifiant sans caractère latin ne s'y retrouverait pas
    // (redirection sans fin vers sa propre adresse).
    .filter((espece) => decoderSegmentFiche(segmentFicheVegetal(espece.id)) === segment)
    .sort((a, b) => Number(a.userId !== null) - Number(b.userId !== null) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  if (candidates.length > 0) return { id: candidates[0].id, canonique: true }
  if (idExact) return { id: segment, canonique: false }
  return null
}
