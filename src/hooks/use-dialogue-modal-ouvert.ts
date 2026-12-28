"use client"

import * as React from "react"

/** Une fenêtre modale est ouverte : elle verrouille le défilement et rend le reste de la page inerte. */
export function dialogueModalOuvert(): boolean {
  if (typeof document === "undefined" || !document.body) return false
  return document.body.hasAttribute("data-scroll-locked") || document.body.style.pointerEvents === "none"
}

/**
 * Un élément flottant posé hors de la fenêtre modale reste visible mais ne
 * reçoit plus les gestes : ils traversent et atteignent ce qu'il cache
 * (« Tout accepter » validait le panier, signalement du 2026-12-27). Il se
 * retire tant que la fenêtre est ouverte.
 */
export function useDialogueModalOuvert(): boolean {
  const [ouvert, setOuvert] = React.useState(false)
  React.useEffect(() => {
    if (typeof MutationObserver === "undefined" || !document.body) return
    const lire = () => setOuvert(dialogueModalOuvert())
    lire()
    const observateur = new MutationObserver(lire)
    observateur.observe(document.body, { attributes: true, attributeFilter: ["style", "data-scroll-locked"] })
    return () => observateur.disconnect()
  }, [])
  return ouvert
}
