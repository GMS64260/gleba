"use client"

/**
 * Couche d'affichage des parcelles sur la carte
 * Rend chaque parcelle en tant que polygone GeoJSON avec interaction
 */

import { useMemo, useCallback } from "react"
import { GeoJSON, Tooltip, Marker } from "react-leaflet"
import L, { type Layer, type PathOptions, type LeafletMouseEvent } from "leaflet"
import type { Feature, Geometry } from "geojson"
import { direCheptel } from "@/lib/elevage/batiments"
import { formatNombre } from "@/lib/format-utils"

// Couleur par defaut pour les parcelles sans couleur definie
const DEFAULT_COULEUR = "#4ade80" // vert Tailwind green-400

/** Bétail présent sur une parcelle (renvoyé par /api/carte). */
export interface BetailParcelle {
  /** Sans les ruches, comptées à part. */
  totalTetes: number
  ruches?: number
  animauxIndividuels: number
  /** `duLot` : elle est dans un lot en cours, placée à part. */
  animaux: Array<{ id: number; nom: string | null; identifiant: string | null; espece: string; duLot?: boolean }>
  /** `presentes` : sans les bêtes du lot placées elles-mêmes sur une parcelle. */
  lots: Array<{ id: number; nom: string | null; espece: string; quantiteActuelle: number; presentes?: number; rucher?: boolean }>
  parEspece: Array<{ espece: string; count: number }>
}

export interface ParcelleGeoData {
  id: string
  nom: string
  geometry: string // GeoJSON string
  surface?: number | null
  commune?: string | null
  section?: string | null
  numero?: string | null
  usage?: string | null
  couleur?: string | null
  notes?: string | null
  typeSol?: string | null
  /** Activités de la parcelle (`COUCHES_ACTIVITE`), renvoyées par GET /api/carte. */
  couches?: string[] | null
  centroidLat?: number | null
  centroidLng?: number | null
  betail?: BetailParcelle | null
  /** Ce qui est rattaché à la parcelle sur le plan. */
  _count?: { planches: number; arbres: number; lotsAnimaux: number; objetsJardin: number }
}

/**
 * Pastille d'effectif, centrée sur la parcelle. `iconSize` absent, Leaflet pose
 * 12 × 12 px par défaut : le texte débordait d'un petit rond, illisible.
 */
export function pastilleCheptel(nom: string, effectif: string): L.DivIcon {
  const cadre = document.createElement("div")
  // Marge transparente : une cible qu'on touche du doigt.
  cadre.className = "absolute -translate-x-1/2 -translate-y-1/2 p-2.5"
  const pastille = document.createElement("span")
  pastille.className = "block whitespace-nowrap rounded-full border-2 border-craie bg-ocre px-2.5 py-0.5 text-xs font-semibold tabular-nums text-white shadow-md"
  pastille.textContent = effectif
  const lecture = document.createElement("span")
  lecture.className = "sr-only"
  lecture.textContent = `${nom} : `
  cadre.append(lecture, pastille)
  return L.divIcon({ className: "", html: cadre, iconSize: undefined, iconAnchor: [0, 0] })
}

interface ParcelleLayerProps {
  parcelles: ParcelleGeoData[]
  onSelect?: (parcelle: ParcelleGeoData) => void
  /** ID de la parcelle en cours d'édition (masquée dans la couche) */
  editingId?: string | null
}

/**
 * Parse securise d'une string GeoJSON en objet Feature
 */
function parseGeometry(geometryStr: string): Geometry | null {
  try {
    const parsed = JSON.parse(geometryStr)
    return parsed as Geometry
  } catch {
    console.warn("Geometrie GeoJSON invalide:", geometryStr.slice(0, 100))
    return null
  }
}

/**
 * Composant interne pour une parcelle individuelle
 * Necessaire car react-leaflet GeoJSON ne se met pas a jour facilement
 */
