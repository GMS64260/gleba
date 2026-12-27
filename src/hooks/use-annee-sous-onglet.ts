"use client"

import * as React from "react"

/**
 * Année d'un sous-onglet qui porte son propre sélecteur : elle suit celle de
 * l'en-tête du module, et le sélecteur local reste une surcharge, réalignée dès
 * que l'en-tête change.
 *
 * Sans cela l'onglet ouvrait l'année en cours sous un en-tête réglé sur une
 * autre : palmarès, fabrications et registre de la mauvaise année, et paie du
 * lait enregistrée sur la mauvaise année.
 */
export function useAnneeSousOnglet(anneeEntete: number | undefined, profondeur = 4) {
  const [annee, setAnnee] = React.useState(anneeEntete ?? new Date().getFullYear())
  React.useEffect(() => {
    if (anneeEntete != null) setAnnee(anneeEntete)
  }, [anneeEntete])
  const courante = new Date().getFullYear()
  // L'année affichée est toujours proposée, même plus ancienne que la plage.
  const annees = [...new Set([annee, ...Array.from({ length: profondeur }, (_, i) => courante - i)])].sort((a, b) => b - a)
  return { annee, setAnnee, annees }
}
