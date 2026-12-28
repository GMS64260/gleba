"use client"

import * as React from "react"

/**
 * Amène l'onglet actif (`aria-current="page"`) dans la partie visible de sa barre
 * défilante (`data-onglets-defilants`).
 *
 * Arrivé par un lien ou par le retour du navigateur, « Santé » s'ouvrait avec une
 * barre calée sur « Calendrier » : sur un téléphone, l'onglet de la page restait
 * hors écran (signalement du 2026-12-27). Seule la barre défile, jamais la page :
 * `scrollIntoView` déplacerait aussi l'écran.
 */
export function useOngletVisible(conteneur: React.RefObject<HTMLElement | null>, cle: string) {
  React.useEffect(() => {
    const racine = conteneur.current
    if (!racine) return
    for (const onglet of racine.querySelectorAll<HTMLElement>('[aria-current="page"]')) {
      const barre = onglet.closest<HTMLElement>("[data-onglets-defilants]")
      if (!barre || barre.scrollWidth <= barre.clientWidth) continue
      const cadre = barre.getBoundingClientRect()
      const place = onglet.getBoundingClientRect()
      if (place.left >= cadre.left && place.right <= cadre.right) continue
      barre.scrollLeft += place.left + place.width / 2 - (cadre.left + cadre.width / 2)
    }
  }, [conteneur, cle])
}
