"use client"

/**
 * Onglet Arbres - Liste des arbres avec filtres par type et dialog d'ajout
 */

import { lireJson, useDernierChargeur } from "@/hooks/use-chargement"
import * as React from "react"
import { comparerTexte } from "@/lib/recherche/texte"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useSession } from "next-auth/react"
import { ColumnDef } from "@tanstack/react-table"
import { Apple, Wrench, TreeDeciduous, Leaf, Cherry, Fence, Flower2, Shrub, Grape, CalendarPlus, CalendarRange, Copy, ListOrdered, Map as MapIcon, type LucideIcon } from "lucide-react"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { MenuDuplicationArbre } from "@/components/verger/MenuDuplicationArbre"
import { CloreLot, LotsClos } from "@/components/verger/CloreLot"
import { SuiviLot } from "@/components/verger/SuiviLot"
import { ActionsListeArbres } from "@/components/verger/ActionsListeArbres"
import { ChampsObtention } from "@/components/verger/ChampsObtention"
import { NumeroterRangDialog } from "@/components/verger/NumeroterRangDialog"
import { PreparerSaisonDialog } from "@/components/verger/PreparerSaisonDialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { DataTable } from "@/components/tables/DataTable"
import { Combobox } from "@/components/ui/combobox"
import { DeleteConfirmDialog } from "@/components/ui/delete-confirm-dialog"
import { useToast } from "@/hooks/use-toast"
import { usePeutEcrire } from "@/components/exploitation/ZoneSaisie"
import { GpsPositionButton } from "@/components/gps/GpsPositionButton"
import { GpsMapPickerDialog } from "@/components/gps/GpsMapPickerDialog"
import { ReleveGpsDialog, type FicheReleve } from "@/components/verger/ReleveGpsDialog"
import { saisieInvalide } from "@/lib/saisie/saisies-invalides"
import { jourAffiche } from "@/lib/jour-civil"
import { roundCoord } from "@/lib/geolocation"
import { adequationEspece } from "@/lib/adequation-zone"
import { demanderRecalculCalendrier } from "@/lib/verger/demande-recalcul"
import { updateDashboardSearchParams } from "@/lib/dashboard-navigation"
import { requeteNoterSurLot } from "@/lib/verger/noter-sur-lot"
import { avertissementSuppressionArbre, CONDUITES_ARBRE } from "@/lib/verger/arbre-constants"
import {
  TYPES_ARBRE,
  categoriesEspecePourTypeArbre,
  estTypeArbreFruitier,
  libelleTypeArbre,
  typeArbrePourCategorieEspece,
  type TypeArbre,
} from "@/lib/verger/types-arbre"
import { varieteAConfirmer, varietesAProposer } from "@/lib/verger/variete-arbre"
import { VarieteAConfirmer } from "@/components/verger/VarieteAConfirmer"
import { choisirEspeceArbre, nomEspeceArbre } from "@/lib/verger/espece-arbre"
import type { ZoneClimat } from "@/lib/terroir"
import { Snowflake } from "lucide-react"
import { ChampNombre } from "@/components/ui/champ-decimal"
import { formatNombre, symboleDevise } from "@/lib/format-utils"
import { useDevise } from "@/hooks/use-devise"
import { lignesDe, lireListesDeChoix, useListesDeChoix } from "@/hooks/use-listes-de-choix"
import { ListesNonLues } from "@/components/ui/listes-non-lues"
import { SelectNatif } from "@/components/ui/select-natif"
import { phraseBilanLot, type BilanLot } from "@/lib/verger/mouvements-lot"
import { libellePorteGreffe, situationPorteGreffe } from "@/lib/verger/porte-greffe-situation"
import { aUnePosition } from "@/lib/verger/portee-action"
import { clePlace, RANG_MAX, repereCourt } from "@/lib/verger/repere"

// Ticket cmvnopnsu (2026-10-25) : le calendrier d'entretien est généré à la
// création (`genererCalendrierEntretien`), ce que le formulaire ne disait pas.
const AIDE_CALENDRIER_CREATION =
  "À l'enregistrement, Gleba planifie l'entretien connu pour l'espèce, à partir d'aujourd'hui ou de cette date si elle est à venir. Vous pourrez le recalculer depuis les actions de la liste des arbres."

// Types d'arbre : liste unique dans src/lib/verger/types-arbre.ts (QA
// 2026-10-19, les lianes fruitières manquaient à la création et aux onglets).
const ICONES_TYPES_ARBRE: Record<TypeArbre, LucideIcon> = {
  fruitier: Cherry,
  petit_fruit: Shrub,
  liane: Grape,
  forestier: Leaf,
  ornement: Flower2,
  haie: Fence,
}

const TYPES_ARBRES: ReadonlyArray<{ value: string; label: string; icon: LucideIcon }> = [
  { value: "all", label: "Tous", icon: TreeDeciduous },
  ...TYPES_ARBRE.map((t) => ({ value: t.value, label: t.labelPluriel, icon: ICONES_TYPES_ARBRE[t.value] })),
]

const ETATS_ARBRE = [
  { value: "excellent", label: "Excellent" },
  { value: "bon", label: "Bon" },
  { value: "moyen", label: "Moyen" },
  { value: "mauvais", label: "Mauvais" },
]

const etatColors: Record<string, string> = {
  excellent: "bg-green-100 text-green-700",
  bon: "bg-lime-100 text-lime-700",
  moyen: "bg-yellow-100 text-yellow-700",
  mauvais: "bg-red-100 text-red-700",
}

interface Arbre {
  id: number
  nom: string
  type: string
  espece: string | null
  especeId?: string | null
  variete: string | null
  datePlantation: string | null
  etat: string | null
  productif: boolean
  fournisseur?: string | null
  prixAchat?: number | null
  dateAchat?: string | null
  // PROMPT 10 — fiche complète
  portGreffe?: string | null
  porteGreffeId?: string | null
  porteGreffeRef?: { id: string; nom: string; vigueur?: number | null } | null
  modeObtention?: string | null
  situationPorteGreffe?: string | null
  // Repère de terrain : parcelle, rang, place (src/lib/verger/repere.ts).
  rang?: string | null
  place?: number | null
  gpsLat?: number | null
  gpsLng?: number | null
  // Retour utilisateur 2026-07-27 — rattachement parcellaire visible et
  // corrigeable en masse depuis la liste.
  parcelleGeoId?: string | null
  parcelleGeo?: { id: string; nom: string } | null
  _count?: {
    recoltesArbres: number
    operationsArbres: number
    observationsSante: number
  }
}

interface ParcelleVerger {
  id: string
  nom: string
  usage?: string | null
  couches?: string[]
}

const estParcelleVerger = (parcelle: ParcelleVerger) =>
  parcelle.couches?.includes("VERGER") || parcelle.usage?.split(",").some((usage) => usage.trim().toLowerCase() === "verger")

interface LotArbres {
  id: number
  nom: string
  espece: string
  variete: string | null
  effectif: number
  parcelleGeoId: string
  parcelleGeo: { id: string; nom: string }
  notes?: string | null
  /** Dernier jour en place d'un lot clos ; null tant qu'il est sur le terrain. */
  closLe?: string | null
  bilan?: BilanLot
}

/** Place sans arbre vivant, avec son dernier occupant (GET /api/arbres/places-vacantes). */
interface PlaceVacante {
  id: number
  /** Tous les arbres qui ont tenu cette place, le dernier compris. */
  anciens: number[]
  nom: string
  type: string
  espece: string | null
  rang: string | null
  place: number
  repere: string
  parcelleGeoId: string | null
  parcelleGeo: { id: string; nom: string } | null
  posX: number
  posY: number
  gpsLat: number | null
  gpsLng: number | null
}

/** Ce qu'une place vacante donne au formulaire. */
const lieuDeLaPlace = (place: PlaceVacante) => ({
  parcelleGeoId: place.parcelleGeoId ?? SANS_PARCELLE,
  rang: place.rang ?? "", place: String(place.place),
  gpsLat: place.gpsLat == null ? "" : String(place.gpsLat), gpsLng: place.gpsLng == null ? "" : String(place.gpsLng),
})

interface EspeceRef {
  id: string
  /** Libellé d'une espèce perso (son id est un cuid) ; null pour le catalogue. */
  nom: string | null
  userId: string | null
  type: string
  // Référentiel géographique : adéquation à la zone climatique.
  zonesAdaptees?: string | null
  besoinFroid?: string | null
}

interface VarieteRef {
  id: string
  /** Nom affiché ; une variété personnelle a un cuid pour id. */
  nom?: string | null
  especeId: string
}

/** Espèce telle que renvoyée par `/api/especes` (champs utilisés ici). */
type EspeceApi = Pick<EspeceRef, "id" | "type" | "zonesAdaptees" | "besoinFroid"> & { nom?: string | null; userId?: string | null }
/** Variété telle que renvoyée par `/api/varietes` (champs utilisés ici). */
type VarieteApi = { id: string; nom?: string | null; especeId: string }

/** Mêmes commandes et callbacks dans la colonne ordinateur et sous le nom sur mobile. */
function ActionsArbre({ arbre, onGenererCalendrier, onDupliquer, mobile = false }: {
  arbre: Arbre
  onGenererCalendrier: (arbre: Arbre) => void
  onDupliquer: (arbre: Arbre, nombre: number, recopierAchat: boolean) => void
  mobile?: boolean
}) {
  const peutEcrire = usePeutEcrire()
  const [open, setOpen] = React.useState(false)
  if (!peutEcrire) return null
  const actions = (
    <div className={mobile ? "grid gap-1" : "flex items-center gap-1"}>
      <MenuDuplicationArbre arbre={arbre} onDupliquer={(nombre, recopierAchat) => {
        setOpen(false)
        onDupliquer(arbre, nombre, recopierAchat)
      }}>
        <Button
          variant="ghost"
          size="sm"
          className={mobile ? "min-h-11 justify-start" : "h-7 px-2"}
          onClick={(e) => e.stopPropagation()}
          title="Dupliquer l'arbre"
          aria-label={`Dupliquer ${arbre.nom}`}
        >
          <Copy className="h-3.5 w-3.5 shrink-0" />
          {mobile && <span className="ml-2">Dupliquer</span>}
        </Button>
      </MenuDuplicationArbre>
      {arbre.espece && arbre.etat !== "mort" && (
        <Button
          variant="ghost"
          size="sm"
          className={mobile ? "min-h-11 h-auto justify-start whitespace-normal text-left text-purple-600" : "h-7 px-2 text-purple-600 hover:text-purple-700 hover:bg-purple-50"}
          onClick={(e) => {
            e.stopPropagation()
            setOpen(false)
            onGenererCalendrier(arbre)
          }}
          title="Recalculer le calendrier d'entretien"
          aria-label={`Recalculer le calendrier d'entretien de ${arbre.nom}`}
        >
          <CalendarPlus className="h-3.5 w-3.5 shrink-0" />
          {mobile && <span className="ml-2">Recalculer le calendrier d’entretien</span>}
        </Button>
      )}
    </div>
  )
  if (!mobile) return actions
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          className="mt-1 min-h-11"
          aria-label={`Actions pour ${arbre.nom}`}
          onClick={(e) => e.stopPropagation()}
        >
          Actions
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64 max-w-[calc(100vw-2rem)] p-1" onClick={(e) => e.stopPropagation()}>
        {actions}
      </PopoverContent>
    </Popover>
  )
}

