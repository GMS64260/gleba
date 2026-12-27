"use client"

/**
 * Page de gestion des stocks
 * Semences, Plants, Fertilisants, Recoltes
 *
 * Query params:
 *   - especeType: 'arbres' | 'legumes' (filtre les varietes par type d'espece)
 */

import { useAffichageProgressif } from "@/hooks/use-affichage-progressif"
import { AfficherPlus } from "@/components/ui/afficher-plus"
import * as React from "react"
import { Suspense } from "react"
import Link from "next/link"
import { useSearchParams } from "next/navigation"
import { updateDashboardSearchParams } from "@/lib/dashboard-navigation"
import {
  ArrowLeft,
  Package,
  Sprout,
  Leaf,
  Apple,
  Plus,
  RefreshCw,
  Search,
  TrendingDown,
  TreeDeciduous
} from "lucide-react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { Skeleton } from "@/components/ui/skeleton"
import { useToast } from "@/hooks/use-toast"
import { usePeutEcrire } from "@/components/exploitation/ZoneSaisie"
import { AppHeader, PageToolbar } from "@/components/shell/AppHeader"
import { ConsommationsTab } from "@/components/stocks/ConsommationsTab"
import { AlertTriangle } from "lucide-react"
import { libelleUniteQuantite, type UniteQuantite } from "@/lib/recolte/projection"
import { ChampDecimal } from "@/components/ui/champ-decimal"
import { lireNombreSaisi, versChampNombre } from "@/lib/saisie/nombre"
import { lienFicheEspece, lienVarieteFicheEspece } from "@/lib/especes/fiche-url"
import { accorderGraines, estEnStockSemences } from "@/lib/stocks/affichage-stock-variete"
import { formatNombre } from "@/lib/format-utils"
import { formatQuantiteParUnite, type QuantiteParUnite } from "@/lib/recolte/quantites"

interface VarieteStock {
  id: string
  varieteNom?: string
  especeId: string
  especeNom?: string
  stockGraines: number | null
  stockNbGraines: number | null
  stockPlants: number | null
  dateStock: string | null
  nbGrainesG: number | null
  fournisseurId: string | null
}

interface FertilisantStock {
  id: string
  type: string | null
  stock: number | null
  dateStock: string | null
  prix: number | null
}

interface EspeceStock {
  id: string
  /** Nom affiché (l'id d'une espèce perso est un cuid). */
  nom?: string | null
  familleId: string | null
  inventaire: number | null
  /** Unité du stock : celle de l'espèce chez cet utilisateur (défaut kg). */
  unite?: string | null
  dateInventaire: string | null
  couleur: string | null
  /** Lots tenus dans une autre unité que l'unité courante de l'espèce. */
  autresUnites?: QuantiteParUnite
}

interface StockData {
  graines: VarieteStock[]
  plants: VarieteStock[]
  fertilisants: FertilisantStock[]
  recoltes: EspeceStock[]
}

type SearchableStockTab = "graines" | "plants" | "fertilisants" | "recoltes"

function normalizeSearchValue(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("fr-FR")
    .trim()
}

function matchesSearch(query: string, values: Array<string | null | undefined>) {
  const normalizedQuery = normalizeSearchValue(query)
  if (!normalizedQuery) return true

  return values.some(
    value => value != null && normalizeSearchValue(value).includes(normalizedQuery)
  )
}

/** Un mot mal tapé ne doit pas faire croire le stock vide, et racheter. */
const RECHERCHE_SANS_RESULTAT = "Aucune ligne ne correspond à cette recherche"

function StockSearchInput({
  label,
  value,
  onChange,
}: {
  label: string
  value: string
  onChange: (value: string) => void
}) {
  return (
    <div className="relative mb-4 w-full max-w-sm">
      <Search
        className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
        aria-hidden="true"
      />
      <Input
        type="search"
        aria-label={`Rechercher dans ${label}`}
        placeholder={`Rechercher dans ${label.toLocaleLowerCase("fr-FR")}...`}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="pl-9"
      />
    </div>
  )
}

/** Colonnes secondaires : au téléphone, leur contenu passe sous le nom (`SousNom`). */
const GRAND_ECRAN = "hidden md:table-cell"
/** Au téléphone, le nom et les quantités tiennent ensemble dans la largeur (fiche du 2026-12-27). */
const TABLEAU_STOCK = "max-md:[&_td]:px-1.5 max-md:[&_th]:px-1.5"

const dateCourte = (date: string | null | undefined) => (date ? new Date(date).toLocaleDateString("fr-FR") : null)

function SousNom({ details }: { details: (string | null | undefined | false)[] }) {
  const lignes = details.filter(Boolean)
  return lignes.length > 0 ? <span className="mt-0.5 block text-xs font-normal text-muted-foreground md:hidden">{lignes.join(", ")}</span> : null
}

