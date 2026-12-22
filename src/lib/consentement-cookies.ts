/** Choix local partagé par le bandeau et l'opposition à la mesure d'audience. */
export const CLE_CHOIX_COOKIES = "gleba-cookie-consent"
export const EVENEMENT_CHOIX_COOKIES = "gleba-cookie-consent-change"

export function lireChoixCookies(): Record<string, unknown> | null {
  const choix: unknown = JSON.parse(localStorage.getItem(CLE_CHOIX_COOKIES) || "null")
  return choix && typeof choix === "object" && !Array.isArray(choix)
    ? choix as Record<string, unknown>
    : null
}

/**
 * Texte du bandeau sur lequel porte l'accord à la mesure détaillée. Un accord
 * donné sur un autre texte ne vaut pas pour celui-ci : le visiteur reste compté
 * sans numéro, comme il l'avait accepté.
 */
export const ACCORD_MESURE = "2026-12-22"
/**
 * Trois ans, puis le choix est redemandé. Durée décidée par l'éditeur le
 * 2026-12-22 ; la CNIL conseille six mois, à apprécier au cas par cas
 * (délibération 2020-092). La page /confidentialite et le bandeau l'annoncent.
 */
export const DUREE_CHOIX_MS = 3 * 365 * 24 * 60 * 60 * 1000
export const CLE_VISITEUR_MESURE = "gleba-mesure-visiteur"

/** Accord en cours à la mesure détaillée : jamais supposé, jamais déduit d'un ancien choix. */
export function mesureDetailleeAcceptee(): boolean {
  try {
    const choix = lireChoixCookies()
    if (choix?.analytics !== true || choix.mesure !== ACCORD_MESURE) return false
    const age = Date.now() - new Date(String(choix.date)).getTime()
    return age >= 0 && age <= DUREE_CHOIX_MS
  } catch {
    return false
  }
}

/** Numéro tiré au hasard, écrit seulement après accord ; null s'il ne peut pas être gardé. */
export function visiteurMesure(): string | null {
  if (!mesureDetailleeAcceptee()) return null
  try {
    const connu = localStorage.getItem(CLE_VISITEUR_MESURE)
    if (connu) return connu
    localStorage.setItem(CLE_VISITEUR_MESURE, crypto.randomUUID())
    return localStorage.getItem(CLE_VISITEUR_MESURE)
  } catch {
    return null
  }
}

export function mesureAudienceRefusee(): boolean {
  try {
    return lireChoixCookies()?.analytics === false
  } catch {
    // Stockage inaccessible ou illisible : ne pas risquer d'ignorer un refus.
    return true
  }
}

export function enregistrerChoixCookies(choix: Record<string, unknown>): void {
  // Un nouveau choix, quel qu'il soit, efface le numéro : il ne survit ni à un
  // refus, ni à la durée de l'accord qui l'a permis.
  localStorage.removeItem(CLE_VISITEUR_MESURE)
  localStorage.setItem(CLE_CHOIX_COOKIES, JSON.stringify(choix))
  window.dispatchEvent(new Event(EVENEMENT_CHOIX_COOKIES))
}

/**
 * Rouvre le bandeau pour revoir un choix déjà enregistré. Sans ce moyen, un
 * accord donné ne pouvait plus être retiré (équipe debug, D172), alors que le
 * retrait doit rester aussi simple que l'accord.
 */
export const EVENEMENT_ROUVRIR_BANDEAU = "gleba-cookie-banner-open"

export function rouvrirBandeauCookies(): void {
  window.dispatchEvent(new Event(EVENEMENT_ROUVRIR_BANDEAU))
}
