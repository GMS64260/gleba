"use client"

/**
 * Point d'entrée de la vue 3D : charge la scène react-three-fiber en dynamic
 * import `ssr: false`. three.js (~600 Ko) n'est ainsi jamais servi au SSR ni
 * inclus dans le bundle des autres pages — même isolation que l'éditeur 2D.
 */

import dynamic from "next/dynamic"
import * as React from "react"

import type { Allure } from "@/lib/elevage/allures"
import type { EauPlanche } from "@/lib/jardin/arrosage-plan"
import type { Garden3DData, Garden3DFond, Objet3D, Planche3D } from "./types"
import type { Visite, Zone } from "./visite"
import { webglDisponible } from "./webgl"

const Garden3DScene = dynamic(() => import("./Garden3DScene"), { ssr: false, loading: () => null })

/** Reste derrière la scène, transparente, jusqu'à sa première image. */
function Attente() {
  return (
    <div className="absolute inset-0 flex items-center justify-center bg-gradient-to-b from-sky-100 to-emerald-50">
      <div className="flex flex-col items-center gap-3 text-emerald-700">
        <div className="h-8 w-8 rounded-full border-2 border-emerald-300 border-t-emerald-600 motion-safe:animate-spin" />
        <p className="text-sm font-medium">Chargement de la vue 3D…</p>
      </div>
    </div>
  )
}

export interface Garden3DViewProps {
  data: Garden3DData
  /** Manque d'eau par planche ; absent, la scène ne montre rien de l'arrosage. */
  eau?: ReadonlyMap<string, EauPlanche>
  fond?: Garden3DFond | null
  autoRotate?: boolean
  heureSolaire?: number
  voirContacts?: boolean
  showLabels?: boolean
  selectedPlancheId?: string | null
  /** Planches à montrer d'un contour, même de loin. */
  reperees?: ReadonlySet<string>
  /** Survol d'une planche nue : ce que la date affichée permet d'en dire. */
  direPlancheNue?: (plancheId: string) => string
  onSelectPlanche?: (planche: Planche3D) => void
  /** Serre, tunnel ou bâtiment montré en coupe. */
  visite?: Visite | null
  /** Clic sur une serre, un tunnel ou un bâtiment, ailleurs que sur ses planches. */
  onVisite?: (objet: Objet3D) => void
  /** Bêtes logées dans chaque ouvrage (`Objet3D.id`), visibles quand il est ouvert. */
  betes?: ReadonlyMap<number, readonly Allure[]>
  /** Combien de ces bêtes la scène dessine : la place peut manquer. */
  onCompte?: (id: number, dessinees: number) => void
  /** Ce que les panneaux posés sur la scène en laissent voir, lu quand la caméra part. */
  zoneLibre?: () => Zone
  bandeaux?: number
  /** Appelé quand l'appareil ne peut pas dessiner la scène (FB-RDWXH6). */
  onIndisponible?: () => void
}

export function Garden3DView({ onIndisponible, ...props }: Garden3DViewProps) {
  const [disponible, setDisponible] = React.useState(false)
  const [dessinee, setDessinee] = React.useState(false)
  const prevenir = React.useRef(onIndisponible)
  React.useEffect(() => {
    if (webglDisponible()) setDisponible(true)
    else prevenir.current?.()
  }, [])
  return (
    <div className="relative h-full w-full">
      {disponible && !dessinee && <Attente />}
      {disponible && <div className="relative h-full w-full"><Garden3DScene {...props} onReady={() => setDessinee(true)} /></div>}
    </div>
  )
}

export type { Garden3DData, Garden3DFond, Objet3D, Planche3D, Culture3D } from "./types"