/** « Nantaise 2 (Carotte) » : deux espèces peuvent avoir une variété du même nom. */
const nomVariete = (v: { id: string; varieteNom?: string | null; especeId: string; especeNom?: string | null }) =>
  `${v.varieteNom ?? v.id} (${v.especeNom ?? v.especeId})`

const accorderPlants = (n: number | null) => (n !== null && Math.abs(n) < 2 ? "plant" : "plants")

// Composant pour editer un stock inline
function StockInput({
  quoi,
  value,
  onChange,
  onSave,
  unit = "",
  isInteger = false,
  comptage = false,
}: {
  /**
   * Ce que la cellule compte : « Nantaise 2 (Carotte), stock en grammes ».
   * Toutes les cellules vides s'appelaient « Cliquer pour ajouter », sans dire
   * de quelle variété ni dans quelle unité.
   */
  quoi: string
  /** Cellule de comptage : une saisie égale à la valeur affichée s'enregistre aussi, elle date l'inventaire (D259). */
  comptage?: boolean
  value: number | null
  onChange: (val: number | null) => void
  onSave: (value: number | null) => void
  /** Une fonction accorde l'unité au nombre, y compris pendant la frappe : « 1 graine », « 35 graines ». */
  unit?: string | ((n: number | null) => string)
  isInteger?: boolean
}) {
  const { toast } = useToast()
  const peutEcrire = usePeutEcrire()
  const [editing, setEditing] = React.useState(false)
  const [localValue, setLocalValue] = React.useState(versChampNombre(value))
  const inputRef = React.useRef<HTMLInputElement>(null)
  // Vrai dès qu'une frappe a eu lieu dans le champ ouvert : un simple clic ne date rien.
  const saisi = React.useRef(false)

  React.useEffect(() => {
    setLocalValue(versChampNombre(value))
  }, [value])

  const handleBlur = () => {
    setEditing(false)
    // « 12,5 » se lit 12,5 quelle que soit la langue du navigateur : le champ
    // numérique avalait la virgule et enregistrait 125 (équipe debug, D228).
    // Un champ vidé efface le stock ; une saisie illisible, négative ou non
    // entière là où il faut un entier est refusée au lieu de l'effacer.
    const lu = lireNombreSaisi(localValue)
    const aSaisi = saisi.current
    saisi.current = false
    if (lu !== null && (Number.isNaN(lu) || lu < 0 || (isInteger && !Number.isInteger(lu)))) {
      setLocalValue(versChampNombre(value))
      toast({
        variant: "destructive",
        title: "Stock non enregistré",
        description: isInteger ? "Saisissez un nombre entier positif." : "Saisissez un nombre positif, par exemple 12,5.",
      })
      return
    }
    // Un comptage sans écart (0,25 compté, 0,25 affiché) est quand même un
    // comptage : sans envoi, l'inventaire restait sans date (D259).
    if (lu !== value || (comptage && aSaisi && lu !== null)) {
      onChange(lu)
      onSave(lu)
    }
  }

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") {
      inputRef.current?.blur()
    }
    if (e.key === "Escape") {
      saisi.current = false
      setLocalValue(versChampNombre(value))
      setEditing(false)
    }
  }

  const uniteDe = (n: number | null) => (typeof unit === "function" ? unit(n) : unit)
  if (editing) {
    const enCours = lireNombreSaisi(localValue)
    const uniteEnCours = uniteDe(Number.isNaN(enCours) ? null : enCours)
    return (
      <span className="inline-flex items-center gap-1">
        <ChampDecimal
          ref={inputRef}
          aria-label={quoi}
          value={localValue}
          onValeur={(v) => { saisi.current = true; setLocalValue(v) }}
          onBlur={handleBlur}
          onKeyDown={handleKeyDown}
          className="h-11 w-16 px-2 md:h-8 md:w-24 md:px-3"
          autoFocus
        />
        {uniteEnCours && <span className="text-xs text-muted-foreground" aria-hidden="true">{uniteEnCours}</span>}
      </span>
    )
  }

  const isNegative = value !== null && value < 0
  if (!peutEcrire) return <span className={isNegative ? "text-red-600 font-bold" : ""}>{value !== null ? `${formatNombre(value, 3)} ${uniteDe(value)}` : "-"}</span>

  return (
    <button
      type="button"
      onClick={() => setEditing(true)}
      aria-label={value !== null ? `${quoi} : ${formatNombre(value, 3)} ${uniteDe(value)}`.trim() : `Cliquer pour ajouter : ${quoi}`}
      className={`max-md:min-h-11 px-2 py-1 rounded hover:bg-green-50 hover:ring-1 hover:ring-green-300 min-w-[60px] text-left transition-all group relative ${isNegative ? "bg-red-50 ring-1 ring-red-300" : ""}`}
      title={isNegative ? "Stock négatif — vérifier les consommations" : "Cliquer pour éditer"}
    >
      <span
        className={
          value === null
            ? "text-muted-foreground"
            : isNegative
            ? "text-red-600 font-bold"
            : ""
        }
      >
        {isNegative && "⚠️ "}
        {value !== null ? `${formatNombre(value, 3)} ${uniteDe(value)}` : (
          <>
            <span className="underline decoration-dotted underline-offset-4 md:hidden">Ajouter</span>
            <span className="hidden md:inline">Cliquer pour ajouter</span>
          </>
        )}
      </span>
      <span className="absolute right-1 top-1/2 -translate-y-1/2 opacity-0 group-hover:opacity-100 transition-opacity">
        ✏️
      </span>
    </button>
  )
}

