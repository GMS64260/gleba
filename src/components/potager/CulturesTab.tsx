"use client"

/**
 * Onglet Cultures - Liste des cultures avec actions rapides
 */

import { libelleJourCivil } from "@/lib/jour-civil"
import { TITRE_AVERTISSEMENT_CULTURE, avertissementsReponse } from "@/lib/cultures/avertissements-reponse"
import * as React from "react"
import { useRouter } from "next/navigation"
import { ColumnDef } from "@tanstack/react-table"
import { format } from "date-fns"
import { CloudRain, Droplets, Leaf, ListTodo, Sprout, TreeDeciduous, Apple, CheckCircle, CalendarClock, RefreshCw } from "lucide-react"

import { DataTable } from "@/components/tables/DataTable"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip"
import { DeleteConfirmDialog } from "@/components/ui/delete-confirm-dialog"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { useToast } from "@/hooks/use-toast"
import { usePeutEcrire } from "@/components/exploitation/ZoneSaisie"
import { useAccesService } from "@/hooks/use-acces-service"
import { etatCulture } from "@/lib/cultures/etat"
import type { PluviometrieBulkItem } from "@/app/api/meteo/pluviometrie-bulk/route"
import { SourceOpenMeteo } from "@/components/meteo/SourceOpenMeteo"
import { dureeSansPluie, portionPluie, resumerPluie } from "@/lib/pluie-resume"
import { formatNombre } from "@/lib/format-utils"
import { lireJson } from "@/hooks/use-chargement"
import { avecEtatVu, CODE_FICHE_CHANGEE, vueCultureAffichee } from "@/lib/api/etat-vu"
import { CODE_FICHE_MODIFIEE } from "@/hooks/use-version-fiche"
import { REPONSE_PERDUE, useVersionsLues } from "@/hooks/use-versions-lues"

const CULTURE_ETATS = [
  { value: "all", label: "Toutes", icon: Leaf },
  { value: "Planifiée", label: "Planifiées", icon: ListTodo },
  { value: "Semée", label: "Semées", icon: Sprout },
  { value: "Plantée", label: "Plantées", icon: TreeDeciduous },
  { value: "En récolte", label: "En récolte", icon: Apple },
  { value: "Terminée", label: "Terminées", icon: CheckCircle },
] as const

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
    famille: { id: string; couleur: string | null } | null
  }
  variete: { id: string; nom: string | null; isPlaceholder?: boolean } | null
  planche: { id: string; nom?: string } | null
  // Présent au runtime (GET /api/cultures fait `include: { itp: true }`) mais
  // absent du type historique : seul `semainePlantation` nous intéresse pour
  // savoir si l'itinéraire porte un jalon de plantation (cmsoaedw2).
  itp?: { semainePlantation: number | null } | null
  _count: { recoltes: number }
}

// Un ITP en semis direct (aucune semaine de plantation) ne doit pas proposer
// « Marquer la plantation faite » : la colonne Plantation affiche « - » et
// taches-potager ne génère jamais de tâche plantation pour ces cultures.
// On garde l'action si l'étape est déjà cochée (pour pouvoir l'annuler) ou si
// la culture n'a pas d'ITP (saisie libre).
export function masquerActionPlantation(culture: {
  plantationFaite: boolean
  datePlantation: string | null
  itp?: { semainePlantation: number | null } | null
}): boolean {
  return (
    !culture.plantationFaite &&
    culture.itp != null &&
    culture.itp.semainePlantation == null &&
    culture.datePlantation == null
  )
}

const FIELD_LABELS: Record<string, string> = {
  semisFait: "le semis",
  plantationFaite: "la plantation",
  recolteFaite: "la récolte",
}

