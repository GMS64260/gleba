"use client"

/**
 * Page Associations de plantes (compagnonnage)
 * Liste des associations avec leurs details
 */

import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useSession } from "next-auth/react"
import { ColumnDef } from "@tanstack/react-table"
import { ArrowLeft, Heart, Users } from "lucide-react"

import { DataTable } from "@/components/tables/DataTable"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { useToast } from "@/hooks/use-toast"
import { confirmDialog } from "@/lib/global-dialog"
import { associationDetailTitle } from "@/lib/association-display"
import { AppHeader, PageToolbar } from "@/components/shell/AppHeader"
import { telechargerCsv } from "@/app/maraichage/planification/export-csv"
import { libelleType, lignesCsvAssociations, texteDescription, texteDetails } from "./texte-association"

// Type pour les associations avec relations
interface AssociationWithRelations {
  id: string
  nom: string
  type: string
  description: string | null
  notes: string | null
  details: {
    id: number
    especeId: string | null
    familleId: string | null
    groupe: string | null
    requise: boolean
    espece: { id: string; couleur: string | null } | null
    famille: { id: string; couleur: string | null } | null
  }[]
}

// Colonnes du tableau
const columns: ColumnDef<AssociationWithRelations>[] = [
  {
    accessorKey: "nom",
    header: "Association",
    cell: ({ row }) => {
      const asso = row.original
      return (
        <div className="flex items-center gap-2">
          <Heart className="h-4 w-4 text-pink-500" />
          <span className="font-medium">{asso.nom}</span>
        </div>
      )
    },
  },
  {
    id: "type",
    // Valeur texte : permet de chercher et de trier « Incompatible ».
    accessorFn: (a) => libelleType(a.type),
    header: "Type",
    cell: ({ row }) => (
      <Badge variant={row.original.type === "incompatible" ? "destructive" : "outline"} className="text-xs">
        {libelleType(row.original.type)}
      </Badge>
    ),
  },
  {
    id: "details",
    // Valeur texte (et non le tableau) : sans elle la recherche ignore la colonne.
    accessorFn: (a) => texteDetails(a),
    header: "Espèces/Familles",
    cell: ({ row }) => {
      const details = row.original.details
      if (!details || details.length === 0) {
        return <span className="text-muted-foreground">-</span>
      }

      return (
        <div className="flex flex-wrap gap-1">
          {details.slice(0, 5).map((d, i) => {
            const name = d.especeId || d.familleId || d.groupe || "?"
            const color = d.espece?.couleur || d.famille?.couleur || "#888"
            const incompatible = row.original.type === "incompatible"
            return (
              <Badge
                key={i}
                variant={incompatible ? "destructive" : d.requise ? "default" : "outline"}
                className="text-xs"
                style={incompatible ? undefined : { borderColor: color }}
                title={associationDetailTitle(row.original.type, d.requise)}
              >
                {d.requise && "★ "}
                {name}
              </Badge>
            )
          })}
          {details.length > 5 && (
            <Badge variant="secondary" className="text-xs">
              +{details.length - 5}
            </Badge>
          )}
        </div>
      )
    },
  },
  {
    id: "description",
    accessorFn: (a) => texteDescription(a),
    header: "Description",
    cell: ({ getValue }) => {
      const desc = getValue() as string
      if (!desc) return <span className="text-muted-foreground">-</span>
      return (
        <span className="text-sm text-muted-foreground line-clamp-2">
          {desc}
        </span>
      )
    },
  },
  {
    id: "nbRequises",
    header: "Pivots (★)",
    cell: ({ row }) => {
      const count = row.original.details.filter((d) => d.requise).length
      return count > 0 ? (
        <Badge variant="default" className="bg-green-600">
          {count}
        </Badge>
      ) : (
        <span className="text-muted-foreground">0</span>
      )
    },
  },
  {
    id: "nbTotal",
    header: "Total",
    cell: ({ row }) => row.original.details.length,
  },
]

