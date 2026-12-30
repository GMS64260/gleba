"use client"

import { lectureRatee } from '@/hooks/use-listes-de-choix'
import { formatSurface as formatSurfaceParcelle } from '@/components/parcelles/parcelle-constants'
import { useEffect, useId, useState, type ReactNode } from 'react'
import Link from 'next/link'
import { X, Save, Trash2, Camera, Loader2, ExternalLink, Copy, ChevronDown, Move, Pencil } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  calculerBboxCapture,
  contourEnPixels,
  dimensionsCaptureMetrique,
  type PointGps,
} from '@/lib/satellite-plan-utils'
// Options de type de sol partagées avec le formulaire /parcelles.
import { TYPE_SOL_OPTIONS } from '@/components/parcelles/parcelle-constants'
import { champsParcelle, saisieModifiee, type ChampsParcelle } from './brouillon-parcelle'
import { DeplacerCheptel } from './DeplacerCheptel'
import { FicheElevageParcelle, type LectureElevage } from './FicheElevageParcelle'
import type { ApresPlacement } from './PlacerBetes'
import type { ParcelleGeoData } from './ParcelleLayer'
import { direEffectif } from '@/lib/carte/vue-elevage'
import { direCheptel } from '@/lib/elevage/batiments'
import { nomAnimal, nomLot } from '@/lib/elevage/cible'
import { usePeutEcrire, ZoneSaisie } from "@/components/exploitation/ZoneSaisie"

interface ParcellePanelProps {
  parcelle: ParcelleGeoData | null
  isCreating: boolean
  newGeometry: string | null
  /** Champs retouchés et pas encore enregistrés : gardés par la page, qui survit à la fermeture de la fiche. */
  saisie: Partial<ChampsParcelle> | undefined
  onSaisie: (champs: Partial<ChampsParcelle>) => void
  onAnnulerSaisie: () => void
  enregistrement: boolean
  onSave: (data: Partial<ParcelleGeoData>) => void
  onDelete: (id: string) => void
  /** Copie la parcelle (même tracé, posé à côté) — vigie5388, 2026-09-18. */
  onDuplicate?: (id: string) => void
  onClose: () => void
  parcelles: Array<{ id: string; nom: string }>
  onMovementComplete: ApresPlacement
  /** Un bâtiment vient d'être posé sur cette parcelle. */
  onBatimentAjoute?: () => void | Promise<void>
  /** Vue de l'éleveur : les animaux d'abord, les champs de la parcelle repliés dessous. */
  elevage?: LectureElevage
  /** Outils de tracé, dans la fiche de l'éleveur : dans la barre de la carte, « Déplacer » se lirait « déplacer mes bêtes ». */
  onModifierTrace?: () => void
  onDeplacerTrace?: () => void
}

// Options pour le champ usage
const USAGE_OPTIONS = [
  { value: 'culture', label: 'Culture' },
  { value: 'prairie', label: 'Prairie' },
  { value: 'verger', label: 'Verger' },
  { value: 'friche', label: 'Friche' },
  { value: 'jardin', label: 'Jardin' },
  { value: 'autre', label: 'Autre' },
]


/** Les champs de la parcelle, repliés sous les animaux. Une saisie en attente les garde ouverts : elle resterait sinon invisible. */
function ChampsReplies({ ouverts, children }: { ouverts: boolean; children: ReactNode }) {
  const [deplies, setDeplies] = useState(ouverts)
  const contenu = useId()
  const peutEcrire = usePeutEcrire()
  // Une saisie effacée à la main ne replie pas la section sous les doigts.
  useEffect(() => { if (ouverts) setDeplies(true) }, [ouverts])
  const visibles = deplies || ouverts
  return (
    <div className="border-t border-lin">
      <h3>
        <button
          type="button"
          aria-expanded={visibles}
          aria-controls={contenu}
          disabled={ouverts}
          onClick={() => setDeplies(!deplies)}
          className="flex min-h-12 w-full items-center justify-between gap-3 px-4 text-left font-medium hover:bg-lin-doux focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        >
          <span>{peutEcrire ? 'Modifier la parcelle' : 'Détails de la parcelle'}<span className="block text-sm font-normal text-muted-foreground">{peutEcrire && 'Tracé, '}{peutEcrire ? 'nom' : 'Nom'}, usage, sol, couleur, notes</span></span>
          {!ouverts && <ChevronDown className={`h-4 w-4 shrink-0 transition-transform motion-reduce:transition-none ${visibles ? 'rotate-180' : ''}`} aria-hidden />}
        </button>
      </h3>
      <div id={contenu} hidden={!visibles}>{children}</div>
    </div>
  )
}

