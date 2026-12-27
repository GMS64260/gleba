"use client"

import * as React from "react"

import type { Garden3DFond } from "@/components/garden/garden3d"
import { useFondPlan } from "@/hooks/use-fond-plan"

/** Fond partagé avec le plan 2D, une fois connues les dimensions de son image. */
export function useFond3D(parcelleId: string | null) {
  const { fond, loading, erreur, recharger } = useFondPlan(parcelleId)
  const [fond3D, setFond3D] = React.useState<Garden3DFond | null>(null)
  const [indechiffrable, setIndechiffrable] = React.useState(false)
  React.useEffect(() => {
    setIndechiffrable(false)
    if (!fond) {
      setFond3D(null)
      return
    }
    let active = true
    const image = new Image()
    image.onload = () => {
      if (active) setFond3D({ ...fond, imageWidth: image.naturalWidth, imageHeight: image.naturalHeight })
    }
    image.onerror = () => {
      if (!active) return
      setFond3D(null)
      setIndechiffrable(true)
    }
    image.src = fond.image
    return () => {
      active = false
    }
  }, [fond])

  // Un fond illisible n'empêche pas la scène de s'ouvrir (FB-CFQ9I9), et une
  // nouvelle tentative ne referme pas une scène déjà ouverte.
  const attente = loading || (!!fond && !fond3D && !indechiffrable)
  const [traite, setTraite] = React.useState(false)
  React.useEffect(() => {
    if (!attente) setTraite(true)
  }, [attente])

  return { fond, fond3D, pret: !attente || traite, echec: !!erreur || indechiffrable, enLecture: loading, recharger }
}
