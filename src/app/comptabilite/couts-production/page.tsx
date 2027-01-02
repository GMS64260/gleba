"use client"

/**
 * Page Coûts de Production (P1b)
 * Analyse de la rentabilité par espece et par culture
 */

import { comparerTexte } from "@/lib/recherche/texte"
import * as React from "react"
import { useDevise } from "@/hooks/use-devise"
import { AnalyseAtelier, ValeurDuTemps, type MargeAtelier } from "@/components/comptabilite/AnalyseAtelier"
import { anneeAMemoriser, lireAnneeMemorisee } from "@/lib/annee-memorisee"
import { formatMontantDevise } from "@/lib/format-utils"
import Link from "next/link"
import { getAvailableYears } from "@/components/year-selector"
import { useSession } from "next-auth/react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { AppHeader } from "@/components/shell/AppHeader"
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from "recharts"
import { ResponsiveContainer } from "@/components/ui/responsive-container"
import { RepartitionCouts } from "@/components/comptabilite/RepartitionCouts"
import {
  Sprout,
  TreeDeciduous,
  Bird,
  Calendar,
  TrendingUp,
  TrendingDown,
  Euro,
  BarChart3,
  ArrowLeft,
  ArrowUpDown,
  ChevronDown,
  ChevronRight,
  Package,
  Clock,
  Leaf,
  X,
  Wrench,
} from "lucide-react"
import { libelleUniteQuantite, type UniteQuantite } from "@/lib/recolte/projection"
import { formatQuantite, formatQuantitesPesees, quantitesNonNulles, type QuantiteParUnite } from "@/lib/recolte/quantites"
import { arrondiEuros } from "@/lib/comptabilite/arrondi"
import type { CoutsParPoste } from "@/lib/comptabilite/postes-couts"
import type { VentesUnite } from "@/lib/comptabilite/revenus-cultures"
import { uniteAccordee } from "@/lib/comptabilite/unites-facture"
import { texteSemencesAPreciser, type SemencesAPreciser } from "@/lib/semences/cout-semis"


// ============================================================
// Types
// ============================================================

interface EspeceData {
  especeId: string
  especeNom?: string
  nbCultures: number
  surface: number
  production: number
  productionParUnite?: QuantiteParUnite
  revenus: number
  quantiteVendue: number
  coutSemences: number
  coutIntrants: number
  coutFertilisation: number
  coutMainOeuvre: number
  coutTotal: number
  margeBrute: number
  margePercent: number | null
  /** Unité des quantités et des ratios (kg, tige, pièce, botte). */
  unite?: UniteQuantite
  /** `null` : récoltée dans deux unités, le coût d'une seule serait faux. */
  coutUnitaire: number | null
  /** `null` : aucune quantité vendue dans cette unité. */
  prixMoyenUnitaire: number | null
  /** Ventes unité par unité (une culture peut se vendre à la pièce et au kilo). */
  ventesParUnite?: VentesUnite[]
  heuresTravaillees: number
  rendement: number
}

/** Production d'une ligne, unité par unité quand elle en mêle plusieurs. */
function texteProduction(l: { production: number; productionParUnite?: QuantiteParUnite; unite?: UniteQuantite }): string {
  const unites = quantitesNonNulles(l.productionParUnite ?? {})
  if (unites.length < 2) return formatQuantite(l.production || unites[0]?.quantite || 0, l.production ? l.unite ?? "kg" : unites[0]?.unite ?? l.unite ?? "kg")
  return unites.map((u) => formatQuantite(u.quantite, u.unite)).join(" + ")
}

interface CultureData {
  cultureId: number
  especeId: string
  especeNom?: string
  variete: string | null
  /** Coût des semences estimé, ou inconnu et compté 0 €. */
  semencesAPreciser?: SemencesAPreciser | null
  plancheNom: string | null
  surface: number
  production: number
  productionParUnite?: QuantiteParUnite
  revenus: number
  quantiteVendue: number
  coutSemences: number
  coutIntrants: number
  coutFertilisation: number
  coutMainOeuvre: number
  coutTotal: number
  margeBrute: number
  margePercent: number | null
  /** Unité des quantités et des ratios (kg, tige, pièce, botte). */
  unite?: UniteQuantite
  /** `null` : récoltée dans deux unités, le coût d'une seule serait faux. */
  coutUnitaire: number | null
  /** `null` : aucune quantité vendue dans cette unité. */
  prixMoyenUnitaire: number | null
  /** Ventes unité par unité (une culture peut se vendre à la pièce et au kilo). */
  ventesParUnite?: VentesUnite[]
  heuresTravaillees: number
  rendement: number
}

interface Totaux extends Partial<CoutsParPoste> {
  revenus: number
  coutTotal: number
  // Dépenses du tableau de bord (cmsoez28o) : le coût total les compte toutes.
  // Optionnel pour tolérer une réponse d'une version antérieure de l'API.
  depensesComptables?: number
  biens?: { achats: number; usure: number; sorties: number }
  margeBrute: number
  margePercent: number | null
  /** Part en kilos seulement : afficher `productionParUnite` (QA cmvge3bqj). */
  production: number
  productionParUnite?: QuantiteParUnite
  /** Production hors espèces du potager (verger), ventilée par unité. */
  productionHorsEspecesParUnite?: QuantiteParUnite
  surface: number
  heuresTravaillees: number
  nbEspeces: number
  nbCultures: number
}

interface ModuleData extends MargeAtelier {
  revenus: number
  couts: number
  production?: number
  productionParUnite?: QuantiteParUnite
  heures?: number
  detailCouts?: {
    alimentation: number
    soins: number
    autres: number
  }
}

interface CoutsData {
  parEspece: EspeceData[]
  parCulture: CultureData[]
  parModule?: {
    potager: ModuleData
    verger: ModuleData
    elevage: ModuleData
    general: { revenus: number; couts: number; marge: number }
  }
  tauxHoraireFamilial?: number | null
  totaux: Totaux
  // Sous-total des lignes espèces affichées (QA cmsno0ixf) — optionnel pour
  // tolérer une réponse d'une version antérieure de l'API pendant une bascule.
  totauxEspeces?: {
    revenus: number
    coutTotal: number
    margeBrute: number
    margePercent: number | null
    production: number
    productionParUnite?: QuantiteParUnite
    surface: number
    heuresTravaillees: number
    nbEspeces: number
    nbCultures: number
  }
  meta: {
    annee: number
    module: string
    generatedAt: string
  }
}

