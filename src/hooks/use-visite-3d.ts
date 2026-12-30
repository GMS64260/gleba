"use client"

import * as React from "react"

import { estOuvrable, typeOuvrage, visiteDePlanche, type Visite } from "@/components/garden/garden3d/visite"
import type { Objet3D, Planche3D } from "@/components/garden/garden3d/types"
import { labelTypeObjet } from "@/lib/jardin/objets-plan"

const metres = (v: number) => v.toLocaleString("fr-FR", { maximumFractionDigits: 1 })

/** « Hangar », ou « Serre 8 × 12 m » quand rien d'autre ne la distingue. */
export const nommerOuvrage = (o: Objet3D) =>
  o.nom?.trim() || `${labelTypeObjet(typeOuvrage(o))} ${metres(o.largeur)}\u00a0×\u00a0${metres(o.longueur)}\u00a0m`

/** Serre, tunnel ou bâtiment que la vue 3D montre en coupe. */
export function useVisite3D(objets: readonly Objet3D[] | undefined) {
  const [visite, setVisite] = React.useState<Visite | null>(null)
  const ouvrages = React.useMemo(() => (objets ?? []).filter(estOuvrable)
    .sort((a, b) => nommerOuvrage(a).localeCompare(nommerOuvrage(b), "fr", { numeric: true })), [objets])
  const refermer = React.useCallback(() => setVisite(v => v && { objet: null, trajet: true }), [])
  return {
    visite,
    /** Ouvrages où l'on peut entrer, triés par nom. */
    ouvrages,
    /** Celui qui est ouvert. */
    ouvert: ouvrages.find(o => o.id === visite?.objet) ?? null,
    entrer: (o: Objet3D) => setVisite({ objet: o.id, trajet: true }),
    /**
     * Ouvre ce qui couvre la planche choisie ; en plein air, elle referme tout. Désignée dans
     * la scène, elle est sous les yeux : la vue ne bouge que si elle vient d'une liste.
     */
    montrer: (planche: Planche3D, surPlace = false) => setVisite(v => {
      const voulue = visiteDePlanche(planche, objets ?? [])
      if (!voulue) return v && { objet: null, trajet: !surPlace }
      return v && voulue.objet !== null && voulue.objet === v.objet ? v : voulue
    }),
    /** Tout se referme et la caméra revient d'où elle venait. */
    refermer,
  }
}