function StocksPageContent() {
  const { toast } = useToast()
  const searchParams = useSearchParams()
  const especeType = searchParams.get('especeType') // 'arbres' | 'legumes' | null
  const isArbresMode = especeType === 'arbres'

  // Palier 2 (unification onglets) : l'onglet actif vit dans l'URL (?tab=)
  // pour être partageable en deep-link, comme partout ailleurs.
  const STOCK_TABS = React.useMemo(
    () => ["graines", "plants", "fertilisants", "recoltes", "consommations"],
    []
  )
  const defaultStockTab = isArbresMode ? "plants" : "graines"
  const tabParam = searchParams.get("tab")
  const activeStockTab = tabParam && STOCK_TABS.includes(tabParam) ? tabParam : defaultStockTab
  const handleStockTabChange = React.useCallback(
    (value: string) => {
      const params = new URLSearchParams(searchParams.toString())
      if (value === defaultStockTab) {
        params.delete("tab")
      } else {
        params.set("tab", value)
      }
      // replace : changer d'onglet interne ne doit pas empiler l'historique.
      // Même piège que le verger (cmsbu12hb) : une navigation routeur vers la
      // même route avec seule la query modifiée (a fortiori vidée) est un
      // no-op silencieux en build de production — l'onglet par défaut
      // devenait inatteignable. Passage par updateDashboardSearchParams.
      updateDashboardSearchParams(params, "replace")
    },
    [searchParams, defaultStockTab]
  )

  const [isLoading, setIsLoading] = React.useState(true)
  const [, setIsSaving] = React.useState(false)
  const [data, setData] = React.useState<StockData>({
    graines: [],
    plants: [],
    fertilisants: [],
    recoltes: [],
  })
  const [searches, setSearches] = React.useState<Record<SearchableStockTab, string>>({
    graines: "",
    plants: "",
    fertilisants: "",
    recoltes: "",
  })

  // `silencieux` : rechargement après un comptage, sans repasser la page en
  // chargement. La dernière demande gagne.
  const demandeStocks = React.useRef(0)
  const fetchData = React.useCallback(async (silencieux = false) => {
    const numero = ++demandeStocks.current
    if (!silencieux) setIsLoading(true)
    try {
      // Construire l'URL avec le filtre especeType si present
      let url = "/api/stocks"
      if (especeType) {
        url += `?especeType=${especeType}`
      }
      const response = await fetch(url)
      if (!response.ok) throw new Error("Erreur chargement")
      const result = await response.json()
      if (numero !== demandeStocks.current) return
      setData(result)
    } catch {
      if (numero !== demandeStocks.current) return
      toast({
        variant: "destructive",
        title: "Erreur",
        description: "Impossible de charger les stocks",
      })
    } finally {
      if (numero === demandeStocks.current) setIsLoading(false)
    }
  }, [toast, especeType])

  React.useEffect(() => {
    fetchData()
  }, [fetchData])

  /**
   * `libelle` : ce qui vient d'être compté, rappelé dans la confirmation.
   * `efface` : ce que retire une case vidée. Une variété a un poids ET un nombre
   * de graines : « stock effacé » laissait croire les deux partis.
   */
  const saveStock = async (type: string, id: string, stock: number | null, libelle: string, unite: string, efface = "stock effacé") => {
    setIsSaving(true)
    try {
      const response = await fetch("/api/stocks", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type, id, stock }),
      })
      if (!response.ok) {
        // Le refus du serveur nomme le champ (« Stock invalide — stock : … ») :
        // on l'affiche, et on recharge pour ne pas laisser la valeur refusée
        // à l'écran (revue du 2026-11-04).
        const corps = await response.json().catch(() => null)
        throw new Error(typeof corps?.error === "string" ? corps.error : "Impossible de sauvegarder le stock")
      }
      // Un comptage de récolte aligne aussi les lots : le serveur dit comment.
      const corps = await response.json().catch(() => null)
      toast({
        title: "Stock mis à jour",
        description: typeof corps?.data?.message === "string"
          ? corps.data.message
          : `${libelle} : ${stock === null ? efface : `${formatNombre(stock, 3)} ${unite}`.trim()}`,
      })
      // Un comptage change la date d'inventaire et le stock des lots, tout
      // enregistrement change la « Date MAJ » : l'écran reprend ce que le
      // serveur a enregistré, pour tous les onglets (équipe debug, D138, D272).
      void fetchData(true)
    } catch (e) {
      toast({
        variant: "destructive",
        title: "Erreur",
        description: e instanceof Error ? e.message : "Impossible de sauvegarder le stock",
      })
      fetchData()
    } finally {
      setIsSaving(false)
    }
  }

  const updateLocalStock = (
    type: "graines" | "plants" | "fertilisants" | "recoltes",
    id: string,
    field: string,
    value: number | null
  ) => {
    setData(prev => {
      const newData = { ...prev }
      if (type === "graines" || type === "plants") {
        const idx = newData.graines.findIndex(v => v.id === id)
        if (idx >= 0) {
          newData.graines = [...newData.graines]
          newData.graines[idx] = { ...newData.graines[idx], [field]: value }
        }
        // Aussi mettre a jour dans plants si applicable
        const idxPlants = newData.plants.findIndex(v => v.id === id)
        if (idxPlants >= 0) {
          newData.plants = [...newData.plants]
          newData.plants[idxPlants] = { ...newData.plants[idxPlants], [field]: value }
        }
      } else if (type === "fertilisants") {
        const idx = newData.fertilisants.findIndex(f => f.id === id)
        if (idx >= 0) {
          newData.fertilisants = [...newData.fertilisants]
          newData.fertilisants[idx] = { ...newData.fertilisants[idx], [field]: value }
        }
      } else if (type === "recoltes") {
        const idx = newData.recoltes.findIndex(e => e.id === id)
        if (idx >= 0) {
          newData.recoltes = [...newData.recoltes]
          newData.recoltes[idx] = { ...newData.recoltes[idx], [field]: value }
        }
      }
      return newData
    })
  }

  // Compter les stocks négatifs (impossible métier-ment)
  const stocksNegatifs = React.useMemo(() => {
    let count = 0
    for (const v of data.graines) {
      if (v.stockGraines !== null && v.stockGraines < 0) count++
    }
    for (const v of data.plants) {
      if (v.stockPlants !== null && v.stockPlants < 0) count++
    }
    for (const f of data.fertilisants) {
      if (f.stock !== null && f.stock < 0) count++
    }
    for (const e of data.recoltes) {
      if (e.inventaire !== null && e.inventaire < 0) count++
    }
    return count
  }, [data])

  const updateSearch = React.useCallback((tab: SearchableStockTab, value: string) => {
    setSearches(current => ({ ...current, [tab]: value }))
  }, [])

  const filteredGraines = React.useMemo(
    () => data.graines.filter(item =>
      matchesSearch(searches.graines, [
        item.id,
        item.varieteNom,
        item.especeId,
        item.especeNom,
        item.fournisseurId,
      ])
    ),
    [data.graines, searches.graines]
  )

  const filteredPlants = React.useMemo(
    () => data.plants.filter(item =>
      matchesSearch(searches.plants, [
        item.id,
        item.varieteNom,
        item.especeId,
        item.especeNom,
        item.fournisseurId,
      ])
    ),
    [data.plants, searches.plants]
  )
  // Catalogue de plusieurs centaines de variétés : 50 lignes, puis à la demande.
  const grainesAffichees = useAffichageProgressif(filteredGraines, `graines:${searches.graines}`)
  const plantsAffiches = useAffichageProgressif(filteredPlants, `plants:${searches.plants}`)

  const filteredFertilisants = React.useMemo(
    () => data.fertilisants.filter(item =>
      matchesSearch(searches.fertilisants, [item.id, item.type])
    ),
    [data.fertilisants, searches.fertilisants]
  )

  const filteredRecoltes = React.useMemo(
    () => data.recoltes.filter(item =>
      matchesSearch(searches.recoltes, [item.nom ?? item.id, item.familleId])
    ),
    [data.recoltes, searches.recoltes]
  )

  if (isLoading) {
    return (
      <div className="min-h-screen bg-slate-50">
        <AppHeader current={isArbresMode ? "verger" : "maraichage"} />
        <PageToolbar>
          <Skeleton className="h-8 w-64" />
        </PageToolbar>
        <main className="container mx-auto px-4 py-6">
          <Skeleton className="h-96 w-full" />
        </main>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-slate-50 aurora-bg-subtle">
      <div className="fixed inset-0 dot-grid opacity-40 pointer-events-none" aria-hidden="true" />
      {/* Shell global (palier 1) : la nav inter-modules et le compte restent
          visibles ; le titre et les actions de page passent en PageToolbar. */}
      <AppHeader current={isArbresMode ? "verger" : "maraichage"} />
      <PageToolbar>
        {/* Responsive 360px — le titre « Stocks Plants d'arbres » déborde sinon */}
        <div className="flex items-center gap-4 flex-wrap">
          <Link href={isArbresMode ? "/verger" : "/"}>
            <Button variant="ghost" size="sm">
              <ArrowLeft className="h-4 w-4 mr-2" />
              {isArbresMode ? "Verger" : "Accueil"}
            </Button>
          </Link>
          <div className="flex items-center gap-2">
            {isArbresMode ? (
              <TreeDeciduous className="h-6 w-6 text-lime-600" />
            ) : (
              <Package className="h-6 w-6 text-purple-600" />
            )}
            <h1 className="text-xl font-bold">
              {isArbresMode ? "Stocks Plants d'arbres" : "Gestion des stocks"}
            </h1>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <Button variant="outline" size="sm" onClick={() => fetchData()}>
            <RefreshCw className="h-4 w-4 mr-2" />
            Actualiser
          </Button>
        </div>
      </PageToolbar>

      {/* Content */}
      <main className="container mx-auto px-4 py-6 max-w-[1600px]">
        {/* Alerte stocks négatifs */}
        {stocksNegatifs > 0 && (
          <div className="mb-4 p-4 bg-red-50 rounded-lg border border-red-300 flex items-start gap-3">
            <AlertTriangle className="h-5 w-5 text-red-600 flex-shrink-0 mt-0.5" />
            <div className="flex-1">
              <p className="text-sm font-semibold text-red-800">
                {stocksNegatifs} stock{stocksNegatifs > 1 ? "s sont" : " est"} en valeur négative
              </p>
              <p className="text-sm text-red-700 mt-1">
                Un stock ne peut pas être négatif dans la réalité. Vérifiez les consommations
                saisies, les récoltes enregistrées ou la valeur d&apos;inventaire initiale.
              </p>
            </div>
          </div>
        )}

        {/* Stats */}
        {isArbresMode ? (
          <div className="grid gap-4 md:grid-cols-2 mb-6">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm text-muted-foreground flex items-center gap-2">
                  <TreeDeciduous className="h-4 w-4 text-lime-600" />
                  Plants d&apos;arbres
                </CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-2xl font-bold">{data.plants.length}</p>
                <p className="text-sm text-muted-foreground">variétés disponibles</p>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm text-muted-foreground flex items-center gap-2">
                  <Leaf className="h-4 w-4 text-green-600" />
                  En stock
                </CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-2xl font-bold">
                  {data.plants.filter(p => p.stockPlants && p.stockPlants > 0).length}
                </p>
                <p className="text-sm text-muted-foreground">variétés avec stock</p>
              </CardContent>
            </Card>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3 md:gap-4 max-md:[&>*>*]:px-3 max-md:[&>*>*:first-child]:pt-3 max-md:[&>*>*:last-child]:pb-3 max-md:[&_.text-2xl]:text-xl md:grid-cols-4 mb-6">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm text-muted-foreground flex items-center gap-2">
                  <Sprout className="h-4 w-4 text-orange-600" />
                  Semences
                </CardTitle>
              </CardHeader>
              <CardContent>
                {/* QA 2026-09-28 — « 375 variétés en stock » comptait les lignes du
                    référentiel, dont 374 « Cliquer pour ajouter ». */}
                <p className="text-2xl font-bold">{data.graines.filter(estEnStockSemences).length}</p>
                <p className="text-sm text-muted-foreground">variétés en stock sur {data.graines.length} au référentiel</p>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm text-muted-foreground flex items-center gap-2">
                  <Leaf className="h-4 w-4 text-green-600" />
                  Plants
                </CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-2xl font-bold">{data.plants.filter((p) => (p.stockPlants ?? 0) > 0).length}</p>
                <p className="text-sm text-muted-foreground">variétés en stock sur {data.plants.length} au référentiel</p>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm text-muted-foreground flex items-center gap-2">
                  <Package className="h-4 w-4 text-amber-600" />
                  Fertilisants
                </CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-2xl font-bold">{data.fertilisants.length}</p>
                <p className="text-sm text-muted-foreground">produits</p>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm text-muted-foreground flex items-center gap-2">
                  <Apple className="h-4 w-4 text-red-600" />
                  Récoltes
                </CardTitle>
              </CardHeader>
              <CardContent>
                {/* Même règle que Semences et Plants (FB-7Y03R1) : une ligne « Cliquer
                    pour ajouter » n'est pas un stock. Les lots d'une ancienne unité comptent. */}
                <p className="text-2xl font-bold">
                  {data.recoltes.filter((e) => (e.inventaire ?? 0) > 0 || Object.values(e.autresUnites ?? {}).some((q) => (q ?? 0) > 0)).length}
                </p>
                <p className="text-sm text-muted-foreground">espèces en stock sur {data.recoltes.length} listées</p>
              </CardContent>
            </Card>
          </div>
        )}

        {/* Tabs */}
        <Tabs value={activeStockTab} onValueChange={handleStockTabChange} className="space-y-4">
          {/* Responsive 360px — 5 onglets : TabsList inline-flex h-9 clippe sinon */}
          <TabsList className="flex-wrap h-auto gap-y-1">
            {!isArbresMode && (
              <TabsTrigger value="graines" className="flex items-center gap-2">
                <Sprout className="h-4 w-4" />
                Semences ({data.graines.length})
              </TabsTrigger>
            )}
            <TabsTrigger value="plants" className="flex items-center gap-2">
              {isArbresMode ? <TreeDeciduous className="h-4 w-4" /> : <Leaf className="h-4 w-4" />}
              Plants ({data.plants.length})
            </TabsTrigger>
            {!isArbresMode && (
              <>
                <TabsTrigger value="fertilisants" className="flex items-center gap-2">
                  <Package className="h-4 w-4" />
                  Fertilisants ({data.fertilisants.length})
                </TabsTrigger>
                <TabsTrigger value="recoltes" className="flex items-center gap-2">
                  <Apple className="h-4 w-4" />
                  Récoltes ({data.recoltes.length})
                </TabsTrigger>
                <TabsTrigger value="consommations" className="flex items-center gap-2">
                  <TrendingDown className="h-4 w-4" />
                  Consommations
                </TabsTrigger>
              </>
            )}
          </TabsList>

          {/* Semences */}
          <TabsContent value="graines">
            <Card>
              <CardHeader>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-1.5">
                    <CardTitle>Stock de semences</CardTitle>
                    <CardDescription>
                      Cliquez sur une valeur pour la modifier. Les modifications sont sauvegardées automatiquement.
                    </CardDescription>
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    <Button size="sm" asChild>
                      <Link href="/maraichage/especes">
                        <Plus className="h-4 w-4 mr-2" />
                        Ajouter une variété
                      </Link>
                    </Button>
                    <p className="text-xs text-muted-foreground">
                      Les variétés se créent depuis la fiche de leur espèce
                    </p>
                  </div>
                </div>
              </CardHeader>
              <CardContent>
                <StockSearchInput
                  label="Semences"
                  value={searches.graines}
                  onChange={(value) => updateSearch("graines", value)}
                />
                <Table className={TABLEAU_STOCK}>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Variété</TableHead>
                      <TableHead className={GRAND_ECRAN}>Espèce</TableHead>
                      <TableHead className={GRAND_ECRAN}>Graines/g</TableHead>
                      <TableHead>Stock (g)</TableHead>
                      <TableHead>Nombre de graines</TableHead>
                      <TableHead className={GRAND_ECRAN}>Fournisseur</TableHead>
                      <TableHead className={GRAND_ECRAN}>Date MAJ</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {grainesAffichees.visibles.map((v) => (
                      <TableRow key={v.id}>
                        <TableCell className="font-medium">
                          <Link href={lienVarieteFicheEspece(v.especeId, v.id)} className="hover:underline" title="Ouvrir la fiche de la variété">
                            {v.varieteNom ?? v.id}
                          </Link>
                          <SousNom details={[v.especeNom ?? v.especeId, !!v.nbGrainesG && `${formatNombre(v.nbGrainesG, 2)} graines/g`, v.fournisseurId, v.dateStock && `noté le ${dateCourte(v.dateStock)}`]} />
                        </TableCell>
                        <TableCell className={GRAND_ECRAN}>
                          <Link href={lienFicheEspece(v.especeId)} className="hover:underline">
                            {v.especeNom ?? v.especeId}
                          </Link>
                        </TableCell>
                        <TableCell className={GRAND_ECRAN}>{v.nbGrainesG ? formatNombre(v.nbGrainesG, 2) : "-"}</TableCell>
                        <TableCell>
                          <StockInput
                            quoi={`${nomVariete(v)}, stock en grammes`}
                            value={v.stockGraines}
                            onChange={(val) => updateLocalStock("graines", v.id, "stockGraines", val)}
                            onSave={(val) => saveStock("graines", v.id, val, nomVariete(v), "g", "stock en grammes effacé")}
                            unit="g"
                          />
                        </TableCell>
                        <TableCell>
                          <StockInput
                            quoi={`${nomVariete(v)}, nombre de graines`}
                            value={v.stockNbGraines}
                            onChange={(val) => updateLocalStock("graines", v.id, "stockNbGraines", val)}
                            onSave={(val) => saveStock("nbGraines", v.id, val, nomVariete(v), accorderGraines(val), "nombre de graines effacé")}
                            isInteger
                            unit={accorderGraines}
                          />
                        </TableCell>
                        <TableCell className={GRAND_ECRAN}>{v.fournisseurId || "-"}</TableCell>
                        <TableCell className={GRAND_ECRAN}>{dateCourte(v.dateStock) ?? "-"}</TableCell>
                      </TableRow>
                    ))}
                    {filteredGraines.length === 0 && (
                      <TableRow>
                        <TableCell colSpan={7} className="text-center text-muted-foreground py-8">
                          {searches.graines.trim() && data.graines.length ? RECHERCHE_SANS_RESULTAT : "Aucune semence en stock"}
                        </TableCell>
                      </TableRow>
                    )}
                  </TableBody>
                </Table>
                <AfficherPlus {...grainesAffichees} nom="variétés" />
              </CardContent>
            </Card>
          </TabsContent>

          {/* Plants */}
          <TabsContent value="plants">
            <Card>
              <CardHeader>
                <CardTitle>Stock de plants</CardTitle>
                <CardDescription>
                  Cliquez sur une valeur pour la modifier. Les modifications sont sauvegardées automatiquement.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <StockSearchInput
                  label="Plants"
                  value={searches.plants}
                  onChange={(value) => updateSearch("plants", value)}
                />
                <Table className={TABLEAU_STOCK}>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Variété</TableHead>
                      <TableHead className={GRAND_ECRAN}>Espèce</TableHead>
                      <TableHead>Stock (plants)</TableHead>
                      <TableHead className={GRAND_ECRAN}>Fournisseur</TableHead>
                      <TableHead className={GRAND_ECRAN}>Date MAJ</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {plantsAffiches.visibles.map((v) => (
                      <TableRow key={v.id}>
                        <TableCell className="font-medium">
                          {v.varieteNom ?? v.id}
                          <SousNom details={[v.especeNom ?? v.especeId, v.fournisseurId, v.dateStock && `noté le ${dateCourte(v.dateStock)}`]} />
                        </TableCell>
                        <TableCell className={GRAND_ECRAN}>{v.especeNom ?? v.especeId}</TableCell>
                        <TableCell>
                          <StockInput
                            quoi={`${nomVariete(v)}, nombre de plants`}
                            value={v.stockPlants}
                            onChange={(val) => updateLocalStock("plants", v.id, "stockPlants", val)}
                            onSave={(val) => saveStock("plants", v.id, val, nomVariete(v), accorderPlants(val), "nombre de plants effacé")}
                            isInteger
                            unit={accorderPlants}
                          />
                        </TableCell>
                        <TableCell className={GRAND_ECRAN}>{v.fournisseurId || "-"}</TableCell>
                        <TableCell className={GRAND_ECRAN}>{dateCourte(v.dateStock) ?? "-"}</TableCell>
                      </TableRow>
                    ))}
                    {filteredPlants.length === 0 && (
                      <TableRow>
                        <TableCell colSpan={5} className="text-center text-muted-foreground py-8">
                          {searches.plants.trim() && data.plants.length ? RECHERCHE_SANS_RESULTAT : "Aucun plant en stock"}
                        </TableCell>
                      </TableRow>
                    )}
                  </TableBody>
                </Table>
                <AfficherPlus {...plantsAffiches} nom="variétés" />
              </CardContent>
            </Card>
          </TabsContent>

          {/* Fertilisants */}
          <TabsContent value="fertilisants">
            <Card>
              <CardHeader>
                <CardTitle>Stock de fertilisants</CardTitle>
                <CardDescription>
                  Cliquez sur une valeur pour la modifier. Les modifications sont sauvegardées automatiquement.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <StockSearchInput
                  label="Fertilisants"
                  value={searches.fertilisants}
                  onChange={(value) => updateSearch("fertilisants", value)}
                />
                <Table className={TABLEAU_STOCK}>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Fertilisant</TableHead>
                      <TableHead className={GRAND_ECRAN}>Type</TableHead>
                      <TableHead>Stock (kg/L)</TableHead>
                      <TableHead className={GRAND_ECRAN}>Prix (euro/kg)</TableHead>
                      <TableHead className={GRAND_ECRAN}>Date MAJ</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredFertilisants.map((f) => (
                      <TableRow key={f.id}>
                        <TableCell className="font-medium">
                          {f.id}
                          <SousNom details={[f.type, !!f.prix && `${formatNombre(f.prix, 2)} €/kg`, f.dateStock && `noté le ${dateCourte(f.dateStock)}`]} />
                        </TableCell>
                        <TableCell className={GRAND_ECRAN}>{f.type || "-"}</TableCell>
                        <TableCell>
                          <StockInput
                            quoi={`${f.id}, stock en kg`}
                            value={f.stock}
                            onChange={(val) => updateLocalStock("fertilisants", f.id, "stock", val)}
                            onSave={(val) => saveStock("fertilisant", f.id, val, f.id, "kg")}
                            unit="kg"
                          />
                        </TableCell>
                        <TableCell className={GRAND_ECRAN}>{f.prix ? `${formatNombre(f.prix, 2)} euro${f.prix >= 2 ? "s" : ""}` : "-"}</TableCell>
                        <TableCell className={GRAND_ECRAN}>{dateCourte(f.dateStock) ?? "-"}</TableCell>
                      </TableRow>
                    ))}
                    {filteredFertilisants.length === 0 && (
                      <TableRow>
                        <TableCell colSpan={5} className="text-center text-muted-foreground py-8">
                          {searches.fertilisants.trim() && data.fertilisants.length ? RECHERCHE_SANS_RESULTAT : "Aucun fertilisant enregistré"}
                        </TableCell>
                      </TableRow>
                    )}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          </TabsContent>

          {/* Recoltes */}
          <TabsContent value="recoltes">
            <Card>
              <CardHeader>
                <CardTitle>Inventaire des récoltes</CardTitle>
                <CardDescription>
                  Stock de récoltes en conservation : la somme des lots en stock de chaque espèce. Cliquez sur une
                  valeur pour saisir un comptage : les lots s&apos;alignent sur ce que vous avez compté. Saisissez
                  d&apos;abord les récoltes et sorties déjà faites : ce qui est saisi après le comptage change les
                  lots, même daté d&apos;avant.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <StockSearchInput
                  label="Récoltes"
                  value={searches.recoltes}
                  onChange={(value) => updateSearch("recoltes", value)}
                />
                <Table className={TABLEAU_STOCK}>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Espèce</TableHead>
                      <TableHead className={GRAND_ECRAN}>Famille</TableHead>
                      <TableHead>Stock</TableHead>
                      <TableHead className={GRAND_ECRAN}>Date inventaire</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredRecoltes.map((e) => (
                      <TableRow key={e.id}>
                        <TableCell className="font-medium">
                          <div className="flex items-center gap-2">
                            {e.couleur && (
                              <div
                                className="w-3 h-3 shrink-0 rounded-full"
                                style={{ backgroundColor: e.couleur }}
                              />
                            )}
                            {e.nom ?? e.id}
                          </div>
                          <SousNom details={[e.familleId, e.dateInventaire && `compté le ${dateCourte(e.dateInventaire)}`]} />
                        </TableCell>
                        <TableCell className={GRAND_ECRAN}>{e.familleId || "-"}</TableCell>
                        <TableCell>
                          {/* Unité de l'espèce (2026-08-20) : « kg » en dur
                              était faux dès qu'une espèce se compte en tiges,
                              en pièces ou en bottes. */}
                          <StockInput
                            quoi={`${e.nom ?? e.id}, stock récolté en ${libelleUniteQuantite((e.unite ?? "kg") as UniteQuantite)}`}
                            value={e.inventaire}
                            // Vider le champ efface le comptage, pas le stock des lots affiché.
                            onChange={(val) => { if (val !== null) updateLocalStock("recoltes", e.id, "inventaire", val) }}
                            onSave={(val) => saveStock("recolte", e.id, val, e.nom ?? e.id, libelleUniteQuantite((e.unite ?? "kg") as UniteQuantite, val ?? 2), "comptage effacé, le stock reste la somme des lots")}
                            comptage
                            unit={(n) => libelleUniteQuantite((e.unite ?? "kg") as UniteQuantite, n ?? 2)}
                          />
                          {/* Les lots d'une ancienne unité restent en stock : ils
                              disparaissaient de l'écran au changement d'unité (D123). */}
                          {e.autresUnites && Object.keys(e.autresUnites).length > 0 && (
                            <p className="mt-1 text-xs text-muted-foreground">
                              + {formatQuantiteParUnite(e.autresUnites)} (lots d’une ancienne unité, hors comptage)
                            </p>
                          )}
                        </TableCell>
                        <TableCell className={GRAND_ECRAN}>{dateCourte(e.dateInventaire) ?? "-"}</TableCell>
                      </TableRow>
                    ))}
                    {filteredRecoltes.length === 0 && (
                      <TableRow>
                        <TableCell colSpan={4} className="text-center text-muted-foreground py-8">
                          {searches.recoltes.trim() && data.recoltes.length ? RECHERCHE_SANS_RESULTAT : "Aucune récolte en stock"}
                        </TableCell>
                      </TableRow>
                    )}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          </TabsContent>

          {/* Consommations */}
          <TabsContent value="consommations">
            {/* FB-Q00ECF : l'onglet Récoltes gardait l'inventaire d'avant la sortie. */}
            <ConsommationsTab onStockModifie={() => void fetchData(true)} />
          </TabsContent>
        </Tabs>
      </main>
    </div>
  )
}

// Loading fallback for Suspense
function StocksLoadingFallback() {
  return (
    <div className="min-h-screen bg-slate-50">
      {/* Avant résolution des searchParams, on ne connaît pas le mode arbres :
          on affiche le shell maraîchage (cas dominant), corrigé au montage. */}
      <AppHeader current="maraichage" showLune />
      <PageToolbar>
        <Skeleton className="h-8 w-64" />
      </PageToolbar>
      <main className="container mx-auto px-4 py-6">
        <Skeleton className="h-12 w-full mb-4" />
        <Skeleton className="h-96 w-full" />
      </main>
    </div>
  )
}

// Export wrapped component with Suspense
export default function StocksPage() {
  return (
    <Suspense fallback={<StocksLoadingFallback />}>
      <StocksPageContent />
    </Suspense>
  )
}