// ============================================================
// Helpers
// ============================================================

/** Barres lisibles d'un coup d'œil ; le tableau porte toutes les espèces. */
const ESPECES_DU_GRAPHIQUE = 15

const formatNumber = (value: number, decimals = 1) =>
  new Intl.NumberFormat("fr-FR", { maximumFractionDigits: decimals }).format(value)

/** Sans recette, le taux ne se calcule pas : « — », sans couleur d'alerte (FB-9IVY7V). */
const formatTaux = (percent: number | null) => percent === null ? "—" : `${formatNumber(percent)} %`

const getMargeColorBg = (percent: number | null) => {
  if (percent === null) return "bg-slate-100 text-slate-600"
  if (percent > 30) return "bg-green-100 text-green-700"
  if (percent >= 10) return "bg-amber-100 text-amber-700"
  return "bg-red-100 text-red-700"
}

/** « inconnu et non compté pour 2 cultures, estimé pour 1 culture », ou vide quand le coût des semences est sûr (FB-X7RLIX). */
const resumeSemences = (cultures: CultureData[]) =>
  ([["inconnu", "inconnu et non compté"], ["estimation", "estimé"]] as const).flatMap(([etat, texte]) => {
    const n = cultures.filter((c) => c.semencesAPreciser?.etat === etat).length
    return n ? [`${texte} pour ${n} culture${n > 1 ? "s" : ""}`] : []
  }).join(", ")

type SortKey = keyof EspeceData
type SortDir = "asc" | "desc"

/**
 * En-tête de colonne triable. Déclaré hors de la page : recréé à chaque rendu, le
 * bouton était remonté au clic et le clavier perdait sa place.
 */
function SortHeader({ label, field, tri, className = "" }: {
  label: string
  field: SortKey
  tri: { cle: SortKey; sens: SortDir; changer: (cle: SortKey) => void }
  className?: string
}) {
  const actif = tri.cle === field
  return (
    <TableHead
      className={`select-none hover:bg-slate-50 ${className}`}
      aria-sort={actif ? (tri.sens === "asc" ? "ascending" : "descending") : undefined}
    >
      <button
        type="button"
        onClick={() => tri.changer(field)}
        // Déjà visible de deux pixels, l'en-tête ne défilait pas : au téléphone, le clavier avançait à l'aveugle.
        onFocus={(e) => e.currentTarget.scrollIntoView?.({ block: "nearest", inline: "nearest" })}
        className="flex w-full items-center gap-1 rounded text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {label}
        <ArrowUpDown className={`h-3 w-3 ${actif ? "text-blue-600" : "text-slate-400"}`} aria-hidden="true" />
      </button>
    </TableHead>
  )
}

// ============================================================
// Component
// ============================================================

