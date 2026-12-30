"use client"

import * as React from "react"

import { useChargement } from "@/hooks/use-chargement"
import type { ElevageDesBatiments } from "@/lib/elevage/batiments"

type Lecture = { elevage: ElevageDesBatiments | null; echec: boolean }

/** Au-delà, la vue 3D ouvre le bâtiment demandé sans savoir qui y loge. */
export const ATTENTE_MAX_MS = 4000

async function lire(signal: AbortSignal): Promise<Lecture> {
  try {
    const reponse = await fetch("/api/elevage/batiments", { signal })
    // Module fermé à ce membre, ou absent de la formule : la vue 3D reste celle d'un jardin.
    if (reponse.status === 401 || reponse.status === 403) return { elevage: null, echec: false }
    if (!reponse.ok) throw new Error(String(reponse.status))
    const { data } = await reponse.json()
    return { elevage: Array.isArray(data?.batiments) ? data : null, echec: false }
  } catch (erreur) {
    if (signal.aborted) throw erreur
    return { elevage: null, echec: true }
  }
}

/**
 * Animaux des bâtiments montrés par la vue 3D, relus quand la page passe au
 * lendemain. Ni cette relecture ni un nouvel essai ne vident ce qui est affiché.
 */
export function useElevageBatiments(actif: boolean, jour: string) {
  const dernier = React.useRef<ElevageDesBatiments | null>(null)
  const { donnees, recharger } = useChargement<Lecture>(actif ? "elevage-batiments" : null, async (signal) => {
    const lecture = await lire(signal)
    if (!lecture.echec) dernier.current = lecture.elevage
    return { ...lecture, elevage: dernier.current }
  })
  const jourLu = React.useRef(jour)
  React.useEffect(() => {
    if (jourLu.current === jour) return
    jourLu.current = jour
    void recharger()
  }, [jour, recharger])
  const [patiente, setPatiente] = React.useState(true)
  React.useEffect(() => {
    if (!actif) return
    const minuteur = setTimeout(() => setPatiente(false), ATTENTE_MAX_MS)
    return () => clearTimeout(minuteur)
  }, [actif])
  return { elevage: donnees?.elevage ?? null, echec: !!donnees?.echec, enAttente: actif && patiente && donnees === null, relire: recharger }
}
