"use client"

import * as React from "react"
import Link from "next/link"
import { ColumnDef } from "@tanstack/react-table"
import { ArrowLeft, MapPin, Pencil, Trash2, Plus, Map as MapIcon } from "lucide-react"

import { DataTable } from "@/components/tables/DataTable"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog"
import { useToast } from "@/hooks/use-toast"
import { ParcelleFormDialog } from "@/components/parcelles/ParcelleFormDialog"
import {
  COUCHE_COLORS,
  COUCHE_LABELS,
  formatSurface,
  formatEntites,
  resoudreCouches,
  type ParcelleWithRelations,
} from "@/components/parcelles/parcelle-constants"

const createColumns = (): ColumnDef<ParcelleWithRelations>[] => [
  {
    accessorKey: "nom",
    header: "Nom",
    cell: ({ getValue }) => (
      <span className="font-medium">{getValue() as string}</span>
    ),
  },
  {
    accessorKey: "surface",
    header: "Surface",
    cell: ({ getValue }) => formatSurface(getValue() as number | null),
  },
  {
    id: "couches",
    header: "Couches",
    cell: ({ row }) => {
      const couches = resoudreCouches(row.original)
      if (!couches?.length) return <span className="text-muted-foreground">-</span>
      return (
        <div className="flex flex-wrap gap-1">
          {couches.map((c) => (
            <Badge key={c} variant="secondary" className={`text-xs ${COUCHE_COLORS[c] || ""}`}>
              {COUCHE_LABELS[c] || c}
            </Badge>
          ))}
        </div>
      )
    },
  },
  {
    id: "entites",
    header: "Entités rattachées",
    cell: ({ row }) => {
      const text = formatEntites(row.original._count)
      return text
        ? <span className="text-sm">{text}</span>
        : <span className="text-muted-foreground">-</span>
    },
  },
]

function ParcelleCard({
  parcelle,
  onEdit,
  onDelete,
}: {
  parcelle: ParcelleWithRelations
  onEdit: (p: ParcelleWithRelations) => void
  onDelete: (p: ParcelleWithRelations) => void
}) {
  const entites = formatEntites(parcelle._count)
  return (
    <div className="bg-white rounded-lg border p-4 space-y-2">
      <div className="flex items-center justify-between">
        <span className="font-medium text-base">{parcelle.nom}</span>
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="sm" className="h-8 w-8 p-0" onClick={() => onEdit(parcelle)} aria-label={`Modifier ${parcelle.nom}`} title="Modifier">
            <Pencil className="h-4 w-4 text-blue-600" aria-hidden="true" />
          </Button>
          <Button variant="ghost" size="sm" className="h-8 w-8 p-0" onClick={() => onDelete(parcelle)} aria-label={`Supprimer ${parcelle.nom}`} title="Supprimer">
            <Trash2 className="h-4 w-4 text-red-600" aria-hidden="true" />
          </Button>
        </div>
      </div>
      <div className="flex items-center gap-3 text-sm text-muted-foreground">
        <span>{formatSurface(parcelle.surface)}</span>
        {entites && <span>{entites}</span>}
      </div>
      {(() => {
        const couches = resoudreCouches(parcelle)
        if (couches.length === 0) return null
        return (
          <div className="flex flex-wrap gap-1">
            {couches.map((c) => (
              <Badge key={c} variant="secondary" className={`text-xs ${COUCHE_COLORS[c] || ""}`}>
                {COUCHE_LABELS[c] || c}
              </Badge>
            ))}
          </div>
        )
      })()}
    </div>
  )
}

