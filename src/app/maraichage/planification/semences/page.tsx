"use client"

/**
 * Page Semences necessaires
 *
 * PROMPT 06 — affichage en 3 onglets selon le mode de propagation :
 *   - Graines nécessaires (g) — semis direct
 *   - Plants à produire en pépinière (nb) — plants repiqués
 *   - Caieux/bulbes à commander (nb) — ail, oignon, échalote
 *
 * Statut métier OK / LOW / MISSING ; les lignes IGNORE (besoin = 0) ne sont
 * pas envoyées par l'API.
 */

import * as React from "react"
import { Suspense } from "react"
import Link from "next/link"
import { useAnneePlanification, useChargementPlanification } from "@/hooks/use-annee-planification"
import {
  ErreurChargementPlanification,
  SelecteurAnneePlanification,
} from "@/components/maraichage/SelecteurAnneePlanification"
import { telechargerCsv, uneDecimale } from "../export-csv"
import { besoinEnUnites, formatUnites, grammesCsv } from "./besoin-unites"
import { ColumnDef } from "@tanstack/react-table"
import { ArrowLeft, Sprout, AlertTriangle, Package, Clock } from "lucide-react"

import { DataTable } from "@/components/tables/DataTable"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip"
import { Info } from "lucide-react"
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs"
import { Skeleton } from "@/components/ui/skeleton"
import { Switch } from "@/components/ui/switch"
import { Label } from "@/components/ui/label"
import {
  besoinGrainesSansMarge,
  statutSelonMarge,
  totalGrainesACommander,
} from "@/lib/semences/calcul"
import { computeManquantsBreakdown } from "@/lib/semences/manquants"
import { libelleStockEstime, type SourceStockSemences } from "@/lib/semences/stock-effectif"
import { formatNombre } from "@/lib/format-utils"

interface BesoinSemence {
  especeId: string
  especeNom?: string
  especeCouleur: string | null
  varieteId: string | null
  varieteNom?: string | null
  surfaceTotale: number
  nbPlants: number
  mode: "graine_directe" | "plant_repique" | "bulbe_caieu" | "bouture"
  grainesNecessaires: number
  besoinCaieux: number
  margeSecuritePct: number
  stockActuel: number
  stockSource?: SourceStockSemences
  stockNbGraines?: number | null
  stockMessage?: string | null
  stockUnites: number
  nbGrainesG: number | null
  nbGrainesGEstime?: boolean
  doseSemis: number | null
  doseMoyenne?: boolean
  /** Une partie des cultures sans dose : seules les cultures dosées sont comptées. */
  besoinPartiel?: boolean
  uniteDose: "g_m2" | "pieces_m2" | "graines_plant" | "caieux_m2" | null
  tauxGerminationPct: number | null
  aCommander: number
  caieuxACommander: number
  /** Sans la marge de sécurité (réglage désactivé). */
  besoinCaieuxSansMarge?: number
  caieuxACommanderSansMarge?: number
  statutSansMarge?: "OK" | "LOW" | "MISSING" | "IGNORE" | "DONNEE_MANQUANTE" | "SURFACE_MANQUANTE"
  statut: "OK" | "LOW" | "MISSING" | "IGNORE" | "DONNEE_MANQUANTE" | "SURFACE_MANQUANTE"
  stockDateMaj: string | null
}

interface Stats {
  nbEspeces: number
  totalPlants: number
  totalGraines: number
  totalACommander: number
  totalCaieux: number
  totalCaieuxACommander: number
  especesSansStock: number
  nbMissing: number
  nbLow: number
  nbMissingGraines?: number
  nbMissingCaieux?: number
  nbLowGraines?: number
  nbLowCaieux?: number
  nbGraineDirecte: number
  nbPlantRepique: number
  nbBulbeCaieu: number
  nbDonneeManquante?: number
  especesDonneeManquante?: string[]
  nbSurfaceManquante?: number
  especesSurfaceManquante?: string[]
  nbModeNonListe?: number
  especesModeNonListe?: string[]
  stockObsolete: boolean
  stockObsoleteSeuilJours: number
  derniereMajStockISO: string | null
}

const LIBELLE_MODE: Record<BesoinSemence["mode"], string> = {
  graine_directe: "Semis direct",
  plant_repique: "Plant à repiquer",
  bulbe_caieu: "Bulbe ou caïeu",
  bouture: "Bouture",
}

/** Statut en clair : le badge du tableau et l'export disent la même chose, besoin partiel compris. */
function libelleStatut(statut: BesoinSemence["statut"], partiel = false): string {
  switch (statut) {
    case "OK": return "OK"
    case "LOW": return "Insuffisant"
    case "MISSING": return "Manquant"
    case "DONNEE_MANQUANTE": return partiel ? "Besoin partiel" : "Dose manquante"
    case "SURFACE_MANQUANTE": return "Surface manquante"
    default: return "—"
  }
}

