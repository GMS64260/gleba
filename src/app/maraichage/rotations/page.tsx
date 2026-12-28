"use client"

/**
 * Page Rotations - Plans de rotation des cultures
 */

import { ListeRepliable } from "@/components/ui/liste-repliable"
import { telechargerCsv } from "@/app/maraichage/planification/export-csv"
import * as React from "react"
import { useDerniereDemande } from "@/hooks/use-derniere-demande"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useSession } from "next-auth/react"
import { ColumnDef } from "@tanstack/react-table"
import { ArrowLeft, RefreshCw, CheckCircle2, XCircle, LayoutGrid, AlertTriangle } from "lucide-react"

import { DataTable } from "@/components/tables/DataTable"
import { ErreurChargementPlanification } from "@/components/maraichage/SelecteurAnneePlanification"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { useToast } from "@/hooks/use-toast"
import { confirmDialog } from "@/lib/global-dialog"
import {
  isRotationActiveNonApplied,
  isRotationIncomplete,
} from "@/lib/rotation-status"
import { AppHeader, PageToolbar } from "@/components/shell/AppHeader"

// Type pour les rotations avec relations
interface RotationDetail {
  id: number
  annee: number
  itpId: string | null
  itp: {
    id: string
    espece: { id: string; couleur: string | null } | null
  } | null
}

interface RotationWithRelations {
  id: string
  active: boolean
  nbAnnees: number | null
  notes: string | null
  details: RotationDetail[]
  _count: { planches: number }
}

// Composant pour afficher le resume des annees
function RotationYears({ details }: { details: RotationDetail[] }) {
  if (details.length === 0) return <span className="text-muted-foreground">-</span>

  return (
    <div className="flex gap-1 flex-wrap">
      {details.map((d) => {
        const couleur = d.itp?.espece?.couleur || '#888888'
        const label = d.itp?.espece?.id || d.itp?.id || '?'
        return (
          <Badge
            key={d.id}
            variant="outline"
            className="text-xs px-1.5"
            style={{ borderColor: couleur, backgroundColor: `${couleur}20` }}
          >
            A{d.annee}: {label}
          </Badge>
        )
      })}
    </div>
  )
}

// Colonnes du tableau
const columns: ColumnDef<RotationWithRelations>[] = [
  {
    accessorKey: "id",
    header: "Rotation",
    cell: ({ row }) => (
      <span className="font-medium">{row.original.id}</span>
    ),
  },
  {
    accessorKey: "active",
    header: "Statut",
    // Bug cmp8rvylm (Marc 2026-05-16) — un badge "Active" vert masquait des
    // rotations sans aucune planche et sans détails. On distingue désormais :
    //   - Active appliquée (>=1 planche, détails non vides) → vert plein
    //   - Active orpheline (0 planche) → vert pâle + ⚠
    //   - Active vide (0 détail) → orange "Incomplète"
    //   - Inactive → secondaire
    cell: ({ row }) => {
      const r = row.original
      if (!r.active) {
        return (
          <Badge variant="secondary">
            <XCircle className="h-3 w-3 mr-1" />
            Inactive
          </Badge>
        )
      }
      if (isRotationIncomplete(r)) {
        return (
          <Badge variant="outline" className="border-orange-400 text-orange-700 bg-orange-50">
            <AlertTriangle className="h-3 w-3 mr-1" />
            Incomplète
          </Badge>
        )
      }
      if (isRotationActiveNonApplied(r)) {
        return (
          <Badge variant="outline" className="border-amber-400 text-amber-800 bg-amber-50">
            <AlertTriangle className="h-3 w-3 mr-1" />
            Active (non appliquée)
          </Badge>
        )
      }
      return (
        <Badge variant="default" className="bg-green-600">
          <CheckCircle2 className="h-3 w-3 mr-1" />
          Active
        </Badge>
      )
    },
  },
  {
    accessorKey: "nbAnnees",
    header: "Cycle",
    cell: ({ getValue }) => {
      const val = getValue() as number | null
      return val ? `${val} an${val > 1 ? 's' : ''}` : "-"
    },
  },
  {
    id: "details",
    header: "Plan de rotation",
    cell: ({ row }) => <RotationYears details={row.original.details} />,
  },
  {
    accessorKey: "_count.planches",
    header: "Planches",
    cell: ({ getValue }) => {
      const count = getValue() as number
      return (
        <div className="flex items-center gap-1">
          <LayoutGrid className="h-3 w-3 text-muted-foreground" />
          {count}
        </div>
      )
    },
  },
]

