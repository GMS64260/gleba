/**
 * Champ que nomme un libellé posé juste au-dessus de lui, sans `htmlFor`.
 *
 * Radix double ses listes et ses cases d'un champ natif caché (`aria-hidden`),
 * réservé à l'envoi du formulaire : il n'est jamais le champ visible.
 */
const CASES = 'input[type="checkbox"], input[type="radio"], button[role="checkbox"], button[role="switch"], button[role="radio"]'
export const CHAMPS_NOMMABLES = [
  'input:not([type="hidden"]):not([aria-hidden="true"])', 'select:not([aria-hidden="true"])', "textarea",
  'button[role="combobox"]', 'button[role="checkbox"]', 'button[role="switch"]', 'button[role="radio"]',
].join(", ")

/** Bouton d'aide (« ? ») posé à côté du libellé : il ne coupe pas la ligne. */
const AIDE = '[aria-label^="Aide"]'

function champParmi(bloc: Element): HTMLElement | null {
  const champs = bloc.matches(CHAMPS_NOMMABLES) ? [bloc] : [...bloc.querySelectorAll(CHAMPS_NOMMABLES)]
  const premier = champs[0] as (HTMLElement & { labels?: NodeListOf<HTMLLabelElement> | null }) | undefined
  if (!premier) return null
  // Un groupe de cases est nommé par son titre : le toucher ne coche pas la première.
  if (premier.matches(CASES) && (champs.length > 1 || premier.closest("table") || premier.hasAttribute("aria-label") || premier.hasAttribute("aria-labelledby"))) return null
  return premier
}

/** `null` : rien à relier (titre de section, groupe de boutons, champ déjà nommé par un autre libellé). */
export function champDuLibelle(libelle: HTMLLabelElement): HTMLElement | null {
  let depart: Element = libelle
  // Le libellé lui-même, puis la ligne qu'il partage avec une aide ou une précision.
  for (let niveau = 0; niveau < 2; niveau++) {
    for (let suivant = depart.nextElementSibling; suivant; suivant = suivant.nextElementSibling) {
      // Un autre libellé commence : le champ qui vient est le sien.
      if (suivant.matches("label") || suivant.querySelector("label")) return null
      const champ = champParmi(suivant)
      if (champ) return champ
      if (suivant.querySelector(CHAMPS_NOMMABLES)) return null
    }
    const ligne = depart.parentElement
    if (!ligne || ligne.matches('form, fieldset, section, [role="dialog"]') || ligne.querySelector(`button:not(${AIDE})`) || ligne.querySelectorAll("label").length > 1) return null
    depart = ligne
  }
  return null
}
