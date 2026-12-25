"use client"

/**
 * Page Cartographie - Vue georeferencee des parcelles
 * Integre Leaflet avec fonds OSM/IGN, dessin de polygones,
 * import cadastral et gestion CRUD des parcelles.
 */

import { confirmDialog } from "@/lib/global-dialog"
import { useState, useEffect, useCallback, useRef, Suspense } from "react"
import Link from "next/link"
import { useSearchParams } from "next/navigation"
import dynamic from "next/dynamic"
import { ArrowLeft, Loader2, Map as MapIcon, PanelLeftClose, PanelLeftOpen } from "lucide-react"
import type L from "leaflet"

import { Button } from "@/components/ui/button"
import { useToast } from "@/hooks/use-toast"
import { MESSAGE_FICHE_NON_ENREGISTREE, envoyerFiche, joindreVersion, versionDe } from "@/hooks/use-version-fiche"
import type { ParcelleGeoData } from "@/components/carte/ParcelleLayer"
import { corpsCopieParcelle } from "@/lib/geo-duplication"
import type { CadastreResult } from "@/components/carte/CadastreSearch"

// Composants non-Leaflet : import statique
import ParcelleList from "@/components/carte/ParcelleList"
import BandeauLocalisationExemple, {
  type LocalisationExempleInfo,
} from "@/components/carte/BandeauLocalisationExemple"
import ParcellePanel from "@/components/carte/ParcellePanel"
import MapToolbar from "@/components/carte/MapToolbar"

// Composants Leaflet : imports dynamiques (pas de SSR)
const MapContainer = dynamic(
  () => import("@/components/carte/MapContainer"),
  {
    ssr: false,
    loading: () => (
      <div className="h-full w-full flex items-center justify-center bg-muted">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    ),
  }
)

const GeolocateControl = dynamic(
  () => import("@/components/carte/GeolocateControl"),
  { ssr: false }
)

const ParcelleLayer = dynamic(
  () => import("@/components/carte/ParcelleLayer"),
  { ssr: false }
)

const DrawingTools = dynamic(
  () => import("@/components/carte/DrawingTools"),
  { ssr: false }
)

const EditingTools = dynamic(
  () => import("@/components/carte/EditingTools"),
  { ssr: false }
)

const CadastreSearch = dynamic(
  () => import("@/components/carte/CadastreSearch"),
  { ssr: false }
)

