"use client"

/**
 * Bouton de geolocalisation pour la carte
 * Centre la carte sur la position GPS de l'utilisateur
 */

import { useState, useCallback, useEffect, useRef } from "react"
import { useMap } from "react-leaflet"
import L from "leaflet"
import { Crosshair, Loader2 } from "lucide-react"
import { alertDialog } from "@/lib/global-dialog"

const GEOLOC_ZOOM = 16

export default function GeolocateControl() {
  const map = useMap()
  const [loading, setLoading] = useState(false)
  // Repère affiché et son minuteur, en références : le minuteur d'un ancien
  // repère vidait l'état du suivant, qui restait alors sur la carte à côté du
  // nouveau (équipe debug, D257).
  const markerRef = useRef<L.Marker | null>(null)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => () => {
    if (timerRef.current) clearTimeout(timerRef.current)
    markerRef.current?.remove()
    markerRef.current = null
  }, [])

  const handleGeolocate = useCallback(async () => {
    if (!navigator.geolocation) {
      await alertDialog("La géolocalisation n'est pas prise en charge par votre navigateur.")
      return
    }

    setLoading(true)

    navigator.geolocation.getCurrentPosition(
      (position) => {
        const { latitude, longitude } = position.coords
        const latlng: L.LatLngExpression = [latitude, longitude]

        // Centrer la carte sur la position
        map.setView(latlng, GEOLOC_ZOOM)

        // Supprimer l'ancien marqueur s'il existe
        if (timerRef.current) clearTimeout(timerRef.current)
        markerRef.current?.remove()

        // Ajouter un marqueur temporaire a la position
        // La bulle ne recentre pas la carte (`autoPan: false`) : son recentrage
        // arrêtait l'animation du centrage et la carte restait près de la
        // position précédente (équipe debug, D179).
        const newMarker = L.marker(latlng)
          .addTo(map)
          .bindPopup("Vous êtes ici", { autoPan: false })
          .openPopup()

        // Supprimer le marqueur apres 10 secondes
        markerRef.current = newMarker
        timerRef.current = setTimeout(() => {
          newMarker.remove()
          if (markerRef.current === newMarker) markerRef.current = null
        }, 10000)

        setLoading(false)
      },
      (error) => {
        setLoading(false)
        let message = "Impossible de déterminer votre position."
        switch (error.code) {
          case error.PERMISSION_DENIED:
            message = "Accès à la géolocalisation refusé."
            break
          case error.POSITION_UNAVAILABLE:
            message = "Position indisponible."
            break
          case error.TIMEOUT:
            message = "Délai de geolocalisation depasse."
            break
        }
        void alertDialog(message)
      },
      {
        enableHighAccuracy: true,
        timeout: 10000,
        maximumAge: 60000,
      }
    )
  }, [map])

  // bottom-20 : la bulle de l'assistant (48 px, à 1 rem du bas de la carte) est
  // peinte au-dessus de la carte et recouvrait ce bouton, dont le tap ouvrait
  // l'assistant (FB-T1CA7P).
  return (
    <div className="absolute bottom-20 right-3 z-[1000]">
      <button
        type="button"
        onClick={handleGeolocate}
        disabled={loading}
        className="flex h-10 w-10 items-center justify-center rounded-full bg-white shadow-lg border border-slate-200 hover:bg-slate-50 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
        title="Centrer sur ma position"
      >
        {loading ? (
          <Loader2 className="h-5 w-5 text-slate-600 animate-spin" />
        ) : (
          <Crosshair className="h-5 w-5 text-slate-600" />
        )}
      </button>
    </div>
  )
}
