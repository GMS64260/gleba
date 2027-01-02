"use client"

/**
 * Page de gestion des stocks
 * Semences, Plants, Fertilisants, Recoltes
 *
 * Query params:
 *   - especeType: 'arbres' | 'legumes' (filtre les varietes par type d'espece)
 */

import { jourAffiche } from "@/lib/jour-civil"
import { useAffichageProgressif } from "@/hooks/use-affichage-progressif"
import { AfficherPlus } from "@/components/ui/afficher-plus"
import { EchecChargement } from "@/components/verger/EchecChargement"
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

import { Badge } from "@/components/ui/badge"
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
import { ENTETE_CLE_CREATION, ENTETE_CREATION_EN_COURS, ENTETE_DEJA_CREE } from "@/lib/creation-cliente"
import { confirmDialog } from "@/lib/global-dialog"
import { CODE_STOCK_MIS_DE_COTE } from "@/lib/elevage/lait-indisponible"
import { usePeutEcrire } from "@/components/exploitation/ZoneSaisie"
import { AppHeader, PageToolbar } from "@/components/shell/AppHeader"
import { ConsommationsTab } from "@/components/stocks/ConsommationsTab"
import { AlertTriangle } from "lucide-react"
import { libelleUniteQuantite, type UniteQuantite } from "@/lib/recolte/projection"
import { ChampDecimal } from "@/components/ui/champ-decimal"
import { lireNombreSaisi, versChampNombre } from "@/lib/saisie/nombre"
import { lienFicheEspece, lienVarieteFicheEspece } from "@/lib/especes/fiche-url"
import { accorderGraines, estEnStockSemences, estSousSeuil } from "@/lib/stocks/affichage-stock-variete"
import { formatNombre, symboleDevise } from "@/lib/format-utils"
import { libelleNature } from "@/lib/fertilisation/natures"
import { useDevise } from "@/hooks/use-devise"
import { formatQuantiteParUnite, type QuantiteParUnite } from "@/lib/recolte/quantites"

interface VarieteStock {
  id: string
  varieteNom?: string
  especeId: string
  especeNom?: string
  stockGraines: number | null
  stockNbGraines: number | null
  /** Seuil d'alerte choisi pour cette variété, en graines. */
  stockMinNbGraines?: number | null
  stockPlants: number | null
  /** Jour du comptage montré par la liste : graines dans Semences, plants dans Plants. */
  dateStock: string | null
  dateStockGraines?: string | null
  dateStockNbGraines?: string | null
  nbGrainesG: number | null
  fournisseurNom: string | null
}