function StatutBadge({ statut, partiel = false }: { statut: BesoinSemence["statut"]; partiel?: boolean }) {
  switch (statut) {
    case "OK":
      return <Badge className="bg-green-600 hover:bg-green-700">OK</Badge>
    case "LOW":
      return (
        <Badge className="bg-amber-500 hover:bg-amber-600 flex items-center gap-1">
          <AlertTriangle className="h-3 w-3" />
          {libelleStatut(statut)}
        </Badge>
      )
    case "MISSING":
      return (
        <Badge variant="destructive" className="flex items-center gap-1">
          <AlertTriangle className="h-3 w-3" />
          {libelleStatut(statut)}
        </Badge>
      )
    case "DONNEE_MANQUANTE":
      // QA cmswxo3ri — besoin non calculable : la ligne reste visible, avec la
      // cause. Avant, elle était filtrée avec les lignes hors plan.
      // Revue du 2026-10-29 — besoin partiel : seules les cultures dosées
      // sont comptées (`besoinPartiel`), les autres attendent leur dose.
      return (
        <Badge
          variant="outline"
          className="flex items-center gap-1 border-amber-400 text-amber-700"
          title={partiel ? "Besoin partiel : compléter les doses manquantes au référentiel" : undefined}
        >
          <AlertTriangle className="h-3 w-3" />
          {libelleStatut(statut, partiel)}
        </Badge>
      )
    case "SURFACE_MANQUANTE":
      // QA 2026-09-28 — la dose existe, c'est la surface (planche, longueur)
      // qui manque : le référentiel n'y peut rien, la culture si.
      return (
        <Badge
          variant="outline"
          className="flex items-center gap-1 border-amber-400 text-amber-700"
          title="Culture sans planche ou sans dimensions : renseignez sa planche ou sa longueur"
        >
          <AlertTriangle className="h-3 w-3" />
          {libelleStatut(statut)}
        </Badge>
      )
    default:
      return <Badge variant="outline">—</Badge>
  }
}

const baseColumns: ColumnDef<BesoinSemence>[] = [
  {
    // Tri et recherche sur le NOM affiché : l'identifiant d'une espèce ou
    // d'une variété personnelle est un cuid, introuvable par son nom.
    id: "especeId",
    accessorFn: (b) => b.especeNom ?? b.especeId,
    header: "Espèce",
    cell: ({ row }) => {
      const b = row.original
      return (
        <div className="flex items-center gap-2">
          {b.especeCouleur && (
            <div
              className="w-3 h-3 rounded-full"
              style={{ backgroundColor: b.especeCouleur }}
            />
          )}
          <span className="font-medium">{b.especeNom ?? b.especeId}</span>
        </div>
      )
    },
  },
  {
    id: "varieteId",
    accessorFn: (b) => b.varieteNom ?? b.varieteId ?? "",
    header: "Variété",
    cell: ({ row }) => row.original.varieteNom ?? row.original.varieteId ?? "-",
  },
  {
    accessorKey: "surfaceTotale",
    header: "Surface",
    cell: ({ getValue }) => `${formatNombre(getValue() as number, 1)} m²`,
  },
  {
    accessorKey: "nbPlants",
    header: "Nb plants",
    cell: ({ getValue }) => (getValue() as number).toLocaleString(),
  },
]

// Audit Marc Bug #7 — Unité de dose explicite selon le référentiel (et plus
// "g/m²" en dur partout).
function uniteLabel(u: BesoinSemence["uniteDose"]): string {
  switch (u) {
    case "pieces_m2": return "plants/m²"
    case "graines_plant": return "graines/godet"
    case "caieux_m2": return "caieux/m²"
    case "g_m2": return "g/m²"
    default: return "g/m²"
  }
}

// Statut cohérent avec le réglage « Marge sécurité » (D91) : même règle pour
// le tableau, le fichier CSV et la carte « À commander ».
function statutAffiche(b: BesoinSemence, appliquerMarge: boolean): BesoinSemence["statut"] {
  return statutSelonMarge(b, appliquerMarge, Boolean(besoinEnUnites(b)))
}

// Besoin brut sans marge (réversion du calcul stocké côté API).
function brutGraines(b: BesoinSemence): number {
  return besoinGrainesSansMarge(b)
}

// Bug feedback testeur 2026-05-25 (cmplkcdec) — Pour les très petites
// quantités (ex. 3 plants tomate à 325 graines/g = 0.009 g), un toFixed(1)
// affichait "0.0 g" et faisait croire à 0 graines. On affiche « < 0,1 g »
// quand v > 0 et v < 0.1 ; sinon arrondi à 1 décimale.
function formatGrammes(v: number): string {
  if (v <= 0) return "0 g"
  if (v < 0.1) return "< 0,1 g"
  return `${formatNombre(v, 1)} g`
}

// Stock en g : la valeur estimée à partir du nombre de graines et l'avertissement
// « graines/g manquant » restent visibles sous la quantité.
function CelluleStockGraines({ b, texte }: { b: BesoinSemence; texte: string }) {
  if (b.stockSource === "estime" && b.stockNbGraines) {
    return (
      <div>
        <div className="text-xs text-muted-foreground">
          {libelleStockEstime(b.stockActuel, b.stockNbGraines)}
        </div>
      </div>
    )
  }
  if (b.stockSource === "non_convertible" && b.stockMessage) {
    return (
      <div>
        <div>{texte}</div>
        <div className="text-xs text-amber-600">{b.stockMessage}</div>
      </div>
    )
  }
  return <>{texte}</>
}

