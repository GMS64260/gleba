"use client"

import * as React from "react"

/** Une saisie ouverte par un bouton qu'elle remplace : refermée, elle rend le focus à ce bouton. */
export function useSaisieRepliee() {
  const [ouverte, setOuverte] = React.useState(false)
  const bouton = React.useRef<HTMLButtonElement>(null)
  const ouvrir = React.useCallback(() => setOuverte(true), [])
  const fermer = React.useCallback(() => {
    setOuverte(false)
    requestAnimationFrame(() => bouton.current?.focus())
  }, [])
  return { ouverte, bouton, ouvrir, fermer }
}
