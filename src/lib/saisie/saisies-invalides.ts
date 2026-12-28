/**
 * Un jour laissé à moitié écrit (« 12/__/2026 »), ou vidé alors que
 * l'enregistrement en a besoin. Le champ rend `""` dans les deux cas : l'écran
 * envoyait « pas de date » et le serveur mettait aujourd'hui, sans rien dire
 * (signalement du 2026-12-27).
 */
const jourManquant = (champ: HTMLInputElement) =>
  champ.type === 'date' && (champ.validity?.badInput === true || (champ.required && champ.value === ''))

const premier = (zone: ParentNode, enDefaut: (champ: HTMLInputElement) => boolean) =>
  [...zone.querySelectorAll('input')].find((champ) => !champ.disabled && (champ.checkVisibility?.() ?? true) && enDefaut(champ))

function montrer(champ: HTMLInputElement) {
  champ.focus()
  if (champ.validity?.valid === false) champ.reportValidity()
}

/**
 * Refuse d'enregistrer tant qu'un champ visible est signalé invalide.
 *
 * Hors d'un `<form>`, rien n'arrêtait l'envoi : « 950,5. » était souligné en
 * rouge, transmis vide, et la valeur enregistrée disparaissait sous un message
 * de succès (signalement du 2026-12-27). À appeler en tête du geste
 * d'enregistrement : le champ fautif prend le focus et dit pourquoi.
 */
export function saisieInvalide(conteneur?: ParentNode | null): boolean {
  if (typeof document === 'undefined') return false
  const dialogues = document.querySelectorAll('[role="dialog"]:not([data-bandeau]), [role="alertdialog"]')
  const zone = conteneur ?? dialogues[dialogues.length - 1] ?? document
  const fautif = premier(zone, (champ) => champ.getAttribute('aria-invalid') === 'true' || jourManquant(champ))
  if (!fautif) return false
  montrer(fautif)
  return true
}

let installe = false

/**
 * Même refus dans les formulaires `noValidate`, que le navigateur ne contrôle
 * pas. En capture sur le document : avant le `onSubmit` de l'écran.
 */
export function installerRefusDesJoursIncomplets() {
  if (installe || typeof document === 'undefined') return
  installe = true
  document.addEventListener('submit', (envoi) => {
    const formulaire = envoi.target
    if (!(formulaire instanceof HTMLFormElement) || !formulaire.noValidate) return
    const fautif = premier(formulaire, jourManquant)
    if (!fautif) return
    envoi.preventDefault()
    envoi.stopPropagation()
    montrer(fautif)
  }, true)
}
