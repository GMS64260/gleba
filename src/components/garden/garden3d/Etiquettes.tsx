"use client"

import * as React from "react"
import { useFrame, useThree } from "@react-three/fiber"
import { Html } from "@react-three/drei"
import * as THREE from "three"

import type { Planche3D } from "./types"
import { etiquettesLisibles, type BoiteEtiquette } from "./chevauchements"
import { SOL } from "./Sol"

const HAUTEUR = SOL + 0.6

// Masquée tant que sa place n'est pas calculée ; la visibilité est ensuite
// écrite directement dans le DOM, sans nouveau rendu React.
const STYLE: React.CSSProperties = {
  visibility: "hidden",
  whiteSpace: "nowrap",
  background: "rgba(255,255,255,0.92)",
  color: "#1f2a24",
  font: "600 13px system-ui, sans-serif",
  padding: "3px 9px",
  borderRadius: 999,
  boxShadow: "0 1px 4px rgba(0,0,0,0.25)",
}

/** Noms des cultures au-dessus des planches, sans superposition (FB-9IASDD). */
export function Etiquettes({ planches, cx, cz, survolId, selectionId }: {
  planches: Planche3D[]
  cx: number
  cz: number
  survolId: string | null
  selectionId: string | null
}) {
  const invalidate = useThree(state => state.invalidate)
  const elements = React.useRef(new Map<string, HTMLDivElement>())
  const visibles = React.useRef<Set<string>>(new Set())
  const aRecalculer = React.useRef(true)
  const vue = React.useRef({ camera: new THREE.Matrix4(), projection: new THREE.Matrix4(), largeur: 0, hauteur: 0 })

  const etiquettes = React.useMemo(() => planches.flatMap(p => {
    const noms = [...new Set(p.cultures.filter(c => c.croissance > 0).map(c => c.espece?.nom).filter(Boolean))]
    if (!noms.length) return []
    return [{
      id: p.id,
      texte: noms.slice(0, 2).join(" · ") + (noms.length > 2 ? ` +${noms.length - 2}` : ""),
      x: (p.posX ?? 0) + Math.max(0.01, p.largeur ?? 1) / 2,
      z: (p.posY ?? 0) + Math.max(0.01, p.longueur ?? 1) / 2,
    }]
  }), [planches])
  // Le détail au survol remplace l'étiquette, sauf celle de la planche sélectionnée.
  const affichees = etiquettes.filter(e => e.id !== survolId || e.id === selectionId)

  React.useEffect(() => {
    aRecalculer.current = true
    invalidate()
  }, [etiquettes, survolId, selectionId, cx, cz, invalidate])

  const inscrire = React.useCallback((id: string, element: HTMLDivElement | null) => {
    if (element) elements.current.set(id, element)
    else elements.current.delete(id)
    aRecalculer.current = true
    invalidate()
  }, [invalidate])

  useFrame(({ camera, size }) => {
    camera.updateMatrixWorld()
    const v = vue.current
    if (!aRecalculer.current && v.largeur === size.width && v.hauteur === size.height
      && v.camera.equals(camera.matrixWorld) && v.projection.equals(camera.projectionMatrix)) return
    aRecalculer.current = false
    v.camera.copy(camera.matrixWorld)
    v.projection.copy(camera.projectionMatrix)
    v.largeur = size.width
    v.hauteur = size.height

    const point = new THREE.Vector3()
    const boites: BoiteEtiquette[] = []
    for (const { id, texte, x, z } of affichees) {
      const element = elements.current.get(id)
      if (!element) continue
      point.set(x - cx, HAUTEUR, z - cz)
      const distance = point.distanceTo(camera.position)
      point.project(camera)
      if (point.z > 1) continue
      boites.push({
        id, distance,
        x: (point.x + 1) / 2 * size.width,
        y: (1 - point.y) / 2 * size.height,
        // Taille nulle tant que l'élément sort d'un masquage : l'estimer.
        largeur: element.offsetWidth || texte.length * 7.5 + 18,
        hauteur: element.offsetHeight || 22,
      })
    }
    visibles.current = etiquettesLisibles(boites, selectionId, visibles.current)
    elements.current.forEach((element, id) => {
      element.style.visibility = visibles.current.has(id) ? "visible" : "hidden"
    })
  })

  return (
    <>
      {affichees.map(({ id, texte, x, z }) => (
        <Html key={id} position={[x, HAUTEUR, z]} center style={{ pointerEvents: "none" }}
          zIndexRange={id === selectionId ? [12, 11] : [10, 0]}>
          <Etiquette id={id} texte={texte} inscrire={inscrire} />
        </Html>
      ))}
    </>
  )
}

function Etiquette({ id, texte, inscrire }: {
  id: string
  texte: string
  inscrire: (id: string, element: HTMLDivElement | null) => void
}) {
  const ref = React.useCallback((element: HTMLDivElement | null) => inscrire(id, element), [id, inscrire])
  return <div ref={ref} style={STYLE}>{texte}</div>
}