function makeColumns(
  onGenererCalendrier: (arbre: Arbre) => void,
  onDupliquer: (arbre: Arbre, nombre: number, recopierAchat: boolean) => void,
): ColumnDef<Arbre>[] {
  return [
    {
      accessorKey: "nom",
      header: "Nom",
      // QA cmsp5yry4 — sur mobile les colonnes Espèce et Variété sont masquées :
      // on les replie sous le nom pour ne rien perdre de l'identification.
      cell: ({ row }) => (
        <div>
          <span className="font-medium">{row.original.nom}</span>
          <span className="block text-xs text-muted-foreground md:hidden">
            {[row.original.espece, row.original.variete].filter(Boolean).join(" · ") || "—"}
          </span>
          <span className="block text-xs text-muted-foreground md:hidden">
            {[repereCourt(row.original), row.original.parcelleGeo?.nom].filter(Boolean).join(", ")}
          </span>
          <div className="md:hidden">
            <ActionsArbre arbre={row.original} mobile onGenererCalendrier={onGenererCalendrier} onDupliquer={onDupliquer} />
          </div>
        </div>
      ),
    },
    {
      // Cherché tel qu'il se dit : « B-08 ».
      id: "repere",
      accessorFn: (arbre) => repereCourt(arbre),
      header: "Repère",
      meta: { className: "hidden md:table-cell" },
      cell: ({ getValue }) => <span className="whitespace-nowrap">{(getValue() as string | null) ?? "-"}</span>,
    },
    {
      accessorKey: "type",
      header: "Type",
      meta: { className: "hidden md:table-cell" },
      cell: ({ getValue }) => {
        const type = getValue() as string
        return (
          <Badge variant="outline" className="text-xs">
            {libelleTypeArbre(type)}
          </Badge>
        )
      },
    },
    {
      accessorKey: "espece",
      header: "Espèce",
      meta: { className: "hidden md:table-cell" },
      cell: ({ getValue }) => getValue() || "-",
    },
    {
      accessorKey: "variete",
      header: "Variété",
      meta: { className: "hidden md:table-cell" },
      cell: ({ getValue }) => getValue() || "-",
    },
    {
      // QA Hélène 2026-05-15 — Bug #7 : colonne Porte-greffe ajoutée
      // au menu Colonnes. Le filtre "Sans porte-greffe" existait déjà
      // mais la donnée n'était pas affichable depuis la liste.
      // QA 2026-07-30 — On lit d'abord le référentiel (seul renseigné depuis la
      // refonte), puis le texte libre historique pour les arbres anciens.
      id: "portGreffe",
      accessorFn: (arbre) => libellePorteGreffe(arbre),
      header: "Porte-greffe",
      meta: { className: "hidden md:table-cell" },
      cell: ({ row, getValue }) => (
        <span className={situationPorteGreffe(row.original) === "identifie" ? undefined : "text-muted-foreground"}>{getValue() as string}</span>
      ),
    },
    {
      accessorKey: "datePlantation",
      header: "Plantation",
      meta: { className: "hidden md:table-cell" },
      cell: ({ getValue }) => {
        const date = getValue() as string | null
        return date ? jourAffiche(date) : "-"
      },
    },
    {
      // Retour utilisateur 2026-07-27 — sans cette colonne, impossible de
      // repérer d'un coup d'œil les arbres non rattachés à une parcelle.
      id: "parcelle",
      accessorFn: (arbre) => arbre.parcelleGeo?.nom ?? null,
      header: "Parcelle",
      meta: { className: "hidden md:table-cell" },
      cell: ({ getValue }) => {
        const nom = getValue() as string | null
        return nom || <span className="text-muted-foreground">—</span>
      },
    },
    {
      accessorKey: "etat",
      header: "État",
      cell: ({ getValue }) => {
        const etat = getValue() as string | null
        if (!etat) return "-"
        return (
          <Badge variant="outline" className={etatColors[etat] || ""}>
            {etat}
          </Badge>
        )
      },
    },
    {
      accessorKey: "productif",
      header: "Productif",
      meta: { className: "hidden md:table-cell" },
      // Bug #13 — On affichait "—" dès que datePlantation manquait, même
      // pour des arbres marqués productif=true par l'utilisateur. C'est
      // la donnée saisie qui prime ; on signale juste les dates futures
      // (arbre pas encore planté) avec un libellé clair.
      cell: ({ row }) => {
        const a = row.original
        if (a.datePlantation) {
          const d = new Date(a.datePlantation)
          if (d.getTime() > Date.now()) {
            return <span className="text-muted-foreground" title="Date de plantation dans le futur">Non (pas planté)</span>
          }
        }
        return a.productif ? "Oui" : "Non"
      },
    },
    {
      id: "calendrier",
      header: "",
      // Sur téléphone, ces mêmes commandes sont repliées sous le nom.
      meta: { className: "hidden md:table-cell" },
      cell: ({ row }) => (
        <ActionsArbre arbre={row.original} onGenererCalendrier={onGenererCalendrier} onDupliquer={onDupliquer} />
      ),
    },
  ]
}

/** Choix du formulaire d'ajout : laisser Gleba trouver la parcelle, ou n'en vouloir aucune. */
const PARCELLE_AUTO = "__auto__"
const SANS_PARCELLE = "__aucune__"
/** Nom de la liste des parcelles dans « Listes non chargées ». */
const PARCELLES = "parcelles"

