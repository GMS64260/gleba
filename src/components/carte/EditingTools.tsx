"use client"

/**
 * Outils d'édition de parcelle existante sur la carte.
 * Utilise Leaflet.Draw en mode programmatique pour éditer les sommets
 * et permettre le déplacement (drag) du polygone.
 */

import { useEffect, useRef, useCallback } from "react"
import { useMap } from "react-leaflet"
import L from "leaflet"
import "leaflet-draw"
import type { Feature, Geometry, Polygon } from "geojson"
import { contoursEditables, geometrieEditable, recomposerContours } from "@/lib/geo-utils"

/**
 * Polygone Leaflet enrichi par Leaflet.Draw : `editing` est le handler
 * d'édition des sommets, `_path` le nœud SVG interne (curseur de drag).
 */
type PolygoneEditable = L.Polygon & {
  editing?: { enable(): void; disable(): void }
  _path?: HTMLElement
}

interface EditingToolsProps {
  isEditing: boolean
  mode: "vertices" | "move"
  geometry: string | null
  couleur?: string | null
  onEditComplete: (geojson: string) => void
  onCancel: () => void
}

export default function EditingTools({
  isEditing,
  mode,
  geometry,
  couleur,
  onEditComplete,
  onCancel,
}: EditingToolsProps) {
  const map = useMap()
  const featureGroupRef = useRef<L.FeatureGroup | null>(null)
  // Un polygone, sauf en mode « Sommets » sur une parcelle à plusieurs
  // contours : un polygone éditable par contour.
  const polygonsRef = useRef<L.Polygon[]>([])
  // L'appelant peut passer une fonction recréée à chaque rendu (formulaire de
  // parcelle) : lue par référence, elle ne relance pas l'effet d'édition, qui
  // remettait sinon les sommets déplacés à leur place d'origine à chaque frappe.
  const onCancelRef = useRef(onCancel)
  useEffect(() => {
    onCancelRef.current = onCancel
  }, [onCancel])
  const isDraggingRef = useRef(false)
  const dragStartRef = useRef<L.LatLng | null>(null)

  const extractGeometry = useCallback(() => {
    const polygones = polygonsRef.current
    if (polygones.length === 0) return null
    if (polygones.length === 1) return JSON.stringify(polygones[0].toGeoJSON().geometry)
    // Plusieurs contours édités séparément : la parcelle reste un MultiPolygon.
    const contours = polygones
      .map((p) => p.toGeoJSON().geometry)
      .filter((g): g is Polygon => g.type === "Polygon")
      .map((g) => ({ coordinates: g.coordinates as number[][][] }))
    const recomposee = recomposerContours(contours)
    return recomposee ? JSON.stringify(recomposee) : null
  }, [])

  // Event custom pour confirmer l'édition depuis le parent
  useEffect(() => {
    if (!map || !isEditing) return

    const handler = () => {
      const newGeometry = extractGeometry()
      if (newGeometry) {
        onEditComplete(newGeometry)
      }
    }

    map.on("editing:confirm", handler)
    return () => {
      map.off("editing:confirm", handler)
    }
  }, [map, isEditing, extractGeometry, onEditComplete])

  // Setup et teardown du mode édition
  useEffect(() => {
    if (!map || !isEditing || !geometry) return

    let geoObjs: Geometry[]
    try {
      // D399 — une parcelle du cadastre (MultiPolygon à une composante) s'édite
      // comme le polygone qu'elle est. À plusieurs composantes, l'éditeur de
      // sommets de Leaflet.Draw plantait : chaque contour devient un polygone
      // éditable à part, recomposés à la confirmation.
      const lue = JSON.parse(geometry) as Geometry
      const editable = geometrieEditable(lue)
      if (editable) geoObjs = [editable]
      // Le déplacement translate tous les contours d'un seul geste.
      else if (mode === "move") geoObjs = [lue]
      else {
        const contours = contoursEditables(lue)
        if (!contours) {
          console.error("EditingTools: géométrie non éditable")
          onCancelRef.current()
          return
        }
        geoObjs = contours
      }
    } catch {
      console.error("EditingTools: géométrie invalide")
      onCancelRef.current()
      return
    }

    const fg = new L.FeatureGroup()
    map.addLayer(fg)
    featureGroupRef.current = fg

    const color = couleur || "#16a34a"

    const polygones: PolygoneEditable[] = []
    for (const geoObj of geoObjs) {
      const feature: Feature = { type: "Feature", properties: {}, geometry: geoObj }
      const geoLayer = L.geoJSON(
        feature,
        {
          style: {
            color: "#2563eb",
            weight: 3,
            fillColor: color,
            fillOpacity: 0.3,
            dashArray: mode === "move" ? "8 4" : undefined,
          },
        }
      )
      const couche = geoLayer.getLayers()[0] as PolygoneEditable | undefined
      if (couche) polygones.push(couche)
    }

    if (polygones.length !== geoObjs.length) {
      map.removeLayer(fg)
      featureGroupRef.current = null
      onCancelRef.current()
      return
    }

    for (const p of polygones) fg.addLayer(p)
    polygonsRef.current = polygones
    // Le déplacement ne manie qu'un polygone (tous les contours ensemble).
    const polygon = polygones[0]
    let retirerEcouteurs: (() => void) | null = null

    if (mode === "vertices") {
      for (const p of polygones) p.editing?.enable()
    } else if (mode === "move") {
      // D398 — événements de pointeur (souris, doigt, stylet) posés sur le
      // tracé : avec les seuls événements souris de Leaflet, le déplacement
      // au doigt faisait glisser la carte, jamais la parcelle.
      const el = polygon._path
      if (el) {
        el.style.cursor = "grab"
        el.style.touchAction = "none"

        // Un seul pointeur déplace la parcelle : un second doigt (pincement)
        // ou un autre bouton de souris ne reprend pas le glissement en cours.
        let pointeurSuivi: number | null = null
        const onPointerDown = (e: PointerEvent) => {
          if (pointeurSuivi !== null || (e.pointerType === "mouse" && e.button !== 0)) return
          pointeurSuivi = e.pointerId
          e.stopPropagation()
          e.preventDefault()
          isDraggingRef.current = true
          dragStartRef.current = map.mouseEventToLatLng(e)
          map.dragging.disable()
          el.style.cursor = "grabbing"
          try { el.setPointerCapture(e.pointerId) } catch { /* pointeur déjà relâché */ }
        }
        const onPointerMove = (e: PointerEvent) => {
          if (e.pointerId !== pointeurSuivi || !isDraggingRef.current || !dragStartRef.current) return
          e.preventDefault()
          const position = map.mouseEventToLatLng(e)
          const dlat = position.lat - dragStartRef.current.lat
          const dlng = position.lng - dragStartRef.current.lng
          const latlngs = polygon.getLatLngs() as L.LatLng[][] | L.LatLng[][][]
          polygon.setLatLngs(translateLatLngs(latlngs, dlat, dlng))
          dragStartRef.current = position
        }
        const onPointerUp = (e: PointerEvent) => {
          if (e.pointerId !== pointeurSuivi || !isDraggingRef.current) return
          pointeurSuivi = null
          isDraggingRef.current = false
          dragStartRef.current = null
          map.dragging.enable()
          el.style.cursor = "grab"
          try { el.releasePointerCapture(e.pointerId) } catch { /* capture déjà perdue */ }
        }
        el.addEventListener("pointerdown", onPointerDown)
        el.addEventListener("pointermove", onPointerMove)
        el.addEventListener("pointerup", onPointerUp)
        el.addEventListener("pointercancel", onPointerUp)
        retirerEcouteurs = () => {
          el.removeEventListener("pointerdown", onPointerDown)
          el.removeEventListener("pointermove", onPointerMove)
          el.removeEventListener("pointerup", onPointerUp)
          el.removeEventListener("pointercancel", onPointerUp)
        }
      }
    }

    const bounds = fg.getBounds()
    if (bounds.isValid()) {
      map.fitBounds(bounds, { padding: [60, 60], maxZoom: 18 })
    }

    return () => {
      if (mode === "vertices") {
        for (const p of polygones) p.editing?.disable()
      }
      retirerEcouteurs?.()
      isDraggingRef.current = false
      map.dragging.enable()
      map.removeLayer(fg)
      featureGroupRef.current = null
      polygonsRef.current = []
    }
  }, [map, isEditing, geometry, mode, couleur])

  return null
}

function translateLatLngs(
  latlngs: L.LatLng[] | L.LatLng[][] | L.LatLng[][][],
  dlat: number,
  dlng: number
): L.LatLng[] | L.LatLng[][] | L.LatLng[][][] {
  if (Array.isArray(latlngs[0]) && Array.isArray((latlngs[0] as L.LatLng[][])[0])) {
    return (latlngs as L.LatLng[][][]).map((ring) =>
      ring.map((segment) =>
        segment.map((ll) => L.latLng(ll.lat + dlat, ll.lng + dlng))
      )
    )
  } else if (Array.isArray(latlngs[0])) {
    return (latlngs as L.LatLng[][]).map((ring) =>
      ring.map((ll) => L.latLng(ll.lat + dlat, ll.lng + dlng))
    )
  } else {
    return (latlngs as L.LatLng[]).map((ll) =>
      L.latLng(ll.lat + dlat, ll.lng + dlng)
    )
  }
}
