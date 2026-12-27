"use client"

import { PenTool, FileDown, X, Pencil, Move, Check } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { usePeutEcrire } from "@/components/exploitation/ZoneSaisie"

interface MapToolbarProps {
  onDrawStart: () => void
  onCadastreOpen: () => void
  isDrawing: boolean
  onDrawCancel: () => void
  /** Une parcelle est sélectionnée */
  hasSelection?: boolean
  /** Mode édition actif */
  isEditing?: boolean
  editMode?: "vertices" | "move"
  onEditVertices?: () => void
  onEditMove?: () => void
  onEditConfirm?: () => void
  onEditCancel?: () => void
}

export default function MapToolbar({
  onDrawStart,
  onCadastreOpen,
  isDrawing,
  onDrawCancel,
  hasSelection = false,
  isEditing = false,
  editMode,
  onEditVertices,
  onEditMove,
  onEditConfirm,
  onEditCancel,
}: MapToolbarProps) {
  const peutEcrire = usePeutEcrire()
  // Une parcelle choisie ajoute deux boutons : la barre sortait alors de l'écran
  // des deux côtés. Les largeurs sont celles de la carte (le conteneur), que la
  // liste et la fiche réduisent aussi sur tablette. Un libellé masqué reste lu.
  const second = hasSelection ? "sr-only [@container_(min-width:660px)]:not-sr-only" : undefined
  const suite = "sr-only [@container_(min-width:400px)]:not-sr-only"
  const premier = "sr-only [@container_(min-width:320px)]:not-sr-only"
  const iconePremier = "h-4 w-4 [@container_(min-width:320px)_and_(max-width:659px)]:hidden"
  return (
    <div className="absolute top-4 left-1/2 -translate-x-1/2 z-[1000] w-max max-w-[calc(100%-0.5rem)] bg-white shadow-md rounded-lg flex flex-wrap items-center justify-center gap-1 p-2 [@container_(max-width:319px)]:[&_button]:px-2 [@container_(min-width:660px)]:gap-2">
      {isEditing ? (
        <>
          <span className="text-sm text-blue-600 font-medium px-2">
            {editMode === "vertices"
              ? "Glissez les sommets pour modifier le tracé"
              : "Glissez la parcelle pour la déplacer"}
          </span>
          <Button
            size="sm"
            onClick={onEditConfirm}
            className="flex items-center gap-2 bg-green-600 hover:bg-green-700 text-white"
          >
            <Check className="h-4 w-4" />
            Valider
          </Button>
          <Button
            variant="destructive"
            size="sm"
            onClick={onEditCancel}
            className="flex items-center gap-2"
          >
            <X className="h-4 w-4" />
            Annuler
          </Button>
        </>
      ) : isDrawing ? (
        <>
          <span className="text-sm text-muted-foreground px-2">
            Cliquez sur la carte pour placer les points du polygone
          </span>
          <Button
            variant="destructive"
            size="sm"
            onClick={onDrawCancel}
            className="flex items-center gap-2"
          >
            <X className="h-4 w-4" />
            Annuler
          </Button>
        </>
      ) : (
        <>
          {hasSelection && peutEcrire && (
            <>
              <Button
                variant="outline"
                size="sm"
                onClick={onEditVertices}
                className="flex items-center gap-2 border-blue-300 text-blue-700 hover:bg-blue-50"
              >
                <Pencil className={iconePremier} />
                <span className={premier}>Modifier le tracé</span>
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={onEditMove}
                className="flex items-center gap-2 border-blue-300 text-blue-700 hover:bg-blue-50"
              >
                <Move className={iconePremier} />
                <span className={premier}>Déplacer</span>
              </Button>
              <div className="w-px h-6 bg-slate-200" />
            </>
          )}
          {peutEcrire && (
            <>
              <Button
                variant="outline"
                size="sm"
                onClick={onDrawStart}
                className="flex items-center gap-2"
              >
                <PenTool className="h-4 w-4" />
                <span className={second}>Dessiner<span className={suite}> une parcelle</span></span>
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={onCadastreOpen}
                className="flex items-center gap-2"
              >
                <FileDown className="h-4 w-4" />
                <span className={second}>Importer<span className={suite}> du cadastre</span></span>
              </Button>
            </>
          )}
        </>
      )}
    </div>
  )
}
