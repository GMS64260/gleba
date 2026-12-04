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
import type { Feature, Geometry } from "geojson"
import { geometrieEditable } from "@/lib/geo-utils"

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
  const polygonRef = useRef<L.Polygon | null>(null)
  const isDraggingRef = useRef(false)
  const dragStartRef = useRef<L.LatLng | null>(null)

  const extractGeometry = useCallback(() => {
    const polygon = polygonRef.current
    if (!polygon) return null
    const geojson = polygon.toGeoJSON()
    return JSON.stringify(geojson.geometry)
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

    let geoObj: Geometry
    try {
      // D399 — une parcelle du cadastre (MultiPolygon à une composante) s'édite
      // comme le polygone qu'elle est ; à plusieurs composantes, on renonce
      // proprement au lieu de planter l'écran.
      const lue = JSON.parse(geometry) as Geometry
      const editable = geometrieEditable(lue)
      if (editable) geoObj = editable
      // Le déplacement sait translater plusieurs contours : seul le mode
      // « Sommets » renonce.
      else if (mode === "move") geoObj = lue
      else {
        console.warn("EditingTools: géométrie à plusieurs contours, non éditable ici")
        onCancel()
        return
      }
    } catch {
      console.error("EditingTools: géométrie invalide")
      onCancel()
      return
    }

    const fg = new L.FeatureGroup()
    map.addLayer(fg)
    featureGroupRef.current = fg

    const color = couleur || "#16a34a"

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

    const layers = geoLayer.getLayers()
    if (layers.length === 0) {
      onCancel()
      return
    }

    const polygon = layers[0] as PolygoneEditable
    fg.addLayer(polygon)
    polygonRef.current = polygon
    let retirerEcouteurs: (() => void) | null = null

    if (mode === "vertices") {
      if (polygon.editing) {
        polygon.editing.enable()
      }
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

    const bounds = polygon.getBounds()
    if (bounds.isValid()) {
      map.fitBounds(bounds, { padding: [60, 60], maxZoom: 18 })
    }

    return () => {
      if (mode === "vertices" && polygon.editing) {
        polygon.editing.disable()
      }
      retirerEcouteurs?.()
      isDraggingRef.current = false
      map.dragging.enable()
      map.removeLayer(fg)
      featureGroupRef.current = null
      polygonRef.current = null
    }
  }, [map, isEditing, geometry, mode, couleur, onCancel])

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