interface FertilisantStock {
  id: string
  /** Nom affiché : l'identifiant d'une fiche de la ferme est un cuid. */
  nom: string
  type: string | null
  /** Vrai pour une fiche de la ferme, faux pour une fiche du catalogue Gleba. */
  personnel?: boolean
  /** Faux pour une fiche retirée des listes de choix, encore montrée tant qu'elle a du stock. */
  actif?: boolean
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

/** Une case, telle que l'écran la compte et que le serveur la reçoit. */
interface Comptage {
  type: "graines" | "nbGraines" | "seuilNbGraines" | "plants" | "fertilisant" | "recolte"
  id: string
  /** Rappelé dans la confirmation : « Nantaise 2 (Carotte) ». */
  libelle: string
  unite: (n: number | null) => string
  /**
   * Ce que retire une case vidée. Une variété a un poids ET un nombre de
   * graines : « stock effacé » laissait croire les deux partis.
   */
  efface?: string
  /** Valeur enregistrée au moment de la saisie : celle à laquelle on peut revenir. */
  confirmee: number | null
  /** Comptage de récolte : unité que la case montrait ; le serveur refuse si l'espèce se compte autrement depuis. */
  uniteStock?: string
}
/**
 * `relue` : la liste a été relue depuis l'échec ; `confirmee` est alors la valeur en base, pas celle d'avant l'envoi.
 * `cleEnvoi` : tirée une fois par comptage de récolte et gardée au réessai, elle fait reconnaître au serveur un
 * comptage déjà reçu. `dateAvant` : date du comptage en base quand celui-ci est parti.
 */
/** `enCours` : le serveur a dit le premier envoi encore en cours ; relue ou non, son issue n'est pas connue. */
/** `auDepart` : valeur en base quand la saisie est partie ; `confirmee`, elle, suit les relectures. */
type Attente = Comptage & { valeur: number | null; etat: "envoi" | "echec"; numero: number; relue?: boolean; cleEnvoi?: string; dateAvant?: string | null; enCours?: boolean; auDepart?: number | null }

const cleDe = (c: Pick<Comptage, "type" | "id">) => `${c.type}:${c.id}`
const valeurEcrite = (c: Comptage, valeur: number | null) =>
  valeur === null ? c.efface ?? "stock effacé" : `${formatNombre(valeur, 3)} ${c.unite(valeur)}`.trim()

/** Valeur de cette case dans une lecture ; `undefined` : la ligne n'y est plus. */
function valeurLue(data: StockData, c: Pick<Comptage, "type" | "id">): number | null | undefined {
  const variete = [...data.graines, ...data.plants].find((v) => v.id === c.id)
  switch (c.type) {
    case "graines": return variete?.stockGraines
    case "nbGraines": return variete?.stockNbGraines
    case "seuilNbGraines": return variete?.stockMinNbGraines
    case "plants": return variete?.stockPlants
    case "fertilisant": return data.fertilisants.find((f) => f.id === c.id)?.stock
    case "recolte": return data.recoltes.find((e) => e.id === c.id)?.inventaire
    // Un type ajouté sans sa lecture ne compile pas : il passerait pour une ligne disparue.
    default: return c.type satisfies never
  }
}

/** Date du comptage d'une récolte dans une lecture ; `undefined` pour une autre case ou une ligne absente. */
const dateComptageLue = (data: StockData | null, c: Pick<Comptage, "type" | "id">): string | null | undefined =>
  c.type === "recolte" ? data?.recoltes.find((e) => e.id === c.id)?.dateInventaire : undefined

/**
 * Saisies restées sans réponse, après une relecture. Celle qu'on retrouve en base
 * était enregistrée : annoncée « pas enregistrée », elle proposait de « revenir »
 * à une valeur que la base n'avait plus (contre-revue du 2026-12-28).
 */
function apresRelecture(attentes: Record<string, Attente>, data: StockData): Record<string, Attente> {
  return Object.fromEntries(Object.entries(attentes).flatMap(([cle, a]): [string, Attente][] => {
    if (a.etat !== "echec") return [[cle, a]]
    const lue = valeurLue(data, a)
    if (lue === undefined) return [[cle, { ...a, relue: true }]]
    if (lue === a.valeur && a.valeur !== a.confirmee) return []
    // Un comptage de récolte égal au stock d'avant ne se voit pas à la valeur : c'est sa date qui
    // dit qu'il est arrivé. Annoncé « pas enregistré », il invitait à le renvoyer (fiche du 2026-12-31).
    const date = dateComptageLue(data, a)
    if (lue === a.valeur && a.valeur !== null && a.dateAvant !== undefined && date !== undefined && date !== null && date !== a.dateAvant) return []
    return [[cle, { ...a, confirmee: lue, relue: true, ...(date !== undefined ? { dateAvant: date } : {}) }]]
  }))
}

/** La valeur que le serveur vient d'enregistrer, sans attendre la relecture. */
function avecValeur(data: StockData, c: Comptage, valeur: number | null): StockData {
  const variete = (champ: "stockGraines" | "stockNbGraines" | "stockMinNbGraines" | "stockPlants") => (v: VarieteStock) => (v.id === c.id ? { ...v, [champ]: valeur } : v)
  switch (c.type) {
    case "graines": return { ...data, graines: data.graines.map(variete("stockGraines")), plants: data.plants.map(variete("stockGraines")) }
    case "nbGraines": return { ...data, graines: data.graines.map(variete("stockNbGraines")), plants: data.plants.map(variete("stockNbGraines")) }
    case "seuilNbGraines": return { ...data, graines: data.graines.map(variete("stockMinNbGraines")), plants: data.plants.map(variete("stockMinNbGraines")) }
    case "plants": return { ...data, graines: data.graines.map(variete("stockPlants")), plants: data.plants.map(variete("stockPlants")) }
    case "fertilisant": return { ...data, fertilisants: data.fertilisants.map((f) => (f.id === c.id ? { ...f, stock: valeur } : f)) }
    // Vider un comptage de récolte ne vide pas les lots : le stock affiché reste leur somme.
    case "recolte": return valeur === null ? data : { ...data, recoltes: data.recoltes.map((e) => (e.id === c.id ? { ...e, inventaire: valeur } : e)) }
  }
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

const dateCourte = (date: string | null | undefined) => (date ? jourAffiche(date) : null)
/** Poids et nombre de graines se comptent à part : deux jours différents se disent tous les deux. */
function datesSemences(v: VarieteStock): { colonne: string; phrase: string } | null {
  const poids = dateCourte(v.dateStockGraines), nombre = dateCourte(v.dateStockNbGraines), seule = dateCourte(v.dateStock)
  if (poids && nombre && poids !== nombre) return { colonne: `poids ${poids}, nombre ${nombre}`, phrase: `poids noté le ${poids}, nombre le ${nombre}` }
  return seule ? { colonne: seule, phrase: `noté le ${seule}` } : null
}

function SousNom({ details }: { details: (string | null | undefined | false)[] }) {
  const lignes = details.filter(Boolean)
  return lignes.length > 0 ? <span className="mt-0.5 block text-xs font-normal text-muted-foreground md:hidden">{lignes.join(", ")}</span> : null
}

/** « Nantaise 2 (Carotte) » : deux espèces peuvent avoir une variété du même nom. */
const nomVariete = (v: { id: string; varieteNom?: string | null; especeId: string; especeNom?: string | null }) =>
  `${v.varieteNom ?? v.id} (${v.especeNom ?? v.especeId})`

/** Tour des sachets : ce qu'on a, ou tout le catalogue pour en ajouter un. */
function FiltreEnStock({ seul, onChange, enStock, total }: { seul: boolean; onChange: (seul: boolean) => void; enStock: number; total: number }) {
  return (
    <div role="group" aria-label="Variétés affichées" className="mb-4 flex flex-wrap gap-2">
      <Button type="button" size="sm" className="max-md:min-h-11" variant={seul ? "outline" : "default"} aria-pressed={!seul} onClick={() => onChange(false)}>Tout le catalogue ({total})</Button>
      <Button type="button" size="sm" className="max-md:min-h-11" variant={seul ? "default" : "outline"} aria-pressed={seul} onClick={() => onChange(true)}>En stock ({enStock})</Button>
    </div>
  )
}

function ListeVide({ recherche, seul, total, aucun, onToutVoir }: { recherche: string; seul: boolean; total: number; aucun: string; onToutVoir: () => void }) {
  if (!seul || total === 0) return <>{recherche.trim() && total ? RECHERCHE_SANS_RESULTAT : aucun}</>
  return (
    <span className="flex flex-col items-center gap-3">
      {recherche.trim() ? "Aucune variété en stock ne correspond à cette recherche" : aucun}
      <Button type="button" variant="outline" size="sm" className="max-md:min-h-11" onClick={onToutVoir}>{recherche.trim() ? "Chercher dans tout le catalogue" : "Voir tout le catalogue"}</Button>
    </span>
  )
}

const accorderPlants = (n: number | null) => (n !== null && Math.abs(n) < 2 ? "plant" : "plants")

// Composant pour editer un stock inline
function StockInput({
  quoi,
  value: confirmee,
  attente,
  onSave,
  unit = "",
  isInteger = false,
  comptage = false,
  avant = "",
  vide,
}: {
  /**
   * Ce que la cellule compte : « Nantaise 2 (Carotte), stock en grammes ».
   * Toutes les cellules vides s'appelaient « Cliquer pour ajouter », sans dire
   * de quelle variété ni dans quelle unité.
   */
  quoi: string
  /** Cellule de comptage : une saisie égale à la valeur affichée s'enregistre aussi, elle date l'inventaire (D259). */
  comptage?: boolean
  /** Dernière valeur enregistrée. */
  value: number | null
  /** Saisie pas encore enregistrée : envoi en cours, ou envoi en échec. */
  attente?: Attente
  onSave: (value: number | null) => void
  /** Une fonction accorde l'unité au nombre, y compris pendant la frappe : « 1 graine », « 35 graines ». */
  unit?: string | ((n: number | null) => string)
  isInteger?: boolean
  /** Mot placé devant la valeur : « seuil 40 graines ». */
  avant?: string
  /** Invite quand rien n'est saisi ; à défaut « Ajouter ». */
  vide?: string
}) {
  const { toast } = useToast()
  const peutEcrire = usePeutEcrire()
  const [editing, setEditing] = React.useState(false)
  const value = attente ? attente.valeur : confirmee
  const enEchec = attente?.etat === "echec"
  const [localValue, setLocalValue] = React.useState(versChampNombre(value))
  const inputRef = React.useRef<HTMLInputElement>(null)
  // Vrai dès qu'une frappe a eu lieu dans le champ ouvert : un simple clic ne date rien.
  const saisi = React.useRef(false)

  // Une relecture qui arrive pendant la frappe ne remplace pas ce qui s'écrit :
  // la case reprend sa valeur à l'ouverture.
  const ouvrir = () => {
    setLocalValue(versChampNombre(value))
    setEditing(true)
  }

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
    if (lu !== value || (comptage && aSaisi && lu !== null)) onSave(lu)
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
  const texte = value !== null ? `${formatNombre(value, 3)} ${uniteDe(value)}`.trim() : null
  if (!peutEcrire) return <span className={isNegative ? "text-red-600 font-bold" : ""}>{value !== null ? `${avant}${formatNombre(value, 3)} ${uniteDe(value)}` : vide ? "" : "-"}</span>

  return (
    <button
      type="button"
      onClick={ouvrir}
      aria-label={`${texte !== null ? `${quoi} : ${texte}` : `Cliquer pour ajouter : ${quoi}`}${enEchec ? " (non enregistré)" : ""}`}
      className={`max-md:min-h-11 px-2 py-1 rounded hover:bg-green-50 hover:ring-1 hover:ring-green-300 min-w-[60px] text-left transition-all group relative ${enEchec ? "bg-amber-50 ring-1 ring-amber-400" : isNegative ? "bg-red-50 ring-1 ring-red-300" : ""}`}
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
        {value !== null ? `${avant}${formatNombre(value, 3)} ${uniteDe(value)}` : vide ? (
          <span className="underline decoration-dotted underline-offset-4">{vide}</span>
        ) : (
          <>
            <span className="underline decoration-dotted underline-offset-4 md:hidden">Ajouter</span>
            <span className="hidden md:inline">Cliquer pour ajouter</span>
          </>
        )}
      </span>
      {enEchec && <span className="block text-xs font-medium text-amber-800">non enregistré</span>}
      <span className="absolute right-1 top-1/2 -translate-y-1/2 opacity-0 group-hover:opacity-100 transition-opacity">
        ✏️
      </span>
    </button>
  )
}

function StocksPageContent() {
  const devise = useDevise()
  const symbole = devise === null ? "—" : symboleDevise(devise)
  const { toast } = useToast()
  const peutEcrire = usePeutEcrire()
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

  // Construire l'URL avec le filtre especeType si présent
  const url = `/api/stocks${especeType ? `?especeType=${encodeURIComponent(especeType)}` : ""}`
  // `null` : rien n'a encore été lu pour ce filtre. Des listes vides posées
  // d'avance faisaient dire à une panne « 0 variété en stock » (fiche du 2026-12-27).
  const [lecture, setLecture] = React.useState<{ url: string; data: StockData } | null>(null)
  const [relecture, setRelecture] = React.useState<"en_cours" | "echec" | null>("en_cours")
  const data = lecture?.url === url ? lecture.data : null
  const [searches, setSearches] = React.useState<Record<SearchableStockTab, string>>({
    graines: "",
    plants: "",
    fertilisants: "",
    recoltes: "",
  })

  // Saisies pas encore confirmées par le serveur, par case.
  const [attentes, setAttentes] = React.useState<Record<string, Attente>>({})
  // La dernière demande gagne.
  const demandeStocks = React.useRef(0)
  /** Rend ce qui vient d'être lu ; `null` si la lecture a échoué, `undefined` si une autre, plus récente, l'a dépassée. */
  const fetchData = React.useCallback(async (): Promise<StockData | null | undefined> => {
    const numero = ++demandeStocks.current
    setRelecture("en_cours")
    try {
      const response = await fetch(url)
      if (!response.ok) throw new Error("Erreur chargement")
      const result: StockData = await response.json()
      if (numero !== demandeStocks.current) return undefined
      setLecture({ url, data: result })
      setAttentes((avant) => apresRelecture(avant, result))
      setRelecture(null)
      return result
    } catch {
      if (numero !== demandeStocks.current) return undefined
      setRelecture("echec")
      return null
    }
  }, [url])

  React.useEffect(() => {
    void fetchData()
  }, [fetchData])
  // Toujours la lecture du filtre affiché, même s'il a changé pendant un envoi.
  const relire = React.useRef(fetchData)
  relire.current = fetchData

  const envois = React.useRef(new Map<string, Promise<void>>())
  const dernierEnvoi = React.useRef(0)
  /** Numéro du dernier envoi de chaque case : un renvoi ne recouvre pas une saisie partie depuis. */
  const numeroParCase = React.useRef(new Map<string, number>())
  const oublier = (cle: string, numero?: number) =>
    setAttentes((avant) => {
      if (!avant[cle] || (numero !== undefined && avant[cle].numero !== numero)) return avant
      return Object.fromEntries(Object.entries(avant).filter(([autre]) => autre !== cle))
    })

  /**
   * Une case à la fois : deux comptages de suite partent dans l'ordre de la saisie.
   * `cleEnvoi` : celle du comptage que l'on renvoie (« Réessayer ») ; une saisie nouvelle en tire une autre.
   * Toute case porte sa clé, plus seulement la récolte : 400 graines comptées au téléphone, réponse perdue,
   * 150 recomptées au bureau, « Réessayer » renvoyait les 400 sans clé et le serveur les acceptait (fiche
   * du 2026-12-31). Sous sa clé, le comptage déjà reçu est reconnu et n'est pas rejoué.
   */
  const enregistrer = (c: Comptage & { auDepart?: number | null }, valeur: number | null, cleEnvoi?: string) => {
    const cle = cleDe(c)
    const numero = ++dernierEnvoi.current
    numeroParCase.current.set(cle, numero)
    const envoi = cleEnvoi ?? crypto.randomUUID()
    // Au renvoi, la valeur de départ reste celle de la première saisie : `confirmee` a pu être relue depuis.
    const auDepart = cleEnvoi && c.auDepart !== undefined ? c.auDepart : c.confirmee
    setAttentes((avant) => ({ ...avant, [cle]: { ...c, valeur, etat: "envoi", numero, cleEnvoi: envoi, auDepart, dateAvant: dateComptageLue(data, c) } }))
    const suite = (envois.current.get(cle) ?? Promise.resolve()).then(() => envoyer(c, valeur, numero, envoi))
    envois.current.set(cle, suite)
    return suite
  }

  /**
   * « Réessayer » relit d'abord : le stock a pu être recompté sur un autre poste depuis la saisie. Un stock
   * qui n'est ni celui du départ ni celui de la saisie se montre, et le comptage ne le remplace que sur
   * demande. Hors récolte, c'est alors un comptage neuf, sous sa propre clé. Pour une récolte, dont le stock
   * bouge aussi par les ventes et les dons, la clé du premier envoi est gardée : s'il était arrivé, le
   * serveur le reconnaît et ne recompte pas ; s'il ne l'était pas, il ne part qu'après cette question.
   */
  const reessayer = async (a: Attente) => {
    const cle = cleDe(a)
    const lu = await relire.current()
    // Dépassée par une autre lecture : c'est elle qui met l'écran à jour, rien n'est renvoyé à l'aveugle.
    if (lu === undefined) return
    if (lu === null) {
      toast({ variant: "destructive", title: "Comptage non renvoyé", description: "Les stocks n’ont pas pu être relus : votre comptage est gardé, réessayez quand la connexion est revenue." })
      return
    }
    // Une saisie plus récente de la même case est partie pendant la relecture : c'est elle qui compte.
    if (numeroParCase.current.get(cle) !== a.numero) return
    const actuelle = valeurLue(lu, a)
    if (actuelle !== undefined && actuelle === a.valeur && a.valeur !== a.auDepart) {
      // Déjà en base : la relecture vient de retirer la saisie de la liste.
      toast({ title: "Comptage déjà enregistré", description: `${a.libelle} : ${valeurEcrite(a, a.valeur)}.` })
      return
    }
    if (actuelle !== undefined && a.auDepart !== undefined && actuelle !== a.auDepart && actuelle !== a.valeur) {
      const recolte = a.type === "recolte"
      const remplacer = await confirmDialog(
        `${a.libelle} : depuis votre saisie, ce stock est passé à ${valeurEcrite(a, actuelle)} (${recolte ? "recompté, vendu ou sorti ailleurs" : "il a été recompté ou a bougé ailleurs"}). Le remplacer par votre comptage de ${valeurEcrite(a, a.valeur)} ?${recolte ? " Si votre comptage était déjà arrivé, il ne sera pas compté une seconde fois." : ""}`,
        { title: "Le stock a changé depuis votre comptage", confirmLabel: "Remplacer par mon comptage", cancelLabel: `Garder ${valeurEcrite(a, actuelle)}`, variant: "warning" },
      )
      if (!remplacer) { oublier(cle); return }
      return recolte ? enregistrer(a, a.valeur, a.cleEnvoi) : enregistrer({ ...a, confirmee: actuelle, auDepart: undefined }, a.valeur)
    }
    return enregistrer(a, a.valeur, a.cleEnvoi)
  }

  const envoyer = async (c: Comptage, valeur: number | null, numero: number, cleEnvoi?: string, confirmerMisDeCote = false): Promise<void> => {
    const cle = cleDe(c)
    try {
      const response = await fetch("/api/stocks", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", ...(cleEnvoi ? { [ENTETE_CLE_CREATION]: cleEnvoi } : {}) },
        body: JSON.stringify({ type: c.type, id: c.id, stock: valeur, ...(c.uniteStock ? { unite: c.uniteStock } : {}), ...(confirmerMisDeCote ? { confirmerMisDeCote: true } : {}) }),
      })
      const corps = await response.json().catch(() => null)
      if (response.headers.has(ENTETE_CREATION_EN_COURS)) {
        // Premier envoi encore en cours, ou interrompu : rien n'est refusé, et on ne sait pas encore s'il
        // est enregistré. La saisie reste, avec sa clé et son bouton « Réessayer » : effacée, elle était
        // ressaisie sous une clé neuve et le comptage pouvait passer deux fois (contre-revue du 2026-12-31).
        toast({ variant: "destructive", title: "Comptage à vérifier", description: typeof corps?.error === "string" ? corps.error : "Le premier envoi n’a pas encore abouti." })
        // La relecture qui suit ne doit pas faire dire « pas enregistré » : le premier envoi peut encore aboutir.
        setAttentes((avant) => (avant[cle]?.numero === numero ? { ...avant, [cle]: { ...avant[cle], enCours: true } } : avant))
        throw new Error("Premier envoi sans issue connue")
      }
      // Le comptage prend dans une caisse préparée : rien n'est écrit, on choisit en le sachant.
      if (response.status === 422 && corps?.code === CODE_STOCK_MIS_DE_COTE && !confirmerMisDeCote) {
        if (await confirmDialog(String(corps.error), { title: "Mis de côté pour une commande", confirmLabel: "Enregistrer ce comptage", cancelLabel: "Ne rien enregistrer", variant: "warning" })) {
          return await envoyer(c, valeur, numero, cleEnvoi, true)
        }
        oublier(cle, numero)
        void relire.current()
        return
      }
      if (!response.ok && response.status < 500) {
        // Refus du serveur : il nomme le champ (« Stock invalide — stock : … »),
        // et la case revient à la valeur enregistrée (revue du 2026-11-04).
        toast({
          variant: "destructive",
          title: "Stock non enregistré",
          description: typeof corps?.error === "string" ? corps.error : "Impossible de sauvegarder le stock",
        })
        oublier(cle, numero)
        void relire.current()
        return
      }
      if (!response.ok) throw new Error("Serveur indisponible")
      // Ce comptage était déjà arrivé, sa réponse s'était perdue : le serveur ne recompte pas. Le
      // stock a pu bouger depuis (un don, une vente) : il se relit, sans afficher la valeur renvoyée.
      const dejaRecu = response.headers.get(ENTETE_DEJA_CREE)
      if (dejaRecu) {
        const heure = new Date(dejaRecu)
        toast({
          title: "Comptage déjà enregistré",
          description: `${c.libelle} : ${valeurEcrite(c, valeur)}${Number.isNaN(heure.getTime()) ? "" : `, reçu à ${heure.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}`}. Il n’est pas compté une seconde fois : le stock affiché tient compte de ce qui a bougé depuis.`,
        })
        oublier(cle, numero)
        void relire.current()
        return
      }
      // Un comptage de récolte aligne aussi les lots : le serveur dit comment.
      toast({
        title: "Stock mis à jour",
        description: typeof corps?.data?.message === "string" ? corps.data.message : `${c.libelle} : ${valeurEcrite(c, valeur)}`,
      })
      setLecture((avant) => (avant ? { ...avant, data: avecValeur(avant.data, c, valeur) } : avant))
      oublier(cle, numero)
      // Un comptage change la date d'inventaire et le stock des lots, tout
      // enregistrement change la « Date MAJ » : l'écran reprend ce que le
      // serveur a enregistré, pour tous les onglets (équipe debug, D138, D272).
      void relire.current()
    } catch {
      // Réseau coupé ou serveur en panne : la saisie reste, marquée, avec la
      // valeur enregistrée à laquelle revenir. Affichée comme acquise, elle
      // disparaissait à la lecture suivante (fiche du 2026-12-27).
      setAttentes((avant) => (avant[cle]?.numero === numero ? { ...avant, [cle]: { ...avant[cle], etat: "echec", relue: false } } : avant))
      void relire.current()
    }
  }

  // Compter les stocks négatifs (impossible métier-ment)
  const stocksNegatifs = React.useMemo(() => {
    let count = 0
    if (!data) return count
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

  // Tour des sachets avant commande : 9 variétés en stock parmi 387 lignes du catalogue.
  const [enStockSeulement, setEnStockSeulement] = React.useState<Record<"graines" | "plants", boolean>>({ graines: false, plants: false })
  const filtrerStock = (onglet: "graines" | "plants", seul: boolean) => setEnStockSeulement((avant) => ({ ...avant, [onglet]: seul }))

  const updateSearch = React.useCallback((tab: SearchableStockTab, value: string) => {
    setSearches(current => ({ ...current, [tab]: value }))
  }, [])

  const filteredGraines = React.useMemo(
    () => (data?.graines ?? []).filter(item =>
      (!enStockSeulement.graines || estEnStockSemences(item)) && matchesSearch(searches.graines, [
        item.id,
        item.varieteNom,
        item.especeId,
        item.especeNom,
        item.fournisseurNom,
      ])
    ),
    [data?.graines, searches.graines, enStockSeulement.graines]
  )

  const filteredPlants = React.useMemo(
    () => (data?.plants ?? []).filter(item =>
      (!enStockSeulement.plants || (item.stockPlants ?? 0) > 0) && matchesSearch(searches.plants, [
        item.id,
        item.varieteNom,
        item.especeId,
        item.especeNom,
        item.fournisseurNom,
      ])
    ),
    [data?.plants, searches.plants, enStockSeulement.plants]
  )
  // Catalogue de plusieurs centaines de variétés : 50 lignes, puis à la demande.
  const grainesAffichees = useAffichageProgressif(filteredGraines, `graines:${searches.graines}:${enStockSeulement.graines}`)
  const plantsAffiches = useAffichageProgressif(filteredPlants, `plants:${searches.plants}:${enStockSeulement.plants}`)

  const filteredFertilisants = React.useMemo(
    () => (data?.fertilisants ?? []).filter(item =>
      matchesSearch(searches.fertilisants, [item.nom, libelleNature(item.type)])
    ),
    [data?.fertilisants, searches.fertilisants]
  )

  const filteredRecoltes = React.useMemo(
    () => (data?.recoltes ?? []).filter(item =>
      matchesSearch(searches.recoltes, [item.nom ?? item.id, item.familleId])
    ),
    [data?.recoltes, searches.recoltes]
  )

  if (!data) {
    return (
      <div className="min-h-screen bg-slate-50">
        <AppHeader current={isArbresMode ? "verger" : "maraichage"} />
        <PageToolbar>
          <Skeleton className="h-8 w-64" />
        </PageToolbar>
        <main className="container mx-auto px-4 py-6">
          {relecture === "echec"
            ? <Card><CardContent className="p-0"><EchecChargement message="Vos stocks n’ont pas pu être chargés. Rien n’est perdu : ils s’afficheront dès que la connexion sera revenue." onReessayer={() => void fetchData()} /></CardContent></Card>
            : <Skeleton className="h-96 w-full" />}
        </main>
      </div>
    )
  }
  const enEchec = Object.values(attentes).filter((a) => a.etat === "echec")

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
          <Button variant="outline" size="sm" disabled={relecture === "en_cours"} onClick={() => void fetchData()}>
            <RefreshCw className={`h-4 w-4 mr-2 ${relecture === "en_cours" ? "animate-spin motion-reduce:animate-none" : ""}`} />
            Actualiser
          </Button>
        </div>
      </PageToolbar>

      {/* Content */}
      <main className="container mx-auto px-4 py-6 max-w-[1600px]">
        {relecture === "echec" && (
          <div role="alert" className="mb-4 flex flex-wrap items-center gap-3 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
            Les stocks n&apos;ont pas pu être relus : les valeurs affichées datent de la dernière lecture.
            <Button variant="outline" size="sm" onClick={() => void fetchData()}>Réessayer</Button>
          </div>
        )}
        {enEchec.length > 0 && (
          <div role="alert" className="mb-4 space-y-3 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
            <p className="font-semibold">{!enEchec.every((a) => a.relue && !a.enCours) ? "Pas de réponse du serveur : on ne sait pas encore si votre comptage est enregistré" : enEchec.length > 1 ? `${enEchec.length} comptages ne sont pas enregistrés` : "Un comptage n’est pas enregistré"}</p>
            <ul className="space-y-3">
              {enEchec.map((a) => (
                <li key={cleDe(a)} className="flex flex-wrap items-center gap-2">
                  <span className="min-w-0 flex-1 basis-56 break-words">{a.libelle} : {valeurEcrite(a, a.valeur)}</span>
                  <Button size="sm" disabled={!peutEcrire} onClick={() => void reessayer(a)}>Réessayer</Button>
                  {a.relue && <Button variant="outline" size="sm" className="h-auto min-h-9 whitespace-normal" onClick={() => oublier(cleDe(a))}>
                    {a.confirmee === null ? "Annuler la saisie" : `Revenir à ${valeurEcrite(a, a.confirmee)}`}
                  </Button>}
                </li>
              ))}
            </ul>
          </div>
        )}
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
                <FiltreEnStock
                  seul={enStockSeulement.graines}
                  onChange={(seul) => filtrerStock("graines", seul)}
                  enStock={data.graines.filter(estEnStockSemences).length}
                  total={data.graines.length}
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
                          <SousNom details={[v.especeNom ?? v.especeId, !!v.nbGrainesG && `${formatNombre(v.nbGrainesG, 2)} graines/g`, v.fournisseurNom, datesSemences(v)?.phrase]} />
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
                            // Recompté à quantité égale, le stock de semences se redate aussi : c'est le seul geste qui le fait (fiche du 2026-12-31).
                            comptage
                            attente={attentes[`graines:${v.id}`]}
                            onSave={(val) => void enregistrer({ type: "graines", id: v.id, libelle: nomVariete(v), unite: () => "g", efface: "stock en grammes effacé", confirmee: v.stockGraines }, val)}
                            unit="g"
                          />
                        </TableCell>
                        <TableCell>
                          <StockInput
                            quoi={`${nomVariete(v)}, nombre de graines`}
                            value={v.stockNbGraines}
                            comptage
                            attente={attentes[`nbGraines:${v.id}`]}
                            onSave={(val) => void enregistrer({ type: "nbGraines", id: v.id, libelle: nomVariete(v), unite: accorderGraines, efface: "nombre de graines effacé", confirmee: v.stockNbGraines }, val)}
                            isInteger
                            unit={accorderGraines}
                          />
                          {(v.stockNbGraines !== null || (v.stockMinNbGraines ?? null) !== null) && (
                            <span className="mt-0.5 block text-xs">
                              <StockInput
                                quoi={`${nomVariete(v)}, seuil d’alerte en graines`}
                                value={v.stockMinNbGraines ?? null}
                                attente={attentes[`seuilNbGraines:${v.id}`]}
                                onSave={(val) => void enregistrer({ type: "seuilNbGraines", id: v.id, libelle: `${nomVariete(v)}, seuil d’alerte`, unite: accorderGraines, efface: "aucun seuil", confirmee: v.stockMinNbGraines ?? null }, val)}
                                isInteger
                                unit={accorderGraines}
                                avant="me prévenir sous "
                                vide="Me prévenir sous…"
                              />
                            </span>
                          )}
                          {estSousSeuil(v.stockNbGraines, v.stockMinNbGraines) && (
                            <Badge variant="outline" className="mt-1 whitespace-nowrap border-orange-300 bg-orange-100 text-orange-800">
                              {v.stockNbGraines === 0 ? "Épuisé" : "Stock bas"}
                            </Badge>
                          )}
                        </TableCell>
                        <TableCell className={GRAND_ECRAN}>{v.fournisseurNom || "-"}</TableCell>
                        <TableCell className={GRAND_ECRAN}>{datesSemences(v)?.colonne ?? "-"}</TableCell>
                      </TableRow>
                    ))}
                    {filteredGraines.length === 0 && (
                      <TableRow>
                        <TableCell colSpan={7} className="text-center text-muted-foreground py-8">
                          <ListeVide recherche={searches.graines} seul={enStockSeulement.graines} total={data.graines.length} aucun="Aucune semence en stock" onToutVoir={() => filtrerStock("graines", false)} />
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
                <FiltreEnStock
                  seul={enStockSeulement.plants}
                  onChange={(seul) => filtrerStock("plants", seul)}
                  enStock={data.plants.filter((p) => (p.stockPlants ?? 0) > 0).length}
                  total={data.plants.length}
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
                          <SousNom details={[v.especeNom ?? v.especeId, v.fournisseurNom, v.dateStock && `noté le ${dateCourte(v.dateStock)}`]} />
                        </TableCell>
                        <TableCell className={GRAND_ECRAN}>{v.especeNom ?? v.especeId}</TableCell>
                        <TableCell>
                          <StockInput
                            quoi={`${nomVariete(v)}, nombre de plants`}
                            value={v.stockPlants}
                            comptage
                            attente={attentes[`plants:${v.id}`]}
                            onSave={(val) => void enregistrer({ type: "plants", id: v.id, libelle: nomVariete(v), unite: accorderPlants, efface: "nombre de plants effacé", confirmee: v.stockPlants }, val)}
                            isInteger
                            unit={accorderPlants}
                          />
                        </TableCell>
                        <TableCell className={GRAND_ECRAN}>{v.fournisseurNom || "-"}</TableCell>
                        <TableCell className={GRAND_ECRAN}>{dateCourte(v.dateStock) ?? "-"}</TableCell>
                      </TableRow>
                    ))}
                    {filteredPlants.length === 0 && (
                      <TableRow>
                        <TableCell colSpan={5} className="text-center text-muted-foreground py-8">
                          <ListeVide recherche={searches.plants} seul={enStockSeulement.plants} total={data.plants.length} aucun="Aucun plant en stock" onToutVoir={() => filtrerStock("plants", false)} />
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
                  Cliquez sur une valeur pour la modifier. Les modifications sont sauvegardées automatiquement.{" "}
                  <Link href="/maraichage/fertilisation/fertilisants" className="font-medium text-foreground underline underline-offset-2">
                    Gérer mes fertilisants
                  </Link>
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
                      <TableHead className={GRAND_ECRAN}>Nature</TableHead>
                      <TableHead>Stock (kg/L)</TableHead>
                      <TableHead className={GRAND_ECRAN}>Prix (euro/kg)</TableHead>
                      <TableHead className={GRAND_ECRAN}>Date MAJ</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredFertilisants.map((f) => (
                      <TableRow key={f.id}>
                        <TableCell className="font-medium">
                          {f.nom}
                          {f.personnel && <span className="ml-2 text-xs font-normal text-muted-foreground">ma fiche</span>}
                          {f.actif === false && <span className="ml-2 text-xs font-normal text-muted-foreground">retiré des listes</span>}
                          <SousNom details={[libelleNature(f.type), !!f.prix && `${formatNombre(f.prix, 2)} ${symbole}/kg`, f.dateStock && `noté le ${dateCourte(f.dateStock)}`]} />
                        </TableCell>
                        <TableCell className={GRAND_ECRAN}>{libelleNature(f.type) || "-"}</TableCell>
                        <TableCell>
                          <StockInput
                            quoi={`${f.nom}, stock en kg`}
                            value={f.stock}
                            attente={attentes[`fertilisant:${f.id}`]}
                            onSave={(val) => void enregistrer({ type: "fertilisant", id: f.id, libelle: f.nom, unite: () => "kg", confirmee: f.stock }, val)}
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
                            attente={attentes[`recolte:${e.id}`]}
                            onSave={(val) => void enregistrer({ type: "recolte", id: e.id, libelle: e.nom ?? e.id, uniteStock: e.unite ?? undefined, unite: (n) => libelleUniteQuantite((e.unite ?? "kg") as UniteQuantite, n ?? 2), efface: "comptage effacé, le stock reste la somme des lots", confirmee: e.inventaire }, val)}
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
            <ConsommationsTab onStockModifie={() => void fetchData()} />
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