// Friction 2026-08-23 — sans action de report, une culture en retard n'offrait
// que « fait » ou la suppression : un maraîcher a supprimé ses cultures en
// retard puis recréé les mêmes variétés. La prochaine étape reportable est la
// première non faite qui porte une date (rien à déplacer sinon).
export type EtapeReportable = "semis" | "plantation" | "recolte"
export function prochaineEtapeReportable(culture: {
  terminee: string | null
  semisFait: boolean
  plantationFaite: boolean
  recolteFaite: boolean
  dateSemis: string | null
  datePlantation: string | null
  dateRecolte: string | null
}): { etape: EtapeReportable; date: string } | null {
  if (culture.terminee != null) return null
  const etapes: Array<{ etape: EtapeReportable; fait: boolean; date: string | null }> = [
    { etape: "semis", fait: culture.semisFait, date: culture.dateSemis },
    { etape: "plantation", fait: culture.plantationFaite, date: culture.datePlantation },
    { etape: "recolte", fait: culture.recolteFaite, date: culture.dateRecolte },
  ]
  const prochaine = etapes.find((e) => !e.fait && e.date)
  return prochaine ? { etape: prochaine.etape, date: prochaine.date! } : null
}

/** La date d'étape que la liste affiche, envoyée avec le report. */
const CHAMP_DATE_REPORT = { semis: "dateSemis", plantation: "datePlantation", recolte: "dateRecolte" } as const
const LIBELLE_ETAPE_REPORT: Record<EtapeReportable, string> = {
  semis: "le semis",
  plantation: "la plantation",
  recolte: "la récolte",
}

const etatColors: Record<string, string> = {
  Planifiée: "bg-blue-100 text-blue-800",
  Semée: "bg-green-100 text-green-800",
  Plantée: "bg-lime-100 text-lime-800",
  "En récolte": "bg-amber-100 text-amber-800",
  Terminée: "bg-slate-100 text-slate-800",
}

