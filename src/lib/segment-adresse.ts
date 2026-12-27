/**
 * Identifiant lu dans un segment d'adresse (`[id]`).
 *
 * Next le donne déjà décodé aux routes d'API et encore encodé aux pages. Décodé
 * une seconde fois sans garde, un nom qui contient un « % » (planche « Terrain
 * 10 % ») levait « URI malformed » et la fiche répondait 500 (FB-VFFYMY).
 */
export function decoderSegment(segment: string): string {
  try {
    return decodeURIComponent(segment)
  } catch {
    return segment
  }
}
