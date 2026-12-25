"use client"

import * as React from "react"
import { rechercheDuPlan, type VuePlan } from "@/lib/jardin/url-plan"

/**
 * Safari refuse plus de 100 réécritures d'adresse en 30 secondes, et le curseur
 * change la date en rafale. Une seule écriture après ce silence : 85 au plus en
 * 30 secondes, quel que soit le rythme.
 */
export const PAUSE_ADRESSE_MS = 350

/**
 * Tient l'adresse à jour de ce que montre le plan (2D ou 3D), sans recharger la
 * page ni remplir l'historique : un rechargement, un favori ou un lien partagé
 * rouvre la même date. `immediat` écrit sans attendre un changement isolé
 * (saison choisie) ; `vue` nulle n'écrit rien.
 */
export function useAdressePlan(vue: VuePlan | null, immediat = false) {
  const jour = vue?.jour ?? null
  const aujourdhui = vue?.aujourdhui ?? false
  const arrosage = vue?.arrosage ?? false
  React.useEffect(() => {
    if (jour === null) return
    const ecrire = () => {
      const recherche = rechercheDuPlan(window.location.search, { jour, aujourdhui, arrosage })
      if (recherche !== null) window.history.replaceState(null, "", window.location.pathname + recherche)
    }
    if (immediat) {
      ecrire()
      return
    }
    const minuteur = setTimeout(ecrire, PAUSE_ADRESSE_MS)
    return () => clearTimeout(minuteur)
  }, [jour, aujourdhui, arrosage, immediat])
}
