"use client"

/**
 * Cartographie - Vue georeferencee des parcelles
 * Integre Leaflet avec fonds OSM/IGN, dessin de polygones,
 * import cadastral et gestion CRUD des parcelles.
 *
 * Deux vues, une seule carte : la page `/jardin/carte`, et l'onglet Carte
 * d'Élevage (`elevage`), cadré sur les bêtes et dont la fiche les montre d'abord.
 */

import { confirmDialog } from "@/lib/global-dialog"
import { useState, useEffect, useCallback, useMemo, useRef } from "react"
import Link from "next/link"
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
import { HorsDeLaCarte } from "@/components/carte/HorsDeLaCarte"
import type { ApresPlacement } from "@/components/carte/PlacerBetes"
import { SuiviDesSaisies, useSuiviDesSaisies } from "@/hooks/use-suivi-des-saisies"
import type { LectureElevage } from "@/components/carte/FicheElevageParcelle"
import { usePeutEcrire } from "@/components/exploitation/ZoneSaisie"
import { useElevageCarte } from "@/hooks/use-elevage-carte"
import { direNonPlaces, direPlacement, parcellesACadrer, parcellesHabiteesDAbord, sommets } from "@/lib/carte/vue-elevage"
import { NOUVELLE_PARCELLE, saisieModifiee, type BrouillonParcelle, type ChampsParcelle } from "@/components/carte/brouillon-parcelle"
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

/** Part de la carte que la fiche recouvre au téléphone, dans l'onglet d'Élevage. */
const PART_FICHE = 0.62
const estTelephone = () => window.matchMedia('(max-width: 767px)').matches

interface CarteParcellesProps {
  /** Parcelle à ouvrir et à cadrer en arrivant. */
  parcelleDemandee: string | null
  /** Page du jardin : cadrer la première parcelle de cet usage. */
  usage?: string | null
  /** Onglet Carte d'Élevage. */
  elevage?: {
    paturage: boolean
    /** La fiche ouverte entre dans l'adresse : revenir en arrière la retrouve. */
    onFiche: (parcelleId: string | null) => void
    /** Une saisie ou un tracé attend d'être enregistré : à demander avant de quitter l'onglet. */
    onEnAttente: (enAttente: boolean) => void
  }
}

