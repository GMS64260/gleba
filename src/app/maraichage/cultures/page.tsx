"use client"

/**
 * Page Cultures - Liste et gestion des cultures
 */

import { TITRE_AVERTISSEMENT_CULTURE, avertissementsReponse } from "@/lib/cultures/avertissements-reponse"
import * as React from "react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { ColumnDef } from "@tanstack/react-table"
import { ArrowLeft, Leaf, ListTodo, Sprout, TreeDeciduous, Apple, CheckCircle, Droplets } from "lucide-react"
import { AssistantDialog, AssistantButton } from "@/components/assistant"

import { DataTable } from "@/components/tables/DataTable"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { useToast } from "@/hooks/use-toast"
import { usePeutEcrire } from "@/components/exploitation/ZoneSaisie"
import { confirmDialog } from "@/lib/global-dialog"
import { avecEtatVu, CODE_FICHE_CHANGEE, vueCultureAffichee } from "@/lib/api/etat-vu"
import { CODE_FICHE_MODIFIEE } from "@/hooks/use-version-fiche"
import { CULTURE_MODIFIEE_AILLEURS, REPONSE_PERDUE, useVersionsLues } from "@/hooks/use-versions-lues"
import { AppHeader, PageToolbar } from "@/components/shell/AppHeader"
import { masquerActionPlantation } from "@/components/potager/CulturesTab"
import { etatCulture } from "@/lib/cultures/etat"
import { jourMoisCourt } from "@/lib/cultures/champ-date"
import { compteDesSupports } from "@/lib/cultures/quantite-plants"

// Types d'états pour le filtre
const CULTURE_ETATS = [
  { value: 'all', label: 'Toutes', icon: Leaf },
  { value: 'Planifiée', label: 'Planifiées', icon: ListTodo },
  { value: 'Semée', label: 'Semées', icon: Sprout },
  { value: 'Plantée', label: 'Plantées', icon: TreeDeciduous },
  { value: 'En récolte', label: 'En récolte', icon: Apple },
  { value: 'Terminée', label: 'Terminées', icon: CheckCircle },
] as const

// Audit Marc 2026-05-14 — Bug 08 : chaque changement d'état est confirmé
// avec un libellé contextualisé selon le sens (marquer/annuler).
const FIELD_LABELS: Record<string, string> = {
  semisFait: 'le semis',
  plantationFaite: 'la plantation',
  recolteFaite: 'la récolte',
}

// Type pour les cultures avec relations
interface CultureWithRelations {
  id: number
  /** Version de la fiche et lots récoltés, servis par la liste : la suppression dit ce qu'elle a vu. */
  version?: number
  recoltes?: Array<{ id: number; quantite?: number | null }>
  especeId: string
  varieteId: string | null
  plancheId: string | null
  annee: number | null
  dateSemis: string | null
  datePlantation: string | null
  dateRecolte: string | null
  finRecolte: string | null
  semisFait: boolean
  plantationFaite: boolean
  recolteFaite: boolean
  terminee: string | null
  notes: string | null
  etat: string
  type: string
  espece: {
    id: string
    nom: string | null
    type?: string
    famille: { id: string; couleur: string | null } | null
  }
  variete: { id: string; nom: string | null; isPlaceholder?: boolean } | null
  planche: { id: string; nom?: string | null } | null
  // Présent au runtime (GET /api/cultures inclut l'ITP) — cf. CulturesTab.
  itp?: { semainePlantation: number | null } | null
  quantite: number | null
  _count: { recoltes: number }
}

// Couleurs des états
const etatColors: Record<string, string> = {
  'Planifiée': 'bg-blue-100 text-blue-800',
  'Semée': 'bg-green-100 text-green-800',
  'Plantée': 'bg-lime-100 text-lime-800',
  'En récolte': 'bg-amber-100 text-amber-800',
  'Terminée': 'bg-slate-100 text-slate-800',
}

