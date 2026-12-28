"use client"

import * as React from "react"
import { useAccesService } from "@/hooks/use-acces-service"
import { Button } from "@/components/ui/button"
import { confirmDialog } from "@/lib/global-dialog"
import {
  Radio,
  Trash2,
  Plus,
  Loader2,
  CheckCircle2,
  XCircle,
  ToggleLeft,
  ToggleRight,
} from "lucide-react"
import { ChampNombre } from "@/components/ui/champ-decimal"
import { usePeutEcrire } from "@/components/exploitation/ZoneSaisie"
import { Label } from "@/components/ui/label"

// ============================================================
// TYPES
// ============================================================

interface StationMeteo {
  id: string
  nom: string
  provider: string
  stationId: string
  lat: number | null
  lng: number | null
  active: boolean
  createdAt: string
}

// ============================================================
// COMPOSANT
// ============================================================

export function StationMeteoConfig(props: { onStationsChanged?: () => void } = {}) {
  const { acces } = useAccesService()
  if (!acces) return null
  return acces.meteo ? <StationMeteoConfigInterne {...props} /> : <p className="text-sm leading-6 text-ardoise">Les stations et services météo sont compris dans l’offre Complet.</p>
}
function StationMeteoConfigInterne({ onStationsChanged }: { onStationsChanged?: () => void }) {
  const peutEcrire = usePeutEcrire()
  const [stations, setStations] = React.useState<StationMeteo[]>([])
  const [loading, setLoading] = React.useState(true)
  const [showForm, setShowForm] = React.useState(false)
  const [saving, setSaving] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)

  // Formulaire
  const [nom, setNom] = React.useState("")
  const [provider, setProvider] = React.useState("ecowitt")
  const [stationId, setStationId] = React.useState("")
  const [apiKey, setApiKey] = React.useState("")
  const [appKey, setAppKey] = React.useState("")
  const [lat, setLat] = React.useState("")
  const [lng, setLng] = React.useState("")

  const [chargementEchoue, setChargementEchoue] = React.useState(false)

  // Charger les stations
  React.useEffect(() => {
    fetchStations()
  }, [])

  async function fetchStations() {
    try {
      setLoading(true)
      const res = await fetch("/api/meteo/station")
      if (!res.ok) throw new Error("chargement")
      const data = await res.json()
      setStations(data.data || [])
      setChargementEchoue(false)
    } catch {
      // Un échec n'est pas « aucune station » : on le dit, sans vider la liste.
      setChargementEchoue(true)
    } finally {
      setLoading(false)
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    setError(null)

    try {
      const res = await fetch("/api/meteo/station", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nom, provider, stationId, apiKey, appKey, lat, lng }),
      })

      if (!res.ok) {
        const data = await res.json().catch(() => null)
        throw new Error(data?.error || "Enregistrement impossible, réessayez dans un instant")
      }

      // Reset
      setNom("")
      setProvider("ecowitt")
      setStationId("")
      setApiKey("")
      setAppKey("")
      setLat("")
      setLng("")
      setShowForm(false)

      await fetchStations()
      onStationsChanged?.()
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Erreur lors de l’enregistrement")
    } finally {
      setSaving(false)
    }
  }

  async function handleDelete(id: string) {
    if (!(await confirmDialog("Supprimer cette station ?"))) return
    setError(null)
    try {
      const res = await fetch(`/api/meteo/station?id=${id}`, { method: "DELETE" })
      if (!res.ok) {
        const data = await res.json().catch(() => null)
        setError(data?.error || "Erreur lors de la suppression")
        return
      }
      await fetchStations()
      onStationsChanged?.()
    } catch {
      setError("Erreur réseau lors de la suppression")
    }
  }

  async function handleToggle(id: string, active: boolean) {
    setError(null)
    try {
      const res = await fetch("/api/meteo/station", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, active: !active }),
      })
      if (!res.ok) {
        const data = await res.json().catch(() => null)
        setError(data?.error || "Erreur lors de la mise à jour")
        return
      }
      await fetchStations()
      onStationsChanged?.()
    } catch {
      setError("Erreur réseau lors de la mise à jour")
    }
  }

  const providerLabels: Record<string, string> = {
    ecowitt: "Ecowitt",
    wunderground: "Weather Underground",
    netatmo: "Netatmo",
  }

  if (loading) {
    return (
      <div className="flex items-center gap-2 text-slate-400 py-4">
        <Loader2 className="h-4 w-4 animate-spin" />
        <span className="text-sm">Chargement des stations...</span>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-sm font-medium flex items-center gap-2">
            <Radio className="h-4 w-4 text-blue-500" />
            Stations météo personnelles
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Connectez votre station pour des données ultra-locales
          </p>
        </div>
        {peutEcrire && <Button variant="outline" size="sm" onClick={() => setShowForm(!showForm)}>
          <Plus className="h-3 w-3 mr-1" />
          Ajouter
        </Button>}
      </div>

      {/* Erreur visible en vue liste (le formulaire a son propre rendu) */}
      {error && !showForm && <p className="text-sm text-red-600">{error}</p>}

      {/* Liste des stations */}
      {stations.length > 0 ? (
        <div className="space-y-2">
          {stations.map((station) => (
            <div key={station.id} className="flex items-center justify-between p-3 border rounded-lg bg-white">
              <div className="flex items-center gap-3">
                {station.active ? (
                  <CheckCircle2 className="h-4 w-4 text-green-500" />
                ) : (
                  <XCircle className="h-4 w-4 text-slate-300" />
                )}
                <div>
                  <p className="text-sm font-medium">{station.nom}</p>
                  <p className="text-xs text-slate-400">
                    {providerLabels[station.provider] || station.provider} - {station.stationId}
                  </p>
                </div>
              </div>
              {peutEcrire && <div className="flex items-center gap-1">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => handleToggle(station.id, station.active)}
                  title={station.active ? "Désactiver" : "Activer"}
                  aria-label={`${station.active ? "Désactiver" : "Activer"} la station ${station.nom}`}
                >
                  {station.active ? (
                    <ToggleRight className="h-4 w-4 text-green-500" />
                  ) : (
                    <ToggleLeft className="h-4 w-4 text-slate-400" />
                  )}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => handleDelete(station.id)}
                  className="text-red-400 hover:text-red-600"
                  aria-label="Supprimer la station"
                  title="Supprimer la station"
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                </Button>
              </div>}
            </div>
          ))}
        </div>
      ) : (
        chargementEchoue ? (
          <p className="text-sm text-red-600 py-2" role="alert">
            Impossible de charger vos stations.{" "}
            <button type="button" className="underline" onClick={() => fetchStations()}>Réessayer</button>
          </p>
        ) : (
          <p className="text-sm text-slate-400 py-2">Aucune station configurée.</p>
        )
      )}

      {/* Formulaire d'ajout */}
      {peutEcrire && showForm && (
        <form onSubmit={handleSubmit} className="space-y-3 p-4 border rounded-lg bg-slate-50">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label className="text-xs font-medium text-slate-600">Nom</Label>
              <input
                type="text"
                value={nom}
                onChange={(e) => setNom(e.target.value)}
                placeholder="Ma station jardin"
                className="w-full mt-1 px-3 py-1.5 border rounded text-sm"
                required
              />
            </div>
            <div>
              <Label className="text-xs font-medium text-slate-600">Plateforme</Label>
              <select
                value={provider}
                onChange={(e) => setProvider(e.target.value)}
                className="w-full mt-1 px-3 py-1.5 border rounded text-sm"
              >
                <option value="ecowitt">Ecowitt</option>
                <option value="wunderground">Weather Underground</option>
              </select>
            </div>
          </div>

          <div>
            <Label className="text-xs font-medium text-slate-600">
              {provider === "ecowitt" ? "Adresse MAC de la station" : "ID de la station"}
            </Label>
            <input
              type="text"
              value={stationId}
              onChange={(e) => setStationId(e.target.value)}
              placeholder={provider === "ecowitt" ? "AA:BB:CC:DD:EE:FF" : "KFRYOUR001"}
              className="w-full mt-1 px-3 py-1.5 border rounded text-sm"
              required
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label className="text-xs font-medium text-slate-600">API Key</Label>
              <input
                type="password"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                className="w-full mt-1 px-3 py-1.5 border rounded text-sm"
                required
              />
            </div>
            {provider === "ecowitt" && (
              <div>
                <Label className="text-xs font-medium text-slate-600">Application Key</Label>
                <input
                  type="password"
                  value={appKey}
                  onChange={(e) => setAppKey(e.target.value)}
                  className="w-full mt-1 px-3 py-1.5 border rounded text-sm"
                  required
                />
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label className="text-xs font-medium text-slate-600">Latitude (optionnel)</Label>
              <ChampNombre negatif brut
                step="any"
                value={lat}
                onChange={(e) => setLat(e.target.value)}
                placeholder="48.8566"
                className="w-full mt-1 px-3 py-1.5 border rounded text-sm"
              />
            </div>
            <div>
              <Label className="text-xs font-medium text-slate-600">Longitude (optionnel)</Label>
              <ChampNombre negatif brut
                step="any"
                value={lng}
                onChange={(e) => setLng(e.target.value)}
                placeholder="2.3522"
                className="w-full mt-1 px-3 py-1.5 border rounded text-sm"
              />
            </div>
          </div>

          {error && <p className="text-xs text-red-500">{error}</p>}

          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" size="sm" onClick={() => setShowForm(false)}>
              Annuler
            </Button>
            <Button type="submit" size="sm" disabled={saving}>
              {saving ? <Loader2 className="h-3 w-3 animate-spin mr-1" /> : null}
              Enregistrer
            </Button>
          </div>
        </form>
      )}

      {/* Info providers */}
      <div className="text-[10px] text-slate-400 leading-relaxed">
        <p><strong>Ecowitt</strong> : Clés API sur ecowitt.net/home/index → API → Get API/App Key</p>
        <p><strong>Weather Underground</strong> : Clé API sur wunderground.com → My Profile → API Keys</p>
        <p>La connexion est testée avant enregistrement. Une seule station est active pour toute l&apos;exploitation.</p>
      </div>
    </div>
  )
}
