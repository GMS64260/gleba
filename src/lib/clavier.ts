import type { KeyboardEvent } from "react"

/**
 * Entrée ou Espace déclenche l'action, comme un clic. Une touche frappée dans un
 * bouton, un champ ou un lien intérieur reste à cet élément.
 */
export function surActivation(action: () => void) {
  return (e: KeyboardEvent<HTMLElement>) => {
    if (e.target !== e.currentTarget || (e.key !== "Enter" && e.key !== " ")) return
    e.preventDefault()
    action()
  }
}

/**
 * Rend utilisable au clavier un élément cliquable qui ne peut pas être un vrai
 * `<button>` (carte, en-tête, zone de dépôt). Un `<div onClick>` seul ne reçoit
 * jamais le focus : sans souris, l'action n'existe pas (FB-37MBXB, D323).
 * À étaler sur l'élément, avec un `aria-label` si son texte ne dit pas le geste.
 */
export function actionnable(action: () => void) {
  return {
    role: "button" as const,
    tabIndex: 0,
    onClick: () => action(),
    onKeyDown: surActivation(action),
  }
}

/** Amène à l'écran le champ qu'un refus désigne, et y place le curseur. */
export function amenerAuChamp(id: string) {
  const champ = document.getElementById(id)
  champ?.focus({ preventScroll: true })
  champ?.scrollIntoView?.({ block: "center" })
}

/** Contour de focus dessiné à l'intérieur : visible même dans une zone qui coupe ce qui dépasse. */
export const FOCUS_INTERIEUR =
  "focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-slate-900"