export default function CoutsProductionPage() {
  const devise = useDevise()
  const formatMontant = (value: number) => devise === null ? "—" : formatMontantDevise(value, devise)
  const { data: session } = useSession()
  const [selectedYear, setSelectedYear] = React.useState(new Date().getFullYear())
  const [data, setData] = React.useState<CoutsData | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [expandedEspece, setExpandedEspece] = React.useState<string | null>(null)
  const [sortKey, setSortKey] = React.useState<SortKey>("revenus")
  const [sortDir, setSortDir] = React.useState<SortDir>("desc")

  // Même motif que /comptabilite et /comptabilite/transactions : l'année
  // choisie se partage entre les écrans compta via `gleba_compta_year`
  // (lecture au montage, persistance après hydratation).
  // QA cmsoamukd — state et non ref : le fetch du montage attend l'hydratation
  // (sinon la salve « année par défaut » peut écraser celle de l'année choisie).
  const [yearHydrated, setYearHydrated] = React.useState(false)
  React.useEffect(() => {
    const stored = lireAnneeMemorisee(window.localStorage.getItem("gleba_compta_year"))
    if (stored) {
      const y = parseInt(stored, 10)
      setSelectedYear((prev) => (y !== prev ? y : prev))
    }
    setYearHydrated(true)
    // Montage uniquement : lecture initiale de la préférence.
  }, [])
  React.useEffect(() => {
    // Ne persiste qu'après la lecture initiale, sinon le fallback écrase la préférence.
    if (yearHydrated) window.localStorage.setItem("gleba_compta_year", anneeAMemoriser(selectedYear))
  }, [yearHydrated, selectedYear])

  // QA Camille 2026-05-15 — bonus : plage factorisée [N+1 … N-4]
  const availableYears = getAvailableYears()

  const [erreur, setErreur] = React.useState("")
  const [relecture, setRelecture] = React.useState(0)
  const relire = React.useCallback(() => setRelecture((n) => n + 1), [])

  // Fetch data
  React.useEffect(() => {
    let actif = true
    const fetchData = async () => {
      setLoading(true)
      setData(null)
      setErreur("")
      try {
        const res = await fetch(`/api/comptabilite/couts-production?annee=${selectedYear}&module=all`)
        if (res.ok) {
          const json = await res.json()
          if (actif) setData(json)
        } else {
          const json = await res.json().catch(() => null)
          if (actif) setErreur(json?.error ?? "Impossible de charger les coûts de production.")
        }
      } catch (err) {
        console.error("Erreur chargement couts de production:", err)
        if (actif) setErreur("Impossible de charger les coûts de production.")
      } finally {
        if (actif) setLoading(false)
      }
    }

    if (session?.user && yearHydrated) {
      fetchData()
    }
    return () => { actif = false }
  }, [selectedYear, session?.user, yearHydrated, relecture])

  // Sorting
  const handleSort = (key: SortKey) => {
    if (key === sortKey) {
      setSortDir(sortDir === "asc" ? "desc" : "asc")
    } else {
      setSortKey(key)
      setSortDir(key === "especeId" ? "asc" : "desc")
    }
  }

  const sortedEspeces = React.useMemo(() => {
    if (!data?.parEspece) return []
    const sens = sortDir === "asc" ? 1 : -1
    return [...data.parEspece].sort((a, b) => {
      // Le nom affiché : l'identifiant d'une espèce personnelle est un code (FB-MOTQG6).
      if (sortKey === "especeId") return sens * comparerTexte(a.especeNom ?? a.especeId, b.especeNom ?? b.especeId)
      const x = a[sortKey] as number | null | undefined
      const y = b[sortKey] as number | null | undefined
      // Une valeur qui ne se calcule pas reste en bas, dans les deux sens.
      if (x == null || y == null) return x == null ? (y == null ? 0 : 1) : -1
      return sens * (x - y)
    })
  }, [data?.parEspece, sortKey, sortDir])

  // Get cultures for expanded espece
  const expandedCultures = React.useMemo(() => {
    if (!expandedEspece || !data?.parCulture) return []
    return data.parCulture.filter(c => c.especeId === expandedEspece)
  }, [expandedEspece, data?.parCulture])

  // Chart data: Top 10 by margin
  const topMarginData = React.useMemo(() => {
    if (!data?.parEspece) return []
    return [...data.parEspece]
      .filter(e => e.revenus > 0 || e.coutTotal > 0)
      .sort((a, b) => b.margeBrute - a.margeBrute)
      .slice(0, 10)
      .map(e => ({
        name: e.especeNom ?? e.especeId,
        marge: e.margeBrute,
        revenus: e.revenus,
        couts: e.coutTotal,
      }))
  }, [data?.parEspece])

  // Graphique coût vs prix, PAR UNITÉ. Deux espèces comptées différemment ne se
  // comparent pas d'un coup d'œil (un euro la tige n'est pas un euro le kilo) :
  // l'unité est donc écrite dans le nom de la ligne au lieu d'être passée sous
  // silence par un axe « /kg » universel.
  const profitabilityData = React.useMemo(() => {
    if (!data?.parEspece) return []
    return data.parEspece
      .filter(e => e.production > 0 && e.coutUnitaire !== null && (e.coutUnitaire > 0 || (e.prixMoyenUnitaire ?? 0) > 0))
      .map(e => {
        const unite = e.unite ?? "kg"
        const suffixe = unite === "kg" ? "" : ` (${libelleUniteQuantite(unite, 1)})`
        return {
          name: `${e.especeNom ?? e.especeId}${suffixe}`,
          coutKg: e.coutUnitaire,
          prixKg: e.prixMoyenUnitaire,
          margeKg: (e.prixMoyenUnitaire ?? 0) - (e.coutUnitaire ?? 0),
        }
      })
      .sort((a, b) => b.margeKg - a.margeKg)
  }, [data?.parEspece])

  const semencesAPreciser = resumeSemences(data?.parCulture ?? [])

  /** Part du coût total qui n'est dans aucune dépense : ce qui a été semé, épandu, mangé ou soigné sans achat. */
  const biens = data?.totaux.biens ?? { achats: 0, usure: 0, sorties: 0 }, poidsDesBiens = arrondiEuros(biens.usure + biens.sorties)
  // Sans lui, les ateliers affichés ne faisaient pas les totaux du haut (2026-12-29).
  const horsAtelier = data?.parModule && (data.parModule.general.revenus || data.parModule.general.couts) ? data.parModule.general : null
  const sansAchat = arrondiEuros((data?.totaux.coutTotal ?? 0) - (data?.totaux.depensesComptables ?? 0) + biens.achats - poidsDesBiens)

  /** Prix moyen d'une unité de vente : les ventes d'une autre unité n'y entrent pas (FB-YBJ1JF). */
  const textePrix = (v: VentesUnite) => v.prixMoyen === null
    ? `${uniteAccordee(v.unite, 1)} : prix indisponible`
    : `${formatMontant(v.prixMoyen)}/${uniteAccordee(v.unite, 1)}`

  const tri = { cle: sortKey, sens: sortDir, changer: handleSort }

  return (
    <div className="min-h-screen bg-gradient-to-br from-blue-50 via-slate-50 to-slate-50">
      {/* Header */}
      <AppHeader current="comptabilite" />

      <main className="container mx-auto px-4 py-8 max-w-[1600px]">
        {/* Title + Back + Year selector */}
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <Link href="/comptabilite" className="shrink-0">
              <Button variant="ghost" size="sm">
                <ArrowLeft className="h-4 w-4 mr-2" />
                Comptabilité
              </Button>
            </Link>
            <div className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-teal-100 sm:flex">
              <BarChart3 className="h-5 w-5 text-teal-700" />
            </div>
            <h1 className="text-xl font-semibold text-slate-800">Coûts de production</h1>
          </div>
          <Select
            value={selectedYear.toString()}
            onValueChange={(value) => setSelectedYear(parseInt(value))}
          >
            <SelectTrigger className="w-[120px]">
              <Calendar className="h-4 w-4 mr-2 text-muted-foreground" />
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {availableYears.map((year) => (
                <SelectItem key={year} value={year.toString()}>
                  {year}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {erreur && <p role="alert" className="mb-6 rounded-lg border border-amber-300 bg-amber-50 p-4">{erreur}</p>}
        {/* Summary Cards */}
        <div className="grid gap-4 lg:grid-cols-4 mb-6">
          {loading ? (
            [...Array(4)].map((_, i) => (
              <Card key={i}>
                <CardHeader className="pb-2"><Skeleton className="h-4 w-24" /></CardHeader>
                <CardContent><Skeleton className="h-8 w-32" /></CardContent>
              </Card>
            ))
          ) : data?.totaux ? (
            <>
              <Card className="bg-gradient-to-br from-blue-500 to-blue-600 text-white">
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm font-medium text-blue-100 flex items-center gap-2">
                    <TrendingUp className="h-4 w-4" />
                    Revenus totaux
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <p className="text-3xl font-bold">{formatMontant(data.totaux.revenus)}</p>
                  <p className="text-sm text-blue-100 mt-1">
                    {data.totaux.nbEspeces} espèce(s) — {data.totaux.nbCultures} culture(s)
                  </p>
                </CardContent>
              </Card>

              <Card className="bg-gradient-to-br from-red-500 to-red-600 text-white">
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm font-medium text-red-100 flex items-center gap-2">
                    <TrendingDown className="h-4 w-4" />
                    Coûts totaux
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <p className="text-3xl font-bold">{formatMontant(data.totaux.coutTotal)}</p>
                  <p className="text-sm text-red-100 mt-1">
                    {formatNumber(data.totaux.surface)} m² —{" "}
                    {data.totaux.productionParUnite
                      ? formatQuantitesPesees(data.totaux.productionParUnite)
                      : `${formatNumber(data.totaux.production, 3)} kg`}
                  </p>
                </CardContent>
              </Card>

              <Card className={`bg-gradient-to-br ${data.totaux.margeBrute >= 0 ? "from-emerald-500 to-emerald-600" : "from-orange-500 to-orange-600"} text-white`}>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm font-medium text-white/80 flex items-center gap-2">
                    <Euro className="h-4 w-4" />
                    Marge brute
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <p className="text-3xl font-bold">{formatMontant(data.totaux.margeBrute)}</p>
                  <p className="text-sm text-white/80 mt-1">
                    {formatNumber(data.totaux.heuresTravaillees)} heures travaillées
                  </p>
                </CardContent>
              </Card>

              <Card className={`bg-gradient-to-br ${
                data.totaux.margePercent === null ? "from-slate-500 to-slate-600" :
                data.totaux.margePercent > 30 ? "from-teal-500 to-teal-600" :
                data.totaux.margePercent >= 10 ? "from-amber-500 to-amber-600" :
                "from-red-500 to-red-600"
              } text-white`}>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm font-medium text-white/80 flex items-center gap-2">
                    Marge %
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <p className="text-3xl font-bold">{formatTaux(data.totaux.margePercent)}</p>
                  <p className="text-sm text-white/80 mt-1">
                    {data.totaux.margePercent === null ? "Sans recette, le taux ne se calcule pas" :
                     data.totaux.margePercent > 30 ? "Bonne rentabilité" :
                     data.totaux.margePercent >= 10 ? "Rentabilité moyenne" :
                     "Rentabilité faible"}
                  </p>
                </CardContent>
              </Card>
            </>
          ) : null}
        </div>

        {data?.parModule && <ValeurDuTemps taux={data.tauxHoraireFamilial ?? null} onChange={relire} />}

        {/* Résumé par module */}
        {data?.parModule && (
          <div className={`grid gap-4 mb-6 ${horsAtelier ? "md:grid-cols-2 xl:grid-cols-4" : "md:grid-cols-3"}`}>
            <Card className="border-green-200">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm flex items-center gap-2 text-green-700">
                  <Sprout className="h-4 w-4" /> Maraîchage
                </CardTitle>
              </CardHeader>
              <CardContent className="text-sm space-y-1">
                <div className="flex justify-between"><span className="text-muted-foreground">Revenus</span><span className="font-medium text-green-700">{formatMontant(data.parModule.potager.revenus)}</span></div>
                <div className="flex justify-between"><span className="text-muted-foreground">Coûts</span><span className="font-medium text-red-600">{formatMontant(data.parModule.potager.couts)}</span></div>
                <div className="flex justify-between border-t pt-1"><span className="font-medium">Marge</span><span className={`font-bold ${data.parModule.potager.marge >= 0 ? 'text-green-700' : 'text-red-600'}`}>{formatMontant(data.parModule.potager.marge)}</span></div>
                <AnalyseAtelier atelier="potager" nom="Maraîchage" annee={selectedYear} donnees={data.parModule.potager} formatMontant={formatMontant} />
                {data.parModule.potager.productionParUnite || data.parModule.potager.production ? <div className="flex justify-between text-muted-foreground"><span>Production</span><span>{data.parModule.potager.productionParUnite ? formatQuantitesPesees(data.parModule.potager.productionParUnite) : `${formatNumber(data.parModule.potager.production ?? 0)} kg`}</span></div> : null}
              </CardContent>
            </Card>
            <Card className="border-lime-200">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm flex items-center gap-2 text-lime-700">
                  <TreeDeciduous className="h-4 w-4" /> Verger
                </CardTitle>
              </CardHeader>
              <CardContent className="text-sm space-y-1">
                <div className="flex justify-between"><span className="text-muted-foreground">Revenus</span><span className="font-medium text-green-700">{formatMontant(data.parModule.verger.revenus)}</span></div>
                <div className="flex justify-between"><span className="text-muted-foreground">Coûts</span><span className="font-medium text-red-600">{formatMontant(data.parModule.verger.couts)}</span></div>
                <div className="flex justify-between border-t pt-1"><span className="font-medium">Marge</span><span className={`font-bold ${data.parModule.verger.marge >= 0 ? 'text-green-700' : 'text-red-600'}`}>{formatMontant(data.parModule.verger.marge)}</span></div>
                <AnalyseAtelier atelier="verger" nom="Verger" annee={selectedYear} donnees={data.parModule.verger} formatMontant={formatMontant} />
                {data.parModule.verger.production ? <div className="flex justify-between text-muted-foreground"><span>Production</span><span>{formatNumber(data.parModule.verger.production, 3)} kg</span></div> : null}
              </CardContent>
            </Card>
            <Card className="border-amber-200">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm flex items-center gap-2 text-amber-700">
                  <Bird className="h-4 w-4" /> Élevage
                </CardTitle>
              </CardHeader>
              <CardContent className="text-sm space-y-1">
                <div className="flex justify-between"><span className="text-muted-foreground">Revenus</span><span className="font-medium text-green-700">{formatMontant(data.parModule.elevage.revenus)}</span></div>
                <div className="flex justify-between"><span className="text-muted-foreground">Coûts</span><span className="font-medium text-red-600">{formatMontant(data.parModule.elevage.couts)}</span></div>
                <div className="flex justify-between border-t pt-1"><span className="font-medium">Marge</span><span className={`font-bold ${data.parModule.elevage.marge >= 0 ? 'text-green-700' : 'text-red-600'}`}>{formatMontant(data.parModule.elevage.marge)}</span></div>
                <AnalyseAtelier atelier="elevage" nom="Élevage" annee={selectedYear} donnees={data.parModule.elevage} formatMontant={formatMontant} />
                {data.parModule.elevage.detailCouts && (
                  <div className="text-xs text-muted-foreground pt-1 border-t space-y-0.5">
                    <div className="flex justify-between"><span>Alimentation</span><span>{formatMontant(data.parModule.elevage.detailCouts.alimentation)}</span></div>
                    <div className="flex justify-between"><span>Soins</span><span>{formatMontant(data.parModule.elevage.detailCouts.soins)}</span></div>
                    <div className="flex justify-between"><span>Autres</span><span>{formatMontant(data.parModule.elevage.detailCouts.autres)}</span></div>
                  </div>
                )}
              </CardContent>
            </Card>
            {horsAtelier && (
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm flex items-center gap-2">
                    <Wrench className="h-4 w-4" /> Hors atelier
                  </CardTitle>
                </CardHeader>
                <CardContent className="text-sm space-y-1">
                  <div className="flex justify-between"><span className="text-muted-foreground">Revenus</span><span className="font-medium text-green-700">{formatMontant(horsAtelier.revenus)}</span></div>
                  <div className="flex justify-between"><span className="text-muted-foreground">Frais généraux</span><span className="font-medium text-red-600">{formatMontant(horsAtelier.couts)}</span></div>
                  <div className="flex justify-between border-t pt-1"><span className="font-medium">Marge</span><span className={`font-bold ${horsAtelier.marge >= 0 ? 'text-green-700' : 'text-red-600'}`}>{formatMontant(horsAtelier.marge)}</span></div>
                  <AnalyseAtelier atelier="autre" nom="hors atelier" annee={selectedYear} donnees={{ marge: horsAtelier.marge }} formatMontant={formatMontant} />
                  <p className="pt-1 text-xs text-muted-foreground">Ventes et dépenses sans atelier. Avec les autres, elles font la marge de la ferme.</p>
                </CardContent>
              </Card>
            )}
          </div>
        )}

        {/* Main table: Rentabilité par espece */}
        {loading ? (
          <Card className="mb-8">
            <CardHeader><Skeleton className="h-6 w-48" /></CardHeader>
            <CardContent><Skeleton className="h-64 w-full" /></CardContent>
          </Card>
        ) : data?.parEspece && data.parEspece.length > 0 ? (
          <Card className="mb-8">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Leaf className="h-5 w-5 text-teal-600" />
                Rentabilité par espèce
              </CardTitle>
              <CardDescription>
                Cliquez sur une espèce pour voir le détail par culture
              </CardDescription>
              {semencesAPreciser && (
                <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm">
                  Coût des semences {semencesAPreciser}. Ouvrez une espèce pour voir ce qui manque, ou{" "}
                  <Link href="/comptabilite/transactions?tab=saisie&type=depense" className="font-medium underline underline-offset-2">
                    enregistrez vos achats de semences
                  </Link>.
                </p>
              )}
            </CardHeader>
            {/* TICKET cmsof7s3n — mobile 375px : le tableau (12 colonnes,
                ~637px incompressibles) doit défiler DANS sa carte, pas pousser
                la page. Même motif que DataTable.tsx / tableau Opérations du
                10/08 : min-w explicite sur le <table> + conteneur
                overflow-x-auto (min-w-0 : aucun ancêtre flex/grid ici, la
                carte est en flux bloc direct sous <main>). */}
            <CardContent className="min-w-0 overflow-x-auto">
              <Table className="min-w-[900px]">
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-8" />
                    <SortHeader tri={tri} label="Espèce" field="especeId" />
                    <SortHeader tri={tri} label="Surface (m²)" field="surface" className="text-right" />
                    <SortHeader tri={tri} label="Production" field="production" className="text-right" />
                    <SortHeader tri={tri} label="Rdt /m²" field="rendement" className="text-right" />
                    <SortHeader tri={tri} label="Revenus" field="revenus" className="text-right" />
                    <SortHeader tri={tri} label="Coûts" field="coutTotal" className="text-right" />
                    <SortHeader tri={tri} label="Marge" field="margeBrute" className="text-right" />
                    <SortHeader tri={tri} label="Marge %" field="margePercent" className="text-right" />
                    {/* « /kg » était faux dès qu'une espèce se compte en
                        tiges, en pièces ou en bottes : l'unité est écrite sur
                        chaque ligne (2026-08-20). */}
                    <SortHeader tri={tri} label="Coût/unité" field="coutUnitaire" className="text-right" />
                    <SortHeader tri={tri} label="Prix/unité" field="prixMoyenUnitaire" className="text-right" />
                    <SortHeader tri={tri} label="Heures" field="heuresTravaillees" className="text-right" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {sortedEspeces.map((espece) => (
                    <React.Fragment key={espece.especeId}>
                      <TableRow
                        className="cursor-pointer hover:bg-teal-50/50 transition-colors"
                        onClick={() => setExpandedEspece(expandedEspece === espece.especeId ? null : espece.especeId)}
                      >
                        <TableCell className="w-8">
                          {/* Pour le clavier : son clic remonte à la ligne, qui ouvre le détail. */}
                          <button
                            type="button"
                            aria-expanded={expandedEspece === espece.especeId}
                            aria-label={`Détail des cultures de ${espece.especeNom ?? espece.especeId}`}
                            className="flex h-6 w-6 items-center justify-center rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            {expandedEspece === espece.especeId ? (
                              <ChevronDown className="h-4 w-4 text-teal-600" />
                            ) : (
                              <ChevronRight className="h-4 w-4 text-slate-400" />
                            )}
                          </button>
                        </TableCell>
                        <TableCell className="font-medium">
                          {espece.especeNom ?? espece.especeId}
                          <span className="text-xs text-muted-foreground ml-2">({espece.nbCultures})</span>
                        </TableCell>
                        <TableCell className="text-right">{formatNumber(espece.surface)}</TableCell>
                        <TableCell className="text-right">
                          {texteProduction(espece)}
                        </TableCell>
                        <TableCell className="text-right">
                          {formatNumber(espece.rendement, 2)} {libelleUniteQuantite(espece.unite ?? "kg")}/m²
                        </TableCell>
                        <TableCell className="text-right font-medium text-green-600">{formatMontant(espece.revenus)}</TableCell>
                        <TableCell className="text-right text-red-600">{formatMontant(espece.coutTotal)}</TableCell>
                        <TableCell className={`text-right font-medium ${espece.margeBrute >= 0 ? "text-emerald-600" : "text-orange-600"}`}>
                          {formatMontant(espece.margeBrute)}
                        </TableCell>
                        <TableCell className="text-right">
                          <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${getMargeColorBg(espece.margePercent)}`}>
                            {formatTaux(espece.margePercent)}
                          </span>
                        </TableCell>
                        <TableCell className="text-right">
                          {espece.coutUnitaire === null || !espece.production ? "-" : `${formatMontant(espece.coutUnitaire)}/${libelleUniteQuantite(espece.unite ?? "kg", 1)}`}
                        </TableCell>
                        <TableCell className="text-right">
                          {espece.ventesParUnite?.length ? espece.ventesParUnite.map((v) => (
                            <span key={v.unite} className="block whitespace-nowrap">{textePrix(v)}</span>
                          )) : "-"}
                        </TableCell>
                        <TableCell className="text-right">
                          <span className="flex items-center justify-end gap-1">
                            <Clock className="h-3 w-3 text-slate-400" />
                            {formatNumber(espece.heuresTravaillees)}
                          </span>
                        </TableCell>
                      </TableRow>

                      {/* Expanded detail */}
                      {expandedEspece === espece.especeId && (
                        <TableRow>
                          <TableCell colSpan={12} className="bg-teal-50/30 p-0">
                            <div className="p-4">
                              <div className="flex items-center justify-between mb-3">
                                <h3 className="text-sm font-semibold text-teal-800">
                                  Détail des cultures - {espece.especeNom ?? espece.especeId}
                                </h3>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  aria-label={`Fermer le détail de ${espece.especeNom ?? espece.especeId}`}
                                  onClick={(e) => { e.stopPropagation(); setExpandedEspece(null) }}
                                >
                                  <X className="h-4 w-4" />
                                </Button>
                              </div>

                              {/* Cost breakdown for this species */}
                              <div className="grid gap-3 md:grid-cols-4 mb-4">
                                <div className="bg-white rounded-lg p-3 border">
                                  <p className="text-xs text-muted-foreground">Semences</p>
                                  <p className="text-sm font-semibold text-green-600">{formatMontant(espece.coutSemences)}</p>
                                </div>
                                <div className="bg-white rounded-lg p-3 border">
                                  <p className="text-xs text-muted-foreground">Intrants</p>
                                  <p className="text-sm font-semibold text-blue-600">{formatMontant(espece.coutIntrants)}</p>
                                </div>
                                <div className="bg-white rounded-lg p-3 border">
                                  <p className="text-xs text-muted-foreground">Fertilisation</p>
                                  <p className="text-sm font-semibold text-amber-600">{formatMontant(espece.coutFertilisation)}</p>
                                </div>
                                <div className="bg-white rounded-lg p-3 border">
                                  <p className="text-xs text-muted-foreground">Main d’œuvre</p>
                                  <p className="text-sm font-semibold text-violet-600">{formatMontant(espece.coutMainOeuvre)}</p>
                                </div>
                              </div>

                              {/* Cultures table — même motif anti-débordement
                                  (cmsof7s3n) : min-w + conteneur overflow-x-auto */}
                              <div className="bg-white rounded-lg border min-w-0 overflow-x-auto">
                                <Table className="min-w-[720px]">
                                  <TableHeader>
                                    <TableRow>
                                      <TableHead>Culture</TableHead>
                                      <TableHead>Variété</TableHead>
                                      <TableHead>Planche</TableHead>
                                      <TableHead className="text-right">Surface</TableHead>
                                      <TableHead className="text-right">Prod.</TableHead>
                                      <TableHead className="text-right">Revenus</TableHead>
                                      <TableHead className="text-right">Coûts</TableHead>
                                      <TableHead className="text-right">Marge</TableHead>
                                      <TableHead className="text-right">Marge %</TableHead>
                                    </TableRow>
                                  </TableHeader>
                                  <TableBody>
                                    {expandedCultures.map((culture) => (
                                      <TableRow key={culture.cultureId}>
                                        <TableCell className="text-sm">#{culture.cultureId}</TableCell>
                                        <TableCell className="text-sm">{culture.variete || "-"}</TableCell>
                                        <TableCell className="text-sm">{culture.plancheNom || "-"}</TableCell>
                                        <TableCell className="text-right text-sm">{formatNumber(culture.surface)} m²</TableCell>
                                        <TableCell className="text-right text-sm">{texteProduction(culture)}</TableCell>
                                        <TableCell className="text-right text-sm text-green-600">
                                          {formatMontant(culture.revenus)}
                                          {culture.ventesParUnite && culture.ventesParUnite.length > 1 && culture.ventesParUnite.map((v) => (
                                            <span key={v.unite} className="block text-xs text-muted-foreground">
                                              {v.prixMoyen !== null && `${formatNumber(v.quantite, 3)} ${uniteAccordee(v.unite, v.quantite)} à `}{textePrix(v)}
                                            </span>
                                          ))}
                                        </TableCell>
                                        <TableCell className="text-right text-sm text-red-600">
                                          {formatMontant(culture.coutTotal)}
                                          {culture.semencesAPreciser && (
                                            <span className="block text-xs text-muted-foreground">
                                              semences : {texteSemencesAPreciser(culture.semencesAPreciser)}
                                            </span>
                                          )}
                                        </TableCell>
                                        <TableCell className={`text-right text-sm font-medium ${culture.margeBrute >= 0 ? "text-emerald-600" : "text-orange-600"}`}>
                                          {formatMontant(culture.margeBrute)}
                                        </TableCell>
                                        <TableCell className="text-right">
                                          <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${getMargeColorBg(culture.margePercent)}`}>
                                            {formatTaux(culture.margePercent)}
                                          </span>
                                        </TableCell>
                                      </TableRow>
                                    ))}
                                    {expandedCultures.length === 0 && (
                                      <TableRow>
                                        <TableCell colSpan={9} className="text-center text-sm text-muted-foreground py-4">
                                          Aucune culture trouvée
                                        </TableCell>
                                      </TableRow>
                                    )}
                                  </TableBody>
                                </Table>
                              </div>
                            </div>
                          </TableCell>
                        </TableRow>
                      )}
                    </React.Fragment>
                  ))}

                  {/* QA cmsno0ixf / cmsnogwaz — la ligne TOTAL reprend les KPI
                      ferme (SSOT), pas la somme des lignes espèces. On rend la
                      pyramide vérifiable : Σ espèces + non affecté = TOTAL. */}
                  {data?.totauxEspeces && (
                    <TableRow className="border-t-2 font-semibold bg-slate-50/60">
                      <TableCell />
                      <TableCell>
                        Sous-total espèces
                        <span className="text-xs text-muted-foreground ml-2 font-normal">({data.totauxEspeces.nbCultures} cultures)</span>
                      </TableCell>
                      <TableCell className="text-right">{formatNumber(data.totauxEspeces.surface)}</TableCell>
                      <TableCell className="text-right">
                        {data.totauxEspeces.productionParUnite
                          ? formatQuantitesPesees(data.totauxEspeces.productionParUnite)
                          : formatNumber(data.totauxEspeces.production, 3)}
                      </TableCell>
                      <TableCell className="text-right">
                        {data.totauxEspeces.surface > 0 ? formatNumber(data.totauxEspeces.production / data.totauxEspeces.surface, 2) : "-"}
                      </TableCell>
                      <TableCell className="text-right text-green-600">{formatMontant(data.totauxEspeces.revenus)}</TableCell>
                      <TableCell className="text-right text-red-600">{formatMontant(data.totauxEspeces.coutTotal)}</TableCell>
                      <TableCell className={`text-right ${data.totauxEspeces.margeBrute >= 0 ? "text-emerald-600" : "text-orange-600"}`}>
                        {formatMontant(data.totauxEspeces.margeBrute)}
                      </TableCell>
                      <TableCell className="text-right">
                        <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${getMargeColorBg(data.totauxEspeces.margePercent)}`}>
                          {formatTaux(data.totauxEspeces.margePercent)}
                        </span>
                      </TableCell>
                      <TableCell className="text-right">-</TableCell>
                      <TableCell className="text-right">-</TableCell>
                      <TableCell className="text-right">
                        <span className="flex items-center justify-end gap-1">
                          <Clock className="h-3 w-3 text-slate-400" />
                          {formatNumber(data.totauxEspeces.heuresTravaillees)}
                        </span>
                      </TableCell>
                    </TableRow>
                  )}
                  {data?.totauxEspeces && data?.totaux && (
                    <TableRow className="text-muted-foreground bg-slate-50/60">
                      <TableCell />
                      <TableCell>
                        Non affecté aux espèces
                        <span className="block text-xs font-normal">
                          verger, élevage, frais généraux, travaux et achats sans culture
                        </span>
                      </TableCell>
                      <TableCell className="text-right">-</TableCell>
                      <TableCell className="text-right">
                        {data.totaux.productionHorsEspecesParUnite
                          ? formatQuantitesPesees(data.totaux.productionHorsEspecesParUnite)
                          : formatNumber(Math.round((data.totaux.production - data.totauxEspeces.production) * 1000) / 1000, 3)}
                      </TableCell>
                      <TableCell className="text-right">-</TableCell>
                      <TableCell className="text-right">
                        {formatMontant(Math.round((data.totaux.revenus - data.totauxEspeces.revenus) * 100) / 100)}
                      </TableCell>
                      <TableCell className="text-right">
                        {formatMontant(Math.round((data.totaux.coutTotal - data.totauxEspeces.coutTotal) * 100) / 100)}
                      </TableCell>
                      <TableCell className="text-right">
                        {formatMontant(Math.round((data.totaux.margeBrute - data.totauxEspeces.margeBrute) * 100) / 100)}
                      </TableCell>
                      <TableCell className="text-right">-</TableCell>
                      <TableCell className="text-right">-</TableCell>
                      <TableCell className="text-right">-</TableCell>
                      <TableCell className="text-right">
                        <span className="flex items-center justify-end gap-1">
                          <Clock className="h-3 w-3 text-slate-400" />
                          {formatNumber(Math.round((data.totaux.heuresTravaillees - data.totauxEspeces.heuresTravaillees) * 10) / 10)}
                        </span>
                      </TableCell>
                    </TableRow>
                  )}

                  {/* Totals row — KPI ferme entière (SSOT), tous modules */}
                  {data?.totaux && (
                    <TableRow className="border-t-2 font-bold bg-slate-50">
                      <TableCell />
                      <TableCell>
                        TOTAL ferme
                        <span className="block text-xs font-normal text-muted-foreground">
                          tous ateliers et frais généraux
                        </span>
                      </TableCell>
                      <TableCell className="text-right">{formatNumber(data.totaux.surface)}</TableCell>
                      {/* QA cmvge3bqj — les tiges ne s'additionnent pas aux kilos. */}
                      <TableCell className="text-right">
                        {data.totaux.productionParUnite
                          ? formatQuantitesPesees(data.totaux.productionParUnite)
                          : formatNumber(data.totaux.production, 3)}
                      </TableCell>
                      <TableCell className="text-right">-</TableCell>
                      <TableCell className="text-right text-green-600">{formatMontant(data.totaux.revenus)}</TableCell>
                      <TableCell className="text-right text-red-600">{formatMontant(data.totaux.coutTotal)}</TableCell>
                      <TableCell className={`text-right ${data.totaux.margeBrute >= 0 ? "text-emerald-600" : "text-orange-600"}`}>
                        {formatMontant(data.totaux.margeBrute)}
                      </TableCell>
                      <TableCell className="text-right">
                        <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${getMargeColorBg(data.totaux.margePercent)}`}>
                          {formatTaux(data.totaux.margePercent)}
                        </span>
                      </TableCell>
                      <TableCell className="text-right">-</TableCell>
                      <TableCell className="text-right">-</TableCell>
                      <TableCell className="text-right">
                        <span className="flex items-center justify-end gap-1">
                          <Clock className="h-3 w-3 text-slate-400" />
                          {formatNumber(data.totaux.heuresTravaillees)}
                        </span>
                      </TableCell>
                    </TableRow>
                  )}

                  {/* Le lien avec le tableau de bord, écrit et chiffré (cmsoez28o). */}
                  {data?.totaux && typeof data.totaux.depensesComptables === "number" && (
                    <TableRow className="bg-slate-50">
                      <TableCell />
                      <TableCell colSpan={11} className="py-2 text-xs font-normal text-muted-foreground">
                        Les coûts comptent chaque dépense du tableau de bord une fois, soit {formatMontant(data.totaux.depensesComptables)}
                        {biens.achats > 0 && <>, moins {formatMontant(biens.achats)} de biens durables achetés cette année</>}
                        {poidsDesBiens > 0 && <>, plus {formatMontant(poidsDesBiens)} d’usure de vos biens durables</>}
                        {sansAchat > 0 && <>, et {formatMontant(sansAchat)} de semences, engrais, aliments, soins ou travaux saisis dans les ateliers sans achat enregistré</>}.
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        ) : !loading ? (
          <Card className="mb-8">
            <CardContent className="py-12 text-center">
              <Package className="h-12 w-12 mx-auto text-slate-300 mb-4" />
              <p className="text-muted-foreground">
                Aucune donnée de production pour {selectedYear}.
              </p>
              <p className="text-sm text-muted-foreground mt-1">
                Enregistrez des cultures et des récoltes pour voir l&apos;analyse des coûts.
              </p>
            </CardContent>
          </Card>
        ) : null}

        {/* Une ferme sans culture a aussi des coûts : élevage, verger, frais généraux. */}
        {data?.totaux && data.parEspece.length === 0 && data.totaux.coutTotal !== 0 && (
          <div className="mb-8">
            <RepartitionCouts totaux={data.totaux} formatMontant={formatMontant} />
          </div>
        )}

        {/* Charts */}
        {data?.parEspece && data.parEspece.length > 0 && (
          <div className="grid gap-6 lg:grid-cols-2 mb-8">
            {/* Bar chart: Top 10 by margin */}
            <Card>
              <CardHeader>
                <CardTitle className="text-base flex items-center gap-2">
                  <BarChart3 className="h-4 w-4 text-teal-600" />
                  Top espèces par marge brute
                </CardTitle>
              </CardHeader>
              <CardContent>
                {topMarginData.length > 0 ? (
                  <ResponsiveContainer width="100%" height={350}>
                    <BarChart data={topMarginData} layout="vertical">
                      <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
                      <XAxis type="number" tick={{ fontSize: 11 }} tickFormatter={(v) => formatMontant(Number(v))} />
                      <YAxis dataKey="name" type="category" tick={{ fontSize: 11 }} width={90} />
                      <Tooltip
                        formatter={(value) => [formatMontant(Number(value || 0)), ""]}
                        contentStyle={{ borderRadius: 8, border: "1px solid #e5e7eb" }}
                      />
                      <Legend />
                      <Bar dataKey="revenus" name="Revenus" fill="#22c55e" radius={[0, 2, 2, 0]} />
                      <Bar dataKey="couts" name="Coûts" fill="#ef4444" radius={[0, 2, 2, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="h-[350px] flex items-center justify-center text-muted-foreground">
                    Aucune donnée
                  </div>
                )}
              </CardContent>
            </Card>

            <RepartitionCouts totaux={data.totaux} formatMontant={formatMontant} />

            {/* Bar chart: Cost/kg vs Price/kg */}
            <Card className="lg:col-span-2">
              <CardHeader>
                <CardTitle className="text-base flex items-center gap-2">
                  <BarChart3 className="h-4 w-4 text-blue-600" />
                  Coût vs prix de vente, par unité et par espèce
                </CardTitle>
                <CardDescription>
                  Compare le coût de production au prix de vente moyen, dans l’unité de chaque espèce
                  {profitabilityData.length > ESPECES_DU_GRAPHIQUE && `. Les ${ESPECES_DU_GRAPHIQUE} meilleures marges sur ${profitabilityData.length} espèces ; toutes sont dans le tableau.`}
                </CardDescription>
              </CardHeader>
              <CardContent>
                {profitabilityData.length > 0 ? (
                  <ResponsiveContainer width="100%" height={350}>
                    <BarChart data={profitabilityData.slice(0, ESPECES_DU_GRAPHIQUE)}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
                      <XAxis dataKey="name" tick={{ fontSize: 11 }} angle={-30} textAnchor="end" height={60} />
                      <YAxis tick={{ fontSize: 11 }} tickFormatter={(v) => formatMontant(Number(v))} />
                      <Tooltip
                        formatter={(value, name) => [
                          formatMontant(Number(value || 0)),
                          name === "coutKg" ? "Coût/unité" : name === "prixKg" ? "Prix/unité" : "Marge/unité",
                        ]}
                        contentStyle={{ borderRadius: 8, border: "1px solid #e5e7eb" }}
                      />
                      <Legend
                        formatter={(value: string) =>
                          value === "coutKg" ? "Coût/unité" : value === "prixKg" ? "Prix/unité" : "Marge/unité"
                        }
                      />
                      <Bar dataKey="coutKg" name="coutKg" fill="#ef4444" radius={[2, 2, 0, 0]} />
                      <Bar dataKey="prixKg" name="prixKg" fill="#22c55e" radius={[2, 2, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="h-[350px] flex items-center justify-center text-muted-foreground">
                    Aucune donnée de production avec coût
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        )}
      </main>
    </div>
  )
}