// Besoin compté en unités (cf. `besoinEnUnites`) : le nombre, marge comprise,
// à la place d'un « 0 g » qui laissait croire qu'il n'y avait rien à prévoir.
function CelluleUnites({ texte }: { texte: string }) {
  return <span title="Compté en unités, marge de sécurité comprise">{texte}</span>
}

// Le stock opposé à un besoin en unités est le stock de plants de la variété.
function formatStockPlants(n: number): string {
  return n > 0 ? `${n.toLocaleString("fr-FR")} plant${n > 1 ? "s" : ""}` : "—"
}

// Audit Marc BUG-01 — Tooltip explicite : dose × surface, puis marge,
// puis total. Le toggle « appliquer la marge » dans le header bascule entre
// affichage brut et total.
function GrainesTooltip({ b, appliquerMarge }: { b: BesoinSemence; appliquerMarge: boolean }) {
  const brut = brutGraines(b)
  const valeurAffichee = appliquerMarge ? b.grainesNecessaires : brut
  const margeG = b.grainesNecessaires - brut
  return (
    <TooltipProvider delayDuration={150}>
      <Tooltip>
        <TooltipTrigger asChild>
          <span className="inline-flex items-center gap-1 cursor-help underline decoration-dotted decoration-slate-400 underline-offset-4">
            {formatGrammes(valeurAffichee)}
            <Info className="h-3 w-3 text-slate-400" />
          </span>
        </TooltipTrigger>
        <TooltipContent className="max-w-xs text-xs">
          <div className="font-semibold mb-1">Formule de besoin semences</div>
          <div>
            Dose × surface : <strong>{formatGrammes(brut)}</strong>
            {b.doseSemis !== null && (
              <span className="text-slate-300"> ({b.doseMoyenne ? 'dose moyenne : ' : ''}{formatNombre(b.doseSemis, 6)} {uniteLabel(b.uniteDose)} × {formatNombre(b.surfaceTotale, 1)} m²)</span>
            )}
          </div>
          {b.margeSecuritePct > 0 && (
            <>
              <div>+ marge sécurité <strong>{b.margeSecuritePct}%</strong> ({formatGrammes(margeG)})</div>
              <div>= total avec marge : <strong>{formatGrammes(b.grainesNecessaires)}</strong></div>
            </>
          )}
          {!appliquerMarge && b.margeSecuritePct > 0 && (
            <div className="mt-2 text-amber-300">
              ⚠️ Affichage <strong>sans marge</strong> activé en header.
            </div>
          )}
          {b.tauxGerminationPct !== null && (
            <div className="mt-2 text-slate-300">
              Marge dimensionnée sur le taux de germination réaliste de l&apos;espèce&nbsp;: <strong>{formatNombre(b.tauxGerminationPct, 3)}%</strong>.
            </div>
          )}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  )
}

function makeGrainesColumns(appliquerMarge: boolean): ColumnDef<BesoinSemence>[] {
  return [
    ...baseColumns,
    {
      accessorKey: "doseSemis",
      header: "Dose",
      cell: ({ row }) => {
        const v = row.original.doseSemis
        if (v === null || v === undefined) return "-"
        return `${formatNombre(v, 6)} ${uniteLabel(row.original.uniteDose)}`
      },
    },
    {
      accessorKey: "grainesNecessaires",
      header: appliquerMarge ? "Graines (g) avec marge" : "Graines (g) sans marge",
      cell: ({ row }) => {
        const unites = besoinEnUnites(row.original)
        if (unites) return <CelluleUnites texte={formatUnites(unites.quantite, unites)} />
        return <GrainesTooltip b={row.original} appliquerMarge={appliquerMarge} />
      },
    },
    {
      accessorKey: "stockActuel",
      header: "Stock (g)",
      cell: ({ row }) =>
        besoinEnUnites(row.original)
          ? formatStockPlants(row.original.stockUnites)
          : <CelluleStockGraines b={row.original} texte={formatGrammes(row.original.stockActuel)} />,
    },
    {
      accessorKey: "aCommander",
      header: "À commander",
      cell: ({ row }) => {
        const unites = besoinEnUnites(row.original)
        if (unites) return unites.aCommander > 0 ? formatUnites(unites.aCommander, unites) : "—"
        const cible = appliquerMarge ? row.original.grainesNecessaires : brutGraines(row.original)
        const v = Math.max(0, cible - row.original.stockActuel)
        return v > 0 ? formatGrammes(v) : "—"
      },
    },
    {
      accessorKey: "statut",
      header: "Statut",
      cell: ({ row }) => <StatutBadge statut={statutAffiche(row.original, appliquerMarge)} partiel={row.original.besoinPartiel} />,
    },
  ]
}