// Fonction pour creer les colonnes avec les callbacks
function createColumns(
  onQuickUpdate: (id: number, field: string, value: boolean) => void,
  updatingIds: ReadonlySet<number>,
  peutEcrire: boolean,
): ColumnDef<CultureWithRelations>[] {
  return [
    {
      accessorKey: "id",
      header: "#",
      cell: ({ getValue }) => (
        <span className="font-mono text-sm text-muted-foreground">
          {getValue() as number}
        </span>
      ),
    },
    {
      accessorKey: "espece.id",
      // Le serveur ne sait trier que sur l'identifiant, pas sur le nom affiché.
      enableSorting: false,
      header: "Espèce",
      cell: ({ row }) => {
        const espece = row.original.espece
        const couleur = espece?.famille?.couleur || '#888888'
        return (
          <div className="flex items-center gap-2">
            <div
              className="w-3 h-3 rounded-full"
              style={{ backgroundColor: couleur }}
            />
            <span className="font-medium">{espece?.nom ?? espece?.id}</span>
          </div>
        )
      },
    },
    {
      accessorKey: "variete.id",
      // Le serveur ne sait trier que sur l'identifiant, pas sur le nom affiché.
      enableSorting: false,
      header: "Variété",
      // Quand la variété n'est pas renseignée, l'API assigne un placeholder
      // nommé « <Espèce> — Non spécifiée » → redondant avec la colonne
      // Espèce. On n'affiche alors qu'un tiret.
      cell: ({ row }) => {
        const v = row.original.variete
        if (!v || v.isPlaceholder) return "—"
        return v.nom ?? v.id
      },
    },
    {
      accessorKey: "planche.nom",
      enableSorting: false,
      header: "Planche",
      cell: ({ getValue }) => getValue() || "-",
    },
    {
      accessorKey: "annee",
      header: "Année",
    },
    {
      id: "actions_rapides",
      header: "Actions",
      cell: ({ row }) => {
        const culture = row.original
        return (
          <TooltipProvider delayDuration={100}>
            <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
              {/* Semis */}
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    disabled={!peutEcrire || updatingIds.has(culture.id)}
                    aria-label={`${culture.semisFait ? 'Annuler' : 'Marquer'} le semis fait — confirmation requise`}
                    onClick={(e) => {
                      e.stopPropagation()
                      onQuickUpdate(culture.id, 'semisFait', !culture.semisFait)
                    }}
                    className={`p-1.5 rounded-md transition-colors ${
                      culture.semisFait
                        ? 'bg-orange-100 text-orange-600 hover:bg-orange-200'
                        : 'bg-slate-100 text-slate-400 hover:bg-slate-200'
                    }`}
                  >
                    <Sprout className="h-4 w-4" />
                  </button>
                </TooltipTrigger>
                <TooltipContent>
                  {culture.semisFait ? 'Annuler le semis fait' : 'Marquer semis fait'} (confirmation)
                </TooltipContent>
              </Tooltip>

              {/* Plantation — masquée pour un ITP en semis direct (cmsoaedw2) */}
              {!masquerActionPlantation(culture) && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      disabled={!peutEcrire || updatingIds.has(culture.id)}
                      aria-label={`${culture.plantationFaite ? 'Annuler' : 'Marquer'} la plantation faite — confirmation requise`}
                      onClick={(e) => {
                        e.stopPropagation()
                        onQuickUpdate(culture.id, 'plantationFaite', !culture.plantationFaite)
                      }}
                      className={`p-1.5 rounded-md transition-colors ${
                        culture.plantationFaite
                          ? 'bg-green-100 text-green-600 hover:bg-green-200'
                          : 'bg-slate-100 text-slate-400 hover:bg-slate-200'
                      }`}
                    >
                      <TreeDeciduous className="h-4 w-4" />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent>
                    {culture.plantationFaite ? 'Annuler la plantation faite' : 'Marquer plantation faite'} (confirmation)
                  </TooltipContent>
                </Tooltip>
              )}

              {/* Récolte */}
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    disabled={!peutEcrire || updatingIds.has(culture.id)}
                    aria-label={`${culture.recolteFaite ? 'Annuler' : 'Marquer'} la récolte faite — confirmation requise`}
                    onClick={(e) => {
                      e.stopPropagation()
                      onQuickUpdate(culture.id, 'recolteFaite', !culture.recolteFaite)
                    }}
                    className={`p-1.5 rounded-md transition-colors ${
                      culture.recolteFaite
                        ? 'bg-amber-100 text-amber-600 hover:bg-amber-200'
                        : 'bg-slate-100 text-slate-400 hover:bg-slate-200'
                    }`}
                  >
                    <Apple className="h-4 w-4" />
                  </button>
                </TooltipTrigger>
                <TooltipContent>
                  {culture.recolteFaite ? 'Annuler la récolte faite' : 'Marquer récolte faite'} (confirmation)
                </TooltipContent>
              </Tooltip>
            </div>
          </TooltipProvider>
        )
      },
    },
    {
      accessorKey: "dateSemis",
      header: "Semis",
      cell: ({ getValue }) => {
        // Jour civil stocké, pas le jour local du navigateur (outre-mer).
        return jourMoisCourt(getValue() as string | null) ?? "-"
      },
    },
    {
      accessorKey: "datePlantation",
      header: "Plantation",
      cell: ({ getValue }) => {
        // Jour civil stocké, pas le jour local du navigateur (outre-mer).
        return jourMoisCourt(getValue() as string | null) ?? "-"
      },
    },
    {
      accessorKey: "dateRecolte",
      header: "Récolte",
      cell: ({ getValue }) => {
        // Jour civil stocké, pas le jour local du navigateur (outre-mer).
        return jourMoisCourt(getValue() as string | null) ?? "-"
      },
    },
    {
      accessorKey: "etat",
      enableSorting: false,
      header: "État",
      cell: ({ getValue }) => {
        const etat = getValue() as string
        return (
          <Badge variant="outline" className={etatColors[etat] || ''}>
            {etat}
          </Badge>
        )
      },
    },
    {
      accessorKey: "quantite",
      header: "Plants",
      cell: ({ getValue, row }) => {
        // BUG-11 : la liste affiche la valeur stored (synchro avec le
        // formulaire, qui met null désormais si inputs incomplets). « — »
        // signale explicitement « calcul impossible » plutôt que faux zéro.
        const v = getValue() as number | null
        if (v == null) return "—"
        // Des sacs, ballots ou bûches : sous le titre « Plants », le nombre seul tromperait.
        return compteDesSupports(row.original.espece?.type) ? `${v.toLocaleString()} support${v > 1 ? "s" : ""}` : v.toLocaleString()
      },
    },
    {
      accessorKey: "_count.recoltes",
      enableSorting: false,
      header: "Récoltes",
      cell: ({ getValue }) => getValue() || 0,
    },
  ]
}

