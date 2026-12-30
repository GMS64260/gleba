"use client"

import * as React from "react"

const Contexte = React.createContext<(cle: string, enCours: boolean) => void>(() => {})

/** Un formulaire dit à l'écran qui l'affiche qu'il porte une saisie : l'écran demande avant de le fermer. */
export function useSignalerSaisie(enCours: boolean) {
  const noter = React.useContext(Contexte), cle = React.useId()
  React.useEffect(() => {
    noter(cle, enCours)
    return () => noter(cle, false)
  }, [cle, enCours, noter])
}

/** Côté écran : une saisie est-elle en cours sous ce `Suivi` ? */
export function useSuiviDesSaisies() {
  const [cles, setCles] = React.useState<readonly string[]>([])
  const noter = React.useCallback((cle: string, enCours: boolean) => setCles((avant) =>
    avant.includes(cle) === enCours ? avant : enCours ? [...avant, cle] : avant.filter((c) => c !== cle)), [])
  return { enCours: cles.length > 0, noter }
}

export const SuiviDesSaisies = Contexte.Provider