export default function CarteParcelles({ parcelleDemandee, usage = null, elevage }: CarteParcellesProps) {
  // -- State --
  const enElevage = !!elevage
  const [parcelles, setParcelles] = useState<ParcelleGeoData[]>([])
  // Parcelle d'exemple restée à Paris alors que le compte a saisi du réel.
  const [localisationExemple, setLocalisationExemple] =
    useState<LocalisationExempleInfo | null>(null)
  // La parcelle choisie est relue dans la liste : la fiche restée ouverte suit chaque relecture.
  const [selectionId, setSelectionId] = useState<string | null>(null)
  const selectedParcelle = useMemo(() => parcelles.find((p) => p.id === selectionId) ?? null, [parcelles, selectionId])
  // Saisies de fiche pas encore enregistrées, par parcelle. Valider un tracé, choisir
  // une autre parcelle ou fermer la fiche effaçait la note en cours (FB-OWE64H).
  const [brouillons, setBrouillons] = useState<Record<string, BrouillonParcelle>>({})
  const [enregistrement, setEnregistrement] = useState(false)
  const [isDrawing, setIsDrawing] = useState(false)
  const [isCreating, setIsCreating] = useState(false)
  const [newGeometry, setNewGeometry] = useState<string | null>(null)
  const [showCadastre, setShowCadastre] = useState(false)
  // Vue de l'éleveur : la carte d'abord. Sur un écran étroit, la liste ne s'ouvre qu'à la demande.
  const [showList, setShowList] = useState(() => !enElevage || window.matchMedia('(min-width: 1024px)').matches)
  /** « Où sont ces bêtes ? », ouverte dans la liste. */
  const [placement, setPlacement] = useState(false)
  const [mapRef, setMapRef] = useState<L.Map | null>(null)
  const [loading, setLoading] = useState(true)
  const [parcellesNonLues, setParcellesNonLues] = useState(false)
  const [didAutoFocus, setDidAutoFocus] = useState(false)
  // Edition de parcelle
  const [isEditing, setIsEditing] = useState(false)
  const [editMode, setEditMode] = useState<"vertices" | "move">("vertices")
  const [editingParcelle, setEditingParcelle] = useState<ParcelleGeoData | null>(null)

  const { toast } = useToast()
  const { lecture: lectureElevage, relire: relireElevage } = useElevageCarte(enElevage, elevage?.paturage ?? true)

  // -- Chargement des parcelles --
  // La dernière demande gagne : une réponse lente n'écrase pas celle d'après un déplacement.
  const derniereLecture = useRef(0)
  const fetchParcelles = useCallback(async () => {
    const lecture = ++derniereLecture.current
    try {
      const res = await fetch("/api/carte")
      if (!res.ok) throw new Error("Erreur serveur")
      const data: ParcelleGeoData[] = await res.json()
      if (lecture !== derniereLecture.current) return
      setParcelles(data)
      setParcellesNonLues(false)
    } catch {
      if (lecture !== derniereLecture.current) return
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

  // -- Saisies en attente --
  const cleFiche = selectedParcelle?.id ?? NOUVELLE_PARCELLE
  const noterSaisie = useCallback((champs: Partial<ChampsParcelle>) => {
    setBrouillons((tous) => ({
      ...tous,
      [cleFiche]: {
        version: tous[cleFiche]?.version ?? versionDe(selectedParcelle ?? undefined),
        champs: { ...tous[cleFiche]?.champs, ...champs },
      },
    }))
  }, [cleFiche, selectedParcelle])
  const oublierSaisie = useCallback((id: string) => {
    setBrouillons((tous) => Object.fromEntries(Object.entries(tous).filter(([cle]) => cle !== id)))
  }, [])
  const aEnregistrer = useMemo(
    () => parcelles.filter((p) => saisieModifiee(p, brouillons[p.id]?.champs)).map((p) => p.id),
    [parcelles, brouillons],
  )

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

  // -- Cadrage --
  const cadrer = useCallback((cibles: readonly ParcelleGeoData[], ficheOuverte = false) => {
    const points = cibles.flatMap((p) => sommets(p.geometry))
    if (!mapRef || points.length === 0) return
    // QA cmv2ek8t6 — fitBounds, jamais flyToBounds : pendant un vol de
    // plusieurs niveaux, Leaflet étire le SVG des contours sans les
    // recalculer. Une parcelle réduite à un point au zoom de départ (bouts
    // de trait ronds) devenait un disque vert qui couvrait toute la carte,
    // et un vol interrompu par un glisser laissait les contours perdus.
    const cache = enElevage && ficheOuverte && estTelephone() ? mapRef.getSize().y * PART_FICHE : 0
    mapRef.fitBounds(points, cache > 0
      // Au-dessus de la fiche et sous la barre d'outils : une bande, donc peu de marge.
      ? { paddingTopLeft: [24, 68], paddingBottomRight: [24, cache + 8], maxZoom: 18 }
      : { padding: [50, 50], maxZoom: 18 })
  }, [enElevage, mapRef])

  // En arrivant : la parcelle demandée, sinon les bêtes (Élevage) ou l'usage demandé (jardin).
  useEffect(() => {
    if (!mapRef || parcelles.length === 0 || didAutoFocus) return
    const demandee = parcelleDemandee ? parcelles.find((p) => p.id === parcelleDemandee) : undefined
    const aOuvrir = demandee ?? (enElevage || !usage ? undefined : parcelles.find((p) => p.usage === usage))
    if (!aOuvrir && !enElevage) return
    setDidAutoFocus(true)
    cadrer(aOuvrir ? [aOuvrir] : parcellesACadrer(parcelles), !!aOuvrir)
    if (aOuvrir) setSelectionId(aOuvrir.id)
  }, [cadrer, didAutoFocus, enElevage, mapRef, parcelleDemandee, parcelles, usage])

  // Une fois la carte cadrée, l'adresse suit la fiche ouverte.
  const onFiche = useRef(elevage?.onFiche)
  onFiche.current = elevage?.onFiche
  useEffect(() => {
    if (didAutoFocus) onFiche.current?.(selectionId)
  }, [didAutoFocus, selectionId])

  // Bêtes cochées ou bâtiment commencé, dans la liste et dans la fiche.
  const saisieListe = useSuiviDesSaisies(), saisieFiche = useSuiviDesSaisies()
  const onEnAttente = elevage?.onEnAttente
  const enAttente = saisieListe.enCours || saisieFiche.enCours || aEnregistrer.length > 0 || isEditing || (isCreating && newGeometry !== null)
  useEffect(() => {
    onEnAttente?.(enAttente)
    return () => onEnAttente?.(false)
  }, [enAttente, onEnAttente])
  /** Un lien de la fiche (lot, 3D, pâturage) quitte la carte : même question que pour un changement d'onglet. */
  const retenirLien = (e: React.MouseEvent) => {
    const href = (e.target as Element).closest("a[href]")?.getAttribute("href")
    if (!enAttente || !href?.startsWith("/") || e.metaKey || e.ctrlKey || e.shiftKey) return
    e.preventDefault()
    e.stopPropagation()
    void confirmDialog("Une saisie de la carte n’est pas enregistrée. La quitter ?", { confirmLabel: "Quitter sans enregistrer", cancelLabel: "Continuer la saisie" })
      .then((quitter) => { if (quitter) window.location.assign(href) })
  }

  // -- Selection --
  // Une parcelle dessinée mais pas créée n'a pas d'identité où garder sa saisie, et la fiche
  // refermée oublie les bêtes cochées : on demande avant de les remplacer.
  const quitterCreation = useCallback((ensuite: () => void) => {
    const quitter = () => {
      setIsCreating(false)
      setNewGeometry(null)
      oublierSaisie(NOUVELLE_PARCELLE)
      ensuite()
    }
    const dessinee = isCreating && newGeometry
    if (!dessinee && !saisieFiche.enCours) return quitter()
    void confirmDialog(
      dessinee ? "La parcelle que vous venez de dessiner n'est pas enregistrée. L'abandonner ?" : "La saisie commencée dans la fiche n’est pas enregistrée. L’abandonner ?",
      { confirmLabel: "Abandonner", cancelLabel: "Continuer la saisie" },
    ).then((abandon) => { if (abandon) quitter() })
  }, [isCreating, newGeometry, oublierSaisie, saisieFiche.enCours])

  const handleSelect = useCallback((parcelle: ParcelleGeoData) => {
    const montrer = () => {
      setSelectionId(parcelle.id)
      if (!estTelephone()) return
      setShowList(false)
      // La fiche monte par-dessus la carte : la parcelle touchée resterait dessous.
      if (enElevage) cadrer([parcelle], true)
    }
    // Toucher la parcelle déjà ouverte ne lui fait rien perdre.
    if (parcelle.id === selectionId) montrer()
    else quitterCreation(montrer)
  }, [cadrer, enElevage, quitterCreation, selectionId])

  // -- Dessin --
  const handleDrawStart = useCallback(() => {
    // Fermer le panel et le cadastre avant de dessiner
    quitterCreation(() => {
      setSelectionId(null)
      setShowCadastre(false)
      setIsDrawing(true)
    })
  }, [quitterCreation])

  const handleDrawComplete = useCallback((geojson: string) => {
    setNewGeometry(geojson)
    setIsCreating(true)
    setIsDrawing(false)
  }, [])

  const handleDrawCancel = useCallback(() => {
    setIsDrawing(false)
  }, [])

  // -- Sauvegarde (creation et edition) --
  // Un seul envoi à la fois : un double clic créait deux parcelles.
  const envoiEnCours = useRef(false)
  const handleSave = useCallback(async (data: Partial<ParcelleGeoData>) => {
    if (envoiEnCours.current) return
    envoiEnCours.current = true
    setEnregistrement(true)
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
        // Version de la parcelle telle que la saisie l'a commencée : refus si elle a changé ailleurs.
        let versionLue = brouillons[selectedParcelle.id]?.version ?? versionDe(selectedParcelle)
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
      oublierSaisie(cleFiche)
      setSelectionId(null)
      setIsCreating(false)
      setNewGeometry(null)
    } catch (err) {
      const message = err instanceof Error ? err.message : "Erreur inconnue"
      toast({ title: "Erreur", description: message, variant: "destructive" })
    } finally {
      envoiEnCours.current = false
      setEnregistrement(false)
    }
  }, [isCreating, newGeometry, selectedParcelle, brouillons, cleFiche, fetchParcelles, oublierSaisie, toast])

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

      // Ses lots et ses bâtiments n'ont plus de parcelle.
      await Promise.all([fetchParcelles(), relireElevage()])
      oublierSaisie(id)
      setSelectionId(null)
    } catch {
      toast({
        title: "Erreur",
        description: "Impossible de supprimer la parcelle.",
        variant: "destructive",
      })
    }
  }, [fetchParcelles, oublierSaisie, parcelles, relireElevage, toast])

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
      setSelectionId(copie.id)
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
      // Une saisie en attente dans la fiche : elle reste ouverte, à enregistrer.
      if (!aEnregistrer.includes(editingParcelle.id)) setSelectionId(null)
    } catch (err) {
      // Le tracé corrigé reste affiché : refermer ici obligeait à le refaire.
      const message = err instanceof Error ? err.message : "Erreur inconnue"
      toast({
        title: "Tracé non enregistré",
        description: `Il reste affiché : corrigez-le ou validez de nouveau. ${message}`,
        variant: "destructive",
      })
    }
  }, [aEnregistrer, editingParcelle, fetchParcelles, toast])

  const handleEditCancel = useCallback(() => {
    setIsEditing(false)
    setEditingParcelle(null)
  }, [])

  // -- FlyTo : centrer la carte sur une parcelle --
  const handleFlyTo = useCallback((parcelle: ParcelleGeoData) => {
    cadrer([parcelle], selectionId !== null)
    if (estTelephone()) setShowList(false)
  }, [cadrer, selectionId])

  // Amener l'utilisateur sur la parcelle à recaler : sélection + zoom, pour
  // qu'il n'ait plus qu'à la déplacer ou la redessiner au bon endroit.
  const handleRecalerLocalisation = useCallback((parcelleId: string) => {
    const parcelle = parcelles.find((p) => p.id === parcelleId)
    if (!parcelle) return
    handleSelect(parcelle)
    handleFlyTo(parcelle)
  }, [parcelles, handleSelect, handleFlyTo])

  const selectionCourante = useRef(selectionId)
  selectionCourante.current = selectionId
  const handleMovementComplete = useCallback<ApresPlacement>(async (destinationId, titre) => {
    await Promise.all([fetchParcelles(), relireElevage()])
    // Une fiche en cours de saisie, ou une autre ouverte pendant l'envoi, reste ouverte.
    // Retirée de la carte, la bête n'a pas de fiche d'arrivée : on reste où l'on est.
    if (destinationId && selectionCourante.current === selectionId && (!selectionId || destinationId === selectionId || !(saisieFiche.enCours || aEnregistrer.includes(selectionId)))) {
      const destination = parcelles.find((p) => p.id === destinationId)
      // L'éleveur suit ses bêtes : la fiche d'arrivée s'ouvre à la place de celle du départ.
      setSelectionId(enElevage && destination ? destination.id : null)
      if (destination) cadrer([destination], enElevage)
      // Au téléphone, la liste couvrirait la fiche qui s'ouvre.
      if (enElevage && estTelephone()) setShowList(false)
    }
    toast({ title: titre, description: destinationId ? 'Le nouvel emplacement est enregistré.' : undefined })
  }, [aEnregistrer, cadrer, enElevage, fetchParcelles, parcelles, relireElevage, saisieFiche.enCours, selectionId, toast])

  // -- Fermer le panel --
  const handleClosePanel = useCallback(() => quitterCreation(() => setSelectionId(null)), [quitterCreation])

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

  const basculerListe = () => {
    // Au téléphone, la liste prend la place de la fiche.
    if (!showList && estTelephone()) quitterCreation(() => { setSelectionId(null); setShowList(true) })
    else setShowList(!showList)
  }

  const placerBetes = () => {
    setPlacement(true)
    if (!showList) basculerListe()
  }

  return (
    <div
      className={`flex min-h-0 min-w-0 flex-col overflow-hidden bg-slate-50 [&:fullscreen]:!h-[100dvh] ${enElevage ? "relative flex-1" : ""}`}
      onClickCapture={enElevage ? retenirLien : undefined}
      style={enElevage ? undefined : { height: "calc(100dvh - var(--app-header-h, 0px) - var(--navigation-basse-h, 0px))" }}
    >
      {enElevage ? (
        <ResumeElevage
          parcelles={parcelles}
          lecture={lectureElevage}
          // Sans aucune parcelle lue, la liste ouverte porte déjà l'alerte.
          nonLues={parcellesNonLues && !(showList && parcelles.length === 0)}
          pret={!loading && !parcellesNonLues}
          onRelire={fetchParcelles}
          ficheOuverte={isPanelOpen}
          listeOuverte={showList}
          onListe={basculerListe}
          onPlacer={placement && showList ? null : placerBetes}
        />
      ) : (
      <header className="z-40 shrink-0 border-b bg-white">
        <div className="flex min-w-0 items-center justify-between gap-2 px-4 py-2 lg:px-6">
          <div className="flex min-w-0 items-center gap-2 sm:gap-4">
            <Link href={parcelleDemandee ? "/elevage?tab=animaux" : "/jardin"}>
              <Button variant="ghost" size="sm" className="min-h-11 min-w-11">
                <ArrowLeft className="h-4 w-4 sm:mr-2" />
                <span className="sr-only sm:not-sr-only">{parcelleDemandee ? "Élevage" : "Plan schématique"}</span>
              </Button>
            </Link>
            <div className="flex min-w-0 items-center gap-2">
              <MapIcon className={`h-5 w-5 shrink-0 ${parcelleDemandee ? "text-amber-600" : "text-green-600"}`} />
              <h1 className="truncate text-lg font-semibold sm:text-xl">Cartographie</h1>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Toggle liste */}
            <Button
              variant="outline"
              size="sm"
              className="min-h-11 min-w-11 shrink-0"
              onClick={basculerListe}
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
      )}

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
        {/* Une saisie commencée reste montée, cachée : refermer la liste pour voir la carte recochait tout. */}
        {(showList || saisieListe.enCours) && (
          <SuiviDesSaisies value={saisieListe.noter}>
          <div hidden={!showList} className={showList ? `absolute inset-0 z-40 min-h-0 md:static md:block md:shrink-0${isEditing ? " max-md:hidden" : ""}` : undefined}>
            {parcellesNonLues && parcelles.length === 0 ? (
              <div role="alert" className="h-full w-full border-r bg-white p-4 text-sm md:w-64">
                <p>Impossible de charger vos parcelles. Elles ne sont pas perdues.</p>
                <Button variant="outline" className="mt-3 min-h-11" onClick={fetchParcelles}>Réessayer</Button>
              </div>
            ) : (
            <ParcelleList
              parcelles={enElevage ? parcellesHabiteesDAbord(parcelles) : parcelles}
              selectedId={selectedParcelle?.id ?? null}
              onSelect={handleSelect}
              onFlyTo={handleFlyTo}
              aEnregistrer={aEnregistrer}
              className={enElevage ? "w-full md:w-72" : "w-full md:w-64"}
            >
              {enElevage && <HorsDeLaCarte lecture={lectureElevage} parcelles={parcelles} place={placement} onPlacer={setPlacement} onPlace={handleMovementComplete} />}
            </ParcelleList>
            )}
          </div>
          </SuiviDesSaisies>
        )}

        {/* Zone carte (centre). QA cmvflvsk4 (2026-10-19) : la barre d'outils
            flottante (top-4, ~52 px de haut, au-dessus de toute la carte)
            recouvrait le contrôle Calques ouvert dès que la carte est étroite
            (rail + liste à ~1040 px de large) : boutons radio des fonds
            inaccessibles, menu refermé au passage de la souris sur la barre.
            Les contrôles du coin haut droit passent sous la barre.
            `isolate` : au téléphone, la barre passait par-dessus le titre de la liste. */}
        <div className="relative isolate min-h-0 min-w-0 flex-1 [container-type:inline-size] [&_.leaflet-top.leaflet-right]:top-[60px] [&_.leaflet-top.leaflet-left]:top-[60px]">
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
                hasSelection={!!selectedParcelle && !isEditing && !enElevage}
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
          <SuiviDesSaisies value={saisieFiche.noter}>
          <div className={`absolute inset-x-0 bottom-0 z-40 min-h-0 md:static md:h-auto md:shrink-0 ${enElevage ? "h-[62%] md:w-auto" : "h-[72%] md:w-80"}${isEditing ? " max-md:hidden" : ""}`}>
            <ParcellePanel
              // Une autre parcelle s'ouvre en haut de sa fiche, pas là où la précédente avait défilé.
              key={cleFiche}
              parcelle={selectedParcelle}
              isCreating={isCreating}
              newGeometry={newGeometry}
              saisie={brouillons[cleFiche]?.champs}
              onSaisie={noterSaisie}
              onAnnulerSaisie={() => oublierSaisie(cleFiche)}
              enregistrement={enregistrement}
              onSave={handleSave}
              onDelete={handleDelete}
              onDuplicate={handleDuplicate}
              onClose={handleClosePanel}
              parcelles={parcelles}
              onMovementComplete={handleMovementComplete}
              onBatimentAjoute={async () => { await Promise.all([fetchParcelles(), relireElevage()]) }}
              elevage={enElevage ? lectureElevage : undefined}
              onModifierTrace={handleEditVertices}
              onDeplacerTrace={handleEditMove}
            />
          </div>
          </SuiviDesSaisies>
        )}
      </div>
    </div>
  )
}