function makePlantsColumns(appliquerMarge: boolean): ColumnDef<BesoinSemence>[] {
  return [
    ...baseColumns,
    {
      accessorKey: "nbGrainesG",
      header: "Graines/g",
      cell: ({ row }) => {
        const v = row.original.nbGrainesG
        if (!v) return "-"
        // Valeur estimée (fallback espèce, pas saisie sur la variété) → marquée « ~ … est. »
        return row.original.nbGrainesGEstime
          ? <span className="text-muted-foreground" title="Estimation par espèce (graines/g non renseigné sur la variété)">~{v.toLocaleString()} est.</span>
          : v.toLocaleString()
      },
    },
    {
      accessorKey: "grainesNecessaires",
      header: appliquerMarge ? "Graines (g) avec marge" : "Graines (g) sans marge",
      cell: ({ row }) => {
        const unites = besoinEnUnites(row.original)
        if (unites) return <CelluleUnites texte={formatUnites(unites.quantite, unites)} />
        const v = appliquerMarge ? row.original.grainesNecessaires : brutGraines(row.original)
        return formatGrammes(v)
      },
    },
    {
      accessorKey: "stockActuel",
      header: "Stock (g)",
      cell: ({ row }) =>
        besoinEnUnites(row.original)
          ? formatStockPlants(row.original.stockUnites)
          : <CelluleStockGraines b={row.original} texte={formatGrammes(row.original.stockActuel)} />,
    },
    {
      accessorKey: "aCommander",
      header: "À commander",
      cell: ({ row }) => {
        const unites = besoinEnUnites(row.original)
        if (unites) return unites.aCommander > 0 ? formatUnites(unites.aCommander, unites) : "—"
        const cible = appliquerMarge ? row.original.grainesNecessaires : brutGraines(row.original)
        const v = Math.max(0, cible - row.original.stockActuel)
        return v > 0 ? formatGrammes(v) : "—"
      },
    },
    {
      accessorKey: "statut",
      header: "Statut",
      cell: ({ row }) => <StatutBadge statut={statutAffiche(row.original, appliquerMarge)} partiel={row.original.besoinPartiel} />,
    },
  ]
}

// Feedback Marc 2026-05-16 — V3 Bug 7 : « Caïeux » est trompeur pour
// les tubercules (Pomme de terre, Topinambour). On adopte un libellé
// générique « Bulbilles / tubercules » et on adapte la cellule selon
// l'espèce pour ne plus rebuter l'agriculteur.
//
// Bug feedback testeur 2026-05-25 (cmplk22cv) — terminologie agronomique
// précise :
//   - Ail            → caïeux       (gousses de la tête d'ail)
//   - Oignon, Échalote → bulbilles   (mini-bulbes ou plants à repiquer)
//   - Pomme de terre, Topinambour, Crosne → tubercules
//   - Reste          → unité générique
// Le matching se fait sur le NOM lisible de l'espèce (« Ail », « Oignon »…),
// pas sur l'id : pour une espèce perso l'id est un cuid opaque → on passe `especeNom`.
const isTubercule = (nom: string): boolean => {
  return /pomme de terre|patate|topinambour|crosne|oca |oxalis/i.test(nom)
}

const isAil = (nom: string): boolean => {
  return /^ail|\bail\b/i.test(nom)
}

const isOignonEchalote = (nom: string): boolean => {
  return /oignon|echalote|échalote|ciboule/i.test(nom)
}

const uniteSemence = (nom: string): string => {
  if (isAil(nom)) return "caïeux"
  if (isOignonEchalote(nom)) return "bulbilles"
  if (isTubercule(nom)) return "tubercules"
  return "unités"
}

// Caïeux, bulbilles, tubercules : mêmes colonnes selon le réglage « Marge
// sécurité ». Elles restaient majorées quand la marge était désactivée (D107).
const besoinCaieuxAffiche = (b: BesoinSemence, appliquerMarge: boolean) =>
  appliquerMarge ? b.besoinCaieux : b.besoinCaieuxSansMarge ?? b.besoinCaieux
const caieuxACommanderAffiches = (b: BesoinSemence, appliquerMarge: boolean) =>
  appliquerMarge ? b.caieuxACommander : b.caieuxACommanderSansMarge ?? b.caieuxACommander
const statutCaieuxAffiche = (b: BesoinSemence, appliquerMarge: boolean) =>
  appliquerMarge ? b.statut : b.statutSansMarge ?? b.statut

const makeCaieuxColumns = (appliquerMarge: boolean): ColumnDef<BesoinSemence>[] => [
  ...baseColumns,
  {
    accessorKey: "besoinCaieux",
    header: appliquerMarge ? "Bulbilles / tubercules nécessaires, marge comprise" : "Bulbilles / tubercules nécessaires, sans marge",
    cell: ({ row }) => {
      const v = besoinCaieuxAffiche(row.original, appliquerMarge)
      return `${v.toLocaleString()} ${uniteSemence(row.original.especeNom ?? row.original.especeId)}`
    },
  },
  {
    accessorKey: "stockUnites",
    header: "Stock (unités)",
    cell: ({ getValue }) => (getValue() as number).toLocaleString(),
  },
  {
    accessorKey: "caieuxACommander",
    header: "À commander",
    cell: ({ row }) => {
      const v = caieuxACommanderAffiches(row.original, appliquerMarge)
      return v > 0 ? `${v.toLocaleString()} ${uniteSemence(row.original.especeNom ?? row.original.especeId)}` : "—"
    },
  },
  {
    accessorKey: "statut",
    header: "Statut",
    cell: ({ row }) => <StatutBadge statut={statutCaieuxAffiche(row.original, appliquerMarge)} partiel={row.original.besoinPartiel} />,
  },
]

const AUCUN_BESOIN: BesoinSemence[] = []

