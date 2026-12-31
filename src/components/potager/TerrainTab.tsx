"use client"

/**
 * Onglet Terrain - Planches + Rotations + Associations en sous-onglets
 */

import * as React from "react"
import { useRouter } from "next/navigation"
import { useSession } from "next-auth/react"
import { ColumnDef } from "@tanstack/react-table"
import {
  LayoutGrid,
  RefreshCw,
  Heart,
  CheckCircle2,
  XCircle,
  Users,
  Sprout,
} from "lucide-react"

import { ListeRepliable } from "@/components/ui/liste-repliable"
import { DataTable } from "@/components/tables/DataTable"
import { Badge } from "@/components/ui/badge"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { useToast } from "@/hooks/use-toast"
import { confirmDialog } from "@/lib/global-dialog"
import { EditableSelectCell } from "@/components/planches/EditableSelectCell"
import { supprimerPlancheVerifiee } from "@/components/planches/suppression-planche"
import { associationDetailTitle } from "@/lib/association-display"
import { ApportsFerme } from "@/components/fertilisation/ApportsFerme"
import { formatNombre } from "@/lib/format-utils"

// ============================================================
// Types
// ============================================================

interface PlancheWithRelations {
  id: string
  nom: string
  largeur: number | null
  longueur: number | null
  surface: number | null
  ilot: string | null
  rotationId: string | null
  rotation: { id: string } | null
  type: string | null
  irrigation: string | null
  typeSol: string | null
  retentionEau: string | null
  _count: { cultures: number; fertilisations: number }
}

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