// Audit Marc 2026-05-14 — Bug 32 : la colonne "Pluie 7j" affichait la
// même valeur sur les 19 lignes du tableau (toutes les planches d'une
// exploitation partagent le même centroïde météo). C'est du bruit qui
// ne porte aucune info par ligne. On la sort du tableau et on affiche
// l'info une seule fois en bandeau au-dessus.
function createColumns(
  onQuickUpdate: (id: number, field: string, value: boolean) => void,
  onReport: (culture: CultureWithRelations, etape: EtapeReportable) => void,
  updatingIds: ReadonlySet<number>,
  peutEcrire: boolean,
): ColumnDef<CultureWithRelations>[] {
  return [
    {
      accessorKey: "id",
      header: "#",
      cell: ({ getValue }) => (
        <span className="font-mono text-sm text-muted-foreground">{getValue() as number}</span>
      ),
    },
    {
      // La recherche et le tri portent sur le nom affiché : une espèce créée par
      // la ferme a un identifiant illisible (même cause que FB-MOTQG6).
      id: "espece",
      accessorFn: (culture) => culture.espece?.nom ?? culture.espece?.id ?? "",
      header: "Espèce",
      cell: ({ row }) => {
        const espece = row.original.espece
        const couleur = espece?.famille?.couleur || "#888888"
        return (
          <div className="flex items-center gap-2">
            <div className="w-3 h-3 rounded-full" style={{ backgroundColor: couleur }} />
            <span className="font-medium">{espece?.nom ?? espece?.id}</span>
          </div>
        )
      },
    },
    {
      id: "variete",
      accessorFn: ({ variete: v }) => (!v || v.isPlaceholder ? "À renseigner" : v.nom ?? v.id),
      header: "Variété",
      cell: ({ row }) => {
        const v = row.original.variete
        if (!v || v.isPlaceholder) {
          return (
            <span className="inline-flex items-center gap-1 rounded-md bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-700">
              À renseigner
            </span>
          )
        }
        return <span>{v.nom ?? v.id}</span>
      },
    },
    {
      accessorKey: "planche.nom",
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
        // QA cmsio768u / cmsio8o54 (2026-08-07) — ces boutons sont des bascules :
        // sur une étape déjà faite, le clic l'ANNULE. L'infobulle annonçait
        // pourtant l'état (« Semis fait ») et non l'effet du clic, ce qui se
        // lisait comme un simple badge. Elle nomme désormais l'action.
        const etapes = [
          {
            champ: "semisFait" as const,
            faite: culture.semisFait,
            Icone: Sprout,
            actif: "bg-orange-100 text-orange-600 hover:bg-orange-200",
            libelle: "le semis",
            participe: "fait",
          },
          {
            champ: "plantationFaite" as const,
            faite: culture.plantationFaite,
            Icone: TreeDeciduous,
            actif: "bg-green-100 text-green-600 hover:bg-green-200",
            libelle: "la plantation",
            participe: "faite",
          },
          {
            champ: "recolteFaite" as const,
            faite: culture.recolteFaite,
            Icone: Apple,
            actif: "bg-amber-100 text-amber-600 hover:bg-amber-200",
            libelle: "la récolte",
            participe: "faite",
          },
        ]
        // cmsoaedw2 — pas d'action plantation sur un ITP en semis direct.
        const etapesVisibles = etapes.filter(
          (e) => e.champ !== "plantationFaite" || !masquerActionPlantation(culture)
        )
        return (
          <TooltipProvider delayDuration={100}>
            <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
              {etapesVisibles.map(({ champ, faite, Icone, actif, libelle, participe }) => {
                const action = faite ? `Annuler ${libelle}` : `Marquer ${libelle} ${participe}`
                return (
                  <Tooltip key={champ}>
                    <TooltipTrigger asChild>
                      <button
                        aria-label={action}
                        disabled={!peutEcrire || updatingIds.has(culture.id)}
                        onClick={(e) => {
                          e.stopPropagation()
                          onQuickUpdate(culture.id, champ, !faite)
                        }}
                        className={`p-1.5 rounded-md transition-colors disabled:cursor-wait disabled:opacity-50 ${
                          faite ? actif : "bg-slate-100 text-slate-400 hover:bg-slate-200"
                        }`}
                      >
                        <Icone className="h-4 w-4" />
                      </button>
                    </TooltipTrigger>
                    <TooltipContent>{action}</TooltipContent>
                  </Tooltip>
                )
              })}
              {(() => {
                const reportable = prochaineEtapeReportable(culture)
                if (!reportable || !peutEcrire) return null
                const libelle = `Reporter ${LIBELLE_ETAPE_REPORT[reportable.etape]}…`
                return (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <button
                        aria-label={libelle}
                        disabled={updatingIds.has(culture.id)}
                        onClick={(e) => {
                          e.stopPropagation()
                          onReport(culture, reportable.etape)
                        }}
                        className="p-1.5 rounded-md transition-colors disabled:cursor-wait disabled:opacity-50 bg-slate-100 text-slate-400 hover:bg-slate-200"
                      >
                        <CalendarClock className="h-4 w-4" />
                      </button>
                    </TooltipTrigger>
                    <TooltipContent>{libelle}</TooltipContent>
                  </Tooltip>
                )
              })()}
            </div>
          </TooltipProvider>
        )
      },
    },
    {
      accessorKey: "dateSemis",
      header: "Semis",
      cell: ({ getValue }) => {
        const date = getValue() as string | null
        return libelleJourCivil(date, { day: "2-digit", month: "2-digit" }) ?? "-"
      },
    },
    {
      accessorKey: "datePlantation",
      header: "Plantation",
      cell: ({ getValue }) => {
        const date = getValue() as string | null
        return libelleJourCivil(date, { day: "2-digit", month: "2-digit" }) ?? "-"
      },
    },
    {
      accessorKey: "dateRecolte",
      header: "Récolte",
      cell: ({ getValue }) => {
        const date = getValue() as string | null
        return libelleJourCivil(date, { day: "2-digit", month: "2-digit" }) ?? "-"
      },
    },
    {
      accessorKey: "etat",
      header: "État",
      cell: ({ getValue }) => {
        const etat = getValue() as string
        return (
          <Badge variant="outline" className={etatColors[etat] || ""}>
            {etat}
          </Badge>
        )
      },
    },
    {
      accessorKey: "_count.recoltes",
      header: "Récoltes",
      cell: ({ getValue }) => getValue() || 0,
    },
  ]
}