export default function RotationsPage() {
  const router = useRouter()
  const { toast } = useToast()
  const { data: session } = useSession()
  // Référentiel global : seul un administrateur peut écrire (cf. handleAdd).
  const peutModifier = session?.user?.role === "ADMIN"
  const [data, setData] = React.useState<RotationWithRelations[]>([])
  const [isLoading, setIsLoading] = React.useState(true)
  // Un échec ne doit pas se lire comme « aucune rotation ».
  const [erreur, setErreur] = React.useState(false)
  const [pageIndex, setPageIndex] = React.useState(0)
  const [pageCount, setPageCount] = React.useState(0)
  const pageSize = 50

  // Charger les données
  const derniereDemande = useDerniereDemande()
  const fetchData = React.useCallback(async () => {
    const actuelle = derniereDemande()
    setIsLoading(true)
    setErreur(false)
    try {
      const url = `/api/rotations?page=${pageIndex + 1}&pageSize=${pageSize}`
      const response = await fetch(url)
      if (!response.ok) throw new Error("Erreur lors du chargement")
      const result = await response.json()
      if (!actuelle()) return
      setData(result.data)
      setPageCount(result.totalPages)
    } catch {
      if (!actuelle()) return
      setErreur(true)
      toast({
        variant: "destructive",
        title: "Erreur",
        description: "Impossible de charger les rotations",
      })
    } finally {
      if (actuelle()) setIsLoading(false)
    }
  }, [pageIndex, toast, derniereDemande])

  React.useEffect(() => {
    fetchData()
  }, [fetchData])

  // Handlers
  const handleAdd = () => {
    router.push("/maraichage/rotations/new")
  }

  // QA cmsp5fzf8 — « Créer la rotation » revenait sur une liste inchangée : le
  // référentiel de rotations est GLOBAL (le modèle Prisma n'a pas de userId,
  // les plans sont partagés entre comptes), donc l'API réserve l'écriture aux
  // administrateurs. L'écran, lui, proposait les actions à tout le monde et le
  // 403 disparaissait dans un toast. On n'expose plus ce qui est refusé.

  const handleRowClick = (row: RotationWithRelations) => {
    router.push(`/maraichage/rotations/${encodeURIComponent(row.id)}`)
  }

  const handleEdit = (row: RotationWithRelations) => {
    router.push(`/maraichage/rotations/${encodeURIComponent(row.id)}`)
  }

  // La route porte le refus (planches de TOUS les comptes, rotation globale)
  // et son message ; l'écran l'affiche tel quel. Sa garde locale comptait les
  // seules planches du compte et taisait le refus du serveur (2026-10-20).
  const handleDelete = async (row: RotationWithRelations) => {
    if (!(await confirmDialog(`Supprimer la rotation "${row.id}" ?`))) return

    try {
      const response = await fetch(`/api/rotations/${encodeURIComponent(row.id)}`, {
        method: "DELETE",
      })
      if (!response.ok) {
        const payload = await response.json().catch(() => null)
        toast({
          variant: "destructive",
          title: response.status === 409 ? "Impossible de supprimer" : "Erreur",
          description: payload?.error || "Impossible de supprimer la rotation",
        })
        return
      }
      toast({
        title: "Rotation supprimée",
        description: `La rotation "${row.id}" a été supprimée`,
      })
      fetchData()
    } catch {
      toast({
        variant: "destructive",
        title: "Erreur",
        description: "Erreur réseau : la rotation n'a pas été supprimée.",
      })
    }
  }

  // Export CSV
  const handleExport = (lignes: RotationWithRelations[]) => {
    const headers = ["Rotation", "Active", "Nb Années", "Planches", "Détails"]
    const rows = lignes.map(r => [
      r.id,
      r.active ? "Oui" : "Non",
      r.nbAnnees?.toString() || "",
      r._count.planches.toString(),
      r.details.map(d => `A${d.annee}:${d.itp?.espece?.id || d.itp?.id || '?'}`).join(" | "),
    ])

    // Cellules échappées : un « ; » dans un nom de rotation décalait les colonnes (D160).
    telechargerCsv("rotations.csv", [headers, ...rows])
  }

  return (
    <div className="min-h-screen bg-slate-50 aurora-bg-subtle">
      <div className="fixed inset-0 dot-grid opacity-40 pointer-events-none" aria-hidden="true" />
      <AppHeader current="maraichage" showLune />
      <PageToolbar>
        <div className="flex items-center gap-4">
          <Link href="/">
            <Button variant="ghost" size="sm">
              <ArrowLeft className="h-4 w-4 mr-2" />
              Accueil
            </Button>
          </Link>
          <div className="flex items-center gap-2">
            <RefreshCw className="h-6 w-6 text-orange-600" />
            <h1 className="text-xl font-bold">Rotations</h1>
          </div>
        </div>
      </PageToolbar>

      {/* Content */}
      <main className="container mx-auto px-4 py-6">
        {/* Bug #1 — Banner cohérence : rotations actives sans planche assignée */}
        {(() => {
          // Garder exactement le même périmètre que le badge du tableau :
          // une rotation vide est « Incomplète », pas « Active non appliquée ».
          const orphelines = data.filter(isRotationActiveNonApplied)
          if (orphelines.length === 0) return null
          const first = orphelines[0]
          return (
            <div className="mb-4 p-4 bg-amber-50 rounded-lg border border-amber-300 flex items-start gap-3">
              <AlertTriangle className="h-5 w-5 text-amber-600 mt-0.5 shrink-0" />
              <div className="flex-1 text-sm text-amber-900">
                <p className="font-medium">
                  {orphelines.length === 1
                    ? "1 rotation active mais non appliquée"
                    : `${orphelines.length} rotations actives mais non appliquées`}
                </p>
                <p className="mt-1 text-amber-800">
                  Une rotation active sans planche rattachée n&apos;a aucun effet. Rattachez-la à au moins une planche depuis sa page d&apos;édition.
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <ListeRepliable elements={orphelines} limite={5} nom="rotations">
                    {(r) => (
                    <Link
                      key={r.id}
                      href={`/maraichage/rotations/${encodeURIComponent(r.id)}`}
                      className="text-xs px-2 py-1 bg-white border border-amber-300 rounded hover:bg-amber-100 font-medium"
                    >
                      {r.id} →
                    </Link>
                    )}
                  </ListeRepliable>
                </div>
                <Link
                  href={`/maraichage/rotations/${encodeURIComponent(first.id)}`}
                  className="inline-block mt-2 text-xs font-medium text-amber-900 underline"
                >
                  Assigner maintenant
                </Link>
              </div>
            </div>
          )
        })()}

        {/* Info */}
        <div className="mb-4 p-4 bg-orange-50 rounded-lg border border-orange-200">
          <div className="flex items-start gap-3">
            <RefreshCw className="h-5 w-5 text-orange-600 mt-0.5" />
            <div className="text-sm text-orange-800">
              <p className="font-medium">Qu&apos;est-ce qu&apos;une rotation ?</p>
              <p className="mt-1 text-orange-700">
                Une rotation définit la succession des cultures sur plusieurs années.
                Chaque année du cycle est associée à un ITP (Itinéraire Technique de Plante).
                Assignez une rotation à vos planches pour planifier automatiquement les cultures futures.
              </p>
            </div>
          </div>
        </div>

        {erreur && (
          <ErreurChargementPlanification
            message="Les rotations n’ont pas pu être chargées."
            onReessayer={fetchData}
          />
        )}

        <DataTable
          columns={columns}
          data={data}
          isLoading={isLoading}
          pageCount={pageCount}
          pageIndex={pageIndex}
          pageSize={pageSize}
          onPaginationChange={(page) => setPageIndex(page)}
          onAdd={peutModifier ? handleAdd : undefined}
          onRefresh={fetchData}
          onExport={handleExport}
          onRowClick={handleRowClick}
          onRowEdit={peutModifier ? handleEdit : undefined}
          onRowDelete={peutModifier ? handleDelete : undefined}
          searchPlaceholder="Rechercher une rotation..."
          emptyMessage={
            erreur
              ? "Chargement impossible."
              : peutModifier
                ? "Aucune rotation trouvée. Cliquez sur + pour en créer une."
                : "Aucune rotation trouvée. Les plans de rotation sont un référentiel partagé, géré par l'équipe Gleba."
          }
        />
      </main>
    </div>
  )
}