/**
 * Panneau lateral droit pour afficher et editer les proprietes d'une parcelle.
 * Gere deux modes : edition (parcelle existante) et creation (nouvelle geometrie).
 */
export default function ParcellePanel({
  parcelle,
  isCreating,
  newGeometry,
  saisie,
  onSaisie,
  onAnnulerSaisie,
  enregistrement,
  onSave,
  onDelete,
  onDuplicate,
  onClose,
  parcelles,
  onMovementComplete,
  onBatimentAjoute,
  elevage,
  onModifierTrace,
  onDeplacerTrace,
}: ParcellePanelProps) {
  const peutEcrire = usePeutEcrire()
  const { nom, usages, typeSol, couleur, notes } = { ...champsParcelle(parcelle), ...saisie }

  // Determiner si le panneau est visible
  const isVisible = parcelle !== null || (isCreating && newGeometry !== null)
  if (!isVisible) return null

  const isEditMode = parcelle !== null
  // En création, il n'y a pas encore d'animaux : le formulaire seul, comme sur la carte du jardin.
  const vueElevage = isEditMode ? elevage : undefined
  const titre = vueElevage ? parcelle!.nom : isEditMode ? 'Modifier la parcelle' : 'Nouvelle parcelle'
  const cheptel = direCheptel({ tetes: parcelle?.betail?.totalTetes ?? 0, ruches: parcelle?.betail?.ruches ?? 0 })

  // Formater la surface en hectares
  const formatSurface = (surface: number | null | undefined): string => {
    if (surface == null) return '--'
    // D405 — sous un hectare, en m² comme la liste : 400 m² s'affichaient « 0.04 ha ».
    return formatSurfaceParcelle(surface)
  }

  const handleSave = () => {
    if (!nom.trim()) return

    const data: Partial<ParcelleGeoData> = {
      nom: nom.trim(),
      usage: usages.length > 0 ? usages.join(', ') : null,
      typeSol: typeSol ?? null,
      couleur,
      notes: notes.trim() || null,
    }

    // En mode creation, inclure la geometrie
    if (isCreating && newGeometry) {
      data.geometry = newGeometry
    }

    // En mode edition, inclure l'id
    if (isEditMode && parcelle) {
      data.id = parcelle.id
    }

    onSave(data)
  }

  const handleDelete = () => {
    if (parcelle) {
      onDelete(parcelle.id)
    }
  }

  const champs = (
      <ZoneSaisie classeAvis="mx-4 mt-4">
      {/* Contenu du formulaire */}
      <div className="flex-1 p-4 space-y-4">
        {vueElevage && peutEcrire && (
          <div className="grid gap-2">
            <Button type="button" variant="outline" className="min-h-11" onClick={onModifierTrace}><Pencil className="mr-2 h-4 w-4" aria-hidden />Modifier le tracé</Button>
            <Button type="button" variant="outline" className="min-h-11" onClick={onDeplacerTrace}><Move className="mr-2 h-4 w-4" aria-hidden />Déplacer la parcelle sur la carte</Button>
          </div>
        )}

        {/* Nom (obligatoire) */}
        <div className="space-y-2">
          <Label htmlFor="parcelle-nom">Nom *</Label>
          <Input
            id="parcelle-nom"
            value={nom}
            onChange={(e) => onSaisie({ nom: e.target.value })}
            placeholder="Nom de la parcelle"
            required
          />
        </div>

        {/* Usage (multi-selection) */}
        <div className="space-y-2">
          <Label>Usage</Label>
          <div className="flex flex-wrap gap-2">
            {USAGE_OPTIONS.map((opt) => {
              const checked = usages.includes(opt.value)
              return (
                <button
                  key={opt.value}
                  type="button"
                  aria-pressed={checked}
                  onClick={() => onSaisie({ usages: checked ? usages.filter(u => u !== opt.value) : [...usages, opt.value] })}
                  className={`px-3 py-1.5 text-xs rounded-full border transition-colors ${
                    checked
                      ? 'bg-emerald-100 border-emerald-400 text-emerald-800 font-medium'
                      : 'bg-white border-slate-200 text-slate-600 hover:border-slate-400'
                  }`}
                >
                  {opt.label}
                </button>
              )
            })}
          </div>
        </div>

        {/* Type de sol */}
        <div className="space-y-2">
          <Label htmlFor="parcelle-sol">Type de sol</Label>
          <Select value={typeSol ?? ''} onValueChange={(v) => onSaisie({ typeSol: v })}>
            <SelectTrigger id="parcelle-sol">
              <SelectValue placeholder="Sélectionner un type de sol" />
            </SelectTrigger>
            <SelectContent>
              {TYPE_SOL_OPTIONS.map((opt) => (
                <SelectItem key={opt.value} value={opt.value}>
                  {opt.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {/* Couleur */}
        <div className="space-y-2">
          <Label htmlFor="parcelle-couleur">Couleur</Label>
          <div className="flex items-center gap-2">
            <input
              id="parcelle-couleur"
              type="color"
              value={couleur}
              onChange={(e) => onSaisie({ couleur: e.target.value })}
              className="h-9 w-12 rounded border border-input cursor-pointer"
            />
            <span className="text-sm text-muted-foreground">{couleur}</span>
          </div>
        </div>

        {/* Notes */}
        <div className="space-y-2">
          <Label htmlFor="parcelle-notes">Notes</Label>
          <Textarea
            id="parcelle-notes"
            value={notes}
            onChange={(e) => onSaisie({ notes: e.target.value })}
            placeholder="Notes libres..."
            rows={3}
          />
        </div>

        {/* Informations en lecture seule (mode edition uniquement) */}
        {isEditMode && parcelle && (
          <div className="space-y-3 pt-2 border-t">
            <h3 className="text-sm font-medium text-slate-500 uppercase tracking-wide">
              Informations
            </h3>

            <div className="space-y-2">
              <div className="flex justify-between text-sm">
                <span className="text-muted-foreground">Surface</span>
                <span className="font-medium">{formatSurface(parcelle.surface)}</span>
              </div>

              {parcelle.commune && (
                <div className="flex justify-between text-sm">
                  <span className="text-muted-foreground">Commune</span>
                  <span className="font-medium">{parcelle.commune}</span>
                </div>
              )}

              {parcelle.section && (
                <div className="flex justify-between text-sm">
                  <span className="text-muted-foreground">Section</span>
                  <span className="font-medium">{parcelle.section}</span>
                </div>
              )}

              {parcelle.numero && (
                <div className="flex justify-between text-sm">
                  <span className="text-muted-foreground">Numéro</span>
                  <span className="font-medium">{parcelle.numero}</span>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Bétail présent (cartographie élevage 2026-07-21). L'éleveur le lit en tête de fiche. */}
        {!vueElevage && parcelle?.betail && cheptel && (
          <div className="space-y-3 pt-2 border-t">
            <h3 className="text-sm font-medium text-amber-700 uppercase tracking-wide">
              Bétail présent · {cheptel}
            </h3>
            <div className="flex flex-wrap gap-1.5">
              {parcelle.betail.parEspece.map((e) => (
                <span
                  key={e.espece}
                  className="rounded-full bg-amber-100 text-amber-800 px-2.5 py-1 text-xs font-medium"
                >
                  {e.count} {e.espece}
                </span>
              ))}
            </div>
            {parcelle.betail.lots.length > 0 && (
              <div className="space-y-1">
                <p className="text-xs text-muted-foreground">Lots</p>
                {parcelle.betail.lots.map((l) => (
                  <div key={l.id} className="rounded-md border p-2 space-y-2">
                    <div className="flex items-center justify-between gap-2 text-sm">
                      <Link href={`/elevage/lots/${l.id}`} className="min-w-0 truncate hover:underline">
                        {nomLot(l)}
                      </Link>
                      <span className="shrink-0 text-muted-foreground">{direEffectif(l.presentes ?? l.quantiteActuelle, !!l.rucher)} · {l.espece}</span>
                    </div>
                    <DeplacerCheptel cible={{ type: 'lot', id: l.id, nom: nomLot(l) }} parcelleId={parcelle.id} parcelles={parcelles} onDeplace={onMovementComplete} />
                  </div>
                ))}
              </div>
            )}
            {parcelle.betail.animauxIndividuels > 0 && (
              <div className="space-y-2">
                <p className="text-xs text-muted-foreground">Animaux individuels</p>
                {parcelle.betail.animaux.map((animal) => (
                  <div key={animal.id} className="rounded-md border p-2 space-y-2">
                    <p className="text-sm font-medium">{nomAnimal(animal)} <span className="font-normal text-muted-foreground">· {animal.espece}</span></p>
                    <DeplacerCheptel cible={{ type: 'animal', id: animal.id, nom: nomAnimal(animal), duLot: animal.duLot }} parcelleId={parcelle.id} parcelles={parcelles} onDeplace={onMovementComplete} />
                  </div>
                ))}
                <Link href="/elevage?tab=animaux" className="block text-sm text-amber-700 hover:underline">Voir tous les animaux →</Link>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Boutons d'action */}
      <div className="p-4 border-t space-y-2">
        {isEditMode && saisieModifiee(parcelle, saisie) && (
          <div className="flex flex-wrap items-center justify-between gap-x-2 text-sm text-amber-800">
            <p>Modifications non enregistrées.</p>
            <Button type="button" variant="link" className="min-h-11 px-0 text-amber-800 underline" disabled={enregistrement} onClick={onAnnulerSaisie}>
              Les annuler
            </Button>
          </div>
        )}
        <Button
          onClick={handleSave}
          disabled={!nom.trim() || enregistrement}
          className="w-full bg-green-600 hover:bg-green-700 text-white"
        >
          <Save className="h-4 w-4 mr-2" />
          {enregistrement ? 'Enregistrement…' : 'Enregistrer'}
        </Button>

        {isEditMode && parcelle && onDuplicate && (
          <Button
            type="button"
            variant="outline"
            onClick={() => onDuplicate(parcelle.id)}
            className="w-full"
            title="Créer une parcelle de même tracé, posée à côté de celle-ci"
          >
            <Copy className="h-4 w-4 mr-2" />
            Dupliquer
          </Button>
        )}

        {isEditMode && (
          <Button
            variant="destructive"
            onClick={handleDelete}
            className="w-full"
          >
            <Trash2 className="h-4 w-4 mr-2" />
            Supprimer
          </Button>
        )}
      </div>

      {/* Export satellite vers plan 2D */}
      {isEditMode && parcelle && <SatelliteExport geometry={parcelle.geometry} parcelleId={parcelle.id} />}
      </ZoneSaisie>
  )

  return (
    // `relative` : sans repère ici, les textes pour lecteur d'écran étiraient la carte, qui défilait avec la fiche.
    <div className={`w-full md:w-80 ${vueElevage ? 'overscroll-contain pb-20 xl:w-96' : ''} relative bg-white shadow-lg h-full overflow-y-auto border-l flex flex-col`}>
      {/* En-tete */}
      <div className={`flex items-center justify-between p-4 border-b ${vueElevage ? 'sticky top-0 z-10 gap-3 bg-white py-2' : ''}`}>
        <div className="min-w-0">
          <h2 className="break-words text-lg font-semibold text-slate-900">{titre}</h2>
          {vueElevage && <p className="text-sm tabular-nums text-muted-foreground">{[cheptel, parcelle!.surface != null && formatSurface(parcelle!.surface)].filter(Boolean).join(' · ')}</p>}
        </div>
        <Button variant="ghost" size="icon" className={vueElevage ? 'h-11 w-11 shrink-0' : undefined} onClick={onClose} aria-label="Fermer la fiche" title="Fermer la fiche">
          <X className="h-4 w-4" />
        </Button>
      </div>

      {vueElevage ? (
        <>
          <FicheElevageParcelle key={parcelle!.id} parcelle={parcelle!} parcelles={parcelles} lecture={vueElevage} onDeplace={onMovementComplete} onBatimentAjoute={onBatimentAjoute} />
          <ChampsReplies key={`champs-${parcelle!.id}`} ouverts={saisieModifiee(parcelle, saisie)}>{champs}</ChampsReplies>
        </>
      ) : champs}
    </div>
  )
}

/**
 * Bloc d'export de l'image satellite vers le plan 2D
 */
function SatelliteExport({ geometry, parcelleId }: { geometry: string; parcelleId: string }) {
  const [capturing, setCapturing] = useState(false)
  const [captured, setCaptured] = useState(false)
  const [erreur, setErreur] = useState<string | null>(null)

  const handleCapture = async () => {
    setCapturing(true)
    setCaptured(false)
    setErreur(null)

    try {
      // Une parcelle peut avoir des arbres relevés quelques mètres au-delà de
      // son contour administratif. Ils doivent faire partie de l'étendue de
      // l'orthophoto afin que 2D et 3D montrent leur vraie position.
      const arbresRes = await fetch(`/api/arbres?parcelle=${encodeURIComponent(parcelleId)}`)
      // Non lus, ils sortiraient du fond enregistré sans que rien ne le dise.
      if (lectureRatee(arbresRes)) throw new Error("Les arbres de la parcelle n'ont pas pu être lus. Réessayez.")
      const arbres: unknown = arbresRes.ok ? await arbresRes.json() : null
      const pointsGps: PointGps[] = (Array.isArray(arbres) ? arbres : [])
        .filter(
          (arbre: { gpsLat?: unknown; gpsLng?: unknown }) =>
            typeof arbre.gpsLat === 'number' &&
            Number.isFinite(arbre.gpsLat) &&
            typeof arbre.gpsLng === 'number' &&
            Number.isFinite(arbre.gpsLng)
        )
        .map((arbre: { gpsLat: number; gpsLng: number }) => ({
          lat: arbre.gpsLat,
          lng: arbre.gpsLng,
        }))
      const bbox = calculerBboxCapture(geometry, pointsGps)
      const dimensions = bbox ? dimensionsCaptureMetrique(bbox) : null
      if (!bbox || !dimensions) throw new Error('Géométrie de parcelle illisible')

      const res = await fetch(
        `/api/carte/satellite?bbox=${bbox.lng1},${bbox.lat1},${bbox.lng2},${bbox.lat2}&width=${dimensions.width}&height=${dimensions.height}`
      )
      if (!res.ok) throw new Error("Impossible de récupérer l'image satellite IGN")

      const data = await res.json()

      // Persistance serveur (FondPlan) : le fond suit le compte sur tous les
      // appareils, et l'échelle m/px issue du bbox géographique arrive déjà
      // calibrée — aucun réglage manuel nécessaire sur le plan 2D.
      const blob = await (await fetch(data.image)).blob()
      const formData = new FormData()
      formData.append('parcelle', parcelleId)
      formData.append('file', blob, 'satellite-ign.jpg')
      formData.append('opacity', '0.8')
      formData.append('scale', String((data.dimensions.scaleX + data.dimensions.scaleY) / 2))
      formData.append('offsetX', '0')
      formData.append('offsetY', '0')
      formData.append('rotation', '0')

      // Contour de la parcelle dessiné sur la carte → visible sur le plan 2D
      const contour = contourEnPixels(geometry, bbox, data.width, data.height)
      if (contour) formData.append('contour', JSON.stringify(contour))

      const up = await fetch('/api/jardin/fond', { method: 'POST', body: formData })
      if (!up.ok) {
        const err = await up.json().catch(() => null)
        throw new Error(err?.error || "Enregistrement du fond impossible")
      }

      setCaptured(true)
    } catch (err) {
      console.error('Capture satellite:', err)
      setErreur(err instanceof Error ? err.message : 'Capture impossible')
    } finally {
      setCapturing(false)
    }
  }

  return (
    <div className="p-4 border-t space-y-3">
      <h3 className="text-sm font-medium text-slate-500 uppercase tracking-wide">
        Plan 2D
      </h3>
      <p className="text-xs text-muted-foreground">
        Utiliser la photo satellite de cette parcelle comme fond du plan 2D. L&apos;échelle
        est calée automatiquement et le fond est enregistré sur votre compte.
      </p>

      {erreur && <p className="text-xs font-medium text-red-600">{erreur}</p>}

      {!captured ? (
        <Button
          variant="outline"
          onClick={handleCapture}
          disabled={capturing}
          className="w-full"
        >
          {capturing ? (
            <>
              <Loader2 className="h-4 w-4 mr-2 animate-spin" />
              Capture en cours...
            </>
          ) : (
            <>
              <Camera className="h-4 w-4 mr-2" />
              Capturer le fond satellite
            </>
          )}
        </Button>
      ) : (
        <div className="space-y-2">
          <p className="text-sm text-green-700 font-medium">
            Fond satellite applique au plan 2D.
          </p>
          <Link href={`/jardin?parcelle=${parcelleId}`}>
            <Button variant="outline" className="w-full">
              <ExternalLink className="h-4 w-4 mr-2" />
              Ouvrir le plan 2D
            </Button>
          </Link>
        </div>
      )}
    </div>
  )
}