const lienResume = "inline-flex min-h-11 items-center font-medium text-primary underline underline-offset-2"

/** Une lecture en échec, dite au-dessus de la carte : une ligne vide se lirait « rien à signaler ». */
const Echec = ({ message, onReessayer }: { message: string; onReessayer: () => void }) => (
  <div role="alert" className="flex flex-wrap items-center gap-x-3">
    <p>{message}</p>
    <button type="button" onClick={onReessayer} className={lienResume}>Réessayer</button>
  </div>
)

/** Où sont les bêtes, en une ligne, et ce que la carte ne montre pas encore. */
function ResumeElevage({ parcelles, lecture: { donnees, echec, relire }, pret, nonLues, onRelire, ficheOuverte, listeOuverte, onListe, onPlacer }: {
  parcelles: readonly ParcelleGeoData[]
  lecture: LectureElevage
  pret: boolean
  nonLues: boolean
  onRelire: () => void
  ficheOuverte: boolean
  listeOuverte: boolean
  onListe: () => void
  /** Ouvre la saisie qui place les bêtes ; nul quand elle est déjà à l'écran. */
  onPlacer: (() => void) | null
}) {
  const peutEcrire = usePeutEcrire()
  const place = direPlacement(parcelles)
  const manque = donnees && direNonPlaces(donnees)
  return (
    <div className="z-40 flex shrink-0 items-center justify-between gap-3 border-b border-lin bg-craie px-4 py-1.5 text-sm lg:px-6">
      <div className="min-w-0">
        <div role="status" className="flex flex-wrap items-center gap-x-3">
          {pret && (parcelles.length === 0 ? (
            <p>{peutEcrire ? "Dessinez votre première parcelle, ou importez-la du cadastre, pour y placer vos bêtes." : "Aucune parcelle n’est encore dessinée."}</p>
          ) : place ? (
            <p className="font-medium tabular-nums">{place}</p>
          ) : (
            <p>Aucune bête n’est encore placée sur la carte.</p>
          ))}
          {pret && manque && (peutEcrire && parcelles.length > 0 && onPlacer
            ? <button type="button" onClick={onPlacer} className={lienResume}>Placer {manque}</button>
            : <p className="text-muted-foreground">{manque} sans parcelle</p>)}
          {pret && peutEcrire && donnees && !place && !manque && <Link href="/elevage?tab=animaux&sub=lots" className={lienResume}>Créer un lot</Link>}
        </div>
        {nonLues && <Echec message={parcelles.length > 0 ? "La carte n’a pas pu être relue : elle n’est peut-être plus à jour." : "Impossible de charger vos parcelles. Elles ne sont pas perdues."} onReessayer={onRelire} />}
        {/* Fiche ouverte : c'est elle qui le dit, à côté des bêtes. */}
        {echec && !ficheOuverte && <Echec message="Les soins, les délais d’attente et les bâtiments n’ont pas pu être lus." onReessayer={relire} />}
      </div>
      <Button variant="outline" size="sm" className="min-h-11 shrink-0" aria-expanded={listeOuverte} onClick={onListe}>
        {listeOuverte ? <PanelLeftClose className="mr-2 h-4 w-4" aria-hidden /> : <PanelLeftOpen className="mr-2 h-4 w-4" aria-hidden />}
        {listeOuverte ? "Fermer la liste" : "Liste"}
      </Button>
    </div>
  )
}