/** Colonne du tableau → champ que `GET /api/cultures` sait trier. */
const CHAMP_TRI_CULTURE: Record<string, string> = {
  id: "id",
  annee: "annee",
  dateSemis: "dateSemis",
  datePlantation: "datePlantation",
  dateRecolte: "dateRecolte",
  quantite: "quantite",
}

export default function CulturesPage() {
  return (
    <React.Suspense fallback={<div className="min-h-screen bg-slate-50" />}>
      <CulturesPageInner />
    </React.Suspense>
  )
}

function CulturesPageInner() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const varieteId = searchParams.get("variete")
  // QA cmvgdp9fn — le refus de suppression d'une planche renvoie ici, filtré
  // sur la planche (identifiant) et, s'il n'y en a qu'une, l'année des cultures.
  const plancheFiltre = searchParams.get("planche")
  const anneeParam = Number.parseInt(searchParams.get("annee") ?? "", 10)
  const anneeFiltre = Number.isInteger(anneeParam) ? anneeParam : null
  // Retirer un filtre garde les autres (revue du 2026-10-20 : « Afficher
  // toutes les cultures » du filtre planche effaçait aussi la variété).
  const urlSans = (...cles: string[]) => {
    const parametres = new URLSearchParams(searchParams.toString())
    for (const cle of cles) parametres.delete(cle)
    const requete = parametres.toString()
    return requete ? `/maraichage/cultures?${requete}` : "/maraichage/cultures"
  }
  const { toast } = useToast()
  const peutEcrire = usePeutEcrire()
  const [data, setData] = React.useState<CultureWithRelations[]>([])
  const [isLoading, setIsLoading] = React.useState(true)
  const updatesInFlight = React.useRef(new Set<number>())
  // Versions des cultures affichées : l'étape cochée dit celle de sa ligne.
  const versionsCultures = useVersionsLues()
  const [updatingIds, setUpdatingIds] = React.useState<ReadonlySet<number>>(new Set())
  const [pageIndex, setPageIndex] = React.useState(0)
  const [pageCount, setPageCount] = React.useState(0)
  // Tri demandé au serveur, sur toute la liste et pas sur la page chargée (D308).
  const [tri, setTri] = React.useState<{ champ: string; ordre: "asc" | "desc" } | null>(null)
  const [selectedEtat, setSelectedEtat] = React.useState('all')
  // Recherche envoyée au serveur : filtrer les 50 lignes de la page chargée
  // laissait croire qu'une culture d'une autre page n'existait pas.
  const [searchInput, setSearchInput] = React.useState('')
  const [debouncedSearch, setDebouncedSearch] = React.useState('')
  const [erreurChargement, setErreurChargement] = React.useState(false)
  const [relectureEnEchec, setRelectureEnEchec] = React.useState(false)
  // Seule la dernière demande écrit dans la liste (onglet ou recherche changés
  // pendant qu'une réponse plus ancienne arrive).
  const demandeRef = React.useRef(0)
  const [showAssistant, setShowAssistant] = React.useState(false)
  const pageSize = 50

  // Confirmation in-app (remplace window.confirm() invisible des agents
  // de test — feedback testeur 2026-05-26 : « alerte de semence à la
  // validation » non perçue). On stocke l'action en attente puis on
  // l'exécute à la confirmation via <ConfirmDialog>.
  const [pendingUpdate, setPendingUpdate] = React.useState<{
    id: number; field: string; value: boolean; message: string
  } | null>(null)

  const handleQuickUpdate = React.useCallback((id: number, field: string, value: boolean) => {
    if (updatesInFlight.current.has(id)) return
    const action = value ? 'Marquer' : 'Annuler'
    const sujet = FIELD_LABELS[field] ?? field
    setPendingUpdate({ id, field, value, message: `${action} ${sujet} de la culture #${id} ?` })
  }, [])

  // Colonnes avec callbacks
  const columns = React.useMemo(
    () => createColumns(handleQuickUpdate, updatingIds, peutEcrire),
    [handleQuickUpdate, updatingIds, peutEcrire]
  )

  // Charger les données
  /** `silencieux` : relecture après un geste, sans vider la liste pendant l'attente. */
  const fetchData = React.useCallback(async (silencieux = false) => {
    const demande = ++demandeRef.current
    if (!silencieux) setIsLoading(true)
    try {
      let url = `/api/cultures?page=${pageIndex + 1}&pageSize=${pageSize}`
      if (selectedEtat && selectedEtat !== 'all') {
        url += `&etat=${encodeURIComponent(selectedEtat)}`
      }
      if (varieteId) {
        url += `&variete=${encodeURIComponent(varieteId)}`
      }
      if (plancheFiltre) {
        url += `&plancheId=${encodeURIComponent(plancheFiltre)}`
      }
      if (anneeFiltre !== null) {
        url += `&annee=${anneeFiltre}`
      }
      if (debouncedSearch) {
        url += `&search=${encodeURIComponent(debouncedSearch)}`
      }
      if (tri) {
        url += `&sortBy=${tri.champ}&sortOrder=${tri.ordre}`
      }
      const response = await fetch(url)
      if (!response.ok) throw new Error("Erreur lors du chargement")
      const result = await response.json()
      if (demande !== demandeRef.current) return
      const pages = result.totalPages ?? 0
      setRelectureEnEchec(false)
      // La dernière ligne de la page est partie du filtre : retour à la dernière
      // page qui existe, au lieu d'une page vide.
      if (pageIndex > 0 && pageIndex >= pages) {
        setPageCount(pages)
        setPageIndex(Math.max(0, pages - 1))
        return
      }
      setData(Array.isArray(result.data) ? result.data : [])
      versionsCultures.retenir(Array.isArray(result.data) ? result.data : [])
      setPageCount(pages)
      setErreurChargement(false)
    } catch {
      if (demande !== demandeRef.current) return
      if (silencieux) {
        // Le changement est enregistré : seules la liste et ses pages datent d'avant.
        setRelectureEnEchec(true)
        return
      }
      // Les lignes d'un autre filtre ne restent pas sous le nouvel onglet, et
      // l'état vide dit l'échec au lieu d'annoncer « aucune culture ».
      setData([])
      setPageCount(0)
      setErreurChargement(true)
      toast({
        variant: "destructive",
        title: "Erreur",
        description: "Impossible de charger les cultures",
      })
    } finally {
      if (demande === demandeRef.current) setIsLoading(false)
    }
  }, [pageIndex, selectedEtat, toast, varieteId, plancheFiltre, anneeFiltre, debouncedSearch, tri, versionsCultures])

  // Toujours la lecture du filtre affiché : une réponse tardive relançait celle
  // de l'onglet quitté entre-temps.
  const relire = React.useRef(fetchData)
  relire.current = fetchData

  const executeQuickUpdate = React.useCallback(async (id: number, field: string, value: boolean) => {
    if (updatesInFlight.current.has(id)) return
    updatesInFlight.current.add(id)
    setUpdatingIds(new Set(updatesInFlight.current))
    try {
      const response = await fetch(`/api/cultures/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ [field]: value, ...versionsCultures.joindre(id) }),
      })
      if (!response.ok) {
        // QA cmsio768u — le serveur refuse (409) une régression qui
        // contredirait les récoltes enregistrées : son message est la seule
        // explication actionnable, « Impossible de mettre à jour » ne dit rien.
        const detail = await response.json().catch(() => null)
        // Corrigée ou remplacée sur un autre poste depuis l'affichage : rien n'est changé, la liste se relit.
        if (detail?.code === CODE_FICHE_MODIFIEE) {
          void relire.current(true)
          throw new Error(CULTURE_MODIFIEE_AILLEURS)
        }
        throw new Error(detail?.error || 'Erreur')
      }

      const { warnings, ...culture }: Partial<CultureWithRelations> & { warnings?: string[] } = await response.json()
      versionsCultures.adopter(id, culture.version)
      const avertissements = avertissementsReponse({ warnings })
      // Garder les relations du GET et reprendre les dates confirmées par le PATCH.
      setData(prev => prev.map(c => {
        if (c.id !== id) return c
        const updated = { ...c, ...culture }
        // Recalculer l'etat (même cascade que l'API : cf. lib/cultures/etat)
        updated.etat = etatCulture(updated)
        return updated
      }))

      // Un seul toast est visible à la fois : l'avertissement remplace le succès.
      if (avertissements.length > 0) {
        toast({ title: TITRE_AVERTISSEMENT_CULTURE, description: avertissements.join(" · "), duration: 15000 })
      } else {
        toast({
          title: value ? 'Fait !' : 'Annulé',
          description: `${field.replace(/Fait.*/, '').replace(/Faite.*/, '')} mis à jour`,
        })
      }
      // L'étape cochée décide du filtre, du total et des pages : la ligne seule
      // restait sous « À semer » une fois semée (fiche du 2026-12-27).
      void relire.current(true)
    } catch (error) {
      toast({
        variant: 'destructive',
        title: 'Changement refusé',
        description: error instanceof TypeError ? REPONSE_PERDUE : error instanceof Error ? error.message : 'Impossible de mettre à jour',
      })
    } finally {
      updatesInFlight.current.delete(id)
      setUpdatingIds(new Set(updatesInFlight.current))
    }
  }, [toast, versionsCultures])

  // Anti-rebond de la recherche (300 ms), comme la liste des espèces.
  React.useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim())
      setPageIndex(0)
    }, 300)
    return () => clearTimeout(timer)
  }, [searchInput])

  React.useEffect(() => {
    void fetchData()
  }, [fetchData])

  React.useEffect(() => {
    setPageIndex(0)
  }, [varieteId, plancheFiltre, anneeFiltre])

  // Reset page when etat changes
  const handleEtatChange = (etat: string) => {
    setSelectedEtat(etat)
    setPageIndex(0)
  }

  // Handlers
  const handleAdd = () => {
    // La saison affichée par la liste est celle de la culture ajoutée.
    router.push(`/maraichage/cultures/new${anneeFiltre !== null ? `?annee=${anneeFiltre}` : ""}`)
  }

  const handleRowClick = (row: CultureWithRelations) => {
    router.push(`/maraichage/cultures/${row.id}`)
  }

  const handleEdit = (row: CultureWithRelations) => {
    router.push(`/maraichage/cultures/${row.id}`)
  }

  const handleDelete = async (row: CultureWithRelations) => {
    // Les récoltes non vendues partent avec la culture ; une récolte vendue
    // la retient (refus 409 de la route, affiché tel quel ci-dessous).
    const nbRecoltes = row._count?.recoltes ?? 0
    const annonce = nbRecoltes > 0
      ? `Supprimer la culture #${row.id} ?\n\n${nbRecoltes > 1 ? `Ses ${nbRecoltes} récoltes seront supprimées` : "Sa récolte sera supprimée"} avec elle. Si une récolte est vendue, la suppression sera refusée : supprimez d'abord sa vente.`
      : `Supprimer la culture #${row.id} ?`
    // Ce que la question montre : la réponse ne vaut que pour cette culture et ces récoltes-là.
    const vu = vueCultureAffichee(row)
    if (!(await confirmDialog(annonce))) return

    try {
      const response = await fetch(vu ? avecEtatVu(`/api/cultures/${row.id}`, vu) : `/api/cultures/${row.id}`, {
        method: "DELETE",
      })
      if (!response.ok) {
        const payload = await response.json().catch(() => null)
        // Pesée ou correction faite depuis : rien n'est supprimé, la liste se relit.
        if (payload?.code === CODE_FICHE_CHANGEE) {
          fetchData()
          throw new Error(`${payload.error} La liste vient d’être relue : vérifiez la culture, puis recommencez si c’est toujours voulu.`)
        }
        throw new Error(payload?.error || "Impossible de supprimer la culture")
      }
      toast({
        title: "Culture supprimée",
        description: `La culture #${row.id} a été supprimée`,
      })
      fetchData()
    } catch (error) {
      toast({
        variant: "destructive",
        title: "Suppression impossible",
        description: error instanceof Error ? error.message : "Impossible de supprimer la culture",
      })
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 aurora-bg-subtle">
      <div className="fixed inset-0 dot-grid opacity-40 pointer-events-none" aria-hidden="true" />
      {/* Assistant Maraîcher */}
      <AssistantDialog open={showAssistant} onOpenChange={setShowAssistant} onCreation={() => void fetchData()} />

      {/* Header */}
      <AppHeader current="maraichage" showLune />
      <PageToolbar>
        <div className="flex items-center gap-4">
          <Link href="/">
            {/* Bug #6 — cohérence couleur : page Maraîchage (verte), donc
                bouton Accueil en vert maraîchage (et non orange/élevage). */}
            <Button
              variant="ghost"
              size="sm"
              className="text-emerald-700 hover:text-emerald-800 hover:bg-emerald-50"
            >
              <ArrowLeft className="h-4 w-4 mr-2" />
              Accueil
            </Button>
          </Link>
          <div className="flex items-center gap-2">
            <Leaf className="h-6 w-6 text-green-600" />
            <h1 className="text-xl font-bold">Cultures</h1>
          </div>
        </div>
        {/* Responsive 360px — 3 boutons d'action ne tiennent pas sur une ligne */}
        <div className="flex items-center gap-2 flex-wrap">
          <AssistantButton onClick={() => setShowAssistant(true)} />
          <Link href="/taches">
            <Button variant="outline" size="sm">
              <CheckCircle className="h-4 w-4 mr-2" />
              Tâches
            </Button>
          </Link>
          <Link href="/maraichage/cultures/irriguer">
            <Button variant="outline" size="sm">
              <Droplets className="h-4 w-4 mr-2" />
              Irrigation
            </Button>
          </Link>
        </div>
      </PageToolbar>

      {(plancheFiltre || anneeFiltre !== null) && (
        <div className="container mx-auto max-w-[1600px] px-4 pt-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
            <span>
              {plancheFiltre && (
                <>
                  Filtre planche :{" "}
                  {/* Le nom, jamais l'identifiant technique : sans ligne chargée, un libellé neutre (D324). */}
                  <strong>{data.find((c) => c.planche?.id === plancheFiltre)?.planche?.nom ?? "planche choisie"}</strong>
                </>
              )}
              {plancheFiltre && anneeFiltre !== null && " · "}
              {anneeFiltre !== null && (
                <>
                  Année : <strong>{anneeFiltre}</strong>
                </>
              )}
            </span>
            <Button variant="outline" size="sm" asChild>
              <Link href={urlSans("planche", "annee")}>Retirer ce filtre</Link>
            </Button>
          </div>
        </div>
      )}

      {varieteId && (
        <div className="container mx-auto max-w-[1600px] px-4 pt-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
            <span>
              Filtre variété :{" "}
              <strong>{data.find((c) => c.variete?.id === varieteId)?.variete?.nom ?? "variété choisie"}</strong>
            </span>
            <Button variant="outline" size="sm" asChild>
              <Link href={urlSans("variete")}>Retirer ce filtre</Link>
            </Button>
          </div>
        </div>
      )}

      {/* Content */}
      <main className="container mx-auto px-4 py-6">
        {/* Bug #30 — Légende repliable des icônes Actions du tableau. */}
        <details className="mb-3 text-xs bg-slate-50 border rounded-md px-3 py-1.5">
          <summary className="cursor-pointer text-slate-700 select-none">
            Actions rapides — légende des icônes
          </summary>
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-slate-600">
            <span><Sprout className="inline h-3 w-3 mr-1 text-orange-500" />Semis fait</span>
            <span><TreeDeciduous className="inline h-3 w-3 mr-1 text-green-600" />Plantation faite</span>
            <span><Apple className="inline h-3 w-3 mr-1 text-amber-600" />Récolte faite</span>
          </div>
        </details>

        {/* Filtres par état */}
        <Tabs value={selectedEtat} onValueChange={handleEtatChange} className="mb-4">
          <TabsList className="flex-wrap h-auto gap-1">
            {CULTURE_ETATS.map(({ value, label, icon: Icon }) => (
              <TabsTrigger key={value} value={value} className="flex items-center gap-1" aria-label={label} title={label}>
                <Icon className="h-4 w-4" />
                <span>{label}</span>
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>

        {relectureEnEchec && (
          <div role="alert" className="mb-3 flex flex-wrap items-center gap-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
            Votre changement est enregistré, mais la liste n&apos;a pas pu être relue : elle date d&apos;avant.
            <Button variant="outline" size="sm" onClick={() => void fetchData()}>Réessayer</Button>
          </div>
        )}
        <DataTable
          columns={columns}
          data={data}
          isLoading={isLoading}
          pageCount={pageCount}
          pageIndex={pageIndex}
          pageSize={pageSize}
          onPaginationChange={(page) => setPageIndex(page)}
          onTriServeur={(etat) => {
            const premier = etat[0]
            const champ = premier ? CHAMP_TRI_CULTURE[premier.id] : undefined
            setTri(champ ? { champ, ordre: premier.desc ? "desc" : "asc" } : null)
            setPageIndex(0)
          }}
          onAdd={handleAdd}
          onRefresh={() => void fetchData()}
          onRowClick={handleRowClick}
          onRowEdit={handleEdit}
          onRowDelete={handleDelete}
          onSearch={setSearchInput}
          searchValue={searchInput}
          searchPlaceholder="Rechercher une culture..."
          emptyMessage={
            erreurChargement
              ? "Les cultures n'ont pas pu être chargées. Utilisez Actualiser pour réessayer."
              : debouncedSearch || selectedEtat !== 'all' || varieteId || plancheFiltre || anneeFiltre !== null
                ? "Aucune culture ne correspond à cette recherche ou à ces filtres."
                : "Aucune culture trouvée. Cliquez sur Ajouter pour créer la première."
          }
        />
      </main>

      {/* Confirmation in-app du changement d'état (semis/plantation/récolte). */}
      <ConfirmDialog
        open={pendingUpdate !== null}
        onOpenChange={(o) => !o && setPendingUpdate(null)}
        title="Confirmer le changement"
        description={pendingUpdate?.message ?? ""}
        confirmLabel="Confirmer"
        cancelLabel="Annuler"
        onConfirm={async () => {
          if (pendingUpdate) {
            await executeQuickUpdate(pendingUpdate.id, pendingUpdate.field, pendingUpdate.value)
          }
          setPendingUpdate(null)
        }}
      />
    </div>
  )
}