// QA Camille 2026-05-15 — Bug #2 : le tableau cultures ne se mettait
// pas à jour au changement d'année (le composant n'avait aucune prop
// year et `/api/cultures` n'était pas filtré). On accepte désormais
// `year` et on le pousse en query string vers l'API.
interface CulturesTabProps {
  year?: number
}

export function CulturesTab({ year }: CulturesTabProps = {}) {
  const { acces } = useAccesService()
  const router = useRouter()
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
  const [selectedEtat, setSelectedEtat] = React.useState("all")
  const [pluieMap, setPluieMap] = React.useState<Map<string, PluviometrieBulkItem>>(new Map())
  const [cultureToDelete, setCultureToDelete] = React.useState<CultureWithRelations | null>(null)
  const [pendingUpdate, setPendingUpdate] = React.useState<{
    id: number
    field: string
    value: boolean
    message: string
  } | null>(null)
  // Friction 2026-08-23 — report d'une étape en retard sans suppression.
  const [reportCible, setReportCible] = React.useState<{
    culture: CultureWithRelations
    etape: EtapeReportable
  } | null>(null)
  const [reportDate, setReportDate] = React.useState("")
  const [reportLoading, setReportLoading] = React.useState(false)
  const latestRequestRef = React.useRef(0)
  /** Lecture de la liste affichée, même si le filtre a changé pendant un envoi. */
  const relire = React.useRef<(silencieux?: boolean) => Promise<void>>(async () => {})
  const pageSize = 50

  const executeQuickUpdate = React.useCallback(
    async (id: number, field: string, value: boolean) => {
      // La ref bloque aussi deux clics avant le prochain rendu React. Un seul
      // PATCH par culture empêche une réponse ancienne d'écraser la suivante.
      if (updatesInFlight.current.has(id)) return
      updatesInFlight.current.add(id)
      setUpdatingIds(new Set(updatesInFlight.current))
      try {
        const response = await fetch(`/api/cultures/${id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ [field]: value, ...versionsCultures.joindre(id) }),
        })
        if (!response.ok) {
          // Le serveur refuse les régressions qui contrediraient les récoltes
          // enregistrées (409) : son message est la seule explication utile.
          const detail = await response.json().catch(() => null)
          // Corrigée ou remplacée sur un autre poste depuis l'affichage : rien n'est changé, la liste se relit.
          if (detail?.code === CODE_FICHE_MODIFIEE) {
            void relire.current(true)
            throw new Error("Cette culture a été corrigée ou remplacée sur un autre poste depuis l’affichage. Rien n’est changé : la liste se relit, vérifiez la ligne avant de recommencer.")
          }
          throw new Error(detail?.error || "Erreur")
        }
        const { warnings, ...culture }: Partial<CultureWithRelations> & { warnings?: string[] } = await response.json()
        versionsCultures.adopter(id, culture.version)
        const avertissements = avertissementsReponse({ warnings })
        setData((prev) =>
          prev.map((c) => {
            if (c.id !== id) return c
            // Le PATCH recale les dates ; ses champs scalaires complètent la
            // ligne sans perdre les relations et compteurs chargés par le GET.
            const updated = { ...c, ...culture }
            updated.etat = etatCulture(updated)
            return updated
          })
        )
        // Un seul toast est visible à la fois : l'avertissement remplace le succès.
        if (avertissements.length > 0) {
          toast({ title: TITRE_AVERTISSEMENT_CULTURE, description: avertissements.join(" · "), duration: 15000 })
        } else {
          toast({ title: value ? "Fait !" : "Annulé" })
        }
        // L'étape cochée décide du filtre, du total et des pages.
        void relire.current(true)
      } catch (e) {
        toast({
          variant: "destructive",
          title: "Changement refusé",
          description: e instanceof TypeError ? REPONSE_PERDUE : e instanceof Error ? e.message : "Erreur",
        })
        if (e instanceof TypeError) await relire.current(true)
      } finally {
        updatesInFlight.current.delete(id)
        setUpdatingIds(new Set(updatesInFlight.current))
      }
    },
    [toast, versionsCultures]
  )

  // QA cmsio768u / cmsio8o54 (2026-08-07) — annuler une étape est destructif et
  // se faisait en un clic. On confirme, en nommant les récoltes déjà saisies :
  // c'est ce que l'utilisateur risque de contredire sans le voir.
  const handleQuickUpdate = React.useCallback(
    (id: number, field: string, value: boolean) => {
      if (updatesInFlight.current.has(id)) return
      if (value) {
        void executeQuickUpdate(id, field, value)
        return
      }
      const culture = data.find((c) => c.id === id)
      const sujet = FIELD_LABELS[field] ?? field
      const nbRecoltes = culture?._count?.recoltes ?? 0
      const rappelRecoltes =
        nbRecoltes > 0
          ? ` Cette culture porte ${nbRecoltes} récolte${nbRecoltes > 1 ? "s" : ""} enregistrée${nbRecoltes > 1 ? "s" : ""}.`
          : ""
      setPendingUpdate({
        id,
        field,
        value,
        message: `Annuler ${sujet} de la culture #${id} ?${rappelRecoltes}`,
      })
    },
    [data, executeQuickUpdate]
  )

  const handleReport = React.useCallback((culture: CultureWithRelations, etape: EtapeReportable) => {
    if (updatesInFlight.current.has(culture.id)) return
    setReportDate(format(new Date(), "yyyy-MM-dd"))
    setReportCible({ culture, etape })
  }, [])

  const columns = React.useMemo(
    () => createColumns(handleQuickUpdate, handleReport, updatingIds, peutEcrire),
    [handleQuickUpdate, handleReport, updatingIds, peutEcrire]
  )

  // Bug 32 — Résumé pluie global (au lieu de la colonne dupliquée 19×).
  const pluieResume = React.useMemo(() => resumerPluie(pluieMap.values()), [pluieMap])

  const fetchData = React.useCallback(async (silencieux = false) => {
    const requestId = ++latestRequestRef.current
    if (!silencieux) setIsLoading(true)
    try {
      let url = `/api/cultures?page=${pageIndex + 1}&pageSize=${pageSize}`
      if (year) {
        url += `&annee=${year}&reportees=1`
      }
      if (selectedEtat && selectedEtat !== "all") {
        url += `&etat=${encodeURIComponent(selectedEtat)}`
      }
      const response = await fetch(url)
      if (!response.ok) throw new Error("Erreur")
      const result = await response.json()
      // Le dashboard restaure l'année persistée après le premier rendu. La
      // requête de l'année courante peut alors finir après celle de l'année
      // choisie et écraser ses résultats. Seule la réponse la plus récente
      // est autorisée à modifier la table.
      if (requestId !== latestRequestRef.current) return
      const cultures: CultureWithRelations[] = result.data
      setData(cultures)
      versionsCultures.retenir(cultures)
      setPageCount(result.totalPages)

      // Fetch pluviométrie pour les planches uniques (en arrière-plan)
      const plancheIds = [...new Set(
        cultures.map(c => c.planche?.id).filter(Boolean) as string[]
      )]
      if (plancheIds.length > 0 && acces?.meteo) {
        lireJson<PluviometrieBulkItem[]>(`/api/meteo/pluviometrie-bulk?ids=${plancheIds.join(',')}`)
          .then((items) => {
            if (requestId !== latestRequestRef.current) return
            const map = new Map<string, PluviometrieBulkItem>()
            items.forEach(item => map.set(item.plancheId, item))
            setPluieMap(map)
          })
          .catch(() => { /* silencieux */ })
      } else {
        setPluieMap(new Map())
      }
    } catch {
      // Relecture discrète après une étape cochée : la ligne est déjà à jour, et ce
      // message remplacerait le « Fait ! » ou l'avertissement de la modification.
      if (requestId !== latestRequestRef.current || silencieux) return
      toast({ variant: "destructive", title: "Erreur", description: "Impossible de charger les cultures" })
    } finally {
      if (requestId === latestRequestRef.current) {
        setIsLoading(false)
      }
    }
  }, [pageIndex, selectedEtat, year, toast, acces?.meteo, versionsCultures])

  React.useEffect(() => {
    fetchData()
  }, [fetchData])
  relire.current = fetchData

  const executerReport = React.useCallback(async () => {
    if (!reportCible || !reportDate) return
    setReportLoading(true)
    try {
      const res = await fetch(`/api/cultures/${reportCible.culture.id}/reporter`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // L'échéance telle que la liste la montre : déplacée depuis par un autre poste, le report ne s'applique pas.
        body: JSON.stringify({ etape: reportCible.etape, date: reportDate, dateVue: reportCible.culture[CHAMP_DATE_REPORT[reportCible.etape]] ?? null }),
      })
      if (!res.ok) {
        const p = await res.json().catch(() => null)
        toast({ variant: "destructive", title: "Report refusé", description: p?.error || "Erreur" })
        if (p?.code === CODE_FICHE_CHANGEE) {
          setReportCible(null)
          fetchData()
        }
        return
      }
      const payload = await res.json().catch(() => null)
      const fmt = (d: string | Date) =>
        (libelleJourCivil(d, { day: "2-digit", month: "2-digit" }) ?? "")
      const suite = (payload?.decalages ?? [])
        .slice(1)
        .map((d: { etape: string; a: string }) => `${d.etape} au ${fmt(d.a)}`)
        .join(", ")
      toast({
        title: "Échéance reportée",
        description: suite ? `Le cycle suit : ${suite}.` : undefined,
      })
      setReportCible(null)
      fetchData()
    } catch {
      toast({ variant: "destructive", title: "Erreur", description: "Impossible de reporter l'échéance" })
    } finally {
      setReportLoading(false)
    }
  }, [reportCible, reportDate, toast, fetchData])

  const handleEtatChange = (etat: string) => {
    setSelectedEtat(etat)
    setPageIndex(0)
  }

  return (
    <div className="space-y-4">
      {/* Bug 32 — Bandeau pluie (avant : colonne dupliquée sur chaque
          ligne, info inutile car identique pour toutes les planches). */}
      {pluieResume && (
        <div className="flex items-center gap-3 px-3 py-2 rounded-md border bg-slate-50 text-xs text-slate-600">
          {pluieResume.total7j >= 5 ? (
            <CloudRain className="h-4 w-4 text-blue-600 flex-shrink-0" />
          ) : (
            <Droplets className="h-4 w-4 text-amber-600 flex-shrink-0" />
          )}
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
            <span>
              <strong>{formatNombre(pluieResume.total7j, 3)} mm</strong> de pluie cumulée sur 7 j
              <span className="text-muted-foreground"> ({portionPluie(pluieResume)})</span>
              {dureeSansPluie(pluieResume) && <> · {dureeSansPluie(pluieResume)}</>}
            </span>
            <SourceOpenMeteo as="span" className="sm:ml-auto" />
          </div>
        </div>
      )}

      {/* Filtres par état */}
      <Tabs value={selectedEtat} onValueChange={handleEtatChange}>
        <TabsList className="flex-wrap h-auto gap-1">
          {CULTURE_ETATS.map(({ value, label, icon: Icon }) => (
            <TabsTrigger
              key={value}
              value={value}
              aria-label={label}
              title={label}
              className="flex items-center gap-1"
            >
              <Icon className="h-4 w-4" />
              <span>{label}</span>
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      <DataTable
        columns={columns}
        data={data}
        isLoading={isLoading}
        pageCount={pageCount}
        pageIndex={pageIndex}
        pageSize={pageSize}
        onPaginationChange={(page) => setPageIndex(page)}
        onAdd={() => router.push(
          year
            ? `/maraichage/cultures/new?annee=${year}`
            : "/maraichage/cultures/new"
        )}
        onRefresh={() => void fetchData()}
        onRowClick={(row) => router.push(`/maraichage/cultures/${row.id}`)}
        onRowEdit={(row) => router.push(`/maraichage/cultures/${row.id}`)}
        onRowDelete={(row) => setCultureToDelete(row)}
        searchPlaceholder="Rechercher une culture..."
        emptyMessage="Aucune culture trouvée."
      />

      <DeleteConfirmDialog
        open={cultureToDelete !== null}
        onOpenChange={(open) => !open && setCultureToDelete(null)}
        entityLabel={cultureToDelete ? `la culture #${cultureToDelete.id}` : ""}
        dependencies={
          cultureToDelete
            ? [{ label: "récoltes liées", count: cultureToDelete._count?.recoltes ?? 0 }]
            : []
        }
        warning={
          (cultureToDelete?._count?.recoltes ?? 0) > 0
            ? "Une récolte vendue empêche la suppression : supprimez d'abord sa vente (Maraîchage > Récoltes)."
            : undefined
        }
        onConfirm={async () => {
          if (!cultureToDelete) return
          try {
            // Ce que la question montrait : la réponse ne vaut que pour cette culture et ces récoltes-là.
            const vu = vueCultureAffichee(cultureToDelete)
            const res = await fetch(vu ? avecEtatVu(`/api/cultures/${cultureToDelete.id}`, vu) : `/api/cultures/${cultureToDelete.id}`, { method: "DELETE" })
            if (res.ok) {
              toast({ title: "Culture supprimée" })
              fetchData()
            } else {
              const p = await res.json().catch(() => null)
              toast({ variant: "destructive", title: p?.code === CODE_FICHE_CHANGEE ? "Culture non supprimée" : "Erreur", description: p?.code === CODE_FICHE_CHANGEE ? `${p.error} La liste vient d’être relue : vérifiez la culture, puis recommencez si c’est toujours voulu.` : p?.error || "Impossible de supprimer la culture", ...(p?.code === CODE_FICHE_CHANGEE ? { duration: 20_000 } : {}) })
              // Pesée ou correction faite depuis : rien n'est supprimé, la liste se relit.
              if (p?.code === CODE_FICHE_CHANGEE) fetchData()
            }
          } catch {
            toast({ variant: "destructive", title: "Erreur" })
          }
        }}
      />

      {/* Confirmation de l'annulation d'une étape du cycle (QA cmsio768u). */}
      <ConfirmDialog
        open={pendingUpdate !== null}
        onOpenChange={(open) => !open && setPendingUpdate(null)}
        title="Annuler cette étape ?"
        description={pendingUpdate?.message ?? ""}
        confirmLabel="Annuler l'étape"
        cancelLabel="Conserver"
        variant="destructive"
        onConfirm={async () => {
          if (pendingUpdate) {
            await executeQuickUpdate(pendingUpdate.id, pendingUpdate.field, pendingUpdate.value)
          }
          setPendingUpdate(null)
        }}
      />

      {/* Friction 2026-08-23 — report d'une étape : l'issue non destructrice
          au retard (avant : cocher « fait » ou supprimer la culture). */}
      <Dialog open={reportCible !== null} onOpenChange={(open) => {
        if (!open && !reportLoading) setReportCible(null)
      }}>
        <DialogContent className="sm:max-w-[430px]">
          <DialogHeader>
            <div className="mb-2 flex h-11 w-11 items-center justify-center rounded-xl bg-slate-100">
              <CalendarClock className="h-5 w-5 text-slate-600" />
            </div>
            <DialogTitle>
              Reporter {reportCible ? LIBELLE_ETAPE_REPORT[reportCible.etape] : "l'étape"}
            </DialogTitle>
            <DialogDescription>
              {reportCible
                ? `Culture #${reportCible.culture.id} — ${reportCible.culture.espece?.nom ?? reportCible.culture.especeId}. Les étapes suivantes du cycle seront décalées d'autant, sans rien supprimer.`
                : ""}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/60 p-4">
            <Label htmlFor="culture-report-date">Nouvelle date</Label>
            <Input
              id="culture-report-date"
              type="date"
              autoFocus
              value={reportDate}
              onChange={(e) => setReportDate(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") executerReport()
              }}
              className="h-11 bg-white text-base"
            />
          </div>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="outline" onClick={() => setReportCible(null)} disabled={reportLoading}>
              Retour
            </Button>
            <Button onClick={executerReport} disabled={reportLoading || !reportDate}>
              {reportLoading && <RefreshCw className="mr-2 h-4 w-4 animate-spin" />}
              Reporter
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