function ParcelleFeature({
  parcelle,
  onSelect,
}: {
  parcelle: ParcelleGeoData
  onSelect?: (parcelle: ParcelleGeoData) => void
}) {
  const geometry = useMemo(
    () => parseGeometry(parcelle.geometry),
    [parcelle.geometry]
  )

  // Construction du GeoJSON Feature
  const feature = useMemo<Feature | null>(() => {
    if (!geometry) return null
    return {
      type: "Feature",
      properties: {
        id: parcelle.id,
        nom: parcelle.nom,
      },
      geometry,
    }
  }, [geometry, parcelle.id, parcelle.nom])

  // Style du polygone
  const style = useMemo<PathOptions>(
    () => ({
      color: parcelle.couleur || DEFAULT_COULEUR,
      weight: 2,
      opacity: 0.8,
      fillColor: parcelle.couleur || DEFAULT_COULEUR,
      fillOpacity: 0.25,
    }),
    [parcelle.couleur]
  )

  // Gestion des evenements sur chaque feature
  const onEachFeature = useCallback(
    (_feature: Feature, layer: Layer) => {
      // Effet de survol : augmenter l'opacite du remplissage
      layer.on({
        mouseover: (e: LeafletMouseEvent) => {
          const target = e.target
          target.setStyle({
            fillOpacity: 0.45,
            weight: 3,
          })
        },
        mouseout: (e: LeafletMouseEvent) => {
          const target = e.target
          target.setStyle({
            fillOpacity: 0.25,
            weight: 2,
          })
        },
        click: () => {
          if (onSelect) {
            onSelect(parcelle)
          }
        },
      })
    },
    [onSelect, parcelle]
  )

  // Bétail présent : résumé pour le survol + pastille d'effectif au centroïde,
  // affichée en permanence pour « voir son bétail » sans survoler (2026-07-21).
  const betail = parcelle.betail
  const effectif = betail ? direCheptel({ tetes: betail.totalTetes, ruches: betail.ruches ?? 0 }) : ""
  const betailResume = betail?.parEspece.map((e) => `${e.count} ${e.espece}`).join(", ") ?? ""
  const betailIcon = useMemo(() => (effectif ? pastilleCheptel(parcelle.nom, effectif) : null), [effectif, parcelle.nom])

  if (!feature) return null

  // Construction du texte du tooltip. `surface` est déjà en hectares
  // (schema : surface_ha) — l'ancienne division par 10000 affichait « 0.00 ha »
  // pour quasiment toutes les parcelles (audit 2026-07, #32).
  const tooltipContent =
    parcelle.nom +
    (parcelle.surface ? ` - ${formatNombre(parcelle.surface, 2)} ha` : "") +
    (effectif ? ` · ${effectif}` : "") +
    (betailResume ? ` (${betailResume})` : "")

  const hasCentroid =
    typeof parcelle.centroidLat === "number" && typeof parcelle.centroidLng === "number"

  return (
    <>
      <GeoJSON
        key={parcelle.id}
        data={feature}
        style={style}
        onEachFeature={onEachFeature}
      >
        <Tooltip sticky>{tooltipContent}</Tooltip>
      </GeoJSON>
      {hasCentroid && betailIcon && (
        <Marker
          position={[parcelle.centroidLat!, parcelle.centroidLng!]}
          icon={betailIcon}
          eventHandlers={{ click: () => onSelect?.(parcelle) }}
        >
          <Tooltip direction="top">{`${parcelle.nom} · ${betailResume || effectif}`}</Tooltip>
        </Marker>
      )}
    </>
  )
}

export default function ParcelleLayer({
  parcelles,
  onSelect,
  editingId,
}: ParcelleLayerProps) {
  if (!parcelles || parcelles.length === 0) return null

  return (
    <>
      {parcelles
        .filter((p) => p.id !== editingId)
        .map((parcelle) => (
          <ParcelleFeature
            key={parcelle.id}
            parcelle={parcelle}
            onSelect={onSelect}
          />
        ))}
    </>
  )
}