export function ArbresTab() {
  const devise = useDevise()
  const symbole = devise === null ? "—" : symboleDevise(devise)
  const peutEcrire = usePeutEcrire()
  const router = useRouter()
  const { toast } = useToast()
  const { data: session } = useSession()
  const [data, setData] = React.useState<Arbre[]>([])
  const [isLoading, setIsLoading] = React.useState(true)
  const [selectedType, setSelectedType] = React.useState("all")
  const [selectedEtat, setSelectedEtat] = React.useState("vivant")
  const [showDialog, setShowDialog] = React.useState(false)
  const [arbreToRecalculer, setArbreToRecalculer] = React.useState<Arbre | null>(null)
  const [arbreToDelete, setArbreToDelete] = React.useState<Arbre | null>(null)
  const [especesRef, setEspecesRef] = React.useState<EspeceRef[]>([])
  const [varietesLues, setVarietesLues] = React.useState<VarieteRef[]>([])
  const [fournisseursRef, setFournisseursRef] = React.useState<string[]>([])
  const [parcelles, setParcelles] = React.useState<ParcelleVerger[]>([])
  const [lotsArbres, setLotsArbres] = React.useState<LotArbres[]>([])
  const [nonLus, setNonLus] = React.useState({ arbres: false, lots: false })
  const [closOuverts, setClosOuverts] = React.useState(false)
  const lotsEnPlace = lotsArbres.filter((l) => !l.closLe), lotsClos = lotsArbres.filter((l) => l.closLe)
  // Seuls les champs touchés, par lot : la relecture de la liste (après tout
  // enregistrement) laissait repartir la saisie en cours sur les autres lots.
  const [lotDrafts, setLotDrafts] = React.useState<Record<number, { effectif?: string; parcelleGeoId?: string }>>({})
  const [lotEnCours, setLotEnCours] = React.useState<number | null>(null)
  // Zone climatique de l'utilisateur (référentiel géographique) : sert à
  // avertir quand on plante un fruitier à besoin de froid en climat tropical.
  const [userZone, setUserZone] = React.useState<ZoneClimat | null>(null)
  // PROMPT 10 — porte-greffes filtrés par espèce courante du formulaire
  const [portesGreffeNonLus, setPortesGreffeNonLus] = React.useState(false)
  const [essaiPortesGreffe, setEssaiPortesGreffe] = React.useState(0)
  const [portesGreffeOptions, setPortesGreffeOptions] = React.useState<
    Array<{ id: string; nom: string; vigueur: number; precocite: number }>
  >([])
  // PROMPT 10 — filtres "fiche incomplète"
  const [filtreCompletude, setFiltreCompletude] = React.useState<"all" | "sansPorteGreffe" | "sansGps" | "sansParcelle" | "sansEspece">("all")
  // Retour utilisateur 2026-07-27 — rattachement en masse à une parcelle
  const [bulkParcelleId, setBulkParcelleId] = React.useState("")
  const [bulkSaving, setBulkSaving] = React.useState(false)
  // Feedback LVBB40430 — saisie GPS assistée (géoloc, carte, relevé en série)
  const [mapPickerOpen, setMapPickerOpen] = React.useState(false)
  // File du relevé, dans l'ordre visible de la liste ; `null` = fermé.
  const [releveGps, setReleveGps] = React.useState<Arbre[] | null>(null)
  const [coches, setCoches] = React.useState<Arbre[]>([])
  const [aNumeroter, setANumeroter] = React.useState<Arbre[] | null>(null)
  const [saisonPour, setSaisonPour] = React.useState<number[] | null>(null)
  const [placesVacantes, setPlacesVacantes] = React.useState<PlaceVacante[]>([])
  const [placeReprise, setPlaceReprise] = React.useState<PlaceVacante | null>(null)
  const [newArbreGpsAccuracy, setNewArbreGpsAccuracy] = React.useState<number | null>(null)
  const [newArbre, setNewArbre] = React.useState({
    nom: "",
    type: "fruitier",
    espece: "",
    variete: "",
    fournisseur: "",
    dateAchat: "",
    prixAchat: "",
    datePlantation: "",
    etat: "bon",
    // PROMPT 10 — fiche complète
    porteGreffeId: "",
    envergure: "",
    hauteur: "",
    conduite: "",
    anneeProduction: "",
    rendementMoyen: "",
    pollinisateur: "",
    circonferenceCm: "",
    gpsLat: "",
    gpsLng: "",
    parcelleGeoId: "",
    rang: "",
    place: "",
    modeObtention: null as string | null,
    situationPorteGreffe: null as string | null,
  })
  /** Ce que le formulaire portait avant de reprendre une place vacante : on y revient en y renonçant. */
  const avantReprise = React.useRef<Pick<typeof newArbre, "type" | "espece" | "parcelleGeoId" | "rang" | "place" | "gpsLat" | "gpsLng"> | null>(null)
  // PROMPT 10 — mode batch "N arbres identiques"
  const [batchMode, setBatchMode] = React.useState(false)
  // Espèce affichée quand la variété a été choisie : la changer demande de confirmer la variété.
  const [varieteChoisiePour, setVarieteChoisiePour] = React.useState("")
  const [batchPrefix, setBatchPrefix] = React.useState("")
  const [batchCount, setBatchCount] = React.useState("5")
  const [isSubmitting, setIsSubmitting] = React.useState(false)
  // QA cmsp5gx9u — les refus de validation ne vivaient que dans un toast de
  // 5 s (voire dans une bulle native hors écran) : erreur persistante rendue
  // en role="alert" près du bouton de soumission.
  const [submitError, setSubmitError] = React.useState<string | null>(null)

  // Deux requêtes simultanées (double-clic) peuvent entrelacer le
  // deleteMany/createMany du serveur et dupliquer les opérations.
  const generatingRef = React.useRef<Set<number>>(new Set())
  const handleGenererCalendrier = React.useCallback(async (arbre: Arbre) => {
    if (generatingRef.current.has(arbre.id)) return
    generatingRef.current.add(arbre.id)
    try {
      const resultat = await demanderRecalculCalendrier(arbre.id)
      if (resultat) toast({ title: resultat.titre, description: resultat.description, variant: resultat.refus ? "destructive" : "default" })
    } catch {
      toast({ title: "Erreur", variant: "destructive" })
    } finally {
      generatingRef.current.delete(arbre.id)
    }
  }, [toast])


  // La dernière demande gagne, et un rechargement après une action relit avec
  // les filtres affichés (jamais ceux de la fermeture qui l'a lancé).
  const chargerArbres = React.useCallback(async (estActuelle: () => boolean) => {
    setIsLoading(true)
    try {
      // La liste individuelle est la donnée principale. Une erreur du module
      // optionnel « lots » ne doit jamais vider les arbres déjà chargés.
      const [arbresResult, lotsResult] = await Promise.allSettled([
        fetch(`/api/arbres?etat=${selectedEtat}`).then(async (response) => {
          if (!response.ok) throw new Error(`arbres:${response.status}`)
          return response.json()
        }),
        fetch("/api/arbres/lots").then(async (response) => {
          if (!response.ok) throw new Error(`lots:${response.status}`)
          return response.json()
        }),
      ])

      if (arbresResult.status !== "fulfilled" || !Array.isArray(arbresResult.value)) {
        throw new Error("Impossible de charger les arbres")
      }
      if (!estActuelle()) return
      setData(arbresResult.value)

      // Lots non lus : ils ne disparaissent pas de l'écran comme s'il n'y en
      // avait aucun, et l'inventaire incomplet se dit (fiche du 2026-12-27).
      const lotsLus = lotsResult.status === "fulfilled" && Array.isArray(lotsResult.value)
      if (lotsLus) setLotsArbres(lotsResult.value as LotArbres[])
      setNonLus({ arbres: false, lots: !lotsLus })
    } catch {
      if (!estActuelle()) return
      setData([])
      setNonLus({ arbres: true, lots: false })
    } finally {
      if (estActuelle()) setIsLoading(false)
    }
  }, [selectedEtat])
  const fetchData = useDernierChargeur(chargerArbres)

  const noterSurLot = (onglet: "operations" | "productions", lotId: number) =>
    updateDashboardSearchParams(requeteNoterSurLot(window.location.search, onglet, lotId), "push")

  // Lien vers un lot (« #lot-3 », calendrier et tâches) : sa carte n'existe
  // qu'une fois la liste lue. L'ancre est retirée ensuite, elle suivrait sinon
  // les changements d'onglet.
  React.useEffect(() => {
    if (isLoading || lotsArbres.length === 0 || !/^#lot-\d+$/.test(window.location.hash)) return
    // Un lot clos est dans la liste repliée : la déplier d'abord.
    if (!closOuverts && lotsArbres.some((l) => l.closLe && `#lot-${l.id}` === window.location.hash)) { setClosOuverts(true); return }
    const carte = document.getElementById(window.location.hash.slice(1))
    if (!carte) toast({ variant: "destructive", title: "Lot d’arbres introuvable", description: "Il a peut-être été supprimé." })
    window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}`)
    carte?.scrollIntoView({ block: "center" })
    carte?.focus({ preventScroll: true })
  }, [isLoading, lotsArbres, closOuverts, toast])

  // Retour utilisateur 2026-07-27 — rattacher N arbres sélectionnés à une
  // parcelle en un appel, au lieu de N passages par la fiche arbre.
  const handleBulkParcelle = React.useCallback(
    async (rows: Arbre[], clearSelection: () => void) => {
      if (!bulkParcelleId) return
      setBulkSaving(true)
      try {
        const res = await fetch("/api/arbres/bulk-parcelle", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            arbreIds: rows.map((a) => a.id),
            parcelleGeoId: bulkParcelleId === "__detacher__" ? null : bulkParcelleId,
          }),
        })
        const payload = await res.json().catch(() => ({}))
        if (!res.ok) {
          toast({ title: "Rattachement impossible", description: payload.error, variant: "destructive" })
          return
        }
        const morceaux: string[] = [`${payload.updated} arbre(s) mis à jour`]
        if (payload.conflits?.length) {
          morceaux.push(
            `${payload.conflits.length} refusé(s) : espèce déjà suivie en lot agrégé sur cette parcelle`,
          )
        }
        toast({
          title: bulkParcelleId === "__detacher__" ? "Arbres détachés" : "Arbres rattachés",
          description: [payload.avertissement, morceaux.join(" · ")].filter(Boolean).join(" "),
        })
        clearSelection()
        setBulkParcelleId("")
        fetchData()
      } catch {
        toast({ title: "Erreur", variant: "destructive" })
      } finally {
        setBulkSaving(false)
      }
    },
    [bulkParcelleId, fetchData, toast],
  )

  React.useEffect(() => {
    void fetchData()
  }, [fetchData, chargerArbres])

  const handleDupliquer = React.useCallback(async (arbre: Arbre, nombre: number, recopierAchat: boolean) => {
    try {
      const res = await fetch(`/api/arbres/${arbre.id}/dupliquer`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nombre, recopierAchat }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok) throw new Error(data?.error || "Duplication impossible")
      const noms: string[] = (data?.arbres ?? []).map((a: { nom: string }) => a.nom)
      // Ticket cmvnopnsu — chaque copie reçoit son calendrier d'entretien
      // (`calendriers` renvoyé par la route) : on le dit.
      const calendriers = Number(data?.calendriers) || 0
      const annonceCalendrier =
        calendriers === 0
          ? null
          : calendriers === 1
            ? "Calendrier d'entretien généré."
            : `Calendrier d'entretien généré pour ${calendriers} arbres.`
      const achats = Number(data?.achatsRecopies) || 0
      const annonceAchats =
        achats === 0 ? null : achats === 1 ? "1 dépense d'achat créée" : `${achats} dépenses d'achat créées`
      toast({
        title: noms.length > 1 ? `${noms.length} arbres créés` : "Arbre dupliqué",
        description: [noms.join(", "), annonceCalendrier, annonceAchats].filter(Boolean).join(". "),
      })
      fetchData()
    } catch (e) {
      toast({ title: "Erreur", description: e instanceof Error ? e.message : undefined, variant: "destructive" })
    }
  }, [fetchData, toast])

  const columns = React.useMemo(
    () => makeColumns(setArbreToRecalculer, handleDupliquer),
    [handleDupliquer]
  )

  // Zone climatique effective de l'utilisateur (pour l'avertissement plantation).
  React.useEffect(() => {
    fetch("/api/calendrier-climat")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (d) setUserZone((d.zone ?? null) as ZoneClimat | null) })
      .catch(() => {})
  }, [])

  // Référentiel des arbres et parcelles du formulaire : non lus, ils se disent.
  const lireParcelles = React.useCallback(() => ({
    [PARCELLES]: {
      url: "/api/carte",
      recevoir: (json: unknown) => setParcelles(lignesDe<ParcelleVerger>(json).map((p) => ({ id: p.id, nom: p.nom, usage: p.usage, couches: p.couches ?? [] }))),
    },
  }), [])
  const lectures = useListesDeChoix(React.useCallback(() => lireListesDeChoix({
    "espèces": {
      url: "/api/especes?type=all_arbres&pageSize=500",
      recevoir: (json) => setEspecesRef(lignesDe<EspeceApi>(json).map((e) => ({ id: e.id, nom: e.nom ?? null, userId: e.userId ?? null, type: e.type, zonesAdaptees: e.zonesAdaptees, besoinFroid: e.besoinFroid }))),
    },
    "variétés": {
      url: "/api/varietes?pageSize=1000",
      recevoir: (json) => setVarietesLues(lignesDe<VarieteApi>(json).map((v) => ({ id: v.id, nom: v.nom, especeId: v.especeId }))),
    },
    "fournisseurs": {
      url: "/api/comptabilite/fournisseurs?actif=true",
      recevoir: (json) => setFournisseursRef(lignesDe<{ nom: string }>(json).map((f) => f.nom).filter(Boolean)),
    },
    ...lireParcelles(),
  }), [lireParcelles]))
  const varietesRef = React.useMemo(() => {
    const especes = new Set(especesRef.map((e) => e.id))
    return varietesLues.filter((v) => especes.has(v.especeId))
  }, [varietesLues, especesRef])

  const { nonLues: listesNonLues, reessayer: relireListes } = lectures
  const chargerParcelles = React.useCallback(() => {
    if (listesNonLues.length > 0) relireListes()
    else void lireListesDeChoix(lireParcelles())
  }, [lireParcelles, listesNonLues, relireListes])
  // Un lot exige une parcelle : créée dans un autre onglet, elle est relue au retour.
  React.useEffect(() => {
    if (!showDialog) return
    window.addEventListener("focus", chargerParcelles)
    return () => window.removeEventListener("focus", chargerParcelles)
  }, [showDialog, chargerParcelles])

  const filteredData = React.useMemo(() => {
    let filtered = data
    if (selectedType !== "all") {
      filtered = filtered.filter((a) => a.type === selectedType)
    }
    // PROMPT 10 — filtres complétude
    if (filtreCompletude === "sansPorteGreffe") {
      filtered = filtered.filter((a) => situationPorteGreffe(a) === "a_renseigner")
    } else if (filtreCompletude === "sansGps") {
      filtered = filtered.filter((a) => !aUnePosition(a))
    } else if (filtreCompletude === "sansParcelle") {
      filtered = filtered.filter((a) => !a.parcelleGeoId)
    } else if (filtreCompletude === "sansEspece") {
      filtered = filtered.filter((a) => !a.espece?.trim())
    }
    return filtered
  }, [selectedType, data, filtreCompletude])

  // FB-AJYAIU : lignes que le tableau affiche réellement, recherche comprise.
  // La planche d'étiquettes partait de `filteredData` et imprimait donc tous
  // les arbres de l'onglet, quelle que soit la recherche.
  const [arbresAffiches, setArbresAffiches] = React.useState<Arbre[] | null>(null)

  // QA cmvgddn3l (2026-10-20) — « prunier » en minuscules n'ouvrait que
  // « Aucun » porte-greffe : la liste, les variétés et l'avertissement de zone
  // se résolvaient sur le libellé brut alors que la sauvegarde relie la saisie
  // au catalogue sans tenir compte de la casse ni des accents. Même helper que
  // POST /api/arbres (`choisirEspeceArbre`), une seule clé pour tout le formulaire.
  const especeSaisie = newArbre.espece.trim()
  const especeCle = React.useMemo(() => {
    if (!especeSaisie) return ""
    return choisirEspeceArbre(especeSaisie, especesRef, session?.user?.id ?? "").especeId ?? especeSaisie
  }, [especeSaisie, especesRef, session?.user?.id])

  // PROMPT 10 — Charger les porte-greffes adaptés à l'espèce courante du formulaire.
  // La route résout aussi la saisie (filet pour un référentiel pas encore chargé).
  React.useEffect(() => {
    setPortesGreffeNonLus(false)
    if (!especeCle) {
      setPortesGreffeOptions([])
      return
    }
    // La dernière espèce saisie gagne : les porte-greffes d'une espèce précédente ne s'affichent plus.
    let actif = true
    // Les porte-greffes de l'espèce précédente ne restent pas proposés pendant la lecture.
    setPortesGreffeOptions([])
    lireJson<{ data?: typeof portesGreffeOptions }>(`/api/verger/porte-greffes?especeId=${encodeURIComponent(especeCle)}`)
      .then((d) => { if (actif) setPortesGreffeOptions(d.data || []) })
      .catch(() => { if (actif) setPortesGreffeNonLus(true) })
    return () => { actif = false }
  }, [especeCle, essaiPortesGreffe])

  const especeOptions = React.useMemo(() => {
    // Même table type d'arbre → catégories d'espèce que la fiche arbre : une
    // liane (kiwi, vigne) est proposée sous « Liane fruitière », et toujours
    // sous Fruitier et Petit fruit pour les arbres déjà saisis ainsi.
    const categories = categoriesEspecePourTypeArbre(newArbre.type)
    const refEspeces = categories
      ? especesRef.filter(e => categories.includes(e.type)).map(nomEspeceArbre)
      : especesRef.map(nomEspeceArbre)
    const userEspeces = data.map(a => a.espece).filter(Boolean) as string[]
    const unique = [...new Set([...refEspeces, ...userEspeces])]
    return unique.sort(comparerTexte).map(v => ({ value: v, label: v }))
  }, [data, especesRef, newArbre.type])

  // QA 2026-10-19 — une variété personnelle se propose sous son nom, jamais
  // sous son id technique. Celles du verger se limitent à l'espèce choisie.
  const moi = session?.user?.id ?? ""
  const varietesProposees = React.useMemo(
    () => varietesAProposer({ espece: newArbre.espece, referentiel: varietesRef, arbres: data, especes: especesRef, userId: moi }),
    [newArbre.espece, varietesRef, data, especesRef, moi])
  const varieteOptions = React.useMemo(
    () => [...varietesProposees].sort(comparerTexte).map(v => ({ value: v, label: v })), [varietesProposees])
  const varieteIncertaine = varieteAConfirmer({
    variete: newArbre.variete, choisiePour: varieteChoisiePour, espece: newArbre.espece,
    proposees: varietesProposees, especes: especesRef, userId: moi,
  })

  // Avertissement d'adéquation : l'espèce sélectionnée est-elle peu adaptée à la
  // zone de l'utilisateur ? (ex : fruitier à besoin de froid en climat tropical).
  // Non bloquant — le membre peut planter quand même (microclimat d'altitude…).
  const avertissementZone = React.useMemo(() => {
    if (!especeCle || !userZone) return null
    const ref = especesRef.find(e => e.id === especeCle)
    if (!ref) return null
    const { statut, raison } = adequationEspece({
      zonesAdaptees: ref.zonesAdaptees,
      besoinFroid: ref.besoinFroid,
      userZone,
    })
    return statut === 'peu_adaptee' ? raison : null
  }, [especeCle, especesRef, userZone])

  // QA 2026-10-19 — un kiwi saisi sous « Petit fruit » restait classé ainsi
  // sans que rien ne signale sa catégorie au référentiel (liane fruitière).
  // Seulement entre types fruitiers : un châtaignier planté en forestier ou un
  // cognassier en haie sont des choix délibérés.
  const typeConseille = React.useMemo(() => {
    if (!especeCle || !estTypeArbreFruitier(newArbre.type)) return null
    // Saisie libre comprise (« kiwi ») : clé résolue comme le rattachement au
    // catalogue côté serveur (casse, accents et tirets ignorés).
    const ref = especesRef.find(e => e.id === especeCle)
    const conseille = typeArbrePourCategorieEspece(ref?.type)
    return conseille && conseille !== newArbre.type ? conseille : null
  }, [especeCle, newArbre.type, especesRef])

  const fournisseurOptions = React.useMemo(() => {
    const userFournisseurs = data.map((a) => a.fournisseur).filter(Boolean) as string[]
    const unique = [...new Set([...fournisseursRef, ...userFournisseurs])]
    return unique.sort(comparerTexte).map(v => ({ value: v, label: v }))
  }, [data, fournisseursRef])

  // Feedback LVBB40430 — arbres déjà géolocalisés : repères bleus du sélecteur carte
  const arbresAvecGps = React.useMemo(
    () =>
      data
        .filter((a) => a.gpsLat != null && a.gpsLng != null)
        .map((a) => ({ lat: a.gpsLat as number, lng: a.gpsLng as number, label: a.nom })),
    [data]
  )

  // La position a pu rattacher l'arbre à une parcelle : la ligne et le compteur
  // « Sans parcelle » prennent la fiche enregistrée, pas la seule position.
  const handleGpsSaved = React.useCallback((arbreId: number, fiche: FicheReleve) => {
    setData((prev) => prev.map((a) => (a.id === arbreId ? { ...a, ...fiche } : a)))
  }, [])

  const resetForm = () => {
    setNewArbre({
      nom: "",
      type: "fruitier",
      espece: "",
      variete: "",
      fournisseur: "",
      dateAchat: "",
      prixAchat: "",
      datePlantation: "",
      etat: "bon",
      porteGreffeId: "",
      envergure: "",
      hauteur: "",
      conduite: "",
      anneeProduction: "",
      rendementMoyen: "",
      pollinisateur: "",
      circonferenceCm: "",
      gpsLat: "",
      gpsLng: "",
      parcelleGeoId: "",
      rang: "",
      place: "",
      modeObtention: null,
      situationPorteGreffe: null,
    })
    setPlaceReprise(null)
    avantReprise.current = null
    setBatchMode(false)
    setVarieteChoisiePour("")
    setBatchPrefix("")
    setBatchCount("5")
    setNewArbreGpsAccuracy(null)
  }

  // Porte-greffe, conduite et pollinisateur ne se saisissent que pour un fruitier,
  // et le porte-greffe est celui de l'espèce choisie : une saisie que le
  // formulaire n'affiche plus (type ou espèce corrigés) ne part pas.
  const estFruitier = estTypeArbreFruitier(newArbre.type)
  const porteGreffeChoisi = estFruitier ? portesGreffeOptions.find((pg) => pg.id === newArbre.porteGreffeId) : undefined
  const conduiteChoisie = estFruitier ? newArbre.conduite : ""

  // Un lot n'a pas de colonnes pour le porte-greffe ni l'achat : ce qui a été
  // saisi est gardé dans sa note, au lieu d'être perdu sans message.
  const notesDuLot = (): string | null => {
    const lignes = [
      porteGreffeChoisi ? `Porte-greffe : ${porteGreffeChoisi.nom}` : null,
      conduiteChoisie ? `Conduite : ${conduiteChoisie}` : null,
      newArbre.fournisseur ? `Fournisseur : ${newArbre.fournisseur}` : null,
      newArbre.dateAchat ? `Acheté le ${jourAffiche(newArbre.dateAchat)}` : null,
      newArbre.prixAchat ? `Prix d'achat : ${formatNombre(Number(newArbre.prixAchat), 2)}` : null,
    ].filter(Boolean)
    return lignes.length > 0 ? lignes.join(" · ") : null
  }

  const parcelleChoisie = newArbre.parcelleGeoId === SANS_PARCELLE ? "" : newArbre.parcelleGeoId

  const buildArbrePayload = (overrideNom?: string, overrideDatePlantation?: string, overrideDateAchat?: string) => ({
    nom: overrideNom ?? newArbre.nom,
    type: newArbre.type,
    espece: newArbre.espece || null,
    variete: newArbre.variete || null,
    fournisseur: newArbre.fournisseur || null,
    dateAchat: overrideDateAchat || newArbre.dateAchat || null,
    prixAchat: newArbre.prixAchat || null,
    datePlantation: overrideDatePlantation || newArbre.datePlantation || null,
    etat: newArbre.etat,
    // PROMPT 10
    porteGreffeId: porteGreffeChoisi?.id ?? null,
    envergure: newArbre.envergure ? parseFloat(newArbre.envergure) : null,
    hauteur: newArbre.hauteur ? parseFloat(newArbre.hauteur) : null,
    formeTaille: conduiteChoisie || null,
    anneeProduction: newArbre.anneeProduction ? parseInt(newArbre.anneeProduction) : null,
    rendementMoyen: newArbre.rendementMoyen ? parseFloat(newArbre.rendementMoyen) : null,
    pollinisateur: (estFruitier && newArbre.pollinisateur) || null,
    circonferenceCm: newArbre.circonferenceCm ? parseFloat(newArbre.circonferenceCm) : null,
    gpsLat: newArbre.gpsLat ? parseFloat(newArbre.gpsLat) : null,
    gpsLng: newArbre.gpsLng ? parseFloat(newArbre.gpsLng) : null,
    parcelleGeoId: parcelleChoisie || null,
    rang: newArbre.rang.trim() || null,
    place: newArbre.place || null,
    modeObtention: newArbre.modeObtention,
    situationPorteGreffe: porteGreffeChoisi ? null : newArbre.situationPorteGreffe,
    // Le remplaçant prend le point du plan de l'arbre qui était là, rien d'autre ; sauf si sa place a été changée depuis.
    ...(placeReprise && clePlace(placeReprise) === clePlace({ parcelleGeoId: parcelleChoisie || null, rang: newArbre.rang, place: Number(newArbre.place) || null }) ? { posX: placeReprise.posX, posY: placeReprise.posY } : {}),
    // « Aucune parcelle » choisi exprès : le serveur n'en attribue pas une à la place.
    ...(newArbre.parcelleGeoId === SANS_PARCELLE ? { sansParcelle: true } : {}),
  })

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    // Un double-clic sur « Ajouter l'arbre » envoyait deux POST et créait
    // deux arbres identiques (constaté en prod le 2026-08-10).
    if (isSubmitting) return
    // Hauteur négative, première production en 2150 : le champ fautif le dit
    // avant toute création, prix d'un lot compris (il part dans sa note).
    if (saisieInvalide(e.currentTarget as HTMLFormElement)) return
    // Source de secours : certains navigateurs/agents remplissent
    // `input[type=date]` juste avant le submit, alors que la mise à jour React
    // contrôlée n'est pas encore visible dans la closure courante.
    // Ticket cmsoeu32c — même traitement pour TOUS les input[type=date] du
    // formulaire : la date d'achat, sans `name`, partait vide à la création.
    const formData = new FormData(e.currentTarget as HTMLFormElement)
    const datePlantation =
      String(formData.get("datePlantation") || "").trim() || newArbre.datePlantation
    const dateAchat =
      String(formData.get("dateAchat") || "").trim() || newArbre.dateAchat
    setSubmitError(null)
    const nom = String(formData.get("nom") || "").trim() || newArbre.nom.trim()
    if (!nom && !batchMode) {
      setSubmitError("Le nom est requis.")
      toast({ title: "Le nom est requis", variant: "destructive" })
      return
    }
    // Bug #2 — Date plantation requise (audit Marc 2026-05-14 : sans elle,
    // le calendrier d'entretien, la pyramide d'âge et les aides PCAE/HVE
    // ne fonctionnent pas).
    if (!datePlantation) {
      setSubmitError("Date de plantation requise : elle conditionne le calendrier d'entretien et les calculs d'âge.")
      toast({
        title: "Date de plantation requise",
        description: "Renseignez la date de plantation pour activer le calendrier d'entretien et les calculs d'âge.",
        variant: "destructive",
      })
      return
    }
    // Friction du 2026-08-12 — Espèce requise, même motif que la date de
    // plantation : sans elle, pas de calendrier d'entretien, pas d'âge
    // d'entrée en production (l'arbre sortait « Productif » le jour de sa
    // plantation) et pas de contrôle d'adéquation au climat. Le lot agrégé
    // l'exigeait déjà côté serveur, l'arbre individuel non.
    if (!newArbre.espece.trim()) {
      setSubmitError("Espèce requise : elle conditionne le calendrier d'entretien, l'âge d'entrée en production et l'adéquation au climat.")
      toast({
        title: "Espèce requise",
        description: "Renseignez l'espèce pour générer le calendrier d'entretien et situer l'entrée en production.",
        variant: "destructive",
      })
      return
    }
    if (varieteIncertaine) {
      const message = `Gardez ou retirez la variété « ${newArbre.variete} » : elle a été choisie pour ${varieteChoisiePour}.`
      setSubmitError(message)
      toast({ title: "Variété à confirmer", description: message, variant: "destructive" })
      return
    }
    if (batchMode) {
      const n = Number(batchCount)
      const manque = !batchPrefix.trim()
        ? "Le nom du lot est requis."
        : !Number.isInteger(n) || n < 1 || n > 200
          ? "Le nombre d'arbres du lot doit être compris entre 1 et 200."
          : !parcelleChoisie
            ? "Choisissez la parcelle du verger : un lot est toujours rattaché à une parcelle."
            : null
      if (manque) {
        setSubmitError(manque)
        toast({ title: "Lot incomplet", description: manque, variant: "destructive" })
        return
      }
    }

    setIsSubmitting(true)
    try {
      if (batchMode) {
        const n = parseInt(batchCount)
        const res = await fetch("/api/arbres/lots", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ nom: batchPrefix.trim(), espece: newArbre.espece, variete: newArbre.variete, effectif: n, parcelleGeoId: parcelleChoisie, datePlantation, notes: notesDuLot() }),
        })
        const payload = await res.json().catch(() => ({}))
        if (!res.ok) {
          setSubmitError(payload.error || "Création du lot impossible.")
          toast({ title: "Création du lot impossible", description: payload.error, variant: "destructive" })
          return
        }
        setShowDialog(false)
        resetForm()
        toast({ title: `Lot agrégé créé — ${n} arbres`, description: "Aucune fiche d’arbre individuelle n’a été générée." })
        fetchData()
        return
      }

      const res = await fetch("/api/arbres", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(buildArbrePayload(nom, datePlantation, dateAchat)),
      })

      if (res.ok) {
        const created = await res.json()
        setShowDialog(false)
        resetForm()
        toast({
          title: created.calendrierGenere ? `Arbre ajouté — calendrier d'entretien généré pour ${created.espece ?? newArbre.espece}` : "Arbre ajouté",
          description: [
            created.especeHorsCatalogue
              ? `« ${created.espece} » n'est pas au catalogue : pas de calendrier d'entretien ni de contrôle climatique automatiques.`
              : null,
            created.parcelleAttribueeAuto ? "Rattaché à votre parcelle." : null,
            created.avertissementPlace,
          ].filter(Boolean).join(" ") || undefined,
        })
        fetchData()
      } else {
        const error = await res.json().catch(() => ({}))
        setSubmitError(error.error || "Ajout impossible.")
        toast({ title: "Erreur", description: error.error, variant: "destructive" })
      }
    } catch {
      setSubmitError("Ajout impossible : erreur réseau.")
      toast({ title: "Erreur", variant: "destructive" })
    } finally {
      setIsSubmitting(false)
    }
  }

  // Le formulaire au moment du geste : « Replanter ici » y écrit après une lecture, pendant laquelle la saisie a pu commencer.
  const formulaire = React.useRef(newArbre)
  formulaire.current = newArbre
  // L'espèce de l'arbre remplacé se propose ; choisie à la main, elle reste.
  const especeProposee = (saisie: typeof newArbre) => !saisie.espece || (placeReprise !== null && avantReprise.current?.espece === "" && saisie.espece === placeReprise.espece)
  const reprendrePlace = (place: PlaceVacante) => {
    const saisie = formulaire.current
    const { type, espece, parcelleGeoId, rang, place: numero, gpsLat, gpsLng } = saisie
    avantReprise.current ??= { type, espece, parcelleGeoId, rang, place: numero, gpsLat, gpsLng }
    setPlaceReprise(place)
    setNewArbre({ ...saisie, ...(especeProposee(saisie) ? { type: place.type, espece: place.espece ?? "" } : {}), ...lieuDeLaPlace(place) })
  }
  const renoncerAlaPlace = () => {
    const avant = avantReprise.current
    const especeDonnee = especeProposee(newArbre)
    avantReprise.current = null
    setPlaceReprise(null)
    if (!avant || !placeReprise) return
    // Corrigé depuis la reprise (parcelle, repère, position relevée), un lieu reste celui de la personne.
    const donne = lieuDeLaPlace(placeReprise)
    const rendus = ([["parcelleGeoId"], ["rang", "place"], ["gpsLat", "gpsLng"]] as const)
      .flatMap((lieu) => (lieu.every((champ) => newArbre[champ] === donne[champ]) ? lieu.map((champ) => [champ, avant[champ]]) : []))
    setNewArbre({ ...newArbre, ...Object.fromEntries(rendus), ...(especeDonnee ? { type: avant.type, espece: avant.espece } : {}) })
  }

  // Places à replanter : relues à chaque ouverture du formulaire.
  const lecturePlaces = useListesDeChoix(React.useCallback((encoreUtile) => {
    if (!showDialog) return Promise.resolve([])
    // Celles de l'ouverture d'avant ont pu être replantées depuis.
    setPlacesVacantes([])
    return lireListesDeChoix({ "places vacantes": { url: "/api/arbres/places-vacantes", recevoir: (json) => setPlacesVacantes(lignesDe<PlaceVacante>(json)) } }, encoreUtile)
  }, [showDialog]))

  const droitActuel = React.useRef(peutEcrire)
  droitActuel.current = peutEcrire
  // « Replanter ici » depuis la fiche d'un arbre mort : sa place est reprise d'office.
  React.useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const demande = params.get("replanter")
    if (demande === null) return
    params.delete("replanter")
    updateDashboardSearchParams(params, "replace")
    fetch("/api/arbres/places-vacantes")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((lues: PlaceVacante[]) => {
        if (!droitActuel.current) return
        const place = lues.find((p) => p.anciens.includes(Number(demande)))
        if (place) {
          reprendrePlace(place)
          setShowDialog(true)
        } else toast({ variant: "destructive", title: "Cette place n’est plus vacante", description: "Un arbre vivant l’occupe déjà, ou son repère a changé." })
      })
      .catch(() => toast({ variant: "destructive", title: "Place non lue", description: "Réessayez depuis la fiche de l’arbre." }))
    // Une seule fois, à l'ouverture de l'onglet.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const parcellesVerger = parcelles.filter(estParcelleVerger)
  const champParcelle = (
    <div className="space-y-2 rounded-lg border border-emerald-200 bg-emerald-50/60 p-3">
      <Label htmlFor="arbre-parcelle">{batchMode ? "Parcelle du verger *" : "Parcelle du verger (optionnel)"}</Label>
      <Select
        value={batchMode ? parcelleChoisie : newArbre.parcelleGeoId || PARCELLE_AUTO}
        onValueChange={(v) => setNewArbre((current) => ({ ...current, parcelleGeoId: v === PARCELLE_AUTO ? "" : v }))}
      >
        <SelectTrigger id="arbre-parcelle"><SelectValue placeholder={batchMode ? "Choisir une parcelle" : "Aucune parcelle"} /></SelectTrigger>
        <SelectContent>
          {!batchMode && <SelectItem value={PARCELLE_AUTO}>Automatique (position GPS, sinon votre seule parcelle)</SelectItem>}
          {!batchMode && <SelectItem value={SANS_PARCELLE}>Aucune parcelle</SelectItem>}
          {parcellesVerger.map((p) => (
            <SelectItem key={p.id} value={p.id}>
              {p.nom}{p.usage ? ` — ${p.usage}` : ""}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {batchMode && parcellesVerger.length === 0 && !lectures.enCours && !(parcelles.length === 0 && lectures.nonLues.includes(PARCELLES)) && (
        <p className="text-xs text-amber-900">
          Aucune de vos parcelles n&apos;est classée Verger.{" "}
          <Link href="/parcelles" target="_blank" className="font-medium underline underline-offset-2">Créer ou classer une parcelle</Link>
          {" "}dans un nouvel onglet : elle apparaîtra ici à votre retour.
        </p>
      )}
    </div>
  )

  return (
    <div className="space-y-4">
      <Tabs value={selectedType} onValueChange={setSelectedType}>
        <TabsList className="flex-wrap h-auto gap-1">
          {TYPES_ARBRES.map(({ value, label, icon: Icon }) => (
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

      <div className="flex items-center gap-2">
        <Label htmlFor="inventaire-arbres">Inventaire</Label>
        <Select value={selectedEtat} onValueChange={setSelectedEtat}>
          <SelectTrigger id="inventaire-arbres" className="w-[210px]">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="vivant">Arbres vivants</SelectItem>
            <SelectItem value="mort">Arbres morts (historique)</SelectItem>
            <SelectItem value="all">Tous les arbres</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {/* PROMPT 10 — Filtres complétude */}
      <div className="flex items-center gap-2 flex-wrap">
        <span className="text-xs text-muted-foreground">Complétude :</span>
        <Button
          variant={filtreCompletude === "all" ? "default" : "outline"}
          size="sm"
          onClick={() => setFiltreCompletude("all")}
        >
          Tous
        </Button>
        <Button
          variant={filtreCompletude === "sansPorteGreffe" ? "default" : "outline"}
          size="sm"
          onClick={() => setFiltreCompletude("sansPorteGreffe")}
        >
          Porte-greffe à renseigner
        </Button>
        <Button
          variant={filtreCompletude === "sansGps" ? "default" : "outline"}
          size="sm"
          onClick={() => setFiltreCompletude("sansGps")}
        >
          Sans GPS
        </Button>
        {/* Retour utilisateur 2026-07-27 — repérer les arbres orphelins, puis
            les rattacher en masse via la sélection multiple du tableau. */}
        <Button
          variant={filtreCompletude === "sansParcelle" ? "default" : "outline"}
          size="sm"
          onClick={() => setFiltreCompletude("sansParcelle")}
        >
          Sans parcelle{(() => {
            const n = data.filter((a) => !a.parcelleGeoId).length
            return n > 0 ? ` (${n})` : ""
          })()}
        </Button>
        {/* Friction du 2026-08-12 — l'espèce est désormais requise à la
            création, mais les arbres saisis avant restent muets (pas de
            calendrier d'entretien). Ce filtre n'apparaît que s'il en reste :
            c'est le seul moyen pour l'utilisateur de les retrouver. */}
        {(() => {
          const n = data.filter((a) => !a.espece?.trim()).length
          if (n === 0) return null
          return (
            <Button
              variant={filtreCompletude === "sansEspece" ? "default" : "outline"}
              size="sm"
              onClick={() => setFiltreCompletude("sansEspece")}
            >
              Sans espèce ({n})
            </Button>
          )
        })()}
      </div>

      <div className="flex flex-wrap items-start justify-between gap-2">
        {/* Relevé GPS (feedback LVBB40430) et étiquettes : sur les arbres cochés
            ou affichés, dans l'ordre visible de la liste. */}
        <ActionsListeArbres
          coches={coches}
          affiches={arbresAffiches ?? filteredData}
          enChargement={isLoading}
          peutEcrire={peutEcrire}
          onReleve={setReleveGps}
        />
        {peutEcrire && (
          <Button variant="outline" size="sm" className="min-h-11 sm:min-h-9" onClick={() => setSaisonPour(coches.map((a) => a.id))}>
            <CalendarRange className="mr-1 h-4 w-4" aria-hidden="true" />
            Préparer la saison
          </Button>
        )}
      </div>

      {(nonLus.arbres || nonLus.lots) && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          <p>{nonLus.arbres
            ? "Vos arbres n’ont pas pu être lus."
            : "Vos lots d’arbres n’ont pas pu être relus : l’inventaire ci-dessous peut être incomplet."}</p>
          <Button type="button" size="sm" variant="outline" className="min-h-11 bg-white" disabled={isLoading} onClick={() => void fetchData()}>Réessayer</Button>
        </div>
      )}
      <DataTable
        columns={columns}
        data={filteredData}
        getRowId={(arbre) => String(arbre.id)}
        isLoading={isLoading}
        onFilteredRowsChange={setArbresAffiches}
        onSelectionChange={setCoches}
        showPagination={true}
        pageSize={50}
        // QA cmsp5yry4 — largeur forcée seulement à partir de md : en mobile les
        // colonnes secondaires sont masquées, la liste doit tenir dans l'écran.
        tableClassName="md:min-w-[985px]"
        onAdd={() => {
          setSubmitError(null)
          setShowDialog(true)
        }}
        onRefresh={fetchData}
        onRowClick={(row) => router.push(`/verger/${row.id}`)}
        onRowEdit={(row) => router.push(`/verger/${row.id}`)}
        onRowDelete={(row) => setArbreToDelete(row)}
        searchPlaceholder="Rechercher un arbre..."
        emptyMessage={nonLus.arbres ? "Liste des arbres non lue." : "Aucun arbre trouvé."}
        enableRowSelection
        bulkActions={(rows, clearSelection) => (
          <div className="flex flex-wrap items-center gap-2">
            <Select value={bulkParcelleId} onValueChange={setBulkParcelleId}>
              <SelectTrigger className="h-8 w-[240px]" aria-label="Parcelle de rattachement">
                <SelectValue placeholder="Choisir une parcelle…" />
              </SelectTrigger>
              <SelectContent>
                {/* Toutes les parcelles sont proposées : une parcelle sans la
                    couche VERGER reste rattachable (signalée « hors verger »),
                    sinon les utilisateurs qui en ont le plus besoin ne voient
                    aucune option (cause racine du blocage utilisateur). */}
                {parcelles.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.nom}{!estParcelleVerger(p) ? " (hors verger)" : ""}
                  </SelectItem>
                ))}
                <SelectItem value="__detacher__">Aucune parcelle (détacher)</SelectItem>
              </SelectContent>
            </Select>
            <Button
              size="sm"
              disabled={!peutEcrire || !bulkParcelleId || bulkSaving}
              onClick={() => handleBulkParcelle(rows, clearSelection)}
            >
              {bulkSaving ? "Rattachement…" : "Rattacher"}
            </Button>
            <Button size="sm" variant="outline" disabled={!peutEcrire} onClick={() => setANumeroter(rows)}>
              <ListOrdered className="mr-1 h-4 w-4" aria-hidden="true" />
              Numéroter le rang
            </Button>
          </div>
        )}
      />

      {lotsArbres.length > 0 && (
        <section className="space-y-3 rounded-xl border border-emerald-200 bg-emerald-50/40 p-4" aria-label="Lots d’arbres agrégés">
          <div><h3 className="font-semibold text-emerald-950">Lots agrégés</h3><p className="text-xs text-emerald-800">Effectifs suivis sans créer de fiches individuelles. Travaux et récoltes se notent en une fois, sur tout le lot ou une partie.</p></div>
          <div className="grid gap-3 md:grid-cols-2">
            {lotsEnPlace.map((lot) => {
              const saisie = lotDrafts[lot.id] ?? {}
              const draft = { effectif: saisie.effectif ?? String(lot.effectif), parcelleGeoId: saisie.parcelleGeoId ?? lot.parcelleGeoId }
              const noter = (champs: { effectif?: string; parcelleGeoId?: string }) => setLotDrafts((all) => ({ ...all, [lot.id]: { ...all[lot.id], ...champs } }))
              const modifie = draft.effectif !== String(lot.effectif) || draft.parcelleGeoId !== lot.parcelleGeoId
              return <div key={lot.id} id={`lot-${lot.id}`} tabIndex={-1} className="scroll-mt-24 space-y-2 rounded-lg border bg-white p-3 focus:border-sauge focus:outline-none focus:ring-1 focus:ring-sauge">
                <p className="font-medium">{lot.nom} · {lot.espece}{lot.variete ? ` ${lot.variete}` : ""}</p>
                {/* Un lot reçoit travaux et récoltes comme un arbre, en une seule ligne (fiche du 2026-12-27). */}
                {peutEcrire && <div className="flex flex-wrap gap-2">
                  <Button size="sm" className="min-h-11" aria-label={`Noter une récolte sur le lot ${lot.nom}`} onClick={() => noterSurLot("productions", lot.id)}><Apple className="mr-1 h-4 w-4" aria-hidden="true" />Noter une récolte</Button>
                  <Button size="sm" variant="outline" className="min-h-11" aria-label={`Noter un travail sur le lot ${lot.nom}`} onClick={() => noterSurLot("operations", lot.id)}><Wrench className="mr-1 h-4 w-4" aria-hidden="true" />Noter un travail</Button>
                </div>}
                {lot.notes && <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{lot.notes}</p>}
                {lot.bilan && lot.bilan.depart !== lot.bilan.solde && <p className="text-xs text-muted-foreground">{phraseBilanLot(lot.bilan)}</p>}
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <ChampNombre entier aria-label={`Effectif ${lot.nom}`} disabled={!peutEcrire} min="1" step="1" value={draft.effectif} onChange={(e) => noter({ effectif: e.target.value })} />
                  <Select value={draft.parcelleGeoId} disabled={!peutEcrire} onValueChange={(value) => noter({ parcelleGeoId: value })}>
                    <SelectTrigger aria-label={`Parcelle de ${lot.nom}`}><SelectValue /></SelectTrigger>
                    <SelectContent>{parcelles.filter(estParcelleVerger).map((p) => <SelectItem key={p.id} value={p.id}>{p.nom}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
                {modifie && <p className="text-xs text-amber-800">Modifications non enregistrées.</p>}
                <div className="flex flex-wrap items-center justify-between gap-2">
                <Button size="sm" variant="outline" className="min-h-11" aria-label={`Enregistrer le lot ${lot.nom}`} disabled={!peutEcrire || lotEnCours !== null} onClick={async () => {
                  setLotEnCours(lot.id)
                  try {
                    // Seuls les champs changés partent : l'autre garde sa valeur en base,
                    // même modifiée ailleurs entre-temps.
                    const corps = {
                      id: lot.id,
                      ...(draft.effectif !== String(lot.effectif) ? { effectif: Number(draft.effectif), effectifVu: lot.effectif } : {}),
                      ...(draft.parcelleGeoId !== lot.parcelleGeoId ? { parcelleGeoId: draft.parcelleGeoId } : {}),
                    }
                    if (Object.keys(corps).length === 1) { toast({ title: "Aucune modification à enregistrer" }); return }
                    const res = await fetch("/api/arbres/lots", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corps) })
                    const payload = await res.json().catch(() => ({}))
                    if (!res.ok) { toast({ title: "Modification impossible", description: payload.error, variant: "destructive" }); return }
                    await fetchData()
                    setLotDrafts((all) => Object.fromEntries(Object.entries(all).filter(([id]) => Number(id) !== lot.id)))
                    toast({ title: "Lot mis à jour" })
                  } catch {
                    toast({ title: "Modification impossible", description: "Vérifiez votre connexion puis réessayez. Votre saisie est conservée.", variant: "destructive" })
                  } finally { setLotEnCours(null) }
                }}>{lotEnCours === lot.id ? "Enregistrement…" : "Enregistrer le lot"}</Button>
                <SuiviLot lot={lot} peutEcrire={peutEcrire} onFait={() => fetchData()} />
                {peutEcrire && <CloreLot lot={lot} onFait={() => fetchData()} />}
                </div>
              </div>
            })}
          </div>
          <LotsClos lots={lotsClos} peutEcrire={peutEcrire} ouvert={closOuverts} onOuvert={setClosOuverts} onFait={() => fetchData()} />
        </section>
      )}

      <ConfirmDialog
        open={arbreToRecalculer !== null}
        onOpenChange={(open) => { if (!open) setArbreToRecalculer(null) }}
        title="Recalculer le calendrier d'entretien ?"
        description={`Le calendrier de ${arbreToRecalculer?.nom ?? "cet arbre"} sera recalculé. Les opérations automatiques à faire seront mises à jour et gardent les coûts saisis ; les opérations réalisées ou abandonnées seront conservées.`}
        confirmLabel="Recalculer"
        variant="warning"
        // Pas d'attente : une seconde question (coûts perdus) ne s'empile pas sur celle-ci.
        onConfirm={() => { if (arbreToRecalculer) void handleGenererCalendrier(arbreToRecalculer) }}
      />

      {/* Confirmation suppression avec dépendances + alternative d'archivage
          (bug feedback testeur 2026-05-25 cmplk9y7q — la suppression cascade
          des récoltes/traitements casse la traçabilité Bio/HVE). */}
      <DeleteConfirmDialog
        open={arbreToDelete !== null}
        onOpenChange={(open) => !open && setArbreToDelete(null)}
        entityLabel={arbreToDelete ? `l'arbre "${arbreToDelete.nom}"` : ""}
        warning={avertissementSuppressionArbre(arbreToDelete)}
        onConfirm={async () => {
          if (!arbreToDelete) return
          try {
            const res = await fetch(`/api/arbres/${arbreToDelete.id}`, { method: "DELETE" })
            if (!res.ok) {
              const payload = await res.json().catch(() => null)
              toast({ variant: "destructive", title: "Suppression refusée",
                description: typeof payload?.error === "string" ? payload.error : "La suppression n’a pas pu être effectuée." })
              return
            }
            toast({ title: "Arbre supprimé" })
            fetchData()
          } catch {
            toast({ variant: "destructive", title: "Erreur lors de la suppression" })
          }
        }}
        onArchive={async () => {
          if (!arbreToDelete) return
          try {
            const res = await fetch(`/api/arbres/${arbreToDelete.id}`, {
              method: "PUT",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ etat: "mort" }),
            })
            if (!res.ok) throw new Error("archive failed")
            toast({
              title: "Arbre archivé",
              description: "Récoltes, opérations et observations conservées.",
            })
            fetchData()
          } catch {
            toast({ variant: "destructive", title: "Erreur d'archivage" })
          }
        }}
      />

      {/* Dialog nouvel arbre */}
      <Dialog open={showDialog} onOpenChange={setShowDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Ajouter un arbre</DialogTitle>
          </DialogHeader>
          {/* noValidate : la validation native bloquait le submit sans message
              visible (bulle hors écran dans le dialog scrollable), rendant
              « Ajouter l'arbre » muet (QA cmsp5gx9u). handleSubmit valide et
              affiche l'erreur. Même traitement qu'AnimauxTab. */}
          <form onSubmit={handleSubmit} noValidate onChange={() => setSubmitError(null)} className="space-y-4">
            <ListesNonLues listes={lectures} suite="L’espèce et la variété peuvent s’écrire à la main." />
            <fieldset>
              <legend className="mb-1.5 text-sm font-medium">Que voulez-vous suivre ?</legend>
              <div className="grid grid-cols-2 gap-2">
                {([
                  [false, "Un arbre", "Une fiche, son calendrier et ses récoltes"],
                  [true, "Un lot d'arbres identiques", "Une seule ligne, avec le nombre d'arbres"],
                ] as const).map(([lot, titre, aide]) => (
                  <label
                    key={titre}
                    className={`flex cursor-pointer items-start gap-2 rounded-lg border p-3 text-sm has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring ${batchMode === lot ? "border-lime-600 bg-lime-50" : "border-slate-200"}`}
                  >
                    <input
                      type="radio"
                      name="suivi"
                      checked={batchMode === lot}
                      onChange={() => setBatchMode(lot)}
                      className="mt-0.5 h-4 w-4 shrink-0 accent-lime-700"
                    />
                    <span>
                      <span className="font-medium">{titre}</span>
                      <span className="mt-0.5 block text-xs text-muted-foreground">{aide}</span>
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
            {batchMode ? (
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <Label htmlFor="lot-nom">Nom du lot *</Label>
                  <Input
                    id="lot-nom"
                    value={batchPrefix}
                    onChange={(e) => setBatchPrefix(e.target.value)}
                    placeholder="Ex : Haie de pommiers"
                  />
                </div>
                <div>
                  <Label htmlFor="lot-effectif">Nombre d&apos;arbres *</Label>
                  <ChampNombre entier
                    id="lot-effectif"
                    min="1" max="200"
                    value={batchCount}
                    onChange={(e) => setBatchCount(e.target.value)}
                  />
                </div>
              </div>
            ) : (
              <div>
                <Label htmlFor="arbre-nom">Nom *</Label>
                <Input
                  id="arbre-nom"
                  name="nom"
                  value={newArbre.nom}
                  onChange={(e) => {
                    const value = e.currentTarget.value
                    setNewArbre((current) => ({ ...current, nom: value }))
                  }}
                  placeholder="Ex: Pommier du verger nord"
                />
              </div>
            )}
            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label htmlFor="arbre-type">Type *</Label>
                <Select
                  value={newArbre.type}
                  onValueChange={(v) => setNewArbre((current) => ({ ...current, type: v }))}
                >
                  <SelectTrigger id="arbre-type">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {TYPES_ARBRE.map((t) => (
                      <SelectItem key={t.value} value={t.value}>
                        {t.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {!batchMode && (
                <div>
                  <Label htmlFor="arbre-etat">État</Label>
                  <Select
                    value={newArbre.etat}
                    onValueChange={(v) => setNewArbre((current) => ({ ...current, etat: v }))}
                  >
                    <SelectTrigger id="arbre-etat">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {ETATS_ARBRE.map((e) => (
                        <SelectItem key={e.value} value={e.value}>
                          {e.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label htmlFor="arbre-espece">Espèce *</Label>
                <Combobox
                  id="arbre-espece"
                  value={newArbre.espece}
                  onValueChange={(v) => setNewArbre((current) => ({ ...current, espece: v }))}
                  options={especeOptions}
                  placeholder="Ex : Pommier, Chêne…"
                />
                {typeConseille && (
                  <p className="mt-1.5 text-xs text-muted-foreground">
                    Au référentiel, {newArbre.espece} est classé « {libelleTypeArbre(typeConseille)} ».{" "}
                    <button
                      type="button"
                      className="underline text-lime-700 hover:text-lime-800"
                      onClick={() => setNewArbre((current) => ({ ...current, type: typeConseille ?? current.type }))}
                    >
                      Classer en {libelleTypeArbre(typeConseille)}
                    </button>
                  </p>
                )}
                {avertissementZone && (
                  <p className="mt-1.5 flex items-start gap-1.5 text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-md px-2 py-1.5">
                    <Snowflake className="h-3.5 w-3.5 mt-0.5 flex-shrink-0 text-amber-500" />
                    <span>Peu adaptée à votre zone : {avertissementZone}. Vous pouvez planter quand même (microclimat, altitude…).</span>
                  </p>
                )}
              </div>
              <div>
                <Label htmlFor="arbre-variete">Variété</Label>
                <Combobox
                  id="arbre-variete"
                  value={newArbre.variete}
                  onValueChange={(v) => {
                    setNewArbre((current) => ({ ...current, variete: v }))
                    setVarieteChoisiePour(newArbre.espece)
                  }}
                  options={varieteOptions}
                  placeholder="Ex: Golden, Sessile..."
                />
                {varieteIncertaine && (
                  <VarieteAConfirmer
                    variete={newArbre.variete}
                    choisiePour={varieteChoisiePour}
                    espece={newArbre.espece}
                    onGarder={() => setVarieteChoisiePour(newArbre.espece)}
                    onRetirer={() => setNewArbre((current) => ({ ...current, variete: "" }))}
                  />
                )}
              </div>
            </div>
            {batchMode && champParcelle}
            <div>
              <Label htmlFor="arbre-date-plantation">Date de plantation *</Label>
              <Input
                id="arbre-date-plantation"
                type="date"
                name="datePlantation"
                required
                value={newArbre.datePlantation}
                onChange={(e) => {
                  const value = e.currentTarget.value
                  setNewArbre((current) => ({ ...current, datePlantation: value }))
                }}
                onBlur={(e) => {
                  // QA cmsp5gx9u — un remplissage programmatique (agent, autofill)
                  // pose la valeur DOM sans onChange : on resynchronise l'état
                  // pour que le prochain re-render (choix de la parcelle) ne
                  // l'efface pas.
                  const value = e.currentTarget.value
                  if (value) setNewArbre((current) => (current.datePlantation === value ? current : { ...current, datePlantation: value }))
                }}
              />
              {/* Ticket cmvnopnsu — la création génère le calendrier d'entretien
                  (règle voulue) : on l'annonce avant l'enregistrement. */}
              {!batchMode && (
                <p className="mt-1.5 text-xs text-muted-foreground">{AIDE_CALENDRIER_CREATION}</p>
              )}
            </div>

            {batchMode && (
              <p className="border-t pt-4 text-sm text-muted-foreground">
                Les champs suivants n&apos;ont pas de colonne dans un lot : ce que vous y saisissez est gardé dans sa note.
              </p>
            )}
            <div>
              <Label htmlFor="arbre-fournisseur">Fournisseur / Pépinière</Label>
              <Combobox
                id="arbre-fournisseur"
                value={newArbre.fournisseur}
                onValueChange={(v) => setNewArbre((current) => ({ ...current, fournisseur: v }))}
                options={fournisseurOptions}
                placeholder="Ex: Pépinière du Morvan"
              />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label htmlFor="arbre-date-achat">Date d&apos;achat</Label>
                <Input
                  id="arbre-date-achat"
                  type="date"
                  name="dateAchat"
                  value={newArbre.dateAchat}
                  onChange={(e) => {
                    const value = e.currentTarget.value
                    setNewArbre((current) => ({ ...current, dateAchat: value }))
                  }}
                  onBlur={(e) => {
                    const value = e.currentTarget.value
                    if (value) setNewArbre((current) => (current.dateAchat === value ? current : { ...current, dateAchat: value }))
                  }}
                />
              </div>
              <div>
                <Label htmlFor="arbre-prix-achat">Prix d&apos;achat ({symbole})</Label>
                <ChampNombre
                  id="arbre-prix-achat"
                  step="0.01"
                  min="0"
                  value={newArbre.prixAchat}
                  onChange={(e) => setNewArbre((current) => ({ ...current, prixAchat: e.target.value }))}
                  placeholder="0.00"
                />
              </div>
            </div>
            {/* PROMPT 10 — Spécificités fruitier / agroforesterie */}
            {estTypeArbreFruitier(newArbre.type) && (
              <div className="space-y-3 rounded-lg border border-rose-200 bg-rose-50/40 p-3">
                <p className="text-sm font-medium text-rose-900">Porte-greffe et conduite</p>
                <ListesNonLues listes={{ nonLues: portesGreffeNonLus ? ["porte-greffes de cette espèce"] : [], enCours: false, reessayer: () => setEssaiPortesGreffe((n) => n + 1) }} suite="" />
                <div>
                  <Label htmlFor="arbre-porte-greffe" className="text-xs">Porte-greffe</Label>
                  <Select
                    // Radix Select contrôlé : une valeur "" ne correspond à aucun
                    // SelectItem et empêche la sélection de s'afficher. On utilise
                    // le sentinel "_none" (même pattern que la fiche détail arbre).
                    value={porteGreffeChoisi?.id ?? "_none"}
                    onValueChange={(v) => setNewArbre((current) => ({ ...current, porteGreffeId: v === "_none" ? "" : v }))}
                  >
                    <SelectTrigger id="arbre-porte-greffe">
                      <SelectValue placeholder={
                        portesGreffeNonLus ? "Porte-greffes non chargés" : portesGreffeOptions.length === 0
                          ? newArbre.espece ? "Aucun porte-greffe au référentiel pour cette espèce" : "Choisissez d'abord l'espèce"
                          : "Choisir un porte-greffe"
                      } />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="_none">— Aucun de la liste</SelectItem>
                      {portesGreffeOptions.map((pg) => (
                        <SelectItem key={pg.id} value={pg.id}>
                          {pg.nom} (V{pg.vigueur}/P{pg.precocite})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label htmlFor="arbre-conduite" className="text-xs">Conduite</Label>
                  <Select
                    // Même sentinel "_none" que le Select porte-greffe ci-dessus :
                    // permet de revenir à « aucune » après avoir choisi une conduite.
                    value={newArbre.conduite || "_none"}
                    onValueChange={(v) => setNewArbre((current) => ({ ...current, conduite: v === "_none" ? "" : v }))}
                  >
                    <SelectTrigger id="arbre-conduite"><SelectValue placeholder="—" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="_none">— Aucune</SelectItem>
                      {CONDUITES_ARBRE.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                {!batchMode && (
                  <ChampsObtention
                    id="nouvel-arbre"
                    arbre={{ ...newArbre, porteGreffeId: porteGreffeChoisi?.id ?? null }}
                    onChange={(valeurs) => setNewArbre((current) => ({ ...current, ...valeurs }))}
                  />
                )}
                {!batchMode && (
                  <div>
                    <Label htmlFor="arbre-pollinisateur" className="text-xs">Variété pollinisatrice</Label>
                    <Input
                      id="arbre-pollinisateur"
                      value={newArbre.pollinisateur}
                      onChange={(e) => setNewArbre((current) => ({ ...current, pollinisateur: e.target.value }))}
                      placeholder="ex: Granny Smith (pour Golden)"
                    />
                  </div>
                )}
              </div>
            )}

            {!batchMode && (
              <>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <Label htmlFor="arbre-envergure">Envergure (m)</Label>
                    <ChampNombre
                      id="arbre-envergure"
                      step="any" min="0"
                      value={newArbre.envergure}
                      onChange={(e) => setNewArbre((current) => ({ ...current, envergure: e.target.value }))}
                      placeholder="2.5"
                    />
                  </div>
                  <div>
                    <Label htmlFor="arbre-hauteur">Hauteur (m)</Label>
                    <ChampNombre
                      id="arbre-hauteur"
                      step="any" min="0"
                      value={newArbre.hauteur}
                      onChange={(e) => setNewArbre((current) => ({ ...current, hauteur: e.target.value }))}
                      placeholder="3"
                    />
                  </div>
                  <div>
                    <Label htmlFor="arbre-circonference">Circonférence tronc (cm)</Label>
                    <ChampNombre
                      id="arbre-circonference"
                      step="any" min="0"
                      value={newArbre.circonferenceCm}
                      onChange={(e) => setNewArbre((current) => ({ ...current, circonferenceCm: e.target.value }))}
                      placeholder="ex: 15 (utile PCAE/HVE)"
                    />
                  </div>
                  <div>
                    <Label htmlFor="arbre-annee-production">1ère année de production</Label>
                    <ChampNombre entier
                      id="arbre-annee-production"
                      min="1900" max="2100"
                      value={newArbre.anneeProduction}
                      onChange={(e) => setNewArbre((current) => ({ ...current, anneeProduction: e.target.value }))}
                      placeholder="2028"
                    />
                  </div>
                  <div className="col-span-2">
                    <Label htmlFor="arbre-rendement">Rendement moyen attendu (kg/an)</Label>
                    <ChampNombre
                      id="arbre-rendement"
                      step="any" min="0"
                      value={newArbre.rendementMoyen}
                      onChange={(e) => setNewArbre((current) => ({ ...current, rendementMoyen: e.target.value }))}
                      placeholder="ex: 50"
                    />
                  </div>
                  <div>
                    <Label htmlFor="arbre-latitude">Latitude GPS</Label>
                    <ChampNombre negatif
                      id="arbre-latitude"
                      step="0.000001"
                      value={newArbre.gpsLat}
                      onChange={(e) => {
                        setNewArbre((current) => ({ ...current, gpsLat: e.target.value }))
                        setNewArbreGpsAccuracy(null)
                      }}
                      placeholder="48.8566"
                    />
                  </div>
                  <div>
                    <Label htmlFor="arbre-longitude">Longitude GPS</Label>
                    <ChampNombre negatif
                      id="arbre-longitude"
                      step="0.000001"
                      value={newArbre.gpsLng}
                      onChange={(e) => {
                        setNewArbre((current) => ({ ...current, gpsLng: e.target.value }))
                        setNewArbreGpsAccuracy(null)
                      }}
                      placeholder="2.3522"
                    />
                  </div>
                  {/* Feedback LVBB40430 — plus de recopie manuelle : géolocalisation
                      en un tap ou pointage sur l'orthophoto IGN. */}
                  <div className="col-span-2 flex flex-wrap items-center gap-2">
                    <GpsPositionButton
                      onPosition={(fix) => {
                        setNewArbre((prev) => ({
                          ...prev,
                          gpsLat: String(roundCoord(fix.lat)),
                          gpsLng: String(roundCoord(fix.lng)),
                        }))
                        setNewArbreGpsAccuracy(fix.accuracy)
                      }}
                    />
                    <Button type="button" variant="outline" size="sm" onClick={() => setMapPickerOpen(true)}>
                      <MapIcon className="h-4 w-4 mr-1.5" />
                      Choisir sur la carte
                    </Button>
                    {newArbreGpsAccuracy != null && (
                      <span className="text-xs text-muted-foreground">
                        précision ± {Math.round(newArbreGpsAccuracy)} m
                      </span>
                    )}
                  </div>
                </div>
                {champParcelle}
                <ListesNonLues listes={lecturePlaces} suite="La place d’un arbre mort ne peut pas être reprise pour l’instant." />
                {placesVacantes.length > 0 && (
                  <div>
                    <Label htmlFor="arbre-place-vacante">Reprendre une place vacante</Label>
                    <SelectNatif
                      id="arbre-place-vacante"
                      value={placeReprise ? String(placeReprise.id) : ""}
                      onChange={(e) => {
                        const place = placesVacantes.find((p) => String(p.id) === e.target.value)
                        if (place) reprendrePlace(place)
                        else renoncerAlaPlace()
                      }}
                    >
                      <option value="">— Aucune, nouvelle place —</option>
                      {placesVacantes.map((p) => (
                        <option key={p.id} value={String(p.id)}>{[p.repere, p.parcelleGeo?.nom, `était « ${p.nom} »`].filter(Boolean).join(", ")}</option>
                      ))}
                    </SelectNatif>
                    {placeReprise && (
                      <p className="mt-1.5 text-xs text-muted-foreground">
                        Seule la place est reprise : les récoltes, traitements et greffes de « {placeReprise.nom} » restent sur sa fiche.
                      </p>
                    )}
                  </div>
                )}
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <Label htmlFor="arbre-rang">Rang</Label>
                    <Input id="arbre-rang" maxLength={RANG_MAX} value={newArbre.rang} onChange={(e) => { const rang = e.target.value; setNewArbre((current) => ({ ...current, rang })) }} placeholder="B" />
                  </div>
                  <div>
                    <Label htmlFor="arbre-place">Place dans le rang</Label>
                    <ChampNombre entier id="arbre-place" min="1" value={newArbre.place} onChange={(e) => { const place = e.target.value; setNewArbre((current) => ({ ...current, place })) }} placeholder="8" />
                  </div>
                </div>
              </>
            )}

            {submitError && (
              <p role="alert" className="text-sm text-red-600">{submitError}</p>
            )}

            <Button type="submit" className="w-full" disabled={isSubmitting}>
              {isSubmitting ? "Enregistrement..." : batchMode ? `Créer un lot de ${batchCount} arbres` : "Ajouter l'arbre"}
            </Button>
          </form>
        </DialogContent>
      </Dialog>

      {/* Feedback LVBB40430 — sélecteur de position sur carte (modale d'ajout) */}
      <GpsMapPickerDialog
        open={mapPickerOpen}
        onOpenChange={setMapPickerOpen}
        initialLat={newArbre.gpsLat ? parseFloat(newArbre.gpsLat) : null}
        initialLng={newArbre.gpsLng ? parseFloat(newArbre.gpsLng) : null}
        contextPoints={arbresAvecGps}
        onConfirm={(lat, lng) => {
          setNewArbre((prev) => ({ ...prev, gpsLat: String(lat), gpsLng: String(lng) }))
          setNewArbreGpsAccuracy(null)
        }}
      />

      {/* Feedback LVBB40430 — relevé GPS en série des arbres sans coordonnées */}
      <ReleveGpsDialog
        open={releveGps !== null}
        onOpenChange={(ouvert) => { if (!ouvert) setReleveGps(null) }}
        arbres={releveGps ?? []}
        onSaved={handleGpsSaved}
      />
      <NumeroterRangDialog arbres={aNumeroter} onClose={() => setANumeroter(null)} onFait={() => void fetchData()} />
      <PreparerSaisonDialog ouvert={saisonPour !== null} arbreIds={saisonPour ?? []} onClose={() => setSaisonPour(null)} onFait={() => void fetchData()} />
    </div>
  )
}