function SemencesContent() {
  // QA cmswwu5cc — l'année du hub Planification vit dans une seule source
  // (URL, puis saison mémorisée du module) : voir useAnneePlanification.
  const { annee, definirAnnee, annees, pret: anneePrete } = useAnneePlanification()
  // Rien n'est demandé avant la restauration de la saison mémorisée ; une
  // réponse ne vaut que pour la saison qui l'a demandée.
  const { resultat, chargement: isLoading, erreur, recharger } = useChargementPlanification<{
    data: BesoinSemence[]
    stats: Stats
  }>(
    anneePrete ? `/api/planification/semences?annee=${annee}` : null,
    "Impossible de charger les besoins en semences",
  )
  const data = resultat?.data ?? AUCUN_BESOIN
  const statsServeur = resultat?.stats ?? null
  // BUG-01 audit Marc : toggle pour basculer entre besoin brut et besoin
  // majoré (marge sécurité). Persistence via localStorage afin que la
  // préférence du maraîcher tienne d'une session à l'autre.
  const [appliquerMarge, setAppliquerMarge] = React.useState<boolean>(true)
  React.useEffect(() => {
    const stored = typeof window !== "undefined" ? window.localStorage.getItem("planif.appliquerMarge") : null
    if (stored === "false") setAppliquerMarge(false)
  }, [])
  const toggleMarge = React.useCallback((next: boolean) => {
    setAppliquerMarge(next)
    if (typeof window !== "undefined") {
      window.localStorage.setItem("planif.appliquerMarge", next ? "true" : "false")
    }
  }, [])

  const grainesColumns = React.useMemo(() => makeGrainesColumns(appliquerMarge), [appliquerMarge])
  const plantsColumns = React.useMemo(() => makePlantsColumns(appliquerMarge), [appliquerMarge])
  const caieuxColumns = React.useMemo(() => makeCaieuxColumns(appliquerMarge), [appliquerMarge])


  // Le fichier porte l'onglet affiché et sa recherche (FB-R7VW9Y) : il mêlait
  // graines, plants à repiquer et bulbilles, quoi que montre l'écran.
  const exporter = (onglet: "graines" | "plants" | "bulbilles") => (lignes: BesoinSemence[]) => {
    telechargerCsv(`semences-necessaires-${annee}-${onglet}.csv`, [
      [
        "Espèce",
        "Variété",
        "Mode",
        "Surface (m²)",
        "Nb plants",
        appliquerMarge ? "Graines nec. (g), marge comprise" : "Graines nec. (g), sans marge",
        "Caïeux nec.",
        "Stock (g)",
        "Stock (unités)",
        "À commander (g)",
        "À commander (caïeux)",
        "Statut",
      ],
      // FB-Z16HNP : le fichier suit le réglage « Marge sécurité » de l'écran.
      // Un besoin compté en unités (caïeux, plants) n'a pas de marge à retirer.
      ...lignes.map((b) => ({ b, graines: appliquerMarge || besoinEnUnites(b) ? b.grainesNecessaires : brutGraines(b) })).map(({ b, graines }) => [
        b.especeNom ?? b.especeId,
        b.varieteNom ?? b.varieteId ?? "",
        LIBELLE_MODE[b.mode] ?? b.mode,
        uneDecimale(b.surfaceTotale),
        b.nbPlants,
        grammesCsv(graines),
        b.mode === "bulbe_caieu" ? besoinCaieuxAffiche(b, appliquerMarge) : b.besoinCaieux,
        grammesCsv(b.stockActuel),
        b.stockUnites,
        grammesCsv(appliquerMarge || besoinEnUnites(b) ? b.aCommander : Math.max(0, graines - b.stockActuel)),
        b.mode === "bulbe_caieu" ? caieuxACommanderAffiches(b, appliquerMarge) : b.caieuxACommander,
        libelleStatut(b.mode === "bulbe_caieu" ? statutCaieuxAffiche(b, appliquerMarge) : statutAffiche(b, appliquerMarge), b.besoinPartiel),
      ]),
    ])
  }

  // Bug #10 — Aligner le filtrage table avec le compteur d'onglet :
  // les besoins IGNORE (statut neutre, hors plan) ne doivent pas gonfler
  // l'affichage (« Graines nécessaires (5) » vs 7 lignes dans le tableau).
  const graineDirecte = data.filter(b => b.mode === "graine_directe" && b.statut !== "IGNORE")
  const plantRepique = data.filter(b => b.mode === "plant_repique" && b.statut !== "IGNORE")
  const bulbeCaieu = data.filter(b => b.mode === "bulbe_caieu" && b.statut !== "IGNORE")
  // Une ligne « Besoin partiel » compte ses cultures dosées dans les totaux.
  const avecBesoinPartiel = data.some(b => b.besoinPartiel)

  // BUG-01 : total brut sommé ligne à ligne (chaque espèce peut avoir une
  // marge différente). Le serveur ne renvoie que le total majoré.
  const totalGrainesDirectesMarge = graineDirecte.reduce(
    (s, b) => s + b.grainesNecessaires,
    0,
  )
  const totalGrainesPlantsMarge = plantRepique.reduce(
    (s, b) => s + b.grainesNecessaires,
    0,
  )
  const totalGrainesDirectesBrut = graineDirecte.reduce(
    (s, b) => s + brutGraines(b),
    0,
  )
  const totalGrainesPlantsBrut = plantRepique.reduce(
    (s, b) => s + brutGraines(b),
    0,
  )
  const totalGrainesMarge = totalGrainesDirectesMarge + totalGrainesPlantsMarge
  const totalGrainesBrut = totalGrainesDirectesBrut + totalGrainesPlantsBrut
  const grainesAffichees = appliquerMarge ? totalGrainesMarge : totalGrainesBrut
  const grainesDirectesAffichees = appliquerMarge
    ? totalGrainesDirectesMarge
    : totalGrainesDirectesBrut
  const grainesPlantsAffichees = appliquerMarge
    ? totalGrainesPlantsMarge
    : totalGrainesPlantsBrut
  const margeCumulee = Math.max(0, totalGrainesMarge - totalGrainesBrut)
  // Compteurs de la carte « À commander » : ceux du serveur comptent la
  // marge ; marge désactivée, ils sont recomptés sur les statuts affichés.
  const stats = React.useMemo(() => {
    if (!statsServeur || appliquerMarge) return statsServeur
    // Mêmes lignes que le serveur : celles des trois onglets.
    const listees = data.filter((b) => b.statut !== "IGNORE" && (b.mode === "graine_directe" || b.mode === "plant_repique" || b.mode === "bulbe_caieu"))
    const lignes = listees.map((b) => ({ mode: b.mode, statut: b.mode === "bulbe_caieu" ? statutCaieuxAffiche(b, false) : statutAffiche(b, false) }))
    const detail = computeManquantsBreakdown(lignes)
    const caieux = listees.filter((b) => b.mode === "bulbe_caieu")
    return {
      ...statsServeur,
      ...detail,
      totalCaieux: caieux.reduce((somme, b) => somme + besoinCaieuxAffiche(b, false), 0),
      totalCaieuxACommander: caieux.reduce((somme, b) => somme + caieuxACommanderAffiches(b, false), 0),
      nbMissing: lignes.filter((l) => l.statut === "MISSING").length,
      nbLow: lignes.filter((l) => l.statut === "LOW").length,
    }
  }, [statsServeur, appliquerMarge, data])
  const totalACommanderAffiche = totalGrainesACommander(
    [...graineDirecte, ...plantRepique],
    appliquerMarge,
  )

  return (
    <div>
      <div className="flex items-center justify-between gap-2 flex-wrap mb-4">
        {/* Responsive 360px — retour + titre débordent sinon */}
        <div className="flex items-center gap-4 flex-wrap">
          <Link href="/maraichage?tab=planification">
            <Button variant="ghost" size="sm">
              <ArrowLeft className="h-4 w-4 mr-2" />
              Planification
            </Button>
          </Link>
          <div className="flex items-center gap-2">
            <Sprout className="h-6 w-6 text-orange-600" />
            <h1 className="text-xl font-bold">Semences nécessaires</h1>
          </div>
        </div>

        {/* Responsive 360px — switch + bouton + select ne tiennent pas sur une ligne */}
        <div className="flex items-center gap-3 flex-wrap">
          <div className="flex items-center gap-2 border rounded-md px-3 py-1.5 bg-white">
            <Switch
              id="toggle-marge"
              checked={appliquerMarge}
              onCheckedChange={toggleMarge}
            />
            <Label htmlFor="toggle-marge" className="text-xs cursor-pointer">
              Marge sécurité
            </Label>
          </div>
          <Link href="/maraichage/stocks">
            <Button variant="outline" size="sm">
              <Package className="h-4 w-4 mr-2" />
              Gérer stocks
            </Button>
          </Link>
          <SelecteurAnneePlanification annee={annee} annees={annees} onChange={definirAnnee} />
        </div>
      </div>

      <main>
        {erreur && (
          <ErreurChargementPlanification
            message={`Les besoins en semences de ${annee} n’ont pas pu être chargés.`}
            onReessayer={recharger}
          />
        )}

        {/* Alerte stock obsolète */}
        {stats?.stockObsolete && (
          <Card className="mb-4 border-amber-300 bg-amber-50">
            <CardContent className="py-3 flex items-center gap-3">
              <Clock className="h-5 w-5 text-amber-600 flex-shrink-0" />
              <div className="text-sm text-amber-800">
                Inventaire stock semences non mis à jour depuis plus de{" "}
                <strong>{stats.stockObsoleteSeuilJours} jours</strong>. Les
                statuts ci-dessous peuvent être inexacts.{" "}
                <Link
                  href="/maraichage/stocks"
                  className="underline underline-offset-2 hover:text-amber-900"
                >
                  Mettre à jour
                </Link>
                .
              </div>
            </CardContent>
          </Card>
        )}

        {/* QA cmswxo3ri — une espèce planifiée sans dose au référentiel était
            purement escamotée : l'écran annonçait « 3 espèces » et n'en listait
            que 2, et le total à commander l'excluait sans le dire. */}
        {stats?.nbDonneeManquante ? (
          <Card className="mb-4 border-amber-300 bg-amber-50">
            <CardContent className="py-3 flex items-start gap-3">
              <AlertTriangle className="h-5 w-5 text-amber-600 flex-shrink-0" />
              <div className="text-sm text-amber-800">
                {avecBesoinPartiel ? "Besoin non calculable ou partiel pour" : "Besoin non calculable pour"}{" "}
                <strong>
                  {stats.especesDonneeManquante?.join(", ") || `${stats.nbDonneeManquante} espèce(s)`}
                </strong>{" "}
                {avecBesoinPartiel ? (
                  <>
                    : des doses de semis manquent au référentiel. Les lignes « Dose manquante »
                    n&apos;entrent pas dans les totaux à commander ; les lignes « Besoin partiel »
                    n&apos;y comptent que leurs cultures dosées.{" "}
                  </>
                ) : (
                  <>
                    : aucune dose de semis n&apos;est renseignée au référentiel. Ces lignes sont
                    listées avec le statut « Dose manquante » et n&apos;entrent pas dans les totaux à
                    commander.{" "}
                  </>
                )}
                <Link
                  href="/maraichage?tab=referentiel"
                  className="underline underline-offset-2 hover:text-amber-900"
                >
                  Compléter le référentiel
                </Link>
                .
              </div>
            </CardContent>
          </Card>
        ) : null}

        {/* QA 2026-09-28 — cause distincte : la dose est connue, la culture n'a
            ni planche ni dimensions exploitables (surface 0). */}
        {stats?.nbSurfaceManquante ? (
          <Card className="mb-4 border-amber-300 bg-amber-50">
            <CardContent className="py-3 flex items-start gap-3">
              <AlertTriangle className="h-5 w-5 text-amber-600 flex-shrink-0" />
              <div className="text-sm text-amber-800">
                Surface inconnue pour{" "}
                <strong>
                  {stats.especesSurfaceManquante?.join(", ") || `${stats.nbSurfaceManquante} espèce(s)`}
                </strong>{" "}
                : la dose est renseignée, mais la culture n&apos;a pas de planche (ou pas de
                dimensions), donc aucune surface à ensemencer. Ces lignes portent le statut
                « Surface manquante » et n&apos;entrent pas dans les totaux à commander.{" "}
                <Link
                  href={`/maraichage/cultures?annee=${annee}`}
                  className="underline underline-offset-2 hover:text-amber-900"
                >
                  Rattacher les cultures à une planche
                </Link>
                .
              </div>
            </CardContent>
          </Card>
        ) : null}

        {/* Les modes de propagation sans onglet (bouture, greffe, tubercule,
            rejet) alimentaient les compteurs — « 1 espèce sans stock » en
            rouge — sans qu'aucune ligne correspondante soit affichable. Ils
            sortent des compteurs et se nomment ici. */}
        {stats?.nbModeNonListe ? (
          <Card className="mb-4 border-amber-300 bg-amber-50">
            <CardContent className="py-3 flex items-start gap-3">
              <AlertTriangle className="h-5 w-5 text-amber-600 flex-shrink-0" />
              <div className="text-sm text-amber-800">
                <strong>
                  {stats.especesModeNonListe?.join(", ") || `${stats.nbModeNonListe} espèce(s)`}
                </strong>{" "}
                se multiplie(nt) autrement qu&apos;en graines, plants ou bulbilles
                (bouture, greffe, tubercule, rejet) : ces cultures sont planifiées
                mais n&apos;apparaissent dans aucun des trois onglets et ne comptent
                pas dans les totaux ci-dessous.
              </div>
            </CardContent>
          </Card>
        ) : null}

        {/* Stats */}
        {stats && (
          <div className="grid grid-cols-2 gap-3 md:gap-4 max-md:[&>*>*]:px-3 max-md:[&>*>*:first-child]:pt-3 max-md:[&>*>*:last-child]:pb-3 max-md:[&_.text-2xl]:text-xl md:grid-cols-4 mb-6">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm text-muted-foreground">Espèces</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-2xl font-bold">{stats.nbEspeces}</p>
                {/* BUG #11 (audit Marc 2026-05-15) : le KPI Espèces (16)
                    ne matchait pas la somme des lignes affichées
                    (8 graines + 7 plants + 2 caïeux = 17). C'est
                    attendu — certaines espèces apparaissent dans 2
                    onglets (graines + plants à produire en pépinière).
                    On expose le breakdown pour lever l'ambiguïté. */}
                <p className="text-[10px] text-muted-foreground mt-1">
                  {stats.nbGraineDirecte} graine{stats.nbGraineDirecte > 1 ? 's' : ''}
                  {' · '}
                  {stats.nbPlantRepique} plant{stats.nbPlantRepique > 1 ? 's' : ''}
                  {' · '}
                  {stats.nbBulbeCaieu} caïeu{stats.nbBulbeCaieu > 1 ? 'x' : ''}
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm text-muted-foreground">
                  Graines nécessaires
                  {appliquerMarge && <span className="text-[10px] ml-1">(+ marge)</span>}
                </CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-2xl font-bold">{formatGrammes(grainesAffichees)}</p>
                <p className="text-xs text-muted-foreground">
                  semis direct {formatGrammes(grainesDirectesAffichees)}
                  {" · "}
                  plants à produire {formatGrammes(grainesPlantsAffichees)}
                </p>
                {appliquerMarge && margeCumulee > 0 ? (
                  <p className="text-xs text-muted-foreground">
                    dose×surface {formatGrammes(totalGrainesBrut)}
                    {" + "}
                    marges {formatGrammes(margeCumulee)}
                    {" = "}
                    {formatGrammes(totalGrainesMarge)}
                  </p>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    {stats.nbGraineDirecte + stats.nbPlantRepique} besoins (sans marge)
                  </p>
                )}
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm text-muted-foreground">
                  Bulbilles / tubercules
                </CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-2xl font-bold">{stats.totalCaieux.toLocaleString()}</p>
                <p className="text-xs text-muted-foreground">
                  {stats.nbBulbeCaieu} espèce(s) — caïeux (ail), bulbilles (oignon), tubercules (PdT)
                </p>
              </CardContent>
            </Card>
            <Card
              className={stats.nbMissing + stats.nbLow > 0 ? "border-red-200 bg-red-50" : ""}
            >
              <CardHeader className="pb-2">
                <CardTitle className="text-sm text-muted-foreground">À commander</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-2xl font-bold">
                  {formatGrammes(totalACommanderAffiche)}
                  {stats.totalCaieuxACommander > 0 && (
                    <span className="text-base font-normal">
                      {" "}
                      + {stats.totalCaieuxACommander} caïeux
                    </span>
                  )}
                </p>
                {stats.nbMissing + stats.nbLow > 0 && (
                  <p className="text-sm text-red-600">
                    {/* BUG-15 + BUG #26 (audit Marc 2026-05-15) : breakdown
                        explicite graines / caïeux. Accord en nombre :
                        « manquant » au singulier si total = 1, « manquants »
                        sinon. */}
                    {stats.nbMissingGraines !== undefined && stats.nbMissingCaieux !== undefined
                      ? (() => {
                        const totalMiss = stats.nbMissingGraines + stats.nbMissingCaieux
                        const totalLow = (stats.nbLowGraines ?? 0) + (stats.nbLowCaieux ?? 0)
                        const manquantWord = totalMiss <= 1 ? 'manquant' : 'manquants'
                        const insuffisantWord = totalLow <= 1 ? 'insuffisant' : 'insuffisants'
                        return (
                          <>
                            {stats.nbMissingGraines} graine(s)
                            {stats.nbMissingCaieux > 0 && ` + ${stats.nbMissingCaieux} caïeux`} {manquantWord}
                            {totalLow > 0 && (
                              <> · {(stats.nbLowGraines ?? 0)} graine(s)
                                {(stats.nbLowCaieux ?? 0) > 0 && ` + ${stats.nbLowCaieux} caïeux`} {insuffisantWord}
                              </>
                            )}
                          </>
                        )
                      })()
                      : `${stats.nbMissing} ${stats.nbMissing <= 1 ? 'manquant' : 'manquants'} · ${stats.nbLow} ${stats.nbLow <= 1 ? 'insuffisant' : 'insuffisants'}`}
                  </p>
                )}
              </CardContent>
            </Card>
          </div>
        )}

        <Tabs defaultValue="graines">
          <TabsList className="flex-wrap h-auto gap-y-1">
            <TabsTrigger value="graines">
              Graines nécessaires
              {stats && (
                <span className="ml-2 text-xs text-muted-foreground">
                  ({stats.nbGraineDirecte})
                </span>
              )}
            </TabsTrigger>
            <TabsTrigger value="plants">
              Plants à produire
              {stats && (
                <span className="ml-2 text-xs text-muted-foreground">
                  ({stats.nbPlantRepique})
                </span>
              )}
            </TabsTrigger>
            <TabsTrigger value="caieux">
              Bulbilles / tubercules
              {stats && (
                <span className="ml-2 text-xs text-muted-foreground">
                  ({stats.nbBulbeCaieu})
                </span>
              )}
            </TabsTrigger>
          </TabsList>

          <TabsContent value="graines">
            <DataTable
              columns={grainesColumns}
              data={graineDirecte}
              isLoading={isLoading}
              pageCount={1}
              pageIndex={0}
              pageSize={graineDirecte.length || 50}
              onPaginationChange={() => {}}
              onRefresh={recharger}
              onExport={exporter("graines")}
              searchPlaceholder="Rechercher..."
              emptyMessage={erreur ? "Chargement impossible." : "Aucune culture en semis direct planifiée."}
            />
          </TabsContent>

          <TabsContent value="plants">
            <DataTable
              columns={plantsColumns}
              data={plantRepique}
              isLoading={isLoading}
              pageCount={1}
              pageIndex={0}
              pageSize={plantRepique.length || 50}
              onPaginationChange={() => {}}
              onRefresh={recharger}
              onExport={exporter("plants")}
              searchPlaceholder="Rechercher..."
              emptyMessage={erreur ? "Chargement impossible." : "Aucune culture à repiquer planifiée."}
            />
          </TabsContent>

          <TabsContent value="caieux">
            <DataTable
              columns={caieuxColumns}
              data={bulbeCaieu}
              isLoading={isLoading}
              pageCount={1}
              pageIndex={0}
              pageSize={bulbeCaieu.length || 50}
              onPaginationChange={() => {}}
              onRefresh={recharger}
              onExport={exporter("bulbilles")}
              searchPlaceholder="Rechercher..."
              emptyMessage={erreur ? "Chargement impossible." : "Aucune culture en caïeux/bulbes planifiée."}
            />
          </TabsContent>
        </Tabs>
      </main>
    </div>
  )
}

export default function SemencesPage() {
  return (
    <Suspense fallback={<Skeleton className="h-screen w-full" />}>
      <SemencesContent />
    </Suspense>
  )
}