function CartePageContent() {
  // -- State --
  const searchParams = useSearchParams()
  const usageFilter = searchParams.get("usage")
  const parcelleIdParam = searchParams.get("parcelle")
  const [parcelles, setParcelles] = useState<ParcelleGeoData[]>([])
  // Parcelle d'exemple restée à Paris alors que le compte a saisi du réel.
  const [localisationExemple, setLocalisationExemple] =
    useState<LocalisationExempleInfo | null>(null)
  const [selectedParcelle, setSelectedParcelle] = useState<ParcelleGeoData | null>(null)
  const [isDrawing, setIsDrawing] = useState(false)
  const [isCreating, setIsCreating] = useState(false)
  const [newGeometry, setNewGeometry] = useState<string | null>(null)
  const [showCadastre, setShowCadastre] = useState(false)
  const [showList, setShowList] = useState(true)
  const [mapRef, setMapRef] = useState<L.Map | null>(null)
  const [loading, setLoading] = useState(true)
  const [parcellesNonLues, setParcellesNonLues] = useState(false)
  const [didAutoFocus, setDidAutoFocus] = useState(false)
  // Edition de parcelle
  const [isEditing, setIsEditing] = useState(false)
  const [editMode, setEditMode] = useState<"vertices" | "move">("vertices")
  const [editingParcelle, setEditingParcelle] = useState<ParcelleGeoData | null>(null)

  const { toast } = useToast()

  // -- Chargement des parcelles --
  const fetchParcelles = useCallback(async () => {
    try {
      const res = await fetch("/api/carte")
      if (!res.ok) throw new Error("Erreur serveur")
      const data: ParcelleGeoData[] = await res.json()
      setParcelles(data)
      setParcellesNonLues(false)
    } catch {
      setParcellesNonLues(true)
      toast({
        title: "Erreur",
        description: "Impossible de charger les parcelles.",
        variant: "destructive",
      })
    } finally {
      setLoading(false)
    }
  }, [toast])

  useEffect(() => {
    fetchParcelles()
  }, [fetchParcelles])

  // Rappel de recalage : la parcelle d'exemple est géolocalisée à Paris et
  // pilote météo, pluie et nappe. Un échec ici n'empêche pas la carte de
  // fonctionner : on reste silencieux.
  useEffect(() => {
    let annule = false
    fetch("/api/carte/localisation-exemple")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: LocalisationExempleInfo | null) => {
        if (!annule && data && typeof data.surDecorExemple === "boolean") {
          setLocalisationExemple(data)
        }
      })
      .catch(() => {})
    return () => {
      annule = true
    }
  }, [parcelles])

  // -- Auto-focus sur parcelle par usage ou par ID --
  useEffect(() => {
    if (!mapRef || parcelles.length === 0 || didAutoFocus) return
    if (!usageFilter && !parcelleIdParam) return

    const target = parcelleIdParam
      ? parcelles.find(p => p.id === parcelleIdParam)
      : parcelles.find(p => p.usage === usageFilter)
    if (!target) return

    setDidAutoFocus(true)

    try {
      const geo = JSON.parse(target.geometry)
      const coords =
        geo.type === "MultiPolygon"
          ? geo.coordinates[0][0]
          : geo.coordinates[0]

      const latlngs = coords.map((c: [number, number]) => [c[1], c[0]] as [number, number])
      const bounds = (window as unknown as { L: typeof L }).L.latLngBounds(latlngs)
      // fitBounds et non flyToBounds : voir handleFlyTo (QA cmv2ek8t6).
      mapRef.fitBounds(bounds, { padding: [50, 50], maxZoom: 18 })
      setSelectedParcelle(target)
    } catch {
      console.warn("Impossible de parser la geometrie pour auto-focus")
    }
  }, [usageFilter, parcelleIdParam, mapRef, parcelles, didAutoFocus])

  // -- Selection --
  const handleSelect = useCallback((parcelle: ParcelleGeoData) => {
    // Fermer le mode creation si actif
    setIsCreating(false)
    setNewGeometry(null)
    setSelectedParcelle(parcelle)
    if (window.matchMedia('(max-width: 767px)').matches) setShowList(false)
  }, [])

  // -- Dessin --
  const handleDrawStart = useCallback(() => {
    // Fermer le panel et le cadastre avant de dessiner
    setSelectedParcelle(null)
    setIsCreating(false)
    setNewGeometry(null)
    setShowCadastre(false)
    setIsDrawing(true)
  }, [])

  const handleDrawComplete = useCallback((geojson: string) => {
    setNewGeometry(geojson)
    setIsCreating(true)
    setIsDrawing(false)
  }, [])

  const handleDrawCancel = useCallback(() => {
    setIsDrawing(false)
  }, [])

  // -- Sauvegarde (creation et edition) --
  const handleSave = useCallback(async (data: Partial<ParcelleGeoData>) => {
    try {
      if (isCreating && newGeometry) {
        // Creation
        const body = { ...data, geometry: newGeometry }
        const res = await fetch("/api/carte", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        })
        if (!res.ok) {
          const err = await res.json().catch(() => null)
          throw new Error(err?.error || "Erreur lors de la création")
        }
        toast({ title: "Parcelle créée", description: `"${data.nom}" a été ajoutée.` })
      } else if (selectedParcelle) {
        // Edition
        // Version de la parcelle telle que le panneau l'a ouverte : refus si elle a changé ailleurs.
        let versionLue = versionDe(selectedParcelle)
        const res = await envoyerFiche(
          { joindre: (corps: typeof data) => joindreVersion(corps, versionLue), adopter: (actuelle) => { versionLue = actuelle } },
          data,
          (corps) => fetch(`/api/carte/${selectedParcelle.id}`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(corps),
          }),
          confirmDialog,
        )
        if (!res) throw new Error(MESSAGE_FICHE_NON_ENREGISTREE)
        if (!res.ok) {
          const err = await res.json().catch(() => null)
          throw new Error(err?.error || "Erreur lors de la mise à jour")
        }
        toast({ title: "Parcelle modifiée", description: `"${data.nom}" a été mise à jour.` })
      }

      // Recharger et fermer le panel
      await fetchParcelles()
      setSelectedParcelle(null)
      setIsCreating(false)
      setNewGeometry(null)
    } catch (err) {
      const message = err instanceof Error ? err.message : "Erreur inconnue"
      toast({ title: "Erreur", description: message, variant: "destructive" })
    }
  }, [isCreating, newGeometry, selectedParcelle, fetchParcelles, toast])

  // -- Suppression --
  const handleDelete = useCallback(async (id: string) => {
    try {
      // Jamais en un clic : confirmation, puis seconde confirmation si le
      // serveur annonce des planches, arbres ou lots à détacher.
      const nom = parcelles.find((p) => p.id === id)?.nom ?? "cette parcelle"
      if (!(await confirmDialog(`Supprimer la parcelle « ${nom} » ?`))) return
      let res = await fetch(`/api/carte/${id}`, { method: "DELETE" })
      if (res.status === 409) {
        const refus = await res.json().catch(() => null)
        if (refus?.code !== "PARCELLE_RATTACHEE") {
          toast({ title: "Suppression impossible", description: refus?.error || "Cette parcelle ne peut pas être supprimée.", variant: "destructive" })
          return
        }
        if (!(await confirmDialog(`${refus.error}\n\nSupprimer quand même la parcelle « ${nom} » ?`))) return
        res = await fetch(`/api/carte/${id}?confirme=1`, { method: "DELETE" })
      }
      if (!res.ok) throw new Error("Erreur lors de la suppression")

      toast({ title: "Parcelle supprimée", description: "La parcelle a été supprimée." })

      await fetchParcelles()
      setSelectedParcelle(null)
    } catch {
      toast({
        title: "Erreur",
        description: "Impossible de supprimer la parcelle.",
        variant: "destructive",
      })
    }
  }, [fetchParcelles, parcelles, toast])

  // -- Duplication (vigie5388, 2026-09-18) --
  // Même tracé posé juste à l'est de l'original, sans référence cadastrale
  // (une copie n'est pas la parcelle du cadastre, et l'API refuse le doublon).
  const duplicationEnCours = useRef(false)
  const handleDuplicate = useCallback(async (id: string) => {
    const source = parcelles.find((p) => p.id === id)
    if (!source) return
    // Un seul envoi à la fois : un double clic créait deux copies.
    if (duplicationEnCours.current) return
    duplicationEnCours.current = true
    // Activités (couches) comprises : la copie les perdait (PLAN-03, 2026-11-12).
    const corps = corpsCopieParcelle(source, parcelles.map((p) => p.nom))
    if (!corps) {
      toast({ title: "Duplication impossible", description: "Le tracé de cette parcelle n'est pas exploitable.", variant: "destructive" })
      duplicationEnCours.current = false
      return
    }
    try {
      const res = await fetch("/api/carte", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // `copieDe` : le serveur choisit le nom libre, même si un autre onglet a déjà créé une copie.
        body: JSON.stringify({ ...corps, copieDe: source.nom }),
      })
      if (!res.ok) {
        const err = await res.json().catch(() => null)
        throw new Error(err?.error || "Erreur lors de la duplication")
      }
      const copie: ParcelleGeoData = await res.json()
      toast({
        title: "Parcelle dupliquée",
        description: `« ${copie.nom} » est posée à côté de l'original : déplacez-la ou modifiez son tracé.`,
      })
      await fetchParcelles()
      setIsCreating(false)
      setNewGeometry(null)
      setSelectedParcelle(copie)
    } catch (err) {
      const message = err instanceof Error ? err.message : "Erreur inconnue"
      toast({ title: "Erreur", description: message, variant: "destructive" })
    } finally {
      duplicationEnCours.current = false
    }
  }, [parcelles, fetchParcelles, toast])

  // -- Import cadastral --
  const handleCadastreImport = useCallback(async (result: CadastreResult): Promise<boolean> => {
    try {
      // QA cmsnodx00 — rien n'empêchait de ré-importer N fois la même
      // parcelle cadastrale : 6 lignes au nom identique rendaient les
      // sélecteurs (météo, rattachements) indiscernables. On refuse le
      // doublon exact commune/section/numéro avec un message explicite.
      const dejaImportee = parcelles.some(
        (p) =>
          p.commune?.trim().toLowerCase() === result.commune.trim().toLowerCase() &&
          p.section?.trim().toUpperCase() === result.section.trim().toUpperCase() &&
          p.numero?.trim() === result.numero.trim()
      )
      if (dejaImportee) {
        toast({
          title: "Parcelle déjà importée",
          description: `${result.commune} - ${result.section} ${result.numero} existe déjà sur la carte.`,
          variant: "destructive",
        })
        return true
      }

      const body = {
        nom: `${result.commune} - ${result.section} ${result.numero}`,
        geometry: result.geometry,
        commune: result.commune,
        section: result.section,
        numero: result.numero,
        surface: result.contenance ? result.contenance / 10000 : null,
        contenance: result.contenance,
      }

      const res = await fetch("/api/carte", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      })

      if (!res.ok) {
        const err = await res.json().catch(() => null)
        throw new Error(err?.error || "Erreur lors de l'import")
      }

      toast({
        title: "Parcelle importée",
        description: `${result.commune} - ${result.section} ${result.numero}`,
      })

      await fetchParcelles()
      return true
    } catch (err) {
      const message = err instanceof Error ? err.message : "Erreur inconnue"
      toast({ title: "Erreur", description: message, variant: "destructive" })
      return false
    }
  }, [fetchParcelles, toast, parcelles])

  // -- Edition de parcelle --
  const handleEditVertices = useCallback(() => {
    if (!selectedParcelle) return
    setEditingParcelle(selectedParcelle)
    setEditMode("vertices")
    setIsEditing(true)
  }, [selectedParcelle])

  const handleEditMove = useCallback(() => {
    if (!selectedParcelle) return
    setEditingParcelle(selectedParcelle)
    setEditMode("move")
    setIsEditing(true)
  }, [selectedParcelle])

  const handleEditConfirm = useCallback(() => {
    // Fire l'event custom sur la map pour récupérer la géométrie
    if (mapRef) {
      mapRef.fire("editing:confirm")
    }
  }, [mapRef])

  const handleEditComplete = useCallback(async (newGeometry: string) => {
    if (!editingParcelle) return

    try {
      const res = await fetch(`/api/carte/${editingParcelle.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ geometry: newGeometry }),
      })
      if (!res.ok) {
        const err = await res.json().catch(() => null)
        throw new Error(err?.error || "Erreur lors de la mise à jour")
      }
      toast({
        title: "Parcelle modifiée",
        description: `Le tracé de « ${editingParcelle.nom} » a été mis à jour.`,
      })
      await fetchParcelles()
      setIsEditing(false)
      setEditingParcelle(null)
      setSelectedParcelle(null)
    } catch (err) {
      // Le tracé corrigé reste affiché : refermer ici obligeait à le refaire.
      const message = err instanceof Error ? err.message : "Erreur inconnue"
      toast({
        title: "Tracé non enregistré",
        description: `Il reste affiché : corrigez-le ou validez de nouveau. ${message}`,
        variant: "destructive",
      })
    }
  }, [editingParcelle, fetchParcelles, toast])

  const handleEditCancel = useCallback(() => {
    setIsEditing(false)
    setEditingParcelle(null)
  }, [])

  // -- FlyTo : centrer la carte sur une parcelle --
  const handleFlyTo = useCallback((parcelle: ParcelleGeoData) => {
    if (!mapRef) return

    try {
      const geo = JSON.parse(parcelle.geometry)
      const coords =
        geo.type === "MultiPolygon"
          ? geo.coordinates[0][0]
          : geo.coordinates[0]

      // Construire les bornes a partir des coordonnees [lng, lat]
      const latlngs = coords.map((c: [number, number]) => [c[1], c[0]] as [number, number])
      const bounds = (window as unknown as { L: typeof L }).L.latLngBounds(latlngs)

      // QA cmv2ek8t6 — fitBounds, jamais flyToBounds : pendant un vol de
      // plusieurs niveaux, Leaflet étire le SVG des contours sans les
      // recalculer. Une parcelle réduite à un point au zoom de départ (bouts
      // de trait ronds) devenait un disque vert qui couvrait toute la carte,
      // et un vol interrompu par un glisser laissait les contours perdus.
      mapRef.fitBounds(bounds, { padding: [50, 50], maxZoom: 18 })
      if (window.matchMedia('(max-width: 767px)').matches) setShowList(false)
    } catch {
      // Fallback : si le centroid est disponible dans les données
      console.warn("Impossible de parser la geometrie pour flyTo")
    }
  }, [mapRef])

  // Amener l'utilisateur sur la parcelle à recaler : sélection + zoom, pour
  // qu'il n'ait plus qu'à la déplacer ou la redessiner au bon endroit.
  const handleRecalerLocalisation = useCallback((parcelleId: string) => {
    const parcelle = parcelles.find((p) => p.id === parcelleId)
    if (!parcelle) return
    handleSelect(parcelle)
    handleFlyTo(parcelle)
  }, [parcelles, handleSelect, handleFlyTo])

  const handleMovementComplete = useCallback(async (destinationId: string) => {
    await fetchParcelles()
    setSelectedParcelle(null)
    const destination = parcelles.find((p) => p.id === destinationId)
    if (destination) handleFlyTo(destination)
    toast({ title: 'Lot déplacé', description: 'Le nouvel emplacement est enregistré.' })
  }, [fetchParcelles, handleFlyTo, parcelles, toast])

  // -- Fermer le panel --
  const handleClosePanel = useCallback(() => {
    setSelectedParcelle(null)
    setIsCreating(false)
    setNewGeometry(null)
  }, [])

  // -- Ouverture/fermeture du cadastre --
  const handleCadastreOpen = useCallback(() => {
    setShowCadastre((prev) => !prev)
  }, [])

  // -- Callback quand la carte est prete --
  const handleMapReady = useCallback((map: L.Map) => {
    setMapRef(map)
  }, [])

  // Determiner si le panneau droit est visible
  const isPanelOpen = selectedParcelle !== null || (isCreating && newGeometry !== null)

  return (
    <div className="flex min-h-0 min-w-0 flex-col overflow-hidden bg-slate-50 [&:fullscreen]:!h-[100dvh]" style={{ height: "calc(100dvh - var(--app-header-h, 0px) - var(--navigation-basse-h, 0px))" }}>
      {/* Header */}
      <header className="z-40 shrink-0 border-b bg-white">
        <div className="flex min-w-0 items-center justify-between gap-2 px-4 py-2 lg:px-6">
          <div className="flex min-w-0 items-center gap-2 sm:gap-4">
            <Link href={usageFilter === "elevage" || parcelleIdParam ? "/elevage?tab=animaux" : "/jardin"}>
              <Button variant="ghost" size="sm" className="min-h-11 min-w-11">
                <ArrowLeft className="h-4 w-4 sm:mr-2" />
                <span className="sr-only sm:not-sr-only">{usageFilter === "elevage" || parcelleIdParam ? "Élevage" : "Plan schématique"}</span>
              </Button>
            </Link>
            <div className="flex min-w-0 items-center gap-2">
              <MapIcon className={`h-5 w-5 shrink-0 ${usageFilter === "elevage" || parcelleIdParam ? "text-amber-600" : "text-green-600"}`} />
              <h1 className="truncate text-lg font-semibold sm:text-xl">Cartographie</h1>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Toggle liste */}
            <Button
              variant="outline"
              size="sm"
              className="min-h-11 min-w-11 shrink-0"
              onClick={() => setShowList((prev) => {
                const next = !prev
                if (next && window.matchMedia('(max-width: 767px)').matches) {
                  setSelectedParcelle(null)
                  setIsCreating(false)
                  setNewGeometry(null)
                }
                return next
              })}
              title={showList ? "Masquer la liste" : "Afficher la liste"}
            >
              {showList ? (
                <PanelLeftClose className="h-4 w-4" />
              ) : (
                <PanelLeftOpen className="h-4 w-4" />
              )}
              <span className="ml-2 hidden sm:inline">
                {showList ? "Masquer" : "Parcelles"}
              </span>
            </Button>
          </div>
        </div>
      </header>

      <BandeauLocalisationExemple
        info={localisationExemple}
        onRecale={() => {
          setLocalisationExemple(null)
          fetchParcelles()
        }}
        onOuvrirSurCarte={handleRecalerLocalisation}
      />

      {/* Contenu principal */}
      <div className="relative flex min-h-0 min-w-0 flex-1 overflow-hidden">
        {/* Liste des parcelles (gauche) */}
        {/* D400 — au téléphone la liste couvre toute la carte : pendant
            l'édition d'un tracé, elle s'efface pour laisser les sommets. */}
        {showList && (
          <div className={`absolute inset-0 z-40 min-h-0 md:static md:block md:shrink-0${isEditing ? " max-md:hidden" : ""}`}>
            {parcellesNonLues && parcelles.length === 0 ? (
              <div role="alert" className="h-full w-full border-r bg-white p-4 text-sm md:w-64">
                <p>Impossible de charger vos parcelles. Elles ne sont pas perdues.</p>
                <Button variant="outline" className="mt-3 min-h-11" onClick={fetchParcelles}>Réessayer</Button>
              </div>
            ) : (
            <ParcelleList
              parcelles={parcelles}
              selectedId={selectedParcelle?.id ?? null}
              onSelect={handleSelect}
              onFlyTo={handleFlyTo}
              className="w-full md:w-64"
            />
            )}
          </div>
        )}

        {/* Zone carte (centre). QA cmvflvsk4 (2026-10-19) : la barre d'outils
            flottante (top-4, ~52 px de haut, au-dessus de toute la carte)
            recouvrait le contrôle Calques ouvert dès que la carte est étroite
            (rail + liste à ~1040 px de large) : boutons radio des fonds
            inaccessibles, menu refermé au passage de la souris sur la barre.
            Les contrôles du coin haut droit passent sous la barre. */}
        <div className="relative min-h-0 min-w-0 flex-1 [&_.leaflet-top.leaflet-right]:top-[60px] [&_.leaflet-top.leaflet-left]:top-[60px]">
          {loading ? (
            <div className="h-full w-full flex items-center justify-center bg-muted">
              <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
            </div>
          ) : (
            <>
              {/* Barre d'outils au-dessus de la carte */}
              <MapToolbar
                onDrawStart={handleDrawStart}
                onCadastreOpen={handleCadastreOpen}
                isDrawing={isDrawing}
                onDrawCancel={handleDrawCancel}
                hasSelection={!!selectedParcelle && !isEditing}
                isEditing={isEditing}
                editMode={editMode}
                onEditVertices={handleEditVertices}
                onEditMove={handleEditMove}
                onEditConfirm={handleEditConfirm}
                onEditCancel={handleEditCancel}
              />

              {/* Carte Leaflet */}
              <MapContainer onMapReady={handleMapReady}>
                <ParcelleLayer
                  parcelles={parcelles}
                  onSelect={isEditing ? undefined : handleSelect}
                  editingId={isEditing ? editingParcelle?.id : undefined}
                />
                <DrawingTools
                  isDrawing={isDrawing}
                  onDrawComplete={handleDrawComplete}
                  onCancel={handleDrawCancel}
                />
                <EditingTools
                  isEditing={isEditing}
                  mode={editMode}
                  geometry={editingParcelle?.geometry ?? null}
                  couleur={editingParcelle?.couleur}
                  onEditComplete={handleEditComplete}
                  onCancel={handleEditCancel}
                />
                <GeolocateControl />
              </MapContainer>

              {/* Recherche cadastrale (panneau flottant) */}
              {showCadastre && (
                <CadastreSearch onImport={handleCadastreImport} />
              )}
            </>
          )}
        </div>

        {/* Panneau d'edition (droite). Sur téléphone c'est une surcouche qui
            recouvre le bas de la carte : pendant l'édition du tracé elle est
            masquée (sans être démontée, la saisie est gardée) pour laisser les
            poignées recevoir le geste ; la barre du haut porte Valider et Annuler. */}
        {isPanelOpen && (
          <div className={`absolute inset-x-0 bottom-0 z-40 h-[72%] min-h-0 md:static md:h-auto md:w-80 md:shrink-0${isEditing ? " max-md:hidden" : ""}`}>
            <ParcellePanel
              parcelle={selectedParcelle}
              isCreating={isCreating}
              newGeometry={newGeometry}
              onSave={handleSave}
              onDelete={handleDelete}
              onDuplicate={handleDuplicate}
              onClose={handleClosePanel}
              parcelles={parcelles}
              onMovementComplete={handleMovementComplete}
            />
          </div>
        )}
      </div>
    </div>
  )
}

export default function CartePage() {
  return (
    <Suspense fallback={
      <div className="flex min-h-0 items-center justify-center" style={{ height: "calc(100dvh - var(--app-header-h, 0px) - var(--navigation-basse-h, 0px))" }}>
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    }>
      <CartePageContent />
    </Suspense>
  )
}