export default function ParcellesPage() {
  const { toast } = useToast()
  const [data, setData] = React.useState<ParcelleWithRelations[]>([])
  const [isLoading, setIsLoading] = React.useState(true)
  const [erreurChargement, setErreurChargement] = React.useState(false)
  const [dialogOpen, setDialogOpen] = React.useState(false)
  const [editingParcelle, setEditingParcelle] = React.useState<ParcelleWithRelations | null>(null)
  const [deletingParcelle, setDeletingParcelle] = React.useState<ParcelleWithRelations | null>(null)
  const [isDeleting, setIsDeleting] = React.useState(false)

  const fetchData = React.useCallback(async () => {
    setIsLoading(true)
    try {
      const res = await fetch("/api/parcelles")
      if (!res.ok) throw new Error("Erreur chargement")
      const result = await res.json()
      setData(Array.isArray(result) ? result : [])
      setErreurChargement(false)
    } catch {
      setErreurChargement(true)
      toast({ variant: "destructive", title: "Erreur", description: "Impossible de charger les parcelles" })
    } finally {
      setIsLoading(false)
    }
  }, [toast])

  const columns = React.useMemo(() => createColumns(), [])

  React.useEffect(() => {
    fetchData()
  }, [fetchData])

  const handleAdd = () => {
    setEditingParcelle(null)
    setDialogOpen(true)
  }

  const handleEdit = (row: ParcelleWithRelations) => {
    setEditingParcelle(row)
    setDialogOpen(true)
  }

  // FB-YV1HCU — ce que la suppression détache est annoncé par le serveur, seul
  // à tout compter (arbres morts, objets du plan, capteurs, campagnes…). Le
  // dialogue additionnait trois compteurs de la liste et en annonçait moins.
  const [avertissementSuppression, setAvertissementSuppression] = React.useState<string | null>(null)
  const fermerSuppression = () => {
    setDeletingParcelle(null)
    setAvertissementSuppression(null)
  }
  const handleDelete = (row: ParcelleWithRelations) => {
    setAvertissementSuppression(null)
    setDeletingParcelle(row)
  }

  const confirmDelete = async () => {
    if (!deletingParcelle) return
    setIsDeleting(true)
    try {
      // Premier envoi sans confirmation : si la parcelle porte des éléments,
      // la route répond 409 avec leur décompte, affiché avant le second envoi.
      const res = await fetch(`/api/parcelles/${deletingParcelle.id}${avertissementSuppression ? "?confirme=1" : ""}`, { method: "DELETE" })
      if (!res.ok) {
        const refus = await res.json().catch(() => null)
        if (res.status === 409 && refus?.code === "PARCELLE_RATTACHEE" && !avertissementSuppression) {
          setAvertissementSuppression(refus.error || "Cette parcelle porte des éléments qui seront détachés.")
          return
        }
        toast({ variant: "destructive", title: "Suppression impossible", description: refus?.error || "Impossible de supprimer la parcelle" })
        fermerSuppression()
        return
      }
      toast({ title: "Parcelle supprimée", description: `"${deletingParcelle.nom}" a été supprimée` })
      fermerSuppression()
      fetchData()
    } catch {
      toast({ variant: "destructive", title: "Erreur", description: "Impossible de supprimer la parcelle" })
    } finally {
      setIsDeleting(false)
    }
  }

  const handleDialogClose = (saved?: boolean) => {
    setDialogOpen(false)
    setEditingParcelle(null)
    if (saved) fetchData()
  }

  // Lecture en échec : ne pas annoncer une ferme sans parcelle.
  const messageVide = erreurChargement
    ? "Les parcelles n'ont pas pu être chargées. Utilisez Actualiser pour réessayer."
    : "Aucune parcelle trouvée. Cliquez sur Ajouter pour créer la première."
  const totalSurface = data.reduce((sum, p) => sum + (p.surface || 0), 0)

  return (
    <div className="min-h-screen bg-slate-50 aurora-bg-subtle">
      <div className="fixed inset-0 dot-grid opacity-40 pointer-events-none" aria-hidden="true" />

      <header className="border-b bg-white/80 backdrop-blur-sm sticky top-0 z-50">
        <div className="container mx-auto px-4 py-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <Link href="/">
              <Button variant="ghost" size="sm">
                <ArrowLeft className="h-4 w-4 mr-2" />
                Accueil
              </Button>
            </Link>
            <div className="flex items-center gap-2">
              <MapPin className="h-6 w-6 text-purple-600" />
              <h1 className="text-xl font-bold">Parcelles</h1>
            </div>
          </div>
          <div className="flex min-w-0 max-w-full flex-wrap items-center gap-3">
            <Link href="/jardin/carte">
              <Button variant="outline" size="sm" className="text-purple-700 border-purple-300 hover:bg-purple-50">
                <MapIcon className="h-4 w-4 mr-1" />
                <span>Carte</span>
              </Button>
            </Link>
            <span className="min-w-0 whitespace-normal break-words text-sm text-muted-foreground">
              {erreurChargement && data.length === 0
                ? "Parcelles non chargées"
                : <>{data.length} parcelle{data.length > 1 ? "s" : ""} {totalSurface > 0 && `\u2022 ${formatSurface(totalSurface)} au total`}</>}
            </span>
          </div>
        </div>
      </header>

      <main className="container mx-auto px-4 py-6">
        {/* Desktop: DataTable */}
        <div className="hidden md:block">
          <DataTable
            columns={columns}
            data={data}
            isLoading={isLoading}
            showPagination={false}
            onAdd={handleAdd}
            onRefresh={fetchData}
            onRowEdit={handleEdit}
            onRowDelete={handleDelete}
            searchPlaceholder="Rechercher une parcelle..."
            emptyMessage={messageVide}
          />
        </div>

        {/* Mobile: Cards */}
        <div className="md:hidden space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-sm text-muted-foreground">{erreurChargement && data.length === 0 ? "" : `${data.length} résultat${data.length > 1 ? "s" : ""}`}</span>
            <Button size="sm" onClick={handleAdd}>
              <Plus className="h-4 w-4 mr-2" />
              Ajouter
            </Button>
          </div>
          {isLoading ? (
            <div className="space-y-3">
              {Array.from({ length: 3 }).map((_, i) => (
                <div key={i} className="bg-white rounded-lg border p-4 h-24 animate-pulse" />
              ))}
            </div>
          ) : data.length === 0 ? (
            <div className="text-center py-12 text-muted-foreground">
              <p>{erreurChargement ? "Les parcelles n'ont pas pu être chargées." : messageVide}</p>
              {erreurChargement && <Button variant="outline" className="mt-3 min-h-11" onClick={fetchData}>Réessayer</Button>}
            </div>
          ) : (
            data.map((p) => (
              <ParcelleCard key={p.id} parcelle={p} onEdit={handleEdit} onDelete={handleDelete} />
            ))
          )}
        </div>
      </main>

      <ParcelleFormDialog
        open={dialogOpen}
        parcelle={editingParcelle}
        onClose={handleDialogClose}
      />

      {/* Dialog de confirmation de suppression */}
      <Dialog open={!!deletingParcelle} onOpenChange={(v) => !v && fermerSuppression()}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Supprimer la parcelle</DialogTitle>
            <DialogDescription>
              Supprimer la parcelle &laquo;{deletingParcelle?.nom}&raquo; ?
              {avertissementSuppression && (
                <span role="alert" className="block mt-2 text-amber-700 font-medium">
                  {avertissementSuppression}
                </span>
              )}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={fermerSuppression} disabled={isDeleting}>
              Annuler
            </Button>
            <Button variant="destructive" onClick={confirmDelete} disabled={isDeleting}>
              {isDeleting ? "Suppression..." : avertissementSuppression ? "Supprimer quand même" : "Supprimer"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