export default function AssociationsPage() {
  const router = useRouter()
  const { data: session } = useSession()
  const estAdmin = session?.user?.role === "ADMIN"
  const { toast } = useToast()
  const [data, setData] = React.useState<AssociationWithRelations[]>([])
  const [isLoading, setIsLoading] = React.useState(true)
  const [erreur, setErreur] = React.useState(false)

  // Charger les données
  const fetchData = React.useCallback(async () => {
    setIsLoading(true)
    setErreur(false)
    try {
      const response = await fetch("/api/associations")
      if (!response.ok) throw new Error("Erreur lors du chargement")
      const result = await response.json()
      setData(result)
    } catch {
      // Un échec ne doit pas se lire comme « aucune association ».
      setErreur(true)
      toast({
        variant: "destructive",
        title: "Erreur",
        description: "Impossible de charger les associations",
      })
    } finally {
      setIsLoading(false)
    }
  }, [toast])

  React.useEffect(() => {
    fetchData()
  }, [fetchData])

  // Handlers
  const handleAdd = () => {
    router.push("/maraichage/associations/new")
  }

  const handleRowClick = (row: AssociationWithRelations) => {
    router.push(`/maraichage/associations/${row.id}`)
  }

  const handleEdit = (row: AssociationWithRelations) => {
    router.push(`/maraichage/associations/${row.id}`)
  }

  const handleDelete = async (row: AssociationWithRelations) => {
    if (!(await confirmDialog(`Supprimer l'association "${row.nom}" ?`))) return

    try {
      const response = await fetch(`/api/associations/${row.id}`, {
        method: "DELETE",
      })
      if (!response.ok) {
        const corps = await response.json().catch(() => null)
        throw new Error(corps?.error || "Impossible de supprimer l'association")
      }
      toast({
        title: "Association supprimée",
        description: `L'association "${row.nom}" a été supprimée`,
      })
      fetchData()
    } catch (err) {
      toast({
        variant: "destructive",
        title: "Erreur",
        description: err instanceof Error ? err.message : "Impossible de supprimer l'association",
      })
    }
  }

  // Export CSV
  const handleExport = (lignes: AssociationWithRelations[]) => {
    telechargerCsv("associations.csv", lignesCsvAssociations(lignes))
  }

  return (
    <div className="min-h-screen bg-slate-50 aurora-bg-subtle">
      <div className="fixed inset-0 dot-grid opacity-40 pointer-events-none" aria-hidden="true" />
      <AppHeader current="maraichage" showLune />
      <PageToolbar>
        {/* Responsive 360px — le titre « Associations de plantes » déborde sinon */}
        <div className="flex items-center gap-4 flex-wrap">
          <Link href="/">
            <Button variant="ghost" size="sm">
              <ArrowLeft className="h-4 w-4 mr-2" />
              Accueil
            </Button>
          </Link>
          <div className="flex items-center gap-2">
            <Heart className="h-6 w-6 text-pink-600" />
            <h1 className="text-xl font-bold">Associations de plantes</h1>
          </div>
        </div>
      </PageToolbar>

      {/* Content */}
      <main className="container mx-auto px-4 py-6">
        {/* Info */}
        <div className="mb-4 p-4 bg-pink-50 rounded-lg border border-pink-200">
          <div className="flex items-start gap-3">
            <Users className="h-5 w-5 text-pink-600 mt-0.5" />
            <div className="text-sm text-pink-800">
              <p className="font-medium">Compagnonnage</p>
              <p className="mt-1 text-pink-700">
                Les associations de plantes (compagnonnage) définissent quelles espèces ou familles
                se bénéficient mutuellement lorsqu&apos;elles sont cultivées à proximité.
                L&apos;étoile (★) marque l&apos;espèce <strong>pivot</strong> : la règle la relie à chacune
                des autres, sans rien dire des autres entre elles ;
                un badge <strong>rouge</strong> signale une association incompatible à éviter.
                {!estAdmin && " Ce référentiel est commun à toutes les exploitations : il est géré par l'administration."}
              </p>
            </div>
          </div>
        </div>

        {erreur && (
          <div
            role="alert"
            className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800"
          >
            <span>Les associations n&apos;ont pas pu être chargées.</span>
            <Button variant="outline" size="sm" onClick={fetchData}>
              Réessayer
            </Button>
          </div>
        )}

        <DataTable
          columns={columns}
          data={data}
          isLoading={isLoading}
          showPagination={true}
          pageSize={20}
          // Référentiel global : création, modification et suppression sont
          // réservées à l'administration (routes en `requireAdminApi`).
          onAdd={estAdmin ? handleAdd : undefined}
          onRefresh={fetchData}
          onExport={handleExport}
          onRowClick={handleRowClick}
          onRowEdit={estAdmin ? handleEdit : undefined}
          onRowDelete={estAdmin ? handleDelete : undefined}
          searchPlaceholder="Rechercher une association..."
          emptyMessage={
            erreur
              ? "Chargement impossible."
              : estAdmin
                ? "Aucune association trouvée. Cliquez sur + pour en créer une."
                : "Aucune association trouvée."
          }
        />
      </main>
    </div>
  )
}