interface AssociationWithRelations {
  id: string
  nom: string
  description: string | null
  notes: string | null
  type: "favorable" | "incompatible" | "neutre"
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

// ============================================================
// Options
// ============================================================

const TYPES_SOL = [
  { value: "Argileux", label: "Argileux", icon: "" },
  { value: "Limoneux", label: "Limoneux", icon: "" },
  { value: "Sableux", label: "Sableux", icon: "" },
  { value: "Mixte", label: "Mixte", icon: "" },
]

const RETENTION_EAU = [
  { value: "Faible", label: "Faible", icon: "" },
  { value: "Moyenne", label: "Moyenne", icon: "" },
  // Valeur canonique accentuée (src/lib/validations/planche.ts) : « Elevee »
  // saisi ici s'affichait « Définir » sur /maraichage/planches et inversement.
  { value: "Élevée", label: "Élevée", icon: "" },
]

// ============================================================
// Composant principal
// ============================================================

export function TerrainTab() {
  return (
    <Tabs defaultValue="planches" className="space-y-4">
      {/* Responsive 360px — TabsList inline-flex h-9 clippe les 3 triggers (~350px) */}
      <TabsList className="h-auto flex-wrap gap-y-1">
        <TabsTrigger value="planches" className="flex items-center gap-1.5">
          <LayoutGrid className="h-4 w-4" />
          Planches
        </TabsTrigger>
        <TabsTrigger value="rotations" className="flex items-center gap-1.5">
          <RefreshCw className="h-4 w-4" />
          Rotations
        </TabsTrigger>
        <TabsTrigger value="associations" className="flex items-center gap-1.5">
          <Heart className="h-4 w-4" />
          Associations
        </TabsTrigger>
        <TabsTrigger value="fertilisation" className="flex items-center gap-1.5">
          <Sprout className="h-4 w-4" />
          Fertilisation
        </TabsTrigger>
      </TabsList>

      <TabsContent value="planches">
        <PlanchesSubTab />
      </TabsContent>
      <TabsContent value="rotations">
        <RotationsSubTab />
      </TabsContent>
      <TabsContent value="associations">
        <AssociationsSubTab />
      </TabsContent>
      <TabsContent value="fertilisation">
        {/* L'année se choisit dans l'en-tête du maraîchage : pas de second sélecteur ici. */}
        <ApportsFerme selecteurAnnee={false} />
      </TabsContent>
    </Tabs>
  )
}

// ============================================================
// Planches
// ============================================================

function PlanchesSubTab() {
  const router = useRouter()
  const { toast } = useToast()
  const [data, setData] = React.useState<PlancheWithRelations[]>([])
  const [isLoading, setIsLoading] = React.useState(true)
  // Une lecture en échec se dit : elle se lisait « 0 planches », « Aucune planche trouvée ».
  const [echec, setEchec] = React.useState(false)

  const fetchData = React.useCallback(async () => {
    setIsLoading(true)
    try {
      const response = await fetch("/api/planches?pageSize=200")
      if (!response.ok) throw new Error("Erreur")
      const result = await response.json()
      setData(result.data)
      setEchec(false)
    } catch {
      setEchec(true)
      toast({ variant: "destructive", title: "Erreur", description: "Impossible de charger les planches" })
    } finally {
      setIsLoading(false)
    }
  }, [toast])

  const columns = React.useMemo(
    (): ColumnDef<PlancheWithRelations>[] => [
      {
        accessorKey: "nom",
        header: "Planche",
        cell: ({ getValue }) => <span className="font-medium">{getValue() as string}</span>,
      },
      { accessorKey: "ilot", header: "Îlot", cell: ({ getValue }) => getValue() || "-" },
      {
        accessorKey: "largeur",
        header: "Largeur (m)",
        cell: ({ getValue }) => {
          const val = getValue() as number | null
          return val ? formatNombre(val, 2) : "-"
        },
      },
      {
        accessorKey: "longueur",
        header: "Longueur (m)",
        cell: ({ getValue }) => {
          const val = getValue() as number | null
          return val ? formatNombre(val, 1) : "-"
        },
      },
      {
        accessorKey: "surface",
        header: "Surface (m²)",
        cell: ({ getValue }) => {
          const val = getValue() as number | null
          return val ? formatNombre(val, 1) : "-"
        },
      },
      {
        accessorKey: "rotation.id",
        header: "Rotation",
        cell: ({ row }) => row.original.rotation?.id || "-",
      },
      { accessorKey: "type", header: "Type", cell: ({ getValue }) => getValue() || "-" },
      {
        accessorKey: "typeSol",
        header: "Sol",
        cell: ({ row }) => (
          <EditableSelectCell
            plancheId={row.original.id}
            field="typeSol"
            value={row.original.typeSol}
            options={TYPES_SOL}
            placeholder="Définir"
            onUpdate={fetchData}
          />
        ),
      },
      {
        accessorKey: "retentionEau",
        header: "Rétention",
        cell: ({ row }) => (
          <EditableSelectCell
            plancheId={row.original.id}
            field="retentionEau"
            value={row.original.retentionEau}
            options={RETENTION_EAU}
            placeholder="Définir"
            onUpdate={fetchData}
          />
        ),
      },
      { accessorKey: "_count.cultures", header: "Cultures", cell: ({ getValue }) => getValue() || 0 },
    ],
    [fetchData]
  )

  React.useEffect(() => {
    fetchData()
  }, [fetchData])

  const totalSurface = data.reduce((sum, p) => sum + (p.surface || 0), 0)

  return (
    <div className="space-y-3">
      {!isLoading && !(echec && data.length === 0) && (
        <div className="text-sm text-muted-foreground">
          {/* BUG #20 (audit Marc 2026-05-15) : header arrondissait à
              `245 m2` avec « m2 » alors que le Dashboard affichait
              `244,8 m²`. On garde 1 décimale + m² typographique. */}
          {data.length} planche{data.length > 1 ? "s" : ""} &bull;{" "}
          {totalSurface.toLocaleString("fr-FR", { maximumFractionDigits: 1 })} m² au total
        </div>
      )}
      <DataTable
        columns={columns}
        data={data}
        isLoading={isLoading}
        showPagination={false}
        onAdd={() => router.push("/maraichage/planches/new")}
        onRefresh={fetchData}
        onRowClick={(row) => router.push(`/maraichage/planches/${encodeURIComponent(row.id)}`)}
        onRowEdit={(row) => router.push(`/maraichage/planches/${encodeURIComponent(row.id)}`)}
        rowEditLabel="Voir et modifier"
        onRowDelete={async (row) => {
          // QA cmvgdp9fn (revue du 2026-10-20) — même parcours que la page
          // Planches : refus du serveur (années, lien), suppression par id.
          if (await supprimerPlancheVerifiee(row, (href) => router.push(href))) fetchData()
        }}
        searchPlaceholder="Rechercher une planche..."
        emptyMessage={echec ? "Les planches n’ont pas pu être chargées. Utilisez Actualiser pour réessayer." : "Aucune planche trouvée."}
      />
    </div>
  )
}

// ============================================================
// Rotations
// ============================================================

function RotationYears({ details }: { details: RotationDetail[] }) {
  if (details.length === 0) return <span className="text-muted-foreground">-</span>
  return (
    <div className="flex gap-1 flex-wrap">
      {details.map((d) => {
        const couleur = d.itp?.espece?.couleur || "#888888"
        const label = d.itp?.espece?.id || d.itp?.id || "?"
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

const rotationColumns: ColumnDef<RotationWithRelations>[] = [
  {
    accessorKey: "id",
    header: "Rotation",
    cell: ({ row }) => <span className="font-medium">{row.original.id}</span>,
  },
  {
    accessorKey: "active",
    header: "Statut",
    cell: ({ getValue }) => {
      const active = getValue() as boolean
      return active ? (
        <Badge variant="default" className="bg-green-600">
          <CheckCircle2 className="h-3 w-3 mr-1" />
          Active
        </Badge>
      ) : (
        <Badge variant="secondary">
          <XCircle className="h-3 w-3 mr-1" />
          Inactive
        </Badge>
      )
    },
  },
  {
    accessorKey: "nbAnnees",
    header: "Cycle",
    cell: ({ getValue }) => {
      const val = getValue() as number | null
      return val ? `${val} an${val > 1 ? "s" : ""}` : "-"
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

function RotationsSubTab() {
  const router = useRouter()
  const { toast } = useToast()
  // Référentiel partagé : écriture réservée à l'administration, comme sur le
  // catalogue des rotations. Proposer Ajouter à tous laissait remplir un
  // formulaire refusé à l'enregistrement (D266).
  const { data: session } = useSession()
  const estAdmin = session?.user?.role === "ADMIN"
  const [data, setData] = React.useState<RotationWithRelations[]>([])
  const [isLoading, setIsLoading] = React.useState(true)
  const [echec, setEchec] = React.useState(false)

  const fetchData = React.useCallback(async () => {
    setIsLoading(true)
    try {
      const response = await fetch("/api/rotations?page=1&pageSize=100")
      if (!response.ok) throw new Error("Erreur")
      const result = await response.json()
      setData(result.data)
      setEchec(false)
    } catch {
      setEchec(true)
      toast({ variant: "destructive", title: "Erreur", description: "Impossible de charger les rotations" })
    } finally {
      setIsLoading(false)
    }
  }, [toast])

  React.useEffect(() => {
    fetchData()
  }, [fetchData])

  return (
    <div className="space-y-3">
      <div className="p-3 bg-orange-50 rounded-lg border border-orange-200 text-sm text-orange-800">
        <p className="font-medium">Rotations des cultures</p>
        <p className="mt-1 text-orange-700">
          Définissez la succession des cultures sur plusieurs années. Assignez une rotation à vos
          planches pour planifier automatiquement.
        </p>
      </div>
      <DataTable
        columns={rotationColumns}
        data={data}
        isLoading={isLoading}
        showPagination={false}
        onAdd={estAdmin ? () => router.push("/maraichage/rotations/new") : undefined}
        onRefresh={fetchData}
        onRowClick={(row) => router.push(`/maraichage/rotations/${encodeURIComponent(row.id)}`)}
        onRowEdit={estAdmin ? (row) => router.push(`/maraichage/rotations/${encodeURIComponent(row.id)}`) : undefined}
        onRowDelete={!estAdmin ? undefined : async (row) => {
          if (!(await confirmDialog(`Supprimer "${row.id}" ?`))) return
          try {
            const res = await fetch(`/api/rotations/${encodeURIComponent(row.id)}`, { method: "DELETE" })
            if (res.ok) {
              toast({ title: "Rotation supprimée" })
              fetchData()
            } else {
              const p = await res.json().catch(() => null)
              toast({ variant: "destructive", title: "Erreur", description: p?.error || "Impossible de supprimer la rotation" })
            }
          } catch {
            toast({ variant: "destructive", title: "Erreur" })
          }
        }}
        searchPlaceholder="Rechercher une rotation..."
        emptyMessage={echec ? "Les rotations n’ont pas pu être chargées. Utilisez Actualiser pour réessayer." : "Aucune rotation trouvée."}
      />
    </div>
  )
}

// ============================================================
// Associations
// ============================================================

const associationColumns: ColumnDef<AssociationWithRelations>[] = [
  {
    accessorKey: "nom",
    header: "Association",
    cell: ({ row }) => (
      <div className="flex items-center gap-2">
        <Heart className="h-4 w-4 text-pink-500" />
        <span className="font-medium">{row.original.nom}</span>
      </div>
    ),
  },
  {
    accessorKey: "details",
    header: "Espèces/Familles",
    cell: ({ row }) => {
      const details = row.original.details
      if (!details || details.length === 0)
        return <span className="text-muted-foreground">-</span>
      return (
        <div className="flex flex-wrap gap-1">
          <ListeRepliable elements={details} limite={5} nom="espèces">
            {(d, i) => {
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
                {/* BUG #24 : « * » remplacée par « ★ » plus lisible et
                    cohérente avec la légende. */}
                {d.requise && "★ "}
                {name}
              </Badge>
            )
          }}
          </ListeRepliable>
        </div>
      )
    },
  },
  {
    accessorKey: "description",
    header: "Description",
    cell: ({ getValue }) => {
      const desc = getValue() as string | null
      if (!desc) return <span className="text-muted-foreground">-</span>
      return <span className="text-sm text-muted-foreground line-clamp-2">{desc}</span>
    },
  },
  {
    id: "nbRequises",
    header: "Requises",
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

function AssociationsSubTab() {
  const router = useRouter()
  const { toast } = useToast()
  // Référentiel commun : écriture réservée à l'administration (routes en
  // `requireAdminApi`). Proposer Ajouter, Modifier, Supprimer à tous menait à
  // un « Accès interdit ».
  const { data: session } = useSession()
  const estAdmin = session?.user?.role === "ADMIN"
  const [data, setData] = React.useState<AssociationWithRelations[]>([])
  const [isLoading, setIsLoading] = React.useState(true)
  const [echec, setEchec] = React.useState(false)

  const fetchData = React.useCallback(async () => {
    setIsLoading(true)
    try {
      const response = await fetch("/api/associations")
      if (!response.ok) throw new Error("Erreur")
      const result = await response.json()
      setData(result)
      setEchec(false)
    } catch {
      setEchec(true)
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

  return (
    <div className="space-y-3">
      <div className="p-3 bg-pink-50 rounded-lg border border-pink-200 text-sm text-pink-800">
        <div className="flex items-start gap-2">
          <Users className="h-4 w-4 text-pink-600 mt-0.5" />
          <div>
            <p className="font-medium">Compagnonnage</p>
            <p className="mt-1 text-pink-700">
              Les associations définissent quelles espèces se bénéficient mutuellement.
            </p>
            {/* BUG #24 (audit Marc 2026-05-15) : la légende des pictos /
                badges manquait. Désormais explicite. */}
            <ul className="mt-2 text-xs text-pink-700 space-y-0.5">
              <li>
                <Badge variant="default" className="text-[10px] mr-1">★ requise</Badge>
                association indispensable (à respecter pour avoir l&apos;effet bénéfique)
              </li>
              <li>
                <Badge variant="outline" className="text-[10px] mr-1">contour seul</Badge>
                association favorable mais facultative
              </li>
              <li>
                <Badge variant="destructive" className="text-[10px] mr-1">rouge</Badge>
                association incompatible à éviter
              </li>
              <li>
                <Badge variant="secondary" className="text-[10px] mr-1">+N</Badge>
                espèces supplémentaires non listées ici (ouvrir le détail)
              </li>
            </ul>
          </div>
        </div>
      </div>
      <DataTable
        columns={associationColumns}
        data={data}
        isLoading={isLoading}
        showPagination={true}
        pageSize={20}
        onAdd={estAdmin ? () => router.push("/maraichage/associations/new") : undefined}
        onRefresh={fetchData}
        onRowClick={(row) => router.push(`/maraichage/associations/${row.id}`)}
        onRowEdit={estAdmin ? (row) => router.push(`/maraichage/associations/${row.id}`) : undefined}
        onRowDelete={!estAdmin ? undefined : async (row) => {
          if (!(await confirmDialog(`Supprimer "${row.nom}" ?`))) return
          try {
            const res = await fetch(`/api/associations/${row.id}`, { method: "DELETE" })
            if (res.ok) {
              toast({ title: "Association supprimée" })
              fetchData()
            } else {
              const p = await res.json().catch(() => null)
              toast({ variant: "destructive", title: "Erreur", description: p?.error || "Impossible de supprimer l'association" })
            }
          } catch {
            toast({ variant: "destructive", title: "Erreur" })
          }
        }}
        searchPlaceholder="Rechercher une association..."
        emptyMessage={echec ? "Les associations n’ont pas pu être chargées. Utilisez Actualiser pour réessayer." : "Aucune association trouvée."}
      />
    </div>
  )
}
