"use client"

/**
 * Page Plan du jardin - Visualisation 2D avec éditeur complet
 */

import { useDernierChargeur } from "@/hooks/use-chargement"
import { grilleDansLePlan, placerPlanches, positionsEnGrille } from "@/lib/jardin/grille-planches"
import { comparerTexte } from "@/lib/recherche/texte"
import { useMenuOuvertAuClic } from "@/hooks/use-menu-ouvert-au-clic"
import type { AssociationEvaluable } from "@/lib/associations-alertes"
import { liaisonEntrePlanches } from "@/lib/associations-voisinage"
import * as React from "react"
import { AppHeader } from "@/components/shell/AppHeader"
import { PageEntete, ConteneurPage } from "@/components/shell/PageEntete"
import Link from "next/link"
import { useSearchParams } from "next/navigation"
import { useAnneePlanification } from "@/hooks/use-annee-planification"
import { useAnnulationPlan } from "@/hooks/use-annulation-plan"
import { useExploitation } from "@/hooks/use-exploitation"
import { SelecteurAnneePlanification } from "@/components/maraichage/SelecteurAnneePlanification"
import { ANNEE_PLAN_MAX, dateDansAnnee, lienVue3D, lireArrosagePlan, lireDatePlan, sansAjoutBatiment, urlPlanJardin } from "@/lib/jardin/url-plan"
import { Box, CalendarClock, ChevronDown, Download, Droplets, ExternalLink, Image as ImageIcon, Layers as LayersIcon, Map as MapIcon, Maximize2, Minimize2, Move, Redo2, RotateCcw, Ruler, Undo2, Upload, ZoomIn, ZoomOut, Plus, Crosshair, Trash2, X, Copy } from "lucide-react"

import { BOUTON_NOM_LONG, Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog"
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import dynamic from "next/dynamic"
import { Slider } from "@/components/ui/slider"
import {
  GardenView,
  type GardenTool,
  type LiaisonAssociation,
  type SelectionItem,
} from "@/components/garden/GardenView"
import { useGardenLayers } from "@/hooks/use-garden-layers"
import { useAdressePlan } from "@/hooks/use-adresse-plan"
import { arrosageEnfonce, useArrosagePlan } from "@/hooks/use-arrosage-plan"
import { FicheArrosage } from "@/components/garden/arrosage/FicheArrosage"
import { AnnonceArrosage, PastilleArrosage } from "@/components/garden/arrosage/ResumeArrosage"
import { useFondPlan } from "@/hooks/use-fond-plan"
import { RotationControl } from "@/components/garden/RotationControl"
import { calibrerFond, distance, formatDistance } from "@/lib/plan-fond-utils"
import { croissanceCulture, envergureArbreADate } from "@/lib/plan-croissance"
import { projeterGpsSurPlan, projeterPlanSurGps } from "@/lib/gps-plan-utils"
import { partitionnerArbresPourSauvegarde } from "@/lib/plan-sauvegarde"
import {
  entitesModifiees,
  indexerEtatSauve,
} from "@/lib/jardin/sauvegarde-differentielle"
import {
  annonceSauvegarde,
  aSauvegarder,
  champsPersistes,
  confirmerSauvegarde,
  enAttenteHorsVue,
  fusionnerRechargement,
  oublierEtatSauve,
  type AnnonceSauvegarde,
  type RefusSauvegarde,
} from "@/lib/jardin/rechargement-plan"
import { parcelleDeCreation } from "@/lib/jardin/filtre-parcelle"
import { legendePlan, planchesParEspece as indexerPlanchesParEspece } from "@/lib/jardin/legende-plan"
import { limiterSelection } from "@/lib/jardin/selection-plan"
import { nomsCopiesEnLot } from "@/lib/jardin/noms-copie"
import { embarquerPolicePlan } from "@/lib/jardin/police-export"
import { parcelleParDefautArbre } from "@/lib/verger/espece-arbre"
import {
  TYPES_CONVERSION_PLANCHE,
  TYPES_OBJETS_PAR_GROUPE,
  gabaritObjet,
  labelTypeObjet,
  poseCopieObjet,
  typeObjet,
} from "@/lib/jardin/objets-plan"

// Garde-fou de la duplication en lot, planches et objets : borne de la route.
import { MAX_COPIES_PLANCHE } from "@/lib/planches/copie"
import { ZoneSaisie } from "@/components/exploitation/ZoneSaisie"
import { saisieInvalide } from "@/lib/saisie/saisies-invalides"

// Palier 4 (perf) : dialogs lourds chargés à la demande, hors du bundle
// initial de l'éditeur (le plus gros écran client de l'app).
const NewCultureDialog = dynamic(
  () => import("@/components/garden/NewCultureDialog").then((m) => m.NewCultureDialog),
  { ssr: false }
)
const PluviometriePlanche = dynamic(
  () => import("@/components/meteo/PluviometriePlanche").then((m) => m.PluviometriePlanche),
  { ssr: false }
)
import { Combobox } from "@/components/ui/combobox"
import { useToast } from "@/hooks/use-toast"
import { useSettings } from "@/hooks/use-settings"
import { confirmDialog } from "@/lib/global-dialog"
import { todayLocalISO, formatNombre, symboleDevise } from '@/lib/format-utils'
import { useDevise } from "@/hooks/use-devise"
import { lignesDe, lireListesDeChoix, useListesDeChoix } from "@/hooks/use-listes-de-choix"
import { ListesNonLues } from "@/components/ui/listes-non-lues"
import { jourCivilStocke, jourLocalISO } from "@/lib/jour-civil"
import { Textarea } from "@/components/ui/textarea"
import { parcelleCompatibleVerger } from "@/lib/verger/lot-arbres"
import { parcelleAutoSelectionnee } from "@/lib/jardin/auto-selection"
import { CONDUITES_ARBRE, ETATS_ARBRE } from "@/lib/verger/arbre-constants"
import { TYPES_ARBRE, couleurTypeArbre } from "@/lib/verger/types-arbre"
import { varieteAConfirmer, varietesAProposer } from "@/lib/verger/variete-arbre"
import { VarieteAConfirmer } from "@/components/verger/VarieteAConfirmer"
import { nomEspeceArbre, type EspeceCandidate } from "@/lib/verger/espece-arbre"
import { ChampPorteGreffe } from "@/components/verger/ChampPorteGreffe"
import { ChampsObtention } from "@/components/verger/ChampsObtention"
import { MenuDuplicationArbre } from "@/components/verger/MenuDuplicationArbre"
import { rangJourAnnee } from "@/lib/dates/jours-civils"
import { actionnable } from "@/lib/clavier"
import { ChampNombre } from "@/components/ui/champ-decimal"

interface PlancheWithCulture {
  id: string
  nom: string
  largeur: number | null
  longueur: number | null
  posX: number | null
  posY: number | null
  rotation2D: number | null
  ilot: string | null
  type: string | null
  parcelleGeoId?: string | null
  cultures: {
    id: number
    nbRangs: number | null
    espacement: number | null
    dateSemis: string | null
    datePlantation: string | null
    dateRecolte: string | null
    finRecolte: string | null
    itp: {
      espacementRangs: number | null
      espacement: number | null
      dureeCulture: number | null
      dureeRecolte: number | null
    } | null
    espece: {
      id: string
      nom: string | null
      couleur: string | null
      etalement: number | null
      vivace: boolean
      famille: { id: string; couleur: string | null } | null
    }
  }[]
}

// Règle telle que l'évaluateur commun la lit (pivot, groupe, notes compris).
type RegleAssociation = AssociationEvaluable

interface ObjetJardin {
  id: number
  nom: string | null
  type: string
  largeur: number
  longueur: number
  posX: number
  posY: number
  rotation2D: number
  couleur: string | null
  parcelleGeoId?: string | null
}

interface Arbre {
  id: number
  nom: string
  type: string
  espece: string | null
  variete: string | null
  portGreffe: string | null
  porteGreffeId: string | null
  porteGreffeRef?: { id: string; nom: string } | null
  modeObtention?: string | null
  situationPorteGreffe?: string | null
  formeTaille: string | null
  circonferenceCm: number | null
  fournisseur: string | null
  datePlantation: string | null
  age: number | null
  dateAchat: string | null
  prixAchat: number | null
  posX: number
  posY: number
  envergure: number
  envergureAdulte: number | null
  especeEtalement: number | null
  hauteur: number | null
  etat: string | null
  productif: boolean
  anneeProduction: number | null
  rendementMoyen: number | null
  pollinisateur: string | null
  couleur: string | null
  notes: string | null
  gpsLat: number | null
  gpsLng: number | null
  parcelleGeoId: string | null
}

/**
 * Sélecteur de type d'objet, sectionné.
 *
 * L'ajout du bâti porte le catalogue à douze types. Une liste à plat de douze
 * lignes se parcourt mal ; les trois sections gardent le menu aussi court à
 * l'œil qu'avant, et le même composant sert à la création et au panneau
 * d'édition — les deux ne peuvent plus diverger.
 */
function SelectTypeObjet({
  id,
  value,
  onValueChange,
  className,
}: {
  id?: string
  value: string
  onValueChange: (v: string) => void
  className?: string
}) {
  return (
    <Select value={value} onValueChange={onValueChange}>
      <SelectTrigger id={id} className={className}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {TYPES_OBJETS_PAR_GROUPE.map(groupe => (
          <SelectGroup key={groupe.groupe}>
            <SelectLabel>{groupe.label}</SelectLabel>
            {groupe.types.map(t => (
              <SelectItem key={t.value} value={t.value}>
                <div className="flex items-center gap-2">
                  <div className="w-3 h-3 rounded" style={{ backgroundColor: t.color }} />
                  {t.label}
                </div>
              </SelectItem>
            ))}
          </SelectGroup>
        ))}
      </SelectContent>
    </Select>
  )
}

// Types d'arbre du plan : liste unique (src/lib/verger/types-arbre.ts),
// identique à l'onglet Arbres du verger (lianes et forestiers compris).
const TYPES_ARBRES = TYPES_ARBRE.map((t) => ({ value: t.value, label: t.label, color: couleurTypeArbre(t.value) }))

/** Ligne de GET /api/carte, limitée aux champs lus par fetchParcelles. */
interface ParcelleApi {
  id: string
  nom: string
  usage: string | null
  couches?: string[] | null
  geometry: string
  _count?: { planches?: number; arbres?: number }
}

interface EtatCouche {
  parcelle: string | null
  etat: "chargement" | "prete" | "echec"
}

interface ParcelleOption {
  id: string
  nom: string
  usage: string | null
  couches: string[]
  geometry: string
  plancheCount: number
  arbreCount: number
}

// L'empreinte porte exactement sur les champs envoyés par handleSave. Les
// relations et valeurs calculées chargées pour l'affichage ne doivent pas
// transformer un geste unique en une réécriture de tout le plan.
// Empreinte (comparée à la référence sauvée) et report des champs locaux sur
// une version relue en base partagent la même liste (PLAN-01, 2026-11-12).
const PLANCHE_PERSISTEE = champsPersistes<PlancheWithCulture>([
  "posX",
  "posY",
  "rotation2D",
  "largeur",
  "longueur",
])
const empreintePlanche = PLANCHE_PERSISTEE.empreinte

const OBJET_PERSISTE = champsPersistes<ObjetJardin>([
  "nom",
  "type",
  "largeur",
  "longueur",
  "posX",
  "posY",
  "rotation2D",
  "couleur",
  "parcelleGeoId",
])
const empreinteObjet = OBJET_PERSISTE.empreinte

const ARBRE_PERSISTE = champsPersistes<Arbre>([
  "nom",
  "type",
  "espece",
  "variete",
  "portGreffe",
  "porteGreffeId",
  "modeObtention",
  "situationPorteGreffe",
  "formeTaille",
  "circonferenceCm",
  "fournisseur",
  "datePlantation",
  "age",
  "dateAchat",
  "prixAchat",
  "posX",
  "posY",
  "envergure",
  "envergureAdulte",
  "hauteur",
  "etat",
  "productif",
  "anneeProduction",
  "rendementMoyen",
  "pollinisateur",
  "couleur",
  "notes",
  "gpsLat",
  "gpsLng",
  "parcelleGeoId",
])
const empreinteArbre = ARBRE_PERSISTE.empreinte
/** Attendent la réponse à « garder ou retirer ce porte-greffe, cette variété ? ». */
const CHAMPS_DE_L_ESPECE = ["espece", "variete", "portGreffe", "porteGreffeId"] as const

export default function JardinPage() {
  return (
    <React.Suspense fallback={<div className="flex items-center justify-center h-screen">Chargement...</div>}>
      <JardinExploitation />
    </React.Suspense>
  )
}

type EnvoiPlan = (depart?: "ecran" | "fermeture") => Promise<void>

function JardinExploitation() {
  const { contexte, contexteConfirme } = useExploitation()
  // Quitter le plan envoie le geste encore dans son délai d'une seconde.
  // Démonté avec la page seulement : jamais sur un changement d'exploitation.
  const envoiAuDepartRef = React.useRef<EnvoiPlan | null>(null)
  React.useLayoutEffect(() => {
    const envoi = envoiAuDepartRef
    return () => { void envoi.current?.("ecran") }
  }, [])
  if (!contexteConfirme || !contexte?.tenantId) {
    return <div role="status">Chargement de l’exploitation…</div>
  }
  // Les données et les éditions en attente ne traversent jamais un changement
  // d'exploitation, même si les deux exploitations ont des identifiants communs.
  return <JardinContent key={contexte.tenantId} tenantId={contexte.tenantId} envoiAuDepartRef={envoiAuDepartRef} peutEcrire={contexte.peutEcrire} />
}

function JardinContent({ tenantId, envoiAuDepartRef, peutEcrire }: { tenantId: string; envoiAuDepartRef: React.MutableRefObject<EnvoiPlan | null>; peutEcrire: boolean }) {
  const devise = useDevise()
  const symbole = devise === null ? "—" : symboleDevise(devise)
  const { toast } = useToast()
  const racinePlanRef = React.useRef<HTMLDivElement>(null)
  const entetePlanRef = React.useRef<HTMLDivElement>(null)
  const outilsPlanRef = React.useRef<HTMLDivElement>(null)
  React.useEffect(() => {
    const publierHauteur = () => {
      const outils = outilsPlanRef.current?.getBoundingClientRect().height ?? 0
      const hauteur = (entetePlanRef.current?.getBoundingClientRect().height ?? 0) + outils
      racinePlanRef.current?.style.setProperty("--plan-entete-h", hauteur + "px")
      racinePlanRef.current?.style.setProperty("--plan-outils-h", outils + "px")
    }
    const observateur = new ResizeObserver(publierHauteur)
    if (entetePlanRef.current) observateur.observe(entetePlanRef.current)
    if (outilsPlanRef.current) observateur.observe(outilsPlanRef.current)
    publierHauteur()
    return () => observateur.disconnect()
  }, [])
  const searchParams = useSearchParams()
  const { annee: anneeModule, annees: anneesModule, definirAnnee, pret: anneeRestauree } = useAnneePlanification()
  // Plan vivant : date choisie, dans l'adresse comme en vue 3D. Sans choix, le
  // jour d'aujourd'hui dans la saison du module. La saison est toujours l'année
  // de la date affichée (FB-USFJJD).
  const [dateVue, setDateVue] = React.useState<Date | null>(() => lireDatePlan(searchParams.get("date")))
  const dateAffichee = React.useMemo(() => dateVue ?? dateDansAnnee(new Date(), anneeModule), [dateVue, anneeModule])
  const jourAffiche = jourLocalISO(dateAffichee)
  const estAujourdhui = jourAffiche === jourLocalISO(new Date())
  const annee = dateAffichee.getFullYear()
  const anneePrete = dateVue !== null || anneeRestauree
  // « +1 an » mène au-delà des saisons du module (projection du verger).
  const annees = React.useMemo(
    () => anneesModule.includes(annee) ? anneesModule : [...anneesModule, annee].sort((a, b) => b - a),
    [anneesModule, annee]
  )
  const [layers, setLayers, reglageArrosage] = useGardenLayers(lireArrosagePlan(searchParams))
  // Seul un réglage demandé passe dans l'adresse et les liens, pas celui allumé d'office.
  const arrosageDemande = reglageArrosage.allume && reglageArrosage.choisi
  // Un changement de saison s'écrit tout de suite et devient celui du module.
  const saisonHorsAdresse = searchParams.get("annee") !== String(annee)
  React.useEffect(() => {
    if (anneePrete && saisonHorsAdresse && anneesModule.includes(annee)) definirAnnee(annee)
  }, [anneePrete, saisonHorsAdresse, annee, anneesModule, definirAnnee])
  useAdressePlan(anneePrete ? { jour: jourAffiche, aujourdhui: estAujourdhui, arrosage: arrosageDemande } : null, saisonHorsAdresse)
  const [parcelles, setParcelles] = React.useState<ParcelleOption[]>([])
  const [selectedParcelleId, setSelectedParcelleId] = React.useState<string | null>(() => {
    const parcelle = searchParams.get("parcelle")
    return parcelle && parcelle !== "all" ? parcelle : null
  })
  const definirParcelle = (valeur: string | null) => {
    setSelectedParcelleId(valeur)
    const params = new URLSearchParams(window.location.search)
    params.set("parcelle", valeur ?? "all")
    window.history.replaceState(null, "", `${window.location.pathname}?${params}`)
  }
  const vue = React.useMemo(() => ({
    annee, parcelle: selectedParcelleId, prete: anneePrete,
    active: false, planches: 0, orphelines: 0,
  }), [annee, selectedParcelleId, anneePrete])
  React.useLayoutEffect(() => {
    vue.active = true
    return () => { vue.active = false }
  }, [vue])
  const settings = useSettings()
  const [planches, setPlanches] = React.useState<PlancheWithCulture[]>([])
  const [objets, setObjets] = React.useState<ObjetJardin[]>([])
  const [arbres, setArbres] = React.useState<Arbre[]>([])
  const planchesSauveesRef = React.useRef<Map<string | number, string>>(new Map())
  const objetsSauvesRef = React.useRef<Map<string | number, string>>(new Map())
  const arbresSauvesRef = React.useRef<Map<string | number, string>>(new Map())
  // PLAN-01 (2026-11-12) : un rechargement garde les modifications pas encore
  // écrites (src/lib/jardin/rechargement-plan.ts). Il lit les dernières
  // entités affichées ; celles qui sortent de la vue (autre parcelle) attendent
  // dans une file que la sauvegarde suivante envoie. Une entité supprimée n'y
  // entre jamais (ids jamais réutilisés : la liste dure la session).
  const planchesRef = React.useRef(planches)
  planchesRef.current = planches
  const objetsRef = React.useRef(objets)
  objetsRef.current = objets
  // (arbres : `arbresRef`, déclaré plus bas, sert aussi la confirmation GPS)
  const planchesHorsVueRef = React.useRef(new Map<string | number, PlancheWithCulture>())
  const objetsHorsVueRef = React.useRef(new Map<string | number, ObjetJardin>())
  const arbresHorsVueRef = React.useRef(new Map<string | number, Arbre>())
  // Empreintes des planches sans position posées par l'écran au chargement.
  const placementsLocauxRef = React.useRef(new Map<string | number, string>())
  const supprimesRef = React.useRef({
    planches: new Set<string | number>(),
    objets: new Set<string | number>(),
    arbres: new Set<string | number>(),
  })
  const [chargementPlanches, setIsLoading] = React.useState(true)
  const [vueChargee, setVueChargee] = React.useState<typeof vue | null>(null)
  const [erreurPlanches, setErreurPlanches] = React.useState(false)
  // État des couches arbres et objets, avec la parcelle qu'elles décrivent.
  const [coucheObjets, setCoucheObjets] = React.useState<EtatCouche>({ parcelle: selectedParcelleId, etat: "chargement" })
  const [coucheArbres, setCoucheArbres] = React.useState<EtatCouche>({ parcelle: selectedParcelleId, etat: "chargement" })
  const isLoading = chargementPlanches || vueChargee !== vue
  const [scale, setScale] = React.useState(16)
  const [recadrage, setRecadrage] = React.useState(0)
  const [isPlanFullscreen, setIsPlanFullscreen] = React.useState(false)
  const [hasChanges, setHasChanges] = React.useState(false)

  // Image de fond persistée côté serveur (satellite/drone) + outils du plan
  const { fond, erreur: fondNonLu, recharger: relireFond, majReglages, decalerFond, televerserImage, supprimerImage } = useFondPlan(selectedParcelleId)
  const [parcellesNonLues, setParcellesNonLues] = React.useState(false)
  // Menus « Dupliquer » : au doigt, ouverts au clic et non à l'appui (D121).
  const menuCopiePlanche = useMenuOuvertAuClic()
  const menuCopieObjet = useMenuOuvertAuClic()
  const [tool, setTool] = React.useState<GardenTool>('select')

  const [reglesAssociations, setReglesAssociations] = React.useState<RegleAssociation[]>([])
  const [showFondDialog, setShowFondDialog] = React.useState(false)
  const [fondDimensions, setFondDimensions] = React.useState<{ width: number; height: number } | null>(null)
  const pendingGpsMovesRef = React.useRef(new Map<number, { startX: number; startY: number }>())
  const [pendingGpsMovesCount, setPendingGpsMovesCount] = React.useState(0)
  const arbresRef = React.useRef<Arbre[]>([])
  const gpsMoveBlockedRef = React.useRef(new Set<number>())
  arbresRef.current = arbres
  const [calibPoints, setCalibPoints] = React.useState<{ p1: { x: number; y: number }; p2: { x: number; y: number } } | null>(null)
  const [calibDistance, setCalibDistance] = React.useState("")
  const [exportingPng, setExportingPng] = React.useState(false)
  const fondFileInputRef = React.useRef<HTMLInputElement>(null)
  const planContainerRef = React.useRef<HTMLDivElement>(null)

  // Échap quitte l'outil mesure/calibration
  React.useEffect(() => {
    if (tool === 'select') return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setTool('select')
    }
    window.addEventListener("keydown", handleKeyDown)
    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [tool])

  React.useEffect(() => {
    if (!isPlanFullscreen) return
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = "hidden"
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setIsPlanFullscreen(false)
    }
    window.addEventListener("keydown", handleKeyDown)
    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener("keydown", handleKeyDown)
    }
  }, [isPlanFullscreen])

  // Lire la parcelle depuis l'URL si presente (?parcelle=ID ou ?usage=culture|verger).
  // Un id explicite fait foi ; sur un simple usage, la règle et les trois
  // régressions qu'elle porte vivent dans `lib/jardin/auto-selection.ts`.
  const urlAutoSelectDone = React.useRef(false)
  React.useEffect(() => {
    if (urlAutoSelectDone.current) return
    const p = searchParams.get('parcelle')
    if (p) {
      setSelectedParcelleId(p === "all" ? null : p)
      urlAutoSelectDone.current = true
      return
    }
    const usage = searchParams.get('usage')
    if (usage && parcelles.length > 0) {
      setSelectedParcelleId(parcelleAutoSelectionnee(parcelles, usage))
      urlAutoSelectDone.current = true
    }
  }, [searchParams, parcelles])
  const [saving, setSaving] = React.useState(false)
  const autoSaveTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null)
  /**
   * Version du plan affiché, incrémentée à chaque modification (ticket
   * cmsx6ak15). Sert à savoir si l'état a bougé pendant une sauvegarde : dans
   * ce cas la sauvegarde qui se termine n'a pas écrit le dernier état et ne
   * doit pas éteindre `hasChanges`.
   */
  const versionPlanRef = React.useRef(0)
  /**
   * Dernier envoi échoué : refusé tel quel par le serveur, ou à rejouer (réseau,
   * panne). Dit sur le plan jusqu'à réparation, là où un autre message ne
   * l'efface pas : le plan à l'écran n'est pas celui qui est enregistré.
   */
  const [echecEnvoi, setEchecEnvoi] = React.useState<(AnnonceSauvegarde & { refus: boolean; vue: unknown[] }) | null>(null)
  /**
   * Marque le plan comme modifié. Passe TOUJOURS par ici plutôt que par
   * `setHasChanges(true)` : la version avance en même temps, seul moyen pour
   * une sauvegarde qui se termine de savoir si elle a bien écrit le dernier
   * état (ticket cmsx6ak15).
   */
  const armerEnvoi = React.useCallback(() => {
    versionPlanRef.current += 1
    setHasChanges(true)
  }, [])
  // Annuler / Rétablir (#4) : lit et repose les trois couches affichées.
  const lirePlan = React.useCallback(() => ({ planches: planchesRef.current, objets: objetsRef.current, arbres: arbresRef.current }), [])
  const ecrirePlan = React.useCallback((plan: ReturnType<typeof lirePlan>) => {
    setPlanches(plan.planches)
    setObjets(plan.objets)
    setArbres(plan.arbres)
    armerEnvoi()
  }, [armerEnvoi])
  const { noter: noterGeste, annuler, retablir } = useAnnulationPlan({ lire: lirePlan, ecrire: ecrirePlan, actif: peutEcrire, cle: `${selectedParcelleId}|${annee}` })
  const marquerChangement = React.useCallback(() => {
    noterGeste()
    armerEnvoi()
  }, [noterGeste, armerEnvoi])

  // Sélection multi-éléments
  const [selectionDemandee, setSelection] = React.useState<SelectionItem[]>([])
  // Panneau, compteurs et déplacement de groupe ne voient que les éléments
  // chargés pour la parcelle affichée (FB-10CE71).
  const planchesDeLaVue = vueChargee !== null && vueChargee.parcelle === selectedParcelleId
  const selection = React.useMemo(
    () => limiterSelection(selectionDemandee, { planches: planchesDeLaVue ? planches : [], objets, arbres }),
    [selectionDemandee, planchesDeLaVue, planches, objets, arbres]
  )
  // Vue entièrement chargée : ce qui en est sorti ne revient pas au retour.
  const parcelleTrieeRef = React.useRef(selectedParcelleId)
  React.useEffect(() => {
    if (parcelleTrieeRef.current === selectedParcelleId || !planchesDeLaVue) return
    if ([coucheObjets, coucheArbres].some(c => c.parcelle !== selectedParcelleId || c.etat === "chargement")) return
    parcelleTrieeRef.current = selectedParcelleId
    setSelection(selection)
  }, [selectedParcelleId, planchesDeLaVue, coucheObjets, coucheArbres, selection])
  const [detailsMobilesOuverts, setDetailsMobilesOuverts] = React.useState(false)
  const [detailsAgrandis, setDetailsAgrandis] = React.useState(false)
  const [renommageMobile, setRenommageMobile] = React.useState(false)
  const titreDetailsRef = React.useRef<HTMLHeadingElement>(null)
  const contenuDetailsRef = React.useRef<HTMLDivElement>(null)
  const boutonDetailsRef = React.useRef<HTMLButtonElement>(null)
  const cleSelection = selectionDemandee.map(item => item.type + ':' + item.id).join('|')
  React.useEffect(() => {
    if (!cleSelection) setDetailsMobilesOuverts(false)
    setDetailsAgrandis(false)
    setRenommageMobile(false)
  }, [cleSelection])
  React.useEffect(() => {
    if (!detailsMobilesOuverts || isPlanFullscreen || !window.matchMedia('(max-width: 1023px)').matches) return
    const frame = requestAnimationFrame(() => {
      contenuDetailsRef.current?.scrollTo({ top: 0 })
      titreDetailsRef.current?.focus({ preventScroll: true })
    })
    return () => cancelAnimationFrame(frame)
  }, [detailsMobilesOuverts, isPlanFullscreen])
  const retourAuPlan = () => {
    setDetailsMobilesOuverts(false)
    requestAnimationFrame(() => boutonDetailsRef.current?.focus({ preventScroll: true }))
  }

  // Valeurs dérivées pour la sidebar (quand 1 seul sélectionné)
  const selectedPlanche = selection.length === 1 && selection[0].type === 'planche' ? selection[0].id as string : null
  const selectedObjet = selection.length === 1 && selection[0].type === 'objet' ? selection[0].id as number : null
  const selectedArbre = selection.length === 1 && selection[0].type === 'arbre' ? selection[0].id as number : null
  const [showNewPlancheDialog, setShowNewPlancheDialog] = React.useState(false)
  const [showNewObjetDialog, setShowNewObjetDialog] = React.useState(false)
  const [showNewArbreDialog, setShowNewArbreDialog] = React.useState(false)
  const [showNewCultureDialog, setShowNewCultureDialog] = React.useState(false)
  // QA cmv29ae8p — la parcelle de la nouvelle planche est un choix explicite du
  // formulaire (pré-rempli par le filtre du plan), plus un effet de bord du
  // filtre : en « Toutes les parcelles » la planche naissait sans parcelle, et
  // sa position (sous TOUTES les planches du compte) sortait de la limite du
  // plan (posY ≤ 100 m), d'où un « Données invalides » muet.
  const [newPlanche, setNewPlanche] = React.useState({ nom: "", largeur: settings.defaultPlancheLargeur, longueur: settings.defaultPlancheLongueur, parcelleGeoId: "" })
  const [newObjet, setNewObjet] = React.useState({ nom: "", type: "allee", largeur: 0.5, longueur: 5, parcelleGeoId: "" })
  const [newArbre, setNewArbre] = React.useState({ nom: "", type: "fruitier", espece: "", variete: "", fournisseur: "", envergure: 2, envergureAdulte: "" })

  // Reprendre les réglages lus après le montage, sans toucher à une saisie en cours.
  const defautsPlanche = React.useRef({ largeur: newPlanche.largeur, longueur: newPlanche.longueur })
  React.useEffect(() => {
    const anciens = defautsPlanche.current
    const defauts = { largeur: settings.defaultPlancheLargeur, longueur: settings.defaultPlancheLongueur }
    defautsPlanche.current = defauts
    setNewPlanche(prev => ({
      ...prev,
      largeur: prev.nom || prev.largeur !== anciens.largeur ? prev.largeur : defauts.largeur,
      longueur: prev.nom || prev.longueur !== anciens.longueur ? prev.longueur : defauts.longueur,
    }))
  }, [settings.defaultPlancheLargeur, settings.defaultPlancheLongueur])

  // Ref pour toast (evite les re-renders)
  const toastRef = React.useRef(toast)
  toastRef.current = toast

  // Charger les planches
  const fetchPlanches = React.useCallback(async () => {
    if (!anneePrete || !vue.active) return
    const tour = ++vue.planches
    setIsLoading(true)
    setErreurPlanches(false)
    try {
      const response = await fetch(urlPlanJardin(annee, selectedParcelleId))
      if (!response.ok) throw new Error("Erreur chargement")
      const data: PlancheWithCulture[] = await response.json()
      if (!vue.active || tour !== vue.planches) return

      // Capturé avant l'auto-positionnement local : les anciennes planches
      // sans coordonnées seront persistées au prochain vrai geste.
      const etatServeur = indexerEtatSauve(data, empreintePlanche)

      const { planches: rechargees, placements } = placerPlanches(data)
      const fusion = fusionnerRechargement({
        rechargees,
        etatServeur,
        locales: planchesRef.current,
        etatSauve: planchesSauveesRef.current,
        horsVue: planchesHorsVueRef.current,
        supprimees: supprimesRef.current.planches,
        placementsLocaux: placementsLocauxRef.current,
        empreinte: empreintePlanche,
        reporter: PLANCHE_PERSISTEE.reporter,
      })
      placementsLocauxRef.current = new Map(placements.map(p => [p.id, empreintePlanche(p)]))
      planchesSauveesRef.current = fusion.etatSauve
      planchesHorsVueRef.current = fusion.horsVue
      setPlanches(fusion.entites)
      setVueChargee(vue)
      // QA Camille 2026-05-15 — bonus : ne plus marquer `hasChanges`
      // sur un simple repositionnement auto au chargement. Avant,
      // ouvrir /jardin déclenchait un PUT cascade sur toutes les
      // planches sans qu'aucune action utilisateur ait été faite.
      // Désormais, le positionnement auto est idempotent et n'est
      // persisté qu'au prochain mouvement réel (handleSave).
      // if (needsPositioning) marquerChangement()
    } catch {
      if (!vue.active || tour !== vue.planches) return
      setErreurPlanches(true)
      toastRef.current({
        variant: "destructive",
        title: "Erreur",
        description: "Impossible de charger le plan du jardin"
      })
    } finally {
      if (vue.active && tour === vue.planches) setIsLoading(false)
    }
  }, [annee, anneePrete, selectedParcelleId, vue])

  // FB-UVVOEE : les arbres et objets d'une autre parcelle quittent l'écran dès
  // le changement, sans attendre une réponse qui peut échouer. Vider passe par
  // la fusion : une modification pas encore écrite part en file hors vue, et la
  // sauvegarde n'envoie rien pour les autres.
  React.useLayoutEffect(() => {
    const vide = { rechargees: [], etatServeur: new Map<string | number, string>() }
    const fusionObjets = fusionnerRechargement<ObjetJardin>({
      ...vide,
      locales: objetsRef.current,
      etatSauve: objetsSauvesRef.current,
      horsVue: objetsHorsVueRef.current,
      supprimees: supprimesRef.current.objets,
      empreinte: empreinteObjet,
      reporter: OBJET_PERSISTE.reporter,
    })
    const fusionArbres = fusionnerRechargement<Arbre>({
      ...vide,
      locales: arbresRef.current,
      etatSauve: arbresSauvesRef.current,
      horsVue: arbresHorsVueRef.current,
      supprimees: supprimesRef.current.arbres,
      empreinte: empreinteArbre,
      reporter: ARBRE_PERSISTE.reporter,
    })
    objetsSauvesRef.current = fusionObjets.etatSauve
    objetsHorsVueRef.current = fusionObjets.horsVue
    arbresSauvesRef.current = fusionArbres.etatSauve
    arbresHorsVueRef.current = fusionArbres.horsVue
    objetsRef.current = fusionObjets.entites
    arbresRef.current = fusionArbres.entites
    setObjets(fusionObjets.entites)
    setArbres(fusionArbres.entites)
    setCoucheObjets({ parcelle: selectedParcelleId, etat: "chargement" })
    setCoucheArbres({ parcelle: selectedParcelleId, etat: "chargement" })
  }, [selectedParcelleId])

  // Charger les objets du jardin
  // La dernière parcelle choisie gagne, et un rechargement après une action relit
  // la parcelle affichée (jamais celle de la fermeture qui l'a lancé).
  const chargerObjets = React.useCallback(async (estActuelle: () => boolean) => {
    try {
      const params = selectedParcelleId ? `?parcelle=${selectedParcelleId}` : ''
      const response = await fetch(`/api/objets-jardin${params}`)
      if (!response.ok) throw new Error("Erreur chargement")
      const data = await response.json()
      if (!estActuelle()) return
      const rows: ObjetJardin[] = data || []
      const fusion = fusionnerRechargement({
        rechargees: rows,
        etatServeur: indexerEtatSauve(rows, empreinteObjet),
        locales: objetsRef.current,
        etatSauve: objetsSauvesRef.current,
        horsVue: objetsHorsVueRef.current,
        supprimees: supprimesRef.current.objets,
        empreinte: empreinteObjet,
        reporter: OBJET_PERSISTE.reporter,
      })
      objetsSauvesRef.current = fusion.etatSauve
      objetsHorsVueRef.current = fusion.horsVue
      setObjets(fusion.entites)
      setCoucheObjets({ parcelle: selectedParcelleId, etat: "prete" })
    } catch {
      if (estActuelle()) setCoucheObjets({ parcelle: selectedParcelleId, etat: "echec" })
    }
  }, [selectedParcelleId])
  const fetchObjets = useDernierChargeur(chargerObjets)

  /**
   * QA 2026-07-30 — Une attente de confirmation GPS ne doit pas survivre au
   * changement de parcelle ni au démontage : l'arbre concerné n'est plus à
   * l'écran, sa confirmation ne peut plus être tranchée, et le compteur
   * resterait affiché sans action possible.
   */
  React.useEffect(() => {
    const purger = () => {
      if (pendingGpsMovesRef.current.size === 0) return
      pendingGpsMovesRef.current.clear()
      setPendingGpsMovesCount(0)
    }
    purger()
    return purger
  }, [selectedParcelleId])

  // Charger les arbres
  // Feedback Marc 2026-05-16 — V3 Bug 1 : avant ce fix, on chargeait
  // TOUS les arbres sans filtre, donc les 20 fruitiers du Verger
  // apparaissaient aussi dans le Tunnel maraîcher et sur "Toutes les
  // parcelles". On filtre désormais par `parcelle_geo_id` quand une
  // parcelle est sélectionnée ; côté front, on garantit aussi un
  // 2e filet en cas de réponse partielle.
  // La dernière parcelle choisie gagne, et un rechargement après une action relit
  // la parcelle affichée (jamais celle de la fermeture qui l'a lancé).
  const chargerArbres = React.useCallback(async (estActuelle: () => boolean) => {
    try {
      // La route /api/arbres filtre via `?parcelle=<id>` (et accepte
      // `parcelle=none` pour les arbres sans rattachement parcellaire).
      const params = selectedParcelleId ? `?parcelle=${selectedParcelleId}` : ''
      // Membre sans accès au verger : rien à relire.
      const response = await fetch(`/api/arbres${params}`).then(r => r.status === 403 ? new Response("[]") : r)
      if (!response.ok) throw new Error("Erreur chargement")
      const data = await response.json()
      if (!estActuelle()) return
      const rows = Array.isArray(data) ? data : data.data || []
      // Le filtre « Non assigné » (selectedParcelleId='none') vise les arbres
      // sans parcelle (parcelleGeoId=null). L'ancien `=== 'none'` ne matchait
      // jamais null → tous les arbres masqués (audit 2026-07, #30).
      const filtered = !selectedParcelleId
        ? rows
        : selectedParcelleId === 'none'
          ? rows.filter((a: { parcelleGeoId?: string | null }) => !a.parcelleGeoId)
          : rows.filter((a: { parcelleGeoId?: string | null }) => a.parcelleGeoId === selectedParcelleId)
      const fusion = fusionnerRechargement<Arbre>({
        rechargees: filtered,
        etatServeur: indexerEtatSauve(filtered, empreinteArbre),
        locales: arbresRef.current,
        etatSauve: arbresSauvesRef.current,
        horsVue: arbresHorsVueRef.current,
        supprimees: supprimesRef.current.arbres,
        empreinte: empreinteArbre,
        reporter: ARBRE_PERSISTE.reporter,
      })
      arbresSauvesRef.current = fusion.etatSauve
      arbresHorsVueRef.current = fusion.horsVue
      setArbres(fusion.entites)
      setCoucheArbres({ parcelle: selectedParcelleId, etat: "prete" })
    } catch {
      if (estActuelle()) setCoucheArbres({ parcelle: selectedParcelleId, etat: "echec" })
    }
  }, [selectedParcelleId])
  const fetchArbres = useDernierChargeur(chargerArbres)

  const couchesEnEchec = [
    coucheArbres.etat === "echec" ? "les arbres" : null,
    coucheObjets.etat === "echec" ? "les objets" : null,
    parcellesNonLues ? "les parcelles" : null,
    fondNonLu ? "l'image de fond" : null,
  ].filter((nom) => nom !== null)
  const couchesEnChargement = coucheArbres.etat === "chargement" || coucheObjets.etat === "chargement"
  const reessayerCouches = () => {
    if (coucheArbres.etat === "echec") {
      setCoucheArbres({ parcelle: selectedParcelleId, etat: "chargement" })
      void fetchArbres()
    }
    if (coucheObjets.etat === "echec") {
      setCoucheObjets({ parcelle: selectedParcelleId, etat: "chargement" })
      void fetchObjets()
    }
    if (parcellesNonLues) void fetchParcelles()
    if (fondNonLu) void relireFond()
  }

  // Charger les parcelles
  const fetchParcelles = React.useCallback(async () => {
    try {
      const response = await fetch("/api/carte")
      if (!response.ok) throw new Error("Erreur chargement")
      const data = await response.json()
      setParcellesNonLues(false)
      setParcelles((data as ParcelleApi[]).map((p) => ({
        id: p.id,
        nom: p.nom,
        usage: p.usage,
        couches: p.couches ?? [],
        geometry: p.geometry,
        plancheCount: p._count?.planches ?? 0,
        arbreCount: p._count?.arbres ?? 0,
      })))
    } catch {
      setParcellesNonLues(true)
    }
  }, [])

  /**
   * Planches rattachées à AUCUNE parcelle. `GET /api/jardin?parcelle=<id>`
   * filtre strictement sur `parcelleGeoId` : ces planches n'apparaissent donc
   * sur aucun plan filtré, et rien à l'écran ne le disait. Le cas n'a rien
   * d'exotique — le formulaire de création ne propose le champ « parcelle »
   * que si le compte en possède déjà une, si bien que toute personne qui crée
   * ses planches avant sa première parcelle les produit orphelines sans jamais
   * voir le champ (constaté sur un compte réel le 2026-08-26).
   */
  const [planchesSansParcelle, setPlanchesSansParcelle] = React.useState<{ id: string; nom: string }[]>([])
  const [rattachementEnCours, setRattachementEnCours] = React.useState(false)
  const fetchPlanchesSansParcelle = React.useCallback(async () => {
    if (!anneePrete || !vue.active) return
    const tour = ++vue.orphelines
    try {
      const response = await fetch(urlPlanJardin(annee, "none"))
      if (!response.ok) return
      const data = await response.json()
      if (!vue.active || tour !== vue.orphelines) return
      setPlanchesSansParcelle(
        Array.isArray(data)
          ? data.map((p: { id: string; nom: string }) => ({ id: p.id, nom: p.nom }))
          : []
      )
    } catch {
      // Silencieux : sans ce décompte le plan reste utilisable, il perd
      // seulement son explication.
    }
  }, [annee, anneePrete, vue])

  /** Rattache d'un geste les planches orphelines à la parcelle affichée. */
  const rattacherPlanchesSansParcelle = async () => {
    if (!selectedParcelleId || selectedParcelleId === "none") return
    if (planchesSansParcelle.length === 0) return
    setRattachementEnCours(true)
    try {
      const reponses = await Promise.all(
        planchesSansParcelle.map((p) =>
          fetch(`/api/planches/${encodeURIComponent(p.id)}`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ parcelleGeoId: selectedParcelleId }),
          }).catch(() => null)
        )
      )
      const echecs = reponses.filter((r) => !r || !r.ok).length
      const reussies = planchesSansParcelle.length - echecs
      if (echecs > 0) {
        toast({
          variant: "destructive",
          title: "Rattachement incomplet",
          description: `${reussies} planche(s) rattachée(s), ${echecs} en échec. Réessayez.`,
        })
      } else {
        toast({
          title: reussies > 1 ? `${reussies} planches rattachées` : "Planche rattachée",
          description: `Elles s'affichent maintenant sur ${selectedParcelle?.nom ?? "cette parcelle"}.`,
        })
      }
      await Promise.all([fetchPlanches(), fetchParcelles(), fetchPlanchesSansParcelle()])
    } finally {
      setRattachementEnCours(false)
    }
  }

  /**
   * Arbres rattachés à aucune parcelle (friction 2026-10-05 : 52 arbres d'un
   * compte nés orphelins, créés depuis la vue « toutes les parcelles »). Même
   * logique que les planches : on dit ce qui manque et on rattache d'un geste,
   * à la parcelle affichée, ou à la seule parcelle possible depuis la vue
   * d'ensemble.
   */
  const [arbresSansParcelle, setArbresSansParcelle] = React.useState<number[]>([])
  const [rattachementArbresEnCours, setRattachementArbresEnCours] = React.useState(false)
  // D348 — bandeau « arbres sans parcelle » reporté pour la session : lu dans
  // un effet (jamais pendant le rendu), il ne réapparaît pas à chaque visite.
  const [bandeauArbresReporte, setBandeauArbresReporte] = React.useState(false)
  React.useEffect(() => {
    try { setBandeauArbresReporte(sessionStorage.getItem("gleba_plan_arbres_sans_parcelle") === "plus-tard") } catch { /* stockage indisponible */ }
  }, [])
  const reporterBandeauArbres = () => {
    setBandeauArbresReporte(true)
    try { sessionStorage.setItem("gleba_plan_arbres_sans_parcelle", "plus-tard") } catch { /* stockage indisponible */ }
  }
  const fetchArbresSansParcelle = React.useCallback(async () => {
    try {
      const response = await fetch("/api/arbres?parcelle=none")
      if (!response.ok) return
      const data = await response.json()
      setArbresSansParcelle(Array.isArray(data) ? data.map((a: { id: number }) => a.id) : [])
    } catch {
      // Silencieux, comme pour les planches.
    }
  }, [])
  const parcelleCibleArbres = React.useMemo(() => {
    if (selectedParcelleId && selectedParcelleId !== "none") {
      return parcelles.find((p) => p.id === selectedParcelleId) ?? null
    }
    if (selectedParcelleId === "none") return null
    const id = parcelleParDefautArbre(parcelles)
    return id ? parcelles.find((p) => p.id === id) ?? null : null
  }, [parcelles, selectedParcelleId])
  const rattacherArbresSansParcelle = async () => {
    if (!parcelleCibleArbres || arbresSansParcelle.length === 0) return
    setRattachementArbresEnCours(true)
    try {
      const response = await fetch("/api/arbres/bulk-parcelle", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ arbreIds: arbresSansParcelle, parcelleGeoId: parcelleCibleArbres.id }),
      })
      const data = await response.json().catch(() => null)
      if (!response.ok) throw new Error(data?.error || "Rattachement impossible")
      const refuses = Array.isArray(data?.refusedIds) ? data.refusedIds.length : 0
      toast({
        variant: refuses > 0 ? "destructive" : undefined,
        title: `${data?.updated ?? 0} arbre(s) rattaché(s) à ${parcelleCibleArbres.nom}`,
        description: [
          refuses > 0 ? `${refuses} refusé(s) : espèce déjà suivie en lot agrégé sur cette parcelle.` : null,
          data?.avertissement ?? null,
        ].filter(Boolean).join(" ") || undefined,
      })
      await Promise.all([fetchArbres(), fetchParcelles(), fetchArbresSansParcelle()])
    } catch (error) {
      toast({
        variant: "destructive",
        title: "Erreur",
        description: error instanceof Error ? error.message : "Erreur inconnue",
      })
    } finally {
      setRattachementArbresEnCours(false)
    }
  }

  const [arbreEspecesRef, setArbreEspecesRef] = React.useState<EspeceCandidate[]>([])
  const [arbreVarietesLues, setArbreVarietesLues] = React.useState<{ id: string; nom?: string | null; especeId: string }[]>([])
  const [arbreFournisseursRef, setArbreFournisseursRef] = React.useState<string[]>([])

  const referentielArbres = useListesDeChoix(React.useCallback(() => lireListesDeChoix({
    "espèces": { url: "/api/especes?type=all_arbres&pageSize=500", recevoir: (json) => setArbreEspecesRef(lignesDe<EspeceCandidate>(json)) },
    "variétés": { url: "/api/varietes?pageSize=1000", recevoir: (json) => setArbreVarietesLues(lignesDe<{ id: string; nom?: string | null; especeId: string }>(json)) },
    "fournisseurs": { url: "/api/comptabilite/fournisseurs?actif=true", recevoir: (json) => setArbreFournisseursRef(lignesDe<{ nom: string }>(json).map((f) => f.nom).filter(Boolean)) },
  }), []))
  const arbreVarietesRef = React.useMemo(() => {
    const especes = new Set(arbreEspecesRef.map((e) => e.id))
    return arbreVarietesLues.filter((v) => especes.has(v.especeId))
  }, [arbreVarietesLues, arbreEspecesRef])

  const arbreEspeceOptions = React.useMemo(() => {
    const userEspeces = arbres.map(a => a.espece).filter(Boolean) as string[]
    return [...new Set([...arbreEspecesRef.map(nomEspeceArbre), ...userEspeces])]
      .sort(comparerTexte)
      .map(v => ({ value: v, label: v }))
  }, [arbres, arbreEspecesRef])

  // Variétés de l'espèce en cours seulement, comme la fiche et l'onglet Arbres.
  const varietesPour = React.useCallback((espece: string | null | undefined) =>
    varietesAProposer({ espece, referentiel: arbreVarietesRef, arbres, especes: arbreEspecesRef, userId: tenantId })
      .sort(comparerTexte)
      .map((v) => ({ value: v, label: v })),
  [arbreVarietesRef, arbres, arbreEspecesRef, tenantId])
  const varietesNouvelArbre = React.useMemo(() => showNewArbreDialog ? varietesPour(newArbre.espece) : [], [showNewArbreDialog, varietesPour, newArbre.espece])
  const especeSelection = selectedArbre === null ? undefined : arbres.find((a) => a.id === selectedArbre)?.espece
  const varietesSelection = React.useMemo(() => especeSelection === undefined ? [] : varietesPour(especeSelection), [varietesPour, especeSelection])
  // Espèce affichée quand la variété a été choisie, par arbre ("nouveau" pour le
  // dialogue) : la changer demande de confirmer la variété.
  const [varieteChoisiePour, setVarieteChoisiePour] = React.useState<Record<string, string>>({})
  // « Garder ou retirer M26 ? » : tant que la question est posée, l'espèce changée ne
  // s'enregistre pas ; la réponse relance l'envoi.
  const questionsArbresRef = React.useRef<Set<string>>(new Set())
  const noterQuestion = React.useCallback((cle: string, ouverte: boolean) => {
    if (ouverte) questionsArbresRef.current.add(cle)
    else if (questionsArbresRef.current.delete(cle)) marquerChangement()
  }, [marquerChangement])
  const varieteIncertaine = (cle: string | number, variete: string | null, espece: string | null, proposees: { value: string }[]) =>
    varieteAConfirmer({ variete, choisiePour: varieteChoisiePour[cle], espece, proposees: proposees.map((v) => v.value), especes: arbreEspecesRef, userId: tenantId })
  const arbreEnQuestion = arbres.find(a => a.id === selectedArbre)
  const varieteEnQuestion = !!arbreEnQuestion && varieteIncertaine(arbreEnQuestion.id, arbreEnQuestion.variete, arbreEnQuestion.espece, varietesSelection)
  React.useEffect(() => {
    if (selectedArbre) noterQuestion(`${selectedArbre}:variete`, varieteEnQuestion)
  }, [selectedArbre, varieteEnQuestion, noterQuestion])
  const noterQuestionPorteGreffe = React.useCallback((ouverte: boolean) => {
    if (selectedArbre) noterQuestion(`${selectedArbre}:porteGreffe`, ouverte)
  }, [selectedArbre, noterQuestion])

  const arbreFournisseurOptions = React.useMemo(() => {
    const userFournisseurs = arbres.map(a => a.fournisseur).filter(Boolean) as string[]
    return [...new Set([...arbreFournisseursRef, ...userFournisseurs])]
      .sort(comparerTexte)
      .map(v => ({ value: v, label: v }))
  }, [arbres, arbreFournisseursRef])

  const arbrePortGreffeOptions = React.useMemo(() => {
    const valeurs = arbres.map(a => a.porteGreffeRef?.nom ?? a.portGreffe).filter(Boolean) as string[]
    return [...new Set(valeurs)].sort(comparerTexte)
  }, [arbres])

  // Charger planches et objets quand la parcelle change
  React.useEffect(() => {
    setIsLoading(true)
    Promise.all([fetchPlanches(), fetchObjets()])
  }, [fetchPlanches, fetchObjets, chargerObjets])

  // Charger arbres et données de reference une seule fois
  React.useEffect(() => {
    Promise.all([fetchArbres(), fetchParcelles(), fetchPlanchesSansParcelle(), fetchArbresSansParcelle()])
  }, [fetchArbres, chargerArbres, fetchParcelles, fetchPlanchesSansParcelle, fetchArbresSansParcelle])

  // Le GPS et le plan utilisent deux repères indépendants : WGS84 pour le
  // relevé terrain, mètres SVG pour l'éditeur. Une capture issue de la
  // cartographie possède le contour de la parcelle en pixels image ; il sert
  // de géoréférencement pour projeter les arbres exactement sur le fond.
  React.useEffect(() => {
    if (!fond?.image) {
      setFondDimensions(null)
      return
    }
    let cancelled = false
    const image = new Image()
    image.onload = () => {
      if (!cancelled) {
        setFondDimensions({ width: image.naturalWidth, height: image.naturalHeight })
      }
    }
    image.onerror = () => {
      if (!cancelled) setFondDimensions(null)
    }
    image.src = fond.image
    return () => {
      cancelled = true
      image.onload = null
      image.onerror = null
    }
  }, [fond?.image])

  const selectedParcelle = React.useMemo(
    () => parcelles.find((parcelle) => parcelle.id === selectedParcelleId) ?? null,
    [parcelles, selectedParcelleId]
  )
  // Ne dépend volontairement pas de posX/posY : pendant un glisser-déposer,
  // l'arbre suit le pointeur jusqu'à la confirmation de la nouvelle position
  // GPS, sans déclencher un effet « aimant ».
  const arbresGpsKey = React.useMemo(
    () =>
      arbres
        .map((arbre) => `${arbre.id}:${arbre.parcelleGeoId ?? ""}:${arbre.gpsLat ?? ""}:${arbre.gpsLng ?? ""}`)
        .join("|"),
    [arbres]
  )

  React.useEffect(() => {
    if (
      !selectedParcelleId ||
      selectedParcelleId === "none" ||
      !selectedParcelle ||
      !fond ||
      fond.source !== "parcelle" ||
      fond.parcelleKey !== selectedParcelleId ||
      !fond.contour ||
      !fondDimensions
    ) {
      return
    }

    setArbres((arbresCourants) => {
      let modifie = false
      const projetes = arbresCourants.map((arbre) => {
        if (
          arbre.parcelleGeoId !== selectedParcelleId ||
          arbre.gpsLat == null ||
          arbre.gpsLng == null
        ) {
          return arbre
        }
        const position = projeterGpsSurPlan({
          gpsLat: arbre.gpsLat,
          gpsLng: arbre.gpsLng,
          geometryGeoJson: selectedParcelle.geometry,
          contour: fond.contour!,
          fond,
          imageWidth: fondDimensions.width,
          imageHeight: fondDimensions.height,
        })
        if (
          !position ||
          (Math.abs(position.x - arbre.posX) < 0.001 &&
            Math.abs(position.y - arbre.posY) < 0.001)
        ) {
          return arbre
        }
        modifie = true
        return { ...arbre, posX: position.x, posY: position.y }
      })
      return modifie ? projetes : arbresCourants
    })
  }, [
    arbresGpsKey,
    fond,
    fondDimensions,
    selectedParcelle,
    selectedParcelleId,
  ])

  /**
   * QA 2026-07-30 — On comptait seulement les arbres alignables. Un arbre dont
   * le relevé GPS tombe hors de la parcelle affichée n'est pas projetable : il
   * était dessiné à l'origine du plan sans le moindre avertissement, ce qui
   * invitait à le déplacer… et donc à écraser son relevé terrain par une
   * position fictive. On distingue désormais les deux populations.
   */
  const statsArbresGps = React.useMemo(() => {
    const inerte = { projetables: 0, nonProjetables: 0 }
    if (
      !selectedParcelleId ||
      selectedParcelleId === "none" ||
      !selectedParcelle ||
      !fond ||
      fond.source !== "parcelle" ||
      fond.parcelleKey !== selectedParcelleId ||
      !fond.contour ||
      !fondDimensions
    ) {
      return inerte
    }
    let projetables = 0
    let nonProjetables = 0
    for (const arbre of arbres) {
      if (
        arbre.parcelleGeoId !== selectedParcelleId ||
        arbre.gpsLat == null ||
        arbre.gpsLng == null
      ) {
        continue
      }
      const projection = projeterGpsSurPlan({
        gpsLat: arbre.gpsLat,
        gpsLng: arbre.gpsLng,
        geometryGeoJson: selectedParcelle.geometry,
        contour: fond.contour!,
        fond,
        imageWidth: fondDimensions.width,
        imageHeight: fondDimensions.height,
      })
      if (projection !== null) projetables += 1
      else nonProjetables += 1
    }
    return { projetables, nonProjetables }
  }, [arbres, fond, fondDimensions, selectedParcelle, selectedParcelleId])

  const arbresGpsProjetables = statsArbresGps.projetables
  const arbresGpsHorsCadre = statsArbresGps.nonProjetables

  const convertirPositionPlanEnGps = React.useCallback(
    (arbre: Arbre, x: number, y: number) => {
      if (
        arbre.gpsLat == null ||
        arbre.gpsLng == null ||
        !selectedParcelleId ||
        selectedParcelleId === "none" ||
        arbre.parcelleGeoId !== selectedParcelleId ||
        !selectedParcelle ||
        !fond ||
        fond.source !== "parcelle" ||
        fond.parcelleKey !== selectedParcelleId ||
        !fond.contour ||
        !fondDimensions
      ) {
        return null
      }

      return projeterPlanSurGps({
        posX: x,
        posY: y,
        geometryGeoJson: selectedParcelle.geometry,
        contour: fond.contour,
        fond,
        imageWidth: fondDimensions.width,
        imageHeight: fondDimensions.height,
      })
    },
    [fond, fondDimensions, selectedParcelle, selectedParcelleId]
  )

  // Règles d'association (calque liaisons favorables/défavorables)
  React.useEffect(() => {
    fetch("/api/associations")
      .then(r => (r.ok ? r.json() : []))
      .then((data) => {
        if (!Array.isArray(data)) return
        setReglesAssociations(
          data.map((a: RegleAssociation) => ({
            id: a.id,
            nom: a.nom,
            type: a.type,
            description: a.description,
            details: (a.details || []).map(d => ({
              especeId: d.especeId,
              familleId: d.familleId,
              groupe: d.groupe,
              requise: d.requise,
              notes: d.notes,
            })),
          }))
        )
      })
      .catch(() => {})
  }, [])

  // --- Plan vivant : tailles à la date affichée -------------------------

  // Cultures présentes à la date affichée, avec leur fraction de croissance
  const planchesAffichees = React.useMemo(() => {
    return planches.map(p => ({
      ...p,
      cultures: p.cultures
        .map(c => ({ ...c, croissance: croissanceCulture(c, dateAffichee) }))
        .filter(c => c.croissance !== null),
    }))
  }, [planches, dateAffichee])

  // Arbres : envergure dessinée à la date affichée (mesure du jour par défaut)
  const arbresAffiches = React.useMemo(() => {
    if (estAujourdhui) return arbres
    const aujourdHui = new Date()
    return arbres
      .map(a => ({ ...a, envergure: envergureArbreADate(a, dateAffichee, aujourdHui) }))
      .filter(a => a.envergure > 0.05)
  }, [arbres, estAujourdhui, dateAffichee])

  // Liaisons d'association entre planches voisines (centres < 4 m)
  const liaisons = React.useMemo<LiaisonAssociation[]>(() => {
    if (!layers.associations || reglesAssociations.length === 0) return []
    const actives = planchesAffichees.filter(p => p.cultures.length > 0 && p.posX !== null && p.posY !== null)
    const result: LiaisonAssociation[] = []
    for (let i = 0; i < actives.length; i++) {
      for (let j = i + 1; j < actives.length; j++) {
        const a = actives[i]
        const b = actives[j]
        const ax = (a.posX ?? 0) + (a.largeur ?? 0.8) / 2
        const ay = (a.posY ?? 0) + (a.longueur ?? 2) / 2
        const bx = (b.posX ?? 0) + (b.largeur ?? 0.8) / 2
        const by = (b.posY ?? 0) + (b.longueur ?? 2) / 2
        if (Math.hypot(bx - ax, by - ay) > 4) continue
        // Même moteur que les alertes : pivot, alias, règle d'espèce avant
        // règle de famille (voir `liaisonEntrePlanches`).
        const type = liaisonEntrePlanches(
          reglesAssociations,
          a.cultures.map(c => c.espece),
          b.cultures.map(c => c.espece)
        )
        if (type) result.push({ x1: ax, y1: ay, x2: bx, y2: by, type })
      }
    }
    return result
  }, [layers.associations, reglesAssociations, planchesAffichees])

  // Données de l'element selectionne
  const selectedPlancheData = isLoading ? undefined : planches.find(p => p.id === selectedPlanche)
  const selectedObjetData = objets.find(o => o.id === selectedObjet)
  const selectedArbreData = arbres.find(a => a.id === selectedArbre)
  const especeEnBase = (a: Arbre) => {
    const lue = ARBRE_PERSISTE.enBase(arbresSauvesRef.current.get(a.id), "espece")
    return typeof lue === "string" ? lue : null
  }
  // Pas un vrai `<button>` : en consultation, le panneau est verrouillé, et on
  // doit encore pouvoir le refermer.
  const boutonDeselection = (
    <Button asChild variant="ghost" size="icon" className="hidden cursor-pointer lg:inline-flex">
      <span aria-label="Désélectionner cet élément" {...actionnable(() => setSelection([]))}>
        <X className="h-4 w-4" />
      </span>
    </Button>
  )
  const nomSelection = selectedPlancheData?.nom || selectedPlancheData?.id || selectedObjetData?.nom || (selectedObjetData ? labelTypeObjet(selectedObjetData.type) : null) || selectedArbreData?.nom || (selection.length > 1 ? selection.length + ' éléments' : 'Sélection')

  // Parcelles proposées pour rattacher l'arbre sélectionné (mêmes règles que
  // la fiche /verger/[id] : compatibles verger + la parcelle déjà rattachée)
  const parcellesVergerOptions = React.useMemo(
    () =>
      parcelles
        .filter(p => parcelleCompatibleVerger(p) || p.id === selectedArbreData?.parcelleGeoId)
        .sort((a, b) => a.nom.localeCompare(b.nom, "fr")),
    [parcelles, selectedArbreData?.parcelleGeoId]
  )

  // Déplacer une planche
  const handlePlancheMove = (id: string, x: number, y: number) => {
    setPlanches(prev => prev.map(p =>
      p.id === id ? { ...p, posX: x, posY: y } : p
    ))
    marquerChangement()
  }

  // Déplacer un objet
  const handleObjetMove = (id: number, x: number, y: number) => {
    setObjets(prev => prev.map(o =>
      o.id === id ? { ...o, posX: x, posY: y } : o
    ))
    marquerChangement()
  }

  // Déplacer un arbre
  const handleArbreMove = (id: number, x: number, y: number) => {
    const arbre = arbresRef.current.find((item) => item.id === id)
    if (!arbre) return

    if (arbre.gpsLat != null && arbre.gpsLng != null) {
      const gps = convertirPositionPlanEnGps(arbre, x, y)
      if (!gps) {
        if (!gpsMoveBlockedRef.current.has(id)) {
          gpsMoveBlockedRef.current.add(id)
          toast({
            variant: "destructive",
            title: "Déplacement GPS impossible",
            description:
              "Sélectionnez la parcelle et son fond cartographique géoréférencé avant de déplacer cet arbre.",
          })
        }
        return
      }

      if (!pendingGpsMovesRef.current.has(id)) {
        pendingGpsMovesRef.current.set(id, { startX: arbre.posX, startY: arbre.posY })
        setPendingGpsMovesCount(pendingGpsMovesRef.current.size)
      }
      setArbres(prev => prev.map(a =>
        a.id === id ? { ...a, posX: x, posY: y } : a
      ))
      return
    }

    setArbres(prev => prev.map(a =>
      a.id === id ? { ...a, posX: x, posY: y } : a
    ))
    marquerChangement()
  }

  const handleArbreMoveEnd = async (
    id: number,
    x: number,
    y: number,
    startX: number,
    startY: number
  ) => {
    const pending = pendingGpsMovesRef.current.get(id)
    if (!pending) return

    const arbre = arbresRef.current.find((item) => item.id === id)
    const gps = arbre ? convertirPositionPlanEnGps(arbre, x, y) : null
    const nettoyerAttente = () => {
      pendingGpsMovesRef.current.delete(id)
      setPendingGpsMovesCount(pendingGpsMovesRef.current.size)
    }
    const restaurerPosition = () => {
      const origine = pending ?? { startX, startY }
      setArbres(prev => prev.map(a =>
        a.id === id ? { ...a, posX: origine.startX, posY: origine.startY } : a
      ))
    }

    if (!arbre || !gps) {
      restaurerPosition()
      nettoyerAttente()
      toast({
        variant: "destructive",
        title: "Position non enregistrée",
        description: "Ce point est hors de la zone cartographique géoréférencée.",
      })
      return
    }

    const confirme = await confirmDialog(
      `Déplacer « ${arbre.nom} » sur le plan remplacera son relevé GPS par ${gps.gpsLat.toFixed(7)}, ${gps.gpsLng.toFixed(7)}. Confirmer cette nouvelle position réelle ?`,
      {
        title: "Modifier les coordonnées GPS",
        confirmLabel: "Mettre à jour le GPS",
        cancelLabel: "Annuler",
        variant: "warning",
      }
    )

    if (!confirme) {
      restaurerPosition()
      nettoyerAttente()
      return
    }

    // L'arbre est déjà affiché à sa nouvelle place : annuler le ramène à celle d'avant.
    noterGeste({ ...lirePlan(), arbres: arbresRef.current.map(a => a.id === id ? { ...a, posX: pending.startX, posY: pending.startY } : a) })
    setArbres(prev => prev.map(a =>
      a.id === id
        ? { ...a, posX: x, posY: y, gpsLat: gps.gpsLat, gpsLng: gps.gpsLng }
        : a
    ))
    nettoyerAttente()
    marquerChangement()
    toast({
      title: "Position GPS mise à jour",
      description: `${arbre.nom} restera aligné sur la carte, le plan 2D et la vue 3D.`,
    })
  }

  // Gestion de la selection
  const handleSelectionChange = React.useCallback((newSelection: SelectionItem[]) => {
    gpsMoveBlockedRef.current.clear()
    setSelection(newSelection)
  }, [])

  // Déplacement groupé
  const handleGroupMove = React.useCallback((dx: number, dy: number) => {
    const selPlanches = new Set(selection.filter(s => s.type === 'planche').map(s => s.id as string))
    const selObjets = new Set(selection.filter(s => s.type === 'objet').map(s => s.id as number))
    const selArbres = new Set(selection.filter(s => s.type === 'arbre').map(s => s.id as number))
    const arbresGps = new Set(
      arbres
        .filter(a => selArbres.has(a.id) && a.gpsLat != null && a.gpsLng != null)
        .map(a => a.id)
    )

    if (selPlanches.size > 0) {
      setPlanches(prev => prev.map(p =>
        selPlanches.has(p.id) ? { ...p, posX: (p.posX ?? 0) + dx, posY: (p.posY ?? 0) + dy } : p
      ))
    }
    if (selObjets.size > 0) {
      setObjets(prev => prev.map(o =>
        selObjets.has(o.id) ? { ...o, posX: o.posX + dx, posY: o.posY + dy } : o
      ))
    }
    if (selArbres.size > 0) {
      setArbres(prev => prev.map(a =>
        selArbres.has(a.id) && !arbresGps.has(a.id)
          ? { ...a, posX: a.posX + dx, posY: a.posY + dy }
          : a
      ))
    }
    if (arbresGps.size > 0 && gpsMoveBlockedRef.current.size === 0) {
      arbresGps.forEach((id) => gpsMoveBlockedRef.current.add(id))
      toastRef.current({
        title: "Arbres GPS protégés",
        description:
          "Déplacez chaque arbre géolocalisé individuellement pour confirmer ses nouvelles coordonnées.",
      })
    }
    const arbreSansGps = Array.from(selArbres).some((id) => !arbresGps.has(id))
    if (selPlanches.size > 0 || selObjets.size > 0 || arbreSansGps) {
      marquerChangement()
    }
  }, [selection, arbres, marquerChangement])

  // Orienter une planche : angle absolu, déjà normalisé dans [0, 360) par
  // RotationControl (le schéma Zod refuse un angle négatif — audit 2026-07, #24).
  const handleSetRotationPlanche = (angle: number) => {
    if (!selectedPlanche) return
    setPlanches(prev => prev.map(p =>
      p.id === selectedPlanche ? { ...p, rotation2D: angle } : p
    ))
    marquerChangement()
  }

  // Orienter un objet
  const handleSetRotationObjet = (angle: number) => {
    if (!selectedObjet) return
    setObjets(prev => prev.map(o =>
      o.id === selectedObjet ? { ...o, rotation2D: angle } : o
    ))
    marquerChangement()
  }

  // Sauvegarder les positions. `depart` : on quitte le plan, rien ne rejouera
  // cet envoi ; à la fermeture de l'onglet, il doit en plus lui survivre.
  const handleSave = async (depart?: "ecran" | "fermeture") => {
    // Jamais retenu par un champ de l'inspecteur : une planche sans largeur, une fois
    // sélectionnée, arrêtait l'envoi de tout le plan sans un mot (revue du 2026-12-28).
    // Une frappe illisible n'arrive pas jusqu'à l'état (`ignorerIllisible`).
    // Témoin d'ordre : incrémenté à chaque changement d'état du plan (effet
    // ci-dessous). Si un déplacement survient pendant l'écriture, le compteur
    // aura bougé et `hasChanges` doit rester armé (ticket cmsx6ak15).
    const versionAuDepart = versionPlanRef.current
    // QA 2026-07-30 — Une position GPS en attente de confirmation ne doit pas
    // être persistée, mais le verrou portait sur TOUTE la sauvegarde : une
    // modale abandonnée sans réponse rendait planches, objets et tous les
    // autres arbres non sauvegardables, silencieusement et sans issue (il n'y a
    // pas de bouton « Enregistrer » manuel). Cf. src/lib/plan-sauvegarde.ts.
    // PLAN-01 : les modifications sorties de la vue par un rechargement
    // (file hors vue) partent avec celles qui sont affichées.
    const arbresHorsVue = enAttenteHorsVue(arbres, arbresHorsVueRef.current)
    const idsArbresHorsVue = new Set(arbresHorsVue.map(a => a.id))
    const { aEcrire: arbresAEcrire, differes: arbresDifferes } =
      partitionnerArbresPourSauvegarde([...arbres, ...arbresHorsVue], pendingGpsMovesRef.current.keys())
    const planchesAEcrire = aSauvegarder(planches, planchesSauveesRef.current, planchesHorsVueRef.current, empreintePlanche)
      .map(entite => ({ entite, champs: PLANCHE_PERSISTEE.changes(entite, planchesSauveesRef.current.get(entite.id)) }))
    const objetsAEcrire = aSauvegarder(objets, objetsSauvesRef.current, objetsHorsVueRef.current, empreinteObjet)
      .map(entite => ({ entite, champs: OBJET_PERSISTE.changes(entite, objetsSauvesRef.current.get(entite.id)) }))
    const enQuestion: string[] = []
    const arbresModifies = arbresAEcrire
      .filter(a => idsArbresHorsVue.has(a.id) || arbresSauvesRef.current.get(a.id) !== empreinteArbre(a))
      .map(entite => {
        const champs = ARBRE_PERSISTE.changes(entite, arbresSauvesRef.current.get(entite.id))
        if (questionsArbresRef.current.has(`${entite.id}:porteGreffe`) || questionsArbresRef.current.has(`${entite.id}:variete`)) {
          for (const champ of CHAMPS_DE_L_ESPECE) delete champs[champ]
          enQuestion.push(entite.nom || "sans nom")
        }
        return { entite, champs }
      })
      .filter(({ champs }) => Object.keys(champs).length > 0)
    const annoncerEchec = (annonce: AnnonceSauvegarde, refus: boolean) => {
      setEchecEnvoi({ ...annonce, refus, vue: [planches, objets, arbres] })
      // Le bandeau part avec le plan : le message suit sur l'écran suivant.
      if (depart) toast({ ...annonce, duration: Number.POSITIVE_INFINITY })
    }
    // On quitte le plan sans avoir répondu : l'espèce n'est pas enregistrée, le dire.
    if (depart && enQuestion.length > 0) {
      toast({
        variant: "destructive",
        title: "Changement d’espèce non enregistré",
        description: `Arbre « ${enQuestion[0]} » : il restait à garder ou retirer son porte-greffe ou sa variété. À refaire sur le plan.`,
        duration: Number.POSITIVE_INFINITY,
      })
    }
    setSaving(true)
    try {
      const planchePromises = planchesAEcrire.map(({ entite, champs }) =>
        fetch(`/api/planches/${encodeURIComponent(entite.id)}`, {
          method: "PUT",
          keepalive: depart === "fermeture",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(champs)
        })
      )

      const objetPromises = objetsAEcrire.map(({ entite, champs }) =>
        fetch(`/api/objets-jardin/${entite.id}`, {
          method: "PUT",
          keepalive: depart === "fermeture",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(champs)
        })
      )

      const arbrePromises = arbresModifies.map(({ entite, champs }) =>
        fetch(`/api/arbres/${entite.id}`, {
          method: "PUT",
          keepalive: depart === "fermeture",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(champs)
        })
      )

      // Envoi en vol : la base n'a plus forcément l'état de référence. Un geste
      // annulé entre-temps, puis le plan quitté, y laissait la place annulée.
      oublierEtatSauve(planchesSauveesRef.current, planchesAEcrire, PLANCHE_PERSISTEE.avancer)
      oublierEtatSauve(objetsSauvesRef.current, objetsAEcrire, OBJET_PERSISTE.avancer)
      oublierEtatSauve(arbresSauvesRef.current, arbresModifies, ARBRE_PERSISTE.avancer)
      const results = await Promise.all([...planchePromises, ...objetPromises, ...arbrePromises])
      const reussi = results.every(r => r.ok)

      // Un refus ne retient pas les autres : chaque élément accepté est à jour.
      const accepte = (debut: number) => (_: unknown, i: number) => results[debut + i].ok
      const debutObjets = planchesAEcrire.length
      const debutArbres = debutObjets + objetsAEcrire.length
      confirmerSauvegarde(planchesSauveesRef.current, planchesHorsVueRef.current, planchesAEcrire.filter(accepte(0)), PLANCHE_PERSISTEE.avancer)
      confirmerSauvegarde(objetsSauvesRef.current, objetsHorsVueRef.current, objetsAEcrire.filter(accepte(debutObjets)), OBJET_PERSISTE.avancer)
      confirmerSauvegarde(arbresSauvesRef.current, arbresHorsVueRef.current, arbresModifies.filter(accepte(debutArbres)), ARBRE_PERSISTE.avancer)
      let refus: RefusSauvegarde | undefined
      // Session expirée ou trop d'envois : cela passe, comme une panne.
      let aCorriger = results.every(r => r.status < 500 && r.status !== 401 && r.status !== 429)
      if (reussi) {
        setEchecEnvoi(null)
        if (versionPlanRef.current === versionAuDepart) setHasChanges(false)
      } else {
        const premier = results.findIndex(r => !r.ok)
        const planche = planchesAEcrire[premier]?.entite
        const objet = objetsAEcrire[premier - debutObjets]?.entite
        const arbre = arbresModifies[premier - debutArbres]?.entite
        const corps = await results[premier].json().catch(() => null)
        refus = {
          element: planche ? `planche « ${planche.nom || planche.id} »`
            : objet ? `objet « ${objet.nom || labelTypeObjet(objet.type)} »`
            : arbre?.nom ? `arbre « ${arbre.nom} »` : "arbre",
          motif: planche && !grilleDansLePlan([{ posX: planche.posX ?? 0, posY: planche.posY ?? 0 }])
            ? "Le plan s'arrête à 100 m : rapprochez cette planche pour l'enregistrer."
            : aCorriger && typeof corps?.error === "string" ? corps.error
            : depart ? "Le serveur n'a pas pu l'enregistrer : à refaire sur le plan."
            : "Le serveur n'a pas pu l'enregistrer. Nouvel essai automatique : gardez cette page ouverte.",
          autres: results.filter(r => !r.ok).length - 1,
        }
        // Un élément en file hors vue qui n'existe plus (404, supprimé
        // ailleurs) ne peut plus être écrit : le garder ferait échouer
        // toutes les sauvegardes suivantes. Le reste repart sans lui.
        const files = [
          ...planchesAEcrire.map(({ entite }) => [planchesHorsVueRef.current, entite.id] as const),
          ...objetsAEcrire.map(({ entite }) => [objetsHorsVueRef.current, entite.id] as const),
          ...arbresModifies.map(({ entite }) => [arbresHorsVueRef.current, entite.id] as const),
        ]
        results.forEach((r, i) => { if (r.status === 404 && files[i][0].delete(files[i][1])) aCorriger = false })
      }
      // Jamais « Plan sauvegardé » sans envoi (PLAN-01).
      const annonce = annonceSauvegarde({ envoyes: results.length, differes: arbresDifferes.length, reussi, refus })
      if (annonce && !reussi) annoncerEchec(annonce, aCorriger)
      else if (annonce) toast(annonce)
    } catch {
      annoncerEchec({
        variant: "destructive",
        title: "Plan non enregistré",
        description: depart
          ? "Pas de connexion au moment de quitter le plan : vos dernières modifications sont à refaire."
          : "Pas de connexion. Vos modifications restent affichées et repartiront au retour du réseau : gardez cette page ouverte.",
      }, false)
    } finally {
      setSaving(false)
    }
  }
  // Le minuteur s'arrête avec la page : un geste suivi aussitôt d'un clic vers
  // un autre écran, ou de la fermeture de l'onglet, était perdu sans un mot.
  envoiAuDepartRef.current = hasChanges || questionsArbresRef.current.size > 0 ? handleSave : null
  React.useEffect(() => {
    const fermer = () => { void envoiAuDepartRef.current?.("fermeture") }
    window.addEventListener("pagehide", fermer)
    return () => {
      window.removeEventListener("pagehide", fermer)
      envoiAuDepartRef.current = null
    }
  }, [envoiAuDepartRef])

  // Auto-save débounced (1s après le dernier changement)
  //
  // Ticket cmsx6ak15 (QA 2026-08-17, 🔴) — une planche déplacée de 4 m
  // revenait à 6 m après F5 : DEUX mètres seulement étaient persistés. Cause :
  // toute modification survenue PENDANT une sauvegarde en vol était perdue.
  // `saving` faisait sortir l'effet sans réarmer de minuteur, et `saving`
  // n'était pas dans les dépendances : sa retombée à `false` ne relançait donc
  // rien. La fin de la sauvegarde remettait par-dessus `hasChanges` à false,
  // effaçant le témoin des changements qu'elle n'avait pas écrits. Un
  // déplacement long (donc coupé par une sauvegarde intermédiaire) perdait
  // silencieusement son dernier segment — sans bouton « Enregistrer » pour
  // rattraper.
  React.useEffect(() => {
    // `pendingGpsMovesCount` ne bloque plus l'auto-save (cf. handleSave) : il
    // reste dans les dépendances pour relancer une sauvegarde dès qu'une
    // confirmation est tranchée.
    if (!hasChanges) return
    // Une sauvegarde est en vol : ne pas en lancer une seconde en parallèle,
    // mais l'effet sera rejoué à sa retombée (`saving` est en dépendance) et
    // réarmera le minuteur avec l'état le plus récent.
    if (saving) return
    // Refusé tel quel : le même envoi le serait encore, chaque seconde. Tout
    // changement du plan le relance ; une panne se rejoue, plus lentement.
    const inchange = echecEnvoi !== null && [planches, objets, arbres].every((liste, i) => liste === echecEnvoi.vue[i])
    if (inchange && echecEnvoi.refus) return
    if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current)
    autoSaveTimer.current = setTimeout(() => {
      handleSave()
    }, inchange ? 5000 : 1000)
    return () => {
      if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current)
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasChanges, saving, planches, objets, arbres, pendingGpsMovesCount])

  // Réorganiser en grille
  const handleReset = async () => {
    // Le plan est enregistré automatiquement : sans confirmation, un clic
    // remplaçait pour de bon l'emplacement dessiné de chaque planche.
    // Pendant un chargement ou après un échec, `planches` est la vue précédente.
    if (isLoading || planches.length === 0) return
    if (!(await confirmDialog(
      `Réorganiser le plan ?\n\nLes ${planches.length} planche(s) seront replacées en grille. Les objets et les arbres ne bougent pas. Vous pourrez annuler tant que vous restez sur ce plan.`
    ))) return
    // La grille entière est contrôlée avant d'être appliquée : une planche hors
    // du plan (100 m) serait refusée à l'enregistrement, les autres écrites (D258).
    if (!grilleDansLePlan(positionsEnGrille(planches))) {
      toast({
        variant: "destructive",
        title: "Réorganisation impossible",
        description: "La grille dépasserait les 100 m du plan (une planche est très longue). Rien n'a été déplacé : placez vos planches à la main.",
      })
      return
    }
    setPlanches(prev => {
      const positions = positionsEnGrille(prev)
      return grilleDansLePlan(positions) ? prev.map((p, i) => ({ ...p, ...positions[i] })) : prev
    })
    marquerChangement()
  }

  // Recentrer la vue
  const handleRecenter = () => {
    // Échelle d'ouverture, et défilement remis au début du plan (D384).
    setScale(16)
    setRecadrage((n) => n + 1)
  }

  // Créer une nouvelle planche
  // Parcelle proposée par défaut dans « Nouvelle planche » : celle du filtre
  // (« Non assigné » → « Sans parcelle », même sentinelle « none »).
  const parcelleFiltreCourante = selectedParcelleId ?? ""
  const ouvrirNouvellePlanche = () => {
    setNewPlanche(p => ({ ...p, parcelleGeoId: parcelleFiltreCourante }))
    setShowNewPlancheDialog(true)
  }

  // Planches de la parcelle cible, pour y trouver une position libre. L'état
  // `planches` ne porte que le filtre courant : si la cible est une autre
  // parcelle, on la lit à part, sinon la nouvelle planche se posait sur la
  // première planche de la cible.
  const planchesDeLaParcelle = async (parcelleGeoId: string | null): Promise<PlancheWithCulture[]> => {
    const filtreCourant = selectedParcelleId === "none" ? null : selectedParcelleId
    if (selectedParcelleId === null || filtreCourant === parcelleGeoId) {
      return planches.filter(p => (p.parcelleGeoId ?? null) === parcelleGeoId)
    }
    const response = await fetch(urlPlanJardin(annee, parcelleGeoId ?? "none"))
    // Lue comme vide, la parcelle posait la nouvelle planche sur la première des siennes.
    if (!response.ok) throw new Error("Les planches de cette parcelle n'ont pas pu être lues, et la nouvelle pourrait en recouvrir une. Réessayez.")
    return await response.json() as PlancheWithCulture[]
  }

  const handleCreatePlanche = async () => {
    if (saisieInvalide()) return
    if (!newPlanche.nom.trim()) {
      toast({ variant: "destructive", title: "Nom requis" })
      return
    }
    if (parcelles.length > 0 && newPlanche.parcelleGeoId === "") {
      toast({
        variant: "destructive",
        title: "Parcelle à choisir",
        description: "Indiquez la parcelle de la planche, ou « Sans parcelle ».",
      })
      return
    }
    const parcelleGeoId = newPlanche.parcelleGeoId === "none" ? null : newPlanche.parcelleGeoId || null

    try {
      // Position libre : sous les planches de la MÊME parcelle (le plan se lit
      // par parcelle), ou à leur droite au bout des 100 m du plan. Seulement
      // bornée, la troisième planche de 50 m recouvrait la deuxième.
      const { placements } = placerPlanches([
        ...await planchesDeLaParcelle(parcelleGeoId),
        { largeur: newPlanche.largeur, longueur: newPlanche.longueur, posX: null, posY: null },
      ])
      const { posX, posY } = placements[placements.length - 1]

      const response = await fetch("/api/planches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nom: newPlanche.nom,
          largeur: newPlanche.largeur,
          longueur: newPlanche.longueur,
          surface: newPlanche.largeur * newPlanche.longueur,
          posX,
          posY,
          parcelleGeoId: parcelleGeoId ?? undefined,
        })
      })

      if (!response.ok) {
        const err = await response.json()
        // Un 400 de validation nomme son champ : « Données invalides » seul ne
        // disait rien de ce qu'il fallait corriger.
        const champs = err?.details?.fieldErrors
          ? Object.entries(err.details.fieldErrors as Record<string, string[]>)
              .map(([champ, msgs]) => `${champ} : ${msgs.join(", ")}`)
              .join(" ; ")
          : ""
        throw new Error(champs ? `${err.error || "Données invalides"} (${champs})` : err.error || "Erreur création")
      }

      toast({ title: "Planche créée", description: newPlanche.nom })
      setShowNewPlancheDialog(false)
      setNewPlanche({ nom: "", largeur: settings.defaultPlancheLargeur, longueur: settings.defaultPlancheLongueur, parcelleGeoId: "" })
      fetchPlanches()
    } catch (error) {
      toast({
        variant: "destructive",
        title: "Erreur",
        description: error instanceof Error ? error.message : "Erreur inconnue"
      })
    }
  }

  // Renommage de la planche sélectionnée, depuis l'en-tête du panneau.
  const [nomPlancheEdite, setNomPlancheEdite] = React.useState<string | null>(null)

  // Repartir du nom réel dès qu'on change de sélection.
  React.useEffect(() => { setNomPlancheEdite(null) }, [selectedPlanche])

  // Échap annule le renommage : le blur qui suit ne doit rien enregistrer. Une
  // référence, parce que le blur s'exécute avec le brouillon du rendu courant,
  // avant que sa remise à zéro ne soit appliquée (équipe debug, D284).
  const annulationRenommageRef = React.useRef(false)
  const renommerPlanche = async () => {
    const source = selectedPlancheData
    const saisi = nomPlancheEdite?.trim()
    setNomPlancheEdite(null)
    if (annulationRenommageRef.current) {
      annulationRenommageRef.current = false
      return
    }
    if (!source || !saisi || saisi === source.nom) return

    try {
      const response = await fetch(`/api/planches/${encodeURIComponent(source.id)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nom: saisi }),
      })
      const payload = await response.json().catch(() => null)
      if (!response.ok) throw new Error(payload?.error || "Erreur renommage")

      toast({ title: "Planche renommée", description: saisi })
      await fetchPlanches()
    } catch (error) {
      toast({
        variant: "destructive",
        title: "Renommage impossible",
        description: error instanceof Error ? error.message : "Erreur inconnue",
      })
    }
  }

  // Supprimer la planche sélectionnée
  const handleDeletePlanche = async () => {
    if (!selectedPlanche) return
    const plancheNom = selectedPlancheData?.nom || selectedPlanche
    if (!(await confirmDialog(`Supprimer la planche "${plancheNom}" ?`))) return

    try {
      const response = await fetch(`/api/planches/${encodeURIComponent(selectedPlanche)}`, {
        method: "DELETE"
      })

      if (!response.ok) {
        const err = await response.json()
        throw new Error(err.error || "Erreur suppression")
      }

      supprimesRef.current.planches.add(selectedPlanche)
      toast({ title: "Planche supprimée" })
      setSelection([])
      fetchPlanches()
    } catch (error) {
      toast({
        variant: "destructive",
        title: "Erreur",
        description: error instanceof Error ? error.message : "Erreur inconnue"
      })
    }
  }

  // Dupliquer la planche sélectionnée, éventuellement en plusieurs exemplaires.
  //
  // Friction observée le 2026-07-30 : un utilisateur voulait dix planches
  // identiques. Le seul chemin était de cliquer dix fois, et chaque copie
  // reprenait le nom déjà suffixé de la précédente → « 4-copie-copie-copie… ».
  // On numérote désormais à partir du nom de base, et on aligne les copies le
  // long de la largeur au lieu de les décaler en diagonale d'un mètre.
  //
  // Ticket QA du 2026-10-19 : l'écran recopiait lui-même les seules colonnes
  // chargées pour dessiner le plan ; îlot, type, sol, rétention et rotation
  // étaient perdus. Noms, positions et terrain sont désormais décidés par la
  // route, qui relit la source en base (`src/lib/planches/copie.ts`), comme
  // pour les arbres. La sauvegarde en attente est d'abord écrite pour que les
  // copies partent de la position affichée.
  const handleDuplicatePlanche = async (nombre = 1) => {
    if (!selectedPlanche) return
    const source = planches.find(p => p.id === selectedPlanche)
    if (!source) return
    try {
      // La route part de la position EN BASE. Une source déplacée, ou ancienne
      // sans coordonnées et posée automatiquement à l'écran (sans armer
      // `hasChanges`), est d'abord écrite ; sinon les copies tomberaient loin
      // d'elle. `handleSave` n'avance l'état sauvé qu'en cas de succès : on le
      // relit avant d'appeler la route.
      const sourceNonSauvee = () =>
        entitesModifiees([source], planchesSauveesRef.current, empreintePlanche).length > 0
      if (hasChanges || sourceNonSauvee()) {
        await handleSave()
        if (sourceNonSauvee()) {
          throw new Error("La position de la planche n'a pas pu être enregistrée : duplication annulée.")
        }
      }
      const response = await fetch(`/api/planches/${encodeURIComponent(selectedPlanche)}/dupliquer`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nombre: Math.max(1, Math.min(nombre, MAX_COPIES_PLANCHE)) }),
      })
      const data = await response.json().catch(() => null)
      if (!response.ok) throw new Error(data?.error || "Erreur duplication")
      const creees: { id: string; nom: string }[] = data?.planches ?? []

      toast({
        title: creees.length > 1 ? `${creees.length} planches créées` : "Planche dupliquée",
        description: creees.map(p => p.nom).join(", "),
      })
      await Promise.all([fetchPlanches(), fetchPlanchesSansParcelle()])
      const derniere = creees[creees.length - 1]
      if (derniere) { setSelection([{ type: 'planche', id: derniere.id }]); setDetailsMobilesOuverts(true) }
    } catch (error) {
      await fetchPlanches()
      toast({
        variant: "destructive",
        title: "Erreur",
        description: error instanceof Error ? error.message : "Erreur inconnue"
      })
    }
  }

  // Reclasser une planche en objet du plan.
  //
  // Faute de types bâti, l'outil « planche » servait à dessiner murs et
  // clôtures. Supprimer puis redessiner ferait perdre le placement, qui est
  // l'essentiel du travail de tracé. L'API refuse la conversion dès qu'un
  // historique de culture existe : dans ce cas c'est une vraie planche.
  const handleConvertirPlanche = async (type: string) => {
    if (!selectedPlanche) return
    const source = selectedPlancheData
    const label = labelTypeObjet(type)
    if (!(await confirmDialog(
      `Reclasser « ${source?.nom || selectedPlanche} » en ${label.toLowerCase()} ? La planche disparaît de la liste des planches ; sa position et ses dimensions sont conservées.`
    ))) return

    try {
      const response = await fetch(
        `/api/planches/${encodeURIComponent(selectedPlanche)}/convertir-en-objet`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ type }),
        }
      )
      const payload = await response.json().catch(() => null)
      if (!response.ok) throw new Error(payload?.error || "Erreur conversion")

      supprimesRef.current.planches.add(selectedPlanche)
      toast({ title: `Reclassé en ${label.toLowerCase()}`, description: source?.nom })
      setSelection(payload?.objet?.id ? [{ type: 'objet', id: payload.objet.id }] : [])
      setDetailsMobilesOuverts(Boolean(payload?.objet?.id))
      await Promise.all([fetchPlanches(), fetchObjets()])
    } catch (error) {
      toast({
        variant: "destructive",
        title: "Conversion impossible",
        description: error instanceof Error ? error.message : "Erreur inconnue",
      })
    }
  }

  // Créer un nouvel objet
  // Depuis « Toutes les parcelles », la sienne se choisit, comme pour une
  // planche : sans parcelle, il manquait au plan de chacune sans un mot.
  const parcelleObjetAChoisir = parcelles.length > 0 && !parcelleDeCreation(selectedParcelleId)
  /** Celle choisie, sinon celle du filtre ou la seule du compte, même lue après l'ouverture de la fenêtre. */
  const parcelleNouvelObjet = newObjet.parcelleGeoId || parcelleFiltreCourante || (parcelles.length === 1 ? parcelles[0].id : "")
  const ouvrirNouvelObjet = () => {
    setNewObjet(o => ({ ...o, parcelleGeoId: "" }))
    setShowNewObjetDialog(true)
  }
  // Venu de l'élevage dessiner un bâtiment : la fenêtre s'ouvre sur ce type, et l'adresse l'oublie.
  React.useEffect(() => {
    const recherche = sansAjoutBatiment(window.location.search)
    if (!peutEcrire || recherche === null) return
    window.history.replaceState(null, "", window.location.pathname + recherche)
    setNewObjet(o => ({ ...o, type: "batiment", ...gabaritObjet("batiment") }))
    setShowNewObjetDialog(true)
  }, [peutEcrire])
  const handleCreateObjet = async () => {
    if (saisieInvalide()) return
    // Audit #35 : refuser les dimensions nulles (un champ vidé donnait 0 via
    // `parseFloat("")||0`) → objet créé mais invisible sur le plan.
    if (!newObjet.largeur || newObjet.largeur <= 0 || !newObjet.longueur || newObjet.longueur <= 0) {
      toast({ variant: "destructive", title: "Dimensions requises", description: "Largeur et longueur doivent être supérieures à 0." })
      return
    }
    if (parcelleObjetAChoisir && !parcelleNouvelObjet) {
      toast({ variant: "destructive", title: "Parcelle à choisir", description: "Indiquez la parcelle de l'objet, ou « Sans parcelle »." })
      return
    }
    try {
      // Trouver une position libre
      let maxY = 0
      planches.forEach(p => {
        const bottom = (p.posY || 0) + (p.longueur || 2)
        if (bottom > maxY) maxY = bottom
      })
      objets.forEach(o => {
        const bottom = o.posY + o.longueur
        if (bottom > maxY) maxY = bottom
      })

      const response = await fetch("/api/objets-jardin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nom: newObjet.nom || null,
          type: newObjet.type,
          largeur: newObjet.largeur,
          longueur: newObjet.longueur,
          posX: 0,
          posY: maxY + 0.5,
          parcelleGeoId: parcelleDeCreation(parcelleObjetAChoisir ? parcelleNouvelObjet : selectedParcelleId),
        })
      })

      if (!response.ok) {
        const err = await response.json()
        throw new Error(err.error || "Erreur création")
      }

      toast({ title: "Objet créé" })
      setShowNewObjetDialog(false)
      // On garde le type qui vient d'être utilisé, avec son gabarit : créer
      // plusieurs murs à la suite est le cas courant.
      setNewObjet(o => ({ nom: "", type: o.type, ...gabaritObjet(o.type), parcelleGeoId: "" }))
      fetchObjets()
    } catch (error) {
      toast({
        variant: "destructive",
        title: "Erreur",
        description: error instanceof Error ? error.message : "Erreur inconnue"
      })
    }
  }

  // Supprimer l'objet sélectionné
  const handleDeleteObjet = async () => {
    if (!selectedObjet) return
    if (!(await confirmDialog("Supprimer cet objet ?"))) return

    try {
      const response = await fetch(`/api/objets-jardin/${selectedObjet}`, {
        method: "DELETE"
      })

      if (!response.ok) {
        const err = await response.json()
        throw new Error(err.error || "Erreur suppression")
      }

      supprimesRef.current.objets.add(selectedObjet)
      toast({ title: "Objet supprimé" })
      setSelection([])
      fetchObjets()
    } catch (error) {
      toast({
        variant: "destructive",
        title: "Erreur",
        description: error instanceof Error ? error.message : "Erreur inconnue"
      })
    }
  }

  // Dupliquer l'objet sélectionné, éventuellement en plusieurs exemplaires.
  //
  // L'objet n'avait qu'une duplication unitaire, posée en diagonale (+1, +1).
  // Tracer un mur ou une clôture imposait donc de créer chaque tronçon puis de
  // le replacer à la main, là où la planche offrait déjà « Dupliquer ×N » — ce
  // qui poussait à dessiner du bâti avec des planches.
  // Les copies suivent désormais l'orientation propre de l'objet : un élément
  // linéaire s'enchaîne bout à bout, le reste se pose côte à côte
  // (cf. poseCopieObjet).
  const handleDuplicateObjet = async (nombre = 1) => {
    if (!selectedObjet) return
    const source = objets.find(o => o.id === selectedObjet)
    if (!source) return

    const copies = Math.max(1, Math.min(nombre, MAX_COPIES_PLANCHE))
    const { lineaire, label } = typeObjet(source.type)
    // Un objet sans nom le reste : numéroter « (2) » un objet anonyme
    // n'apporterait rien sur le plan.
    const noms: (string | null)[] = source.nom
      ? nomsCopiesEnLot(source.nom, objets.map(o => o.nom || "").filter(Boolean), copies)
      : Array.from({ length: copies }, () => null)

    try {
      let dernierId: number | null = null
      for (const [index, nom] of noms.entries()) {
        const { posX, posY } = poseCopieObjet(source, index + 1, lineaire)
        const response = await fetch("/api/objets-jardin", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            nom,
            type: source.type,
            largeur: source.largeur,
            longueur: source.longueur,
            posX,
            posY,
            rotation2D: source.rotation2D,
            couleur: source.couleur,
            // D349 — la copie reste dans la parcelle de sa source, quel que soit
            // le filtre affiché (elle partait en « Non assigné » sous « Toutes »).
            parcelleGeoId: source.parcelleGeoId ?? null,
          })
        })

        if (!response.ok) {
          const err = await response.json()
          throw new Error(err.error || "Erreur duplication")
        }

        const created = await response.json()
        dernierId = created.id
      }

      toast({
        title: copies === 1
          ? "Objet dupliqué"
          : lineaire
            ? `${copies} tronçons ajoutés`
            : `${copies} objets créés`,
        description: source.nom ? noms.join(", ") : label,
      })
      await fetchObjets()
      if (dernierId !== null) { setSelection([{ type: 'objet', id: dernierId }]); setDetailsMobilesOuverts(true) }
    } catch (error) {
      // Comme pour les planches : les copies créées avant l'échec sont
      // conservées, on rafraîchit pour montrer l'état réel.
      await fetchObjets()
      toast({
        variant: "destructive",
        title: "Erreur",
        description: error instanceof Error ? error.message : "Erreur inconnue"
      })
    }
  }

  // Créer un nouvel arbre
  const handleCreateArbre = async () => {
    if (saisieInvalide()) return
    if (!newArbre.nom.trim()) {
      toast({ variant: "destructive", title: "Nom requis" })
      return
    }
    // Friction du 2026-08-12 : un arbre créé ici sans espèce n'obtenait aucun
    // calendrier d'entretien et sortait « Productif » le jour de sa
    // plantation (la création rapide force `datePlantation` à aujourd'hui).
    // L'API la refuse désormais : on le dit avant l'aller-retour.
    if (!newArbre.espece.trim()) {
      toast({
        variant: "destructive",
        title: "Espèce requise",
        description: "Elle conditionne le calendrier d'entretien et l'âge d'entrée en production.",
      })
      return
    }

    try {
      // Trouver une position libre
      let maxY = 0
      planches.forEach(p => {
        const bottom = (p.posY || 0) + (p.longueur || 2)
        if (bottom > maxY) maxY = bottom
      })
      objets.forEach(o => {
        const bottom = o.posY + o.longueur
        if (bottom > maxY) maxY = bottom
      })
      arbres.forEach(a => {
        const bottom = a.posY + a.envergure / 2
        if (bottom > maxY) maxY = bottom
      })

      const response = await fetch("/api/arbres", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nom: newArbre.nom.trim(),
          type: newArbre.type,
          espece: newArbre.espece.trim(),
          variete: newArbre.variete || null,
          fournisseur: newArbre.fournisseur || null,
          envergure: newArbre.envergure,
          envergureAdulte: newArbre.envergureAdulte || null,
          posX: 2,
          posY: maxY + 1,
          // datePlantation est requise par l'API ; la création rapide depuis
          // le plan ne la demande pas → date du jour par défaut (audit #22).
          datePlantation: todayLocalISO(),
          parcelleGeoId: parcelleDeCreation(selectedParcelleId),
        })
      })

      if (!response.ok) {
        const err = await response.json()
        throw new Error(err.error || "Erreur création")
      }

      // Avertissement d'adéquation géographique (ex. fruitier à besoin de froid
      // en zone tropicale) renvoyé par l'API — non bloquant.
      const created = await response.json().catch(() => null)
      const precisions = [
        // Ticket cmvnopnsu — la création génère le calendrier d'entretien :
        // le plan l'annonce comme la liste des arbres.
        created?.calendrierGenere ? "Calendrier d'entretien généré." : null,
        created?.especeHorsCatalogue
          ? `« ${created.espece} » n'est pas au catalogue : pas de calendrier d'entretien ni de contrôle climatique automatiques.`
          : null,
        created?.parcelleAttribueeAuto && created?.parcelleGeoId
          ? `Rattaché à ${parcelles.find(p => p.id === created.parcelleGeoId)?.nom ?? "votre parcelle"}.`
          : null,
      ].filter(Boolean).join(" ")
      if (created?.avertissementZone) {
        toast({
          title: "Arbre créé — attention à votre climat",
          description: `${created.espece ?? newArbre.espece} : ${created.avertissementZone}.${precisions ? ` ${precisions}` : ""}`,
        })
      } else {
        toast({ title: "Arbre créé", description: [newArbre.nom, precisions].filter(Boolean).join(" — ") })
      }
      setShowNewArbreDialog(false)
      setNewArbre({ nom: "", type: "fruitier", espece: "", variete: "", fournisseur: "", envergure: 2, envergureAdulte: "" })
      fetchArbres()
      fetchArbresSansParcelle()
    } catch (error) {
      toast({
        variant: "destructive",
        title: "Erreur",
        description: error instanceof Error ? error.message : "Erreur inconnue"
      })
    }
  }

  // Dupliquer l'arbre sélectionné (friction 2026-10-05 : 52 arbres saisis un
  // par un, et un visiteur de la démo qui demandait comment faire). Les
  // positions et noms sont calculés côté serveur, la sauvegarde en attente est
  // d'abord écrite pour que la copie parte de la position affichée.
  // L'achat n'est recopié que si la case du menu est cochée (revue du
  // 2026-10-29 : une dépense d'achat par copie naissait sans prévenir).
  const handleDuplicateArbre = async (nombre = 1, recopierAchat = false) => {
    if (!selectedArbre) return
    const source = arbres.find(a => a.id === selectedArbre)
    try {
      if (hasChanges) {
        await handleSave()
        // La route part de la fiche EN BASE : pas de copie d'un arbre qui n'a pas pu y être écrit.
        if (source && entitesModifiees([source], arbresSauvesRef.current, empreinteArbre).length > 0) {
          throw new Error("Les dernières modifications de cet arbre ne sont pas enregistrées : duplication annulée.")
        }
      }
      const response = await fetch(`/api/arbres/${selectedArbre}/dupliquer`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nombre, recopierAchat }),
      })
      const data = await response.json().catch(() => null)
      if (!response.ok) throw new Error(data?.error || "Erreur duplication")
      const noms: string[] = (data?.arbres ?? []).map((a: { nom: string }) => a.nom)
      const achats = Number(data?.achatsRecopies) || 0
      toast({
        title: noms.length > 1 ? `${noms.length} arbres créés` : "Arbre dupliqué",
        description: [noms.join(", "), achats === 0 ? null : achats === 1 ? "1 dépense d'achat créée" : `${achats} dépenses d'achat créées`]
          .filter(Boolean).join(". "),
      })
      await Promise.all([fetchArbres(), fetchArbresSansParcelle()])
      const dernier = data?.arbres?.[data.arbres.length - 1]
      if (dernier) { setSelection([{ type: 'arbre', id: dernier.id }]); setDetailsMobilesOuverts(true) }
    } catch (error) {
      await fetchArbres()
      toast({
        variant: "destructive",
        title: "Erreur",
        description: error instanceof Error ? error.message : "Erreur inconnue",
      })
    }
  }

  // Supprimer l'arbre sélectionné
  const handleDeleteArbre = async () => {
    if (!selectedArbre) return
    const arbre = arbres.find(a => a.id === selectedArbre)
    // Revue du 2026-10-29 : la dépense d'achat sans versement part avec l'arbre.
    const achat = (arbre?.prixAchat ?? 0) > 0 ? " Sa dépense d'achat sera supprimée aussi." : ""
    if (!(await confirmDialog(`Supprimer l'arbre "${arbre?.nom}" ?${achat}`))) return

    try {
      const response = await fetch(`/api/arbres/${selectedArbre}`, {
        method: "DELETE"
      })

      if (!response.ok) {
        const err = await response.json()
        throw new Error(err.error || "Erreur suppression")
      }

      supprimesRef.current.arbres.add(selectedArbre)
      toast({ title: "Arbre supprimé" })
      setSelection([])
      fetchArbres()
    } catch (error) {
      toast({
        variant: "destructive",
        title: "Erreur",
        description: error instanceof Error ? error.message : "Erreur inconnue"
      })
    }
  }

  // --- Image de fond : upload, suppression, calibration 2 points ---

  const handleFondFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (fondFileInputRef.current) fondFileInputRef.current.value = ""
    if (!file) return
    const result = await televerserImage(file).catch((e: unknown) => ({ ok: false, erreur: e instanceof Error ? e.message : undefined }))
    if (result.ok) {
      toast({
        title: "Image de fond enregistrée",
        description: "Calibrez maintenant l'échelle en cliquant 2 repères connus du plan.",
      })
    } else {
      toast({ variant: "destructive", title: "Image non enregistrée", description: result.erreur ?? "L'envoi a échoué. Réessayez." })
    }
  }

  const handleFondRemove = async () => {
    if (!fond) return
    const cible = fond.source === 'global' ? "le fond commun à toutes les parcelles" : "le fond de cette parcelle"
    if (!(await confirmDialog(`Supprimer ${cible} ?`))) return
    const ok = await supprimerImage().catch(() => false)
    toast(ok ? { title: "Image de fond supprimée" } : { variant: "destructive", title: "Erreur", description: "Suppression impossible" })
  }

  // 2 points cliqués sur le plan → demander la distance réelle
  const handleCalibrate = React.useCallback((p1: { x: number; y: number }, p2: { x: number; y: number }) => {
    setCalibPoints({ p1, p2 })
    setCalibDistance("")
  }, [])

  const handleCalibrateApply = async () => {
    if (!calibPoints || !fond) return
    const distanceReelle = parseFloat(calibDistance.replace(",", "."))
    if (!Number.isFinite(distanceReelle) || distanceReelle <= 0) {
      toast({ variant: "destructive", title: "Distance invalide", description: "Saisissez la distance réelle en mètres." })
      return
    }
    // Dimensions naturelles de l'image (data URL locale, chargement immédiat)
    const img = new window.Image()
    try {
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve()
        img.onerror = () => reject(new Error("Image illisible"))
        img.src = fond.image
      })
    } catch {
      toast({ variant: "destructive", title: "Erreur", description: "Impossible de lire l'image de fond" })
      return
    }
    const reglages = calibrerFond({
      p1: calibPoints.p1,
      p2: calibPoints.p2,
      distanceReelle,
      fond,
      imageWidth: img.naturalWidth,
      imageHeight: img.naturalHeight,
    })
    if (!reglages) {
      toast({ variant: "destructive", title: "Calibration impossible", description: "Les deux points sont trop proches." })
      return
    }
    majReglages(reglages)
    setCalibPoints(null)
    setTool('select')
    toast({
      title: "Échelle calibrée",
      description: `1 pixel de l'image = ${formatNombre(reglages.scale, 3)} m. Le plan respecte maintenant l'échelle réelle.`,
    })
  }

  // Export PNG du plan : sérialise le SVG (fond inclus, en data URL) puis
  // rastérise sur canvas. Plafonné à ~8k px pour rester dans les limites canvas.
  const handleExportPng = async () => {
    const svg = planContainerRef.current?.querySelector("svg")
    if (!svg) {
      toast({ variant: "destructive", title: "Erreur", description: "Aucun plan à exporter" })
      return
    }
    setExportingPng(true)
    let svgUrl: string | null = null
    try {
      const clone = svg.cloneNode(true) as SVGSVGElement
      clone.setAttribute("xmlns", "http://www.w3.org/2000/svg")
      // Taille lue avec la copie : un zoom pendant le chargement de la police
      // change le plan affiché, pas l'image, qui serait alors déformée.
      const wPx = svg.width.baseVal.value
      const hPx = svg.height.baseVal.value
      const facteur = Math.max(0.5, Math.min(2, 8192 / Math.max(wPx, hPx)))
      // La police du plan suit l'image, sinon les noms prennent celle du
      // navigateur, plus large, et débordent du cadre (D357). Introuvable,
      // illisible ou trop lente : l'export se fait sans elle.
      await embarquerPolicePlan(svg, clone).catch(() => false)
      const xml = new XMLSerializer().serializeToString(clone)
      svgUrl = URL.createObjectURL(new Blob([xml], { type: "image/svg+xml;charset=utf-8" }))
      const img = new window.Image()
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve()
        img.onerror = () => reject(new Error("Rendu du plan impossible"))
        img.src = svgUrl!
      })
      const canvas = document.createElement("canvas")
      canvas.width = Math.round(wPx * facteur)
      canvas.height = Math.round(hPx * facteur)
      const ctx = canvas.getContext("2d")
      if (!ctx) throw new Error("Canvas indisponible")
      ctx.fillStyle = "#ffffff"
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
      const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/png"))
      if (!blob) throw new Error("Export PNG impossible")
      const a = document.createElement("a")
      a.href = URL.createObjectURL(blob)
      a.download = `plan-jardin-${todayLocalISO()}.png`
      document.body.appendChild(a)
      a.click()
      URL.revokeObjectURL(a.href)
      document.body.removeChild(a)
      toast({ title: "Plan exporté", description: "Image PNG téléchargée" })
    } catch (error) {
      toast({
        variant: "destructive",
        title: "Erreur",
        description: error instanceof Error ? error.message : "Export impossible",
      })
    } finally {
      if (svgUrl) URL.revokeObjectURL(svgUrl)
      setExportingPng(false)
    }
  }

  // Ce que le plan dessine à la date affichée, pas la campagne entière
  // (FB-FUFTFD) : légende, sélection par espèce, compteurs et arrosage.
  const planchesProjetees = React.useMemo(() => isLoading ? [] : planchesAffichees, [isLoading, planchesAffichees])
  const arrosage = useArrosagePlan({
    reglage: reglageArrosage, jour: jourAffiche, aujourdhui: estAujourdhui, planches: isLoading ? null : planchesProjetees,
  })
  const arrosageVisible = arrosage.etat !== "inactif"
  const arrosageAllume = arrosageEnfonce(reglageArrosage, arrosage)

  // Menu des calques d'affichage (utilisé dans les deux barres d'outils)
  const calquesMenu = (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="icon" aria-label="Calques d'affichage" title="Calques d'affichage">
          <LayersIcon className="h-4 w-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuCheckboxItem
          checked={layers.fond}
          onCheckedChange={(v) => setLayers(l => ({ ...l, fond: !!v }))}
        >
          Image de fond
        </DropdownMenuCheckboxItem>
        <DropdownMenuCheckboxItem
          checked={layers.grille}
          onCheckedChange={(v) => setLayers(l => ({ ...l, grille: !!v }))}
        >
          Grille
        </DropdownMenuCheckboxItem>
        <DropdownMenuCheckboxItem
          checked={layers.etiquettes}
          onCheckedChange={(v) => setLayers(l => ({ ...l, etiquettes: !!v }))}
        >
          Étiquettes
        </DropdownMenuCheckboxItem>
        <DropdownMenuCheckboxItem
          checked={layers.projectionAdulte}
          onCheckedChange={(v) => setLayers(l => ({ ...l, projectionAdulte: !!v }))}
        >
          Projection adulte des arbres
        </DropdownMenuCheckboxItem>
        <DropdownMenuCheckboxItem
          checked={layers.associations}
          onCheckedChange={(v) => setLayers(l => ({ ...l, associations: !!v }))}
        >
          Associations entre planches
        </DropdownMenuCheckboxItem>
        <DropdownMenuCheckboxItem
          checked={arrosageAllume}
          onCheckedChange={(v) => reglageArrosage.choisir(!!v)}
        >
          Manque d&apos;arrosage
        </DropdownMenuCheckboxItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
  const boutonArrosage = (
    <Button
      variant={arrosageAllume ? "default" : "outline"}
      size="sm"
      aria-pressed={arrosageAllume}
      onClick={() => reglageArrosage.choisir(!arrosageAllume)}
      title="Montrer les planches qui manquent d'eau"
    >
      <Droplets className="mr-2 h-4 w-4" />
      Arrosage
    </Button>
  )

  const legendItems = React.useMemo(() => legendePlan(planchesProjetees), [planchesProjetees])
  const planchesParEspece = React.useMemo(() => indexerPlanchesParEspece(planchesProjetees), [planchesProjetees])

  const [arrosageOuvert, setArrosageOuvert] = React.useState(false)
  /** Colonne de droite : déplié d'office quand il y a à arroser, sinon une ligne suffit. */
  const [colonneOuverte, setColonneOuverte] = React.useState<boolean | null>(null)
  const choisirPlancheAArroser = (id: string) => {
    setSelection([{ type: 'planche', id }])
    // La fiche s'ouvre à côté du plan, pas par-dessus le plein écran.
    setIsPlanFullscreen(false)
    setDetailsMobilesOuverts(true)
  }
  const revenirAujourdhui = () => setDateVue(new Date())

  const planVide = planches.length === 0 && arbres.length === 0 && objets.length === 0 && !fond
  const pastilleArrosage = (pose: "bandeau" | "flottante" | "colonne", className: string) => !erreurPlanches && !planVide && (
    <PastilleArrosage
      etat={arrosage} pose={pose} className={className}
      ouverte={pose !== "colonne" ? arrosageOuvert : colonneOuverte ?? (arrosage.etat === "pret" && arrosage.bilan.aArroser.length > 0)}
      onOuvrir={pose === "colonne" ? setColonneOuverte : setArrosageOuvert}
      onChoisir={choisirPlancheAArroser} onAujourdhui={revenirAujourdhui} avecArbres={arbres.length > 0}
    />
  )

  const selectionPlancheIds = React.useMemo(
    () => new Set(selection.filter(s => s.type === 'planche').map(s => s.id as string)),
    [selection]
  )

  // Vrai si la sélection courante est exactement « les planches de cette espèce »
  const especeEnSurbrillance = React.useCallback(
    (especeId: string) => {
      const ids = planchesParEspece.get(especeId) ?? []
      return ids.length > 0 && selection.length === ids.length && ids.every(id => selectionPlancheIds.has(id))
    },
    [planchesParEspece, selection, selectionPlancheIds]
  )

  // Clic sur la légende : sélectionne les planches de l'espèce (re-clic = désélection)
  const handleLegendClick = React.useCallback(
    (especeId: string) => {
      const ids = planchesParEspece.get(especeId) ?? []
      if (ids.length === 0) return
      const dejaSelectionnee = especeEnSurbrillance(especeId)
      setSelection(dejaSelectionnee ? [] : ids.map(id => ({ type: 'planche' as const, id })))
      setDetailsMobilesOuverts(!dejaSelectionnee)
    },
    [planchesParEspece, especeEnSurbrillance]
  )

  return (
    <div ref={racinePlanRef} className="min-h-screen bg-slate-50 aurora-bg-subtle">
      <div className="fixed inset-0 dot-grid opacity-40 pointer-events-none" aria-hidden="true" />
      {/* Header */}
      <AppHeader />
      <PageEntete ref={entetePlanRef} id="jardin"
        description={`Cultures en cours de l’année ${annee} et vivaces`}
        actions={<>
          <SelecteurAnneePlanification annee={annee} annees={annees} onChange={(a) => setDateVue(dateDansAnnee(dateAffichee, a))} />
          {parcelles.length > 0 && (
                <Select
                  value={selectedParcelleId ?? "all"}
                  onValueChange={(v) => definirParcelle(v === "all" ? null : v)}
                >
                  <SelectTrigger className="w-full min-w-0 sm:w-[240px]" aria-label="Parcelle du plan">
                    <SelectValue placeholder="Toutes les parcelles" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Toutes les parcelles</SelectItem>
                    {parcelles.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.nom}{p.usage ? ` (${p.usage})` : ''}
                      </SelectItem>
                    ))}
                    <SelectItem value="none">Non assigné</SelectItem>
                  </SelectContent>
                </Select>
              )}
        </>} />
      <div ref={outilsPlanRef} className="sticky top-[var(--app-header-visible-h,var(--app-header-h,0px))] z-30 border-b border-lin bg-craie/95 backdrop-blur-sm">
        <div className="mx-auto flex w-full max-w-[1600px] flex-wrap items-center justify-end gap-3 px-4 py-3 lg:px-6">


          {/* Barre complète sur grand écran. En dessous de 1280 px, une version
              compacte évite tout débordement et conserve des cibles tactiles de 40 px.
              flex-wrap : si la place manque quand même (fenêtre ~1280 px), les
              boutons passent à la ligne au lieu de chevaucher le titre. */}
          <div className="hidden flex-wrap items-center justify-end gap-2 xl:flex">
            {/* Zoom */}
            <Button variant="outline" size="icon" aria-label="Dézoomer" onClick={() => setScale(s => Math.max(6, s - 5))}>
              <ZoomOut className="h-4 w-4" />
            </Button>
            <span className="text-sm w-16 text-center">{scale}px/m</span>
            <Button variant="outline" size="icon" aria-label="Zoomer" onClick={() => setScale(s => Math.min(120, s + 5))}>
              <ZoomIn className="h-4 w-4" />
            </Button>

            <div className="w-px h-6 bg-slate-300 mx-2" />

            {/* Recentrer */}
            <Button variant="outline" size="sm" onClick={handleRecenter}>
              <Crosshair className="h-4 w-4 mr-2" />
              Recentrer
            </Button>

            <Button variant="outline" size="sm" onClick={() => setIsPlanFullscreen(true)}>
              <Maximize2 className="mr-2 h-4 w-4" />
              Plein écran
            </Button>

            {/* Cartographie */}
            <Link href="/jardin/carte">
              <Button variant="outline" size="sm">
                <MapIcon className="h-4 w-4 mr-2" />
                Cartographie
              </Button>
            </Link>

            {/* Vue 3D (nouveauté) */}
            <Link
              href={lienVue3D(selectedParcelleId, dateAffichee, arrosageDemande)}
            >
              <Button
                variant="outline"
                size="sm"
                className="border-emerald-300 text-emerald-700 hover:bg-emerald-50 hover:text-emerald-800"
              >
                <Box className="h-4 w-4 mr-2" />
                Vue 3D
              </Button>
            </Link>

            <div className="w-px h-6 bg-slate-300 mx-1" />

            {/* Outils : mesure, image de fond, export — icônes seules pour ne
                pas faire déborder la barre (libellés en tooltip/aria-label) */}
            <Button
              variant={tool === 'measure' ? "default" : "outline"}
              size="icon"
              onClick={() => setTool(t => t === 'measure' ? 'select' : 'measure')}
              aria-label="Mesurer une distance"
              title="Mesurer une distance sur le plan"
            >
              <Ruler className="h-4 w-4" />
            </Button>
            {peutEcrire && (
              <Button
                variant={tool === 'fond' ? "default" : "outline"}
                size="icon"
                onClick={() => setTool(t => t === 'fond' ? 'select' : 'fond')}
                disabled={!fond}
                aria-label="Déplacer l'image de fond"
                title={fond ? "Déplacer l'image de fond pour la caler sous les planches" : "Importez d'abord une image de fond"}
              >
                <Move className="h-4 w-4" />
              </Button>
            )}
            <Button
              variant="outline"
              size="icon"
              onClick={() => setShowFondDialog(true)}
              aria-label="Image de fond"
              title="Image de fond (satellite, drone)"
            >
              <ImageIcon className="h-4 w-4" />
            </Button>
            <Button
              variant="outline"
              size="icon"
              onClick={handleExportPng}
              disabled={exportingPng}
              aria-label="Exporter le plan en PNG"
              title="Exporter le plan en PNG"
            >
              <Download className="h-4 w-4" />
            </Button>
            {calquesMenu}
            {boutonArrosage}

            <div className="w-px h-6 bg-slate-300 mx-1" />

            <Button variant="outline" size="sm" onClick={ouvrirNouvellePlanche}>
              <Plus className="h-4 w-4 mr-2" />
              Planche
            </Button>
            <Button variant="outline" size="sm" onClick={ouvrirNouvelObjet}>
              <Plus className="h-4 w-4 mr-2" />
              Objet
            </Button>
            <Button variant="outline" size="sm" onClick={() => setShowNewArbreDialog(true)}>
              <Plus className="h-4 w-4 mr-2" />
              Arbre
            </Button>
            {peutEcrire && (
              <Button variant="outline" size="sm" onClick={handleReset}>
                <RotateCcw className="h-4 w-4 mr-2" />
                Réorg.
              </Button>
            )}
            {saving && (
              <span className="text-xs text-muted-foreground animate-pulse">Sauvegarde...</span>
            )}
            {pendingGpsMovesCount > 0 && (
              <span
                className="rounded-md bg-amber-100 px-2 py-1 text-xs font-medium text-amber-800"
                title="Confirmez ou annulez le déplacement pour enregistrer la nouvelle position GPS."
              >
                {pendingGpsMovesCount} position GPS à confirmer
              </span>
            )}
          </div>

          <div className="flex w-full flex-wrap items-center gap-1 xl:hidden [&_button]:min-h-11 [&_button]:min-w-11 [&_a]:min-h-11 [&_a]:min-w-11">
            <div className="flex min-h-11 items-center rounded-md border bg-white">
              <Button
                variant="ghost"
                size="icon"
                className="h-9 w-9"
                aria-label="Dézoomer"
                onClick={() => setScale(s => Math.max(6, s - 5))}
              >
                <ZoomOut className="h-4 w-4" />
              </Button>
              <span className="w-12 text-center text-xs tabular-nums">{scale}px/m</span>
              <Button
                variant="ghost"
                size="icon"
                className="h-9 w-9"
                aria-label="Zoomer"
                onClick={() => setScale(s => Math.min(120, s + 5))}
              >
                <ZoomIn className="h-4 w-4" />
              </Button>
            </div>

            <Button variant="outline" size="icon" className="h-10 w-10" onClick={handleRecenter} aria-label="Recentrer le plan">
              <Crosshair className="h-4 w-4" />
            </Button>

            <Button variant="outline" size="icon" className="h-10 w-10" onClick={() => setIsPlanFullscreen(true)} aria-label="Afficher le plan en plein écran">
              <Maximize2 className="h-4 w-4" />
            </Button>

            <Button variant="outline" size="icon" className="h-10 w-10" asChild>
              <Link href="/jardin/carte" aria-label="Ouvrir la cartographie">
                <MapIcon className="h-4 w-4" />
              </Link>
            </Button>

            <Button
              variant="outline"
              size="icon"
              className="h-10 w-10 border-emerald-300 text-emerald-700 hover:bg-emerald-50 hover:text-emerald-800"
              asChild
            >
              <Link
                href={lienVue3D(selectedParcelleId, dateAffichee, arrosageDemande)}
                aria-label="Ouvrir la vue 3D"
              >
                <Box className="h-4 w-4" />
              </Link>
            </Button>

            <Button
              variant={tool === 'measure' ? "default" : "outline"}
              size="icon"
              className="h-10 w-10"
              onClick={() => setTool(t => t === 'measure' ? 'select' : 'measure')}
              aria-label="Mesurer une distance"
            >
              <Ruler className="h-4 w-4" />
            </Button>
            {fond && peutEcrire && (
              <Button
                variant={tool === 'fond' ? "default" : "outline"}
                size="icon"
                className="h-10 w-10"
                onClick={() => setTool(t => t === 'fond' ? 'select' : 'fond')}
                aria-label="Déplacer l'image de fond"
              >
                <Move className="h-4 w-4" />
              </Button>
            )}

            {calquesMenu}
            {boutonArrosage}

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                {/* Prend la place qui reste sur la ligne, 64 px au moins. Trop court pour le mot : « + ▾ », et le mot reste lu. */}
                <Button variant="outline" className="h-10 flex-[1_1_64px] px-2 [container-type:inline-size] sm:flex-none sm:px-4 sm:[container-type:normal]">
                  <Plus className="h-4 w-4" />
                  <span className="mx-2 [@container(max-width:112px)]:sr-only">Ajouter</span>
                  <ChevronDown className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52">
                <DropdownMenuItem onSelect={ouvrirNouvellePlanche}>
                  <Plus /> Nouvelle planche
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={ouvrirNouvelObjet}>
                  <Plus /> Nouvel objet
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setShowNewArbreDialog(true)}>
                  <Plus /> Nouvel arbre
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => setShowFondDialog(true)}>
                  <ImageIcon /> Image de fond…
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={handleExportPng} disabled={exportingPng}>
                  <Download /> Exporter en PNG
                </DropdownMenuItem>
                {peutEcrire && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onSelect={handleReset}>
                      <RotateCcw /> Réorganiser le plan
                    </DropdownMenuItem>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>

            {saving && (
              <span className="w-full text-xs text-muted-foreground animate-pulse">Sauvegarde...</span>
            )}
            {pendingGpsMovesCount > 0 && (
              <span className="w-full rounded-md bg-amber-100 px-2 py-1 text-xs font-medium text-amber-800">
                {pendingGpsMovesCount} position GPS à confirmer
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Content */}
      <ConteneurPage className="py-4">
        <div className="grid gap-4 lg:grid-cols-[1fr_280px]">
          {/* Plan */}
          <Card className={isPlanFullscreen ? "fixed inset-0 z-[100] overflow-hidden rounded-none border-0 bg-emerald-50" : "overflow-hidden"}>
            {/* Sur grand écran, la colonne de droite porte ce résumé. */}
            {!isPlanFullscreen && pastilleArrosage("bandeau", "lg:hidden")}
            <CardContent className={isPlanFullscreen ? "relative h-[100dvh] p-0" : "relative min-h-[420px] p-0 sm:min-h-[500px]"} style={isPlanFullscreen ? undefined : { height: "calc(100dvh - var(--app-header-h, 0px) - var(--plan-entete-h, 0px) - var(--navigation-basse-h, 0px) - 2rem)" }}>
              {isPlanFullscreen && (
                <>
                  <div className="absolute right-3 top-3 z-20 flex items-center gap-1 rounded-xl border bg-white/95 p-1.5 shadow-lg backdrop-blur sm:right-4 sm:top-4 sm:gap-2">
                    <Button variant="ghost" size="icon" className="h-10 w-10" onClick={() => setScale(s => Math.max(6, s - 5))} aria-label="Dézoomer">
                      <ZoomOut className="h-5 w-5" />
                    </Button>
                    <span className="min-w-12 text-center text-xs font-medium tabular-nums">{scale}px/m</span>
                    <Button variant="ghost" size="icon" className="h-10 w-10" onClick={() => setScale(s => Math.min(120, s + 5))} aria-label="Zoomer">
                      <ZoomIn className="h-5 w-5" />
                    </Button>
                    <Button variant="ghost" size="icon" className="h-10 w-10" onClick={handleRecenter} aria-label="Recentrer">
                      <Crosshair className="h-5 w-5" />
                    </Button>
                    <Button
                      variant={tool === 'measure' ? "default" : "ghost"}
                      size="icon"
                      className="h-10 w-10"
                      onClick={() => setTool(t => t === 'measure' ? 'select' : 'measure')}
                      aria-label="Mesurer une distance"
                    >
                      <Ruler className="h-5 w-5" />
                    </Button>
                    {fond && peutEcrire && (
                      <Button
                        variant={tool === 'fond' ? "default" : "ghost"}
                        size="icon"
                        className="h-10 w-10"
                        onClick={() => setTool(t => t === 'fond' ? 'select' : 'fond')}
                        aria-label="Déplacer l'image de fond"
                      >
                        <Move className="h-5 w-5" />
                      </Button>
                    )}
                    <Button variant="ghost" size="icon" className="h-10 w-10" onClick={() => setIsPlanFullscreen(false)} aria-label="Quitter le plein écran">
                      <Minimize2 className="h-5 w-5" />
                    </Button>
                  </div>
                  <div className="pointer-events-none absolute bottom-3 left-1/2 z-20 -translate-x-1/2 whitespace-nowrap rounded-full bg-slate-900/75 px-3 py-1.5 text-xs text-white shadow sm:bottom-4">
                    1 doigt pour déplacer · 2 doigts pour zoomer
                  </div>
                </>
              )}
              {(annuler || retablir) && !isLoading && (
                // Au-dessus de la frise de dates (deux lignes au téléphone) ; en
                // plein écran, au-dessus de l'astuce des doigts et de l'outil en cours.
                <div className={`absolute left-3 z-20 flex rounded-xl border bg-white/95 p-1 shadow-lg ${isPlanFullscreen ? "bottom-24" : "bottom-[7.5rem] sm:bottom-20"}`}>
                  <Button variant="ghost" size="icon" className="h-11 w-11" disabled={!annuler} onClick={() => annuler?.()} aria-label="Annuler le dernier déplacement" title="Annuler (Ctrl+Z)">
                    <Undo2 className="h-5 w-5" />
                  </Button>
                  <Button variant="ghost" size="icon" className="h-11 w-11" disabled={!retablir} onClick={() => retablir?.()} aria-label="Rétablir le déplacement annulé" title="Rétablir (Ctrl+Maj+Z)">
                    <Redo2 className="h-5 w-5" />
                  </Button>
                </div>
              )}
              {selection.length > 0 && (!detailsMobilesOuverts || isPlanFullscreen) && !(arrosageVisible && arrosageOuvert) && <Button ref={boutonDetailsRef} type="button" variant="secondary" className={`absolute right-3 z-30 min-h-11 max-w-[calc(100%_-_1.5rem)] lg:hidden ${isPlanFullscreen && arrosageVisible ? "top-[7.75rem]" : "top-16"}`} aria-controls="details-selection-plan" aria-expanded={false} onClick={() => { setIsPlanFullscreen(false); setDetailsMobilesOuverts(true) }}>Détails de {nomSelection}</Button>}
              {tool !== 'select' && (
                // En plein écran, le haut porte la barre de zoom : l'indication la
                // recouvrait et prenait ses taps (FB-NB73H6). Elle passe en bas,
                // au-dessus de l'astuce des doigts.
                <div className={`absolute left-1/2 z-20 flex -translate-x-1/2 items-center gap-2 rounded-full bg-slate-900/80 py-1.5 pl-3 pr-1.5 text-xs text-white shadow ${isPlanFullscreen ? "bottom-14" : "top-3"}`}>
                  <span className="whitespace-nowrap">
                    {tool === 'measure'
                      ? "Mesure : touchez 2 points du plan"
                      : tool === 'fond'
                        ? "Fond : glissez l'image pour la caler sous vos planches"
                        : "Calibration : touchez 2 repères dont vous connaissez la distance réelle"}
                  </span>
                  <button
                    type="button"
                    className="rounded-full bg-white/20 p-1 hover:bg-white/30"
                    onClick={() => setTool('select')}
                    aria-label="Quitter l'outil"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              )}
              {erreurPlanches ? (
                <div role="alert" className="p-4">
                  Impossible de charger le plan du jardin.
                  <Button variant="outline" onClick={fetchPlanches}>Réessayer</Button>
                </div>
              ) : isLoading || (planVide && couchesEnChargement) ? (
                <div className="h-full flex items-center justify-center text-muted-foreground">
                  Chargement...
                </div>
              ) : planVide && couchesEnEchec.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-muted-foreground">
                  <MapIcon className="h-12 w-12 mb-4 opacity-50" />
                  <p>Aucun élément sur cette parcelle</p>
                  <div className="flex flex-wrap items-center justify-center gap-1">
                    <Button variant="link" onClick={ouvrirNouvellePlanche}>
                      Créer une planche
                    </Button>
                    <Button variant="link" onClick={() => setShowFondDialog(true)}>
                      Importer une image de fond
                    </Button>
                  </div>
                </div>
              ) : (
                <div ref={planContainerRef} className="h-full w-full">
                  <GardenView
                    planches={planchesAffichees}
                    objets={objets}
                    arbres={arbresAffiches}
                    // En consultation le plan se parcourt et se sélectionne comme
                    // chez le propriétaire : seuls les déplacements s'arrêtent.
                    editable
                    selection={selection}
                    onSelectionChange={handleSelectionChange}
                    onSelectionActivate={() => {
                      setDetailsMobilesOuverts(true)
                      // Déjà ouvert : revenir à la culture de la nouvelle sélection,
                      // uniquement après le tap confirmé, jamais au pointerdown.
                      if (detailsMobilesOuverts && !isPlanFullscreen && window.matchMedia('(max-width: 1023px)').matches) requestAnimationFrame(() => {
                        contenuDetailsRef.current?.scrollTo({ top: 0 })
                        titreDetailsRef.current?.focus({ preventScroll: true })
                      })
                    }}
                    onGroupMove={peutEcrire ? handleGroupMove : undefined}
                    onPlancheMove={peutEcrire ? handlePlancheMove : undefined}
                    onObjetMove={peutEcrire ? handleObjetMove : undefined}
                    onArbreMove={peutEcrire ? handleArbreMove : undefined}
                    onArbreMoveEnd={peutEcrire ? handleArbreMoveEnd : undefined}
                    scale={scale}
                    onScaleChange={setScale}
                    recadrage={recadrage}
                    plancheColor={settings.plancheColor}
                    selectedColor={settings.plancheSelectedColor}
                    gridColor={settings.gridColor}
                    tool={tool}
                    onCalibrate={handleCalibrate}
                    onFondMove={peutEcrire ? decalerFond : undefined}
                    layers={layers}
                    liaisons={liaisons}
                    eau={arrosage.etat === "pret" ? arrosage.bilan.planches : undefined}
                    backgroundImage={fond ? {
                      image: fond.image,
                      opacity: fond.opacity,
                      scale: fond.scale,
                      offsetX: fond.offsetX,
                      offsetY: fond.offsetY,
                      rotation: fond.rotation,
                      contour: fond.contour,
                    } : undefined}
                  />
                </div>
              )}

              {/* Bandeaux « non rattachés » : une seule colonne absolue qui les
                  empile. QA cmv2999p5 — le second bandeau était calé à `top-40`
                  (10 rem) sous le premier ; à 375 px le texte du premier se
                  replie, dépasse 10 rem et le second le recouvrait, boutons
                  compris. Empilés en flux, chacun prend sa hauteur. */}
              <div className={`pointer-events-none absolute left-1/2 z-20 flex w-[min(30rem,calc(100%-1.5rem))] -translate-x-1/2 flex-col gap-2 [&>*]:pointer-events-auto ${isPlanFullscreen ? "top-[4.5rem] xl:top-3" : "top-3"}`}>
              {echecEnvoi && (
                <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800 shadow-lg">
                  <p className="font-medium">{echecEnvoi.title}</p>
                  <p>{echecEnvoi.description}</p>
                </div>
              )}
              {isPlanFullscreen && tool === 'select' && pastilleArrosage("flottante", "mx-auto")}
              {couchesEnEchec.length > 0 && !erreurPlanches && (
                <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800 shadow-lg">
                  <p>Impossible de charger {new Intl.ListFormat("fr").format(couchesEnEchec)}. Le plan affiché peut être incomplet.</p>
                  <Button variant="outline" size="sm" className="mt-2 min-h-11" onClick={reessayerCouches}>
                    Réessayer
                  </Button>
                </div>
              )}
              {/* Planches invisibles parce que non rattachées. Le plan filtré par
                  parcelle ne peut pas les montrer ; sans ce bandeau l'écran est
                  vide et muet — c'est ce qu'a vu un compte réel le 2026-08-17,
                  qui n'a plus rien saisi ensuite. On dit ce qui manque, et on
                  offre les deux sorties : tout voir, ou rattacher ici. */}
              {!isLoading
                && selectedParcelleId
                && selectedParcelleId !== "none"
                && planches.length === 0
                && planchesSansParcelle.length > 0 && (
                <div className="rounded-lg border border-amber-300 bg-amber-50/95 p-3 shadow-lg backdrop-blur">
                  <p className="text-sm font-medium text-amber-900">
                    {planchesSansParcelle.length > 1
                      ? `${planchesSansParcelle.length} planches ne sont rattachées à aucune parcelle`
                      : "1 planche n'est rattachée à aucune parcelle"}
                  </p>
                  <p className="mt-1 text-xs text-amber-800">
                    Ce plan n&apos;affiche que {selectedParcelle?.nom ?? "la parcelle choisie"}, elles n&apos;y
                    apparaissent donc pas : {planchesSansParcelle.map((p) => p.nom).join(", ")}.
                  </p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      className={BOUTON_NOM_LONG}
                      onClick={rattacherPlanchesSansParcelle}
                      disabled={!peutEcrire || rattachementEnCours}
                    >
                      {rattachementEnCours
                        ? "Rattachement…"
                        : `Rattacher à ${selectedParcelle?.nom ?? "cette parcelle"}`}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => definirParcelle(null)}
                      disabled={rattachementEnCours}
                    >
                      Voir toutes les parcelles
                    </Button>
                  </div>
                </div>
              )}

              {!isLoading && arbresSansParcelle.length > 0 && parcelleCibleArbres && !bandeauArbresReporte && (
                  <div className="rounded-lg border border-amber-300 bg-amber-50/95 p-3 shadow-lg backdrop-blur">
                    <p className="text-sm font-medium text-amber-900">
                      {arbresSansParcelle.length > 1
                        ? `${arbresSansParcelle.length} arbres ne sont rattachés à aucune parcelle`
                        : "1 arbre n'est rattaché à aucune parcelle"}
                    </p>
                    <p className="mt-1 text-xs text-amber-800">
                      Sans parcelle, ils n&apos;apparaissent sur le plan d&apos;aucune parcelle et leurs lots de récolte sont numérotés sans parcelle.
                    </p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <Button size="sm" className={BOUTON_NOM_LONG} onClick={rattacherArbresSansParcelle} disabled={!peutEcrire || rattachementArbresEnCours}>
                        {rattachementArbresEnCours ? "Rattachement…" : `Rattacher à ${parcelleCibleArbres.nom}`}
                      </Button>
                      {/* D348 — le bandeau recouvre le haut du plan : au téléphone,
                          une planche placée dessous ne se touchait plus. */}
                      <Button size="sm" variant="outline" onClick={reporterBandeauArbres} disabled={rattachementArbresEnCours}>
                        Plus tard
                      </Button>
                    </div>
                  </div>
              )}
              </div>

              {/* Plan vivant : curseur temporel (masqué en plein écran). Reste en
                  place pendant le chargement d'une autre saison. Au téléphone,
                  le curseur a sa ligne et la barre tient dans le cadre (FB-I8X3IW). */}
              {!isPlanFullscreen && (planches.length > 0 || arbres.length > 0) && (
                <div className="absolute inset-x-2 bottom-3 z-20 mx-auto flex flex-wrap items-center justify-center gap-x-2 rounded-2xl border bg-white/95 px-2 py-1 shadow-lg backdrop-blur sm:w-fit sm:flex-nowrap sm:rounded-full sm:px-3">
                  <div className="flex w-full min-w-0 items-center gap-2 px-1 sm:w-auto sm:px-0">
                    <CalendarClock className={`h-4 w-4 shrink-0 ${estAujourdhui ? "text-emerald-700" : "text-amber-600"}`} />
                    <input
                      type="range"
                      min={0}
                      max={rangJourAnnee(new Date(dateAffichee.getFullYear(), 11, 31))}
                      value={rangJourAnnee(dateAffichee)}
                      onChange={(e) => {
                        setDateVue(new Date(dateAffichee.getFullYear(), 0, 1 + parseInt(e.target.value)))
                      }}
                      className="h-11 min-w-0 flex-1 accent-emerald-600 sm:w-48 sm:flex-none"
                      aria-label="Date affichée sur le plan"
                    />
                  </div>
                  <span className="w-[92px] text-center text-xs font-medium tabular-nums">
                    {dateAffichee.toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" })}
                  </span>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="min-h-11 min-w-11 px-1.5 text-xs"
                    disabled={annee >= ANNEE_PLAN_MAX}
                    onClick={() => setDateVue(dateDansAnnee(dateAffichee, annee + 1))}
                    title="Afficher le plan un an plus tard"
                  >
                    +1 an
                  </Button>
                  {!estAujourdhui && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="min-h-11 min-w-11 px-1.5 text-xs text-emerald-700"
                      onClick={revenirAujourdhui}
                    >
                      Aujourd&apos;hui
                    </Button>
                  )}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Sidebar */}
          <div className="min-w-0 space-y-4">
            {/* Planche sélectionnée */}
            <div id="details-selection-plan" role="region" aria-label="Détails de la sélection du plan" style={{ '--details-plan-bas': 'calc(var(--navigation-basse-h, 0px) + 0.5rem)', '--details-plan-hauteur': detailsAgrandis ? 'min(72dvh, calc(100dvh - var(--app-header-visible-h, 0px) - var(--navigation-basse-h, 0px) - 1rem))' : 'min(48dvh, calc(100dvh - var(--app-header-visible-h, 0px) - var(--navigation-basse-h, 0px) - 1rem))' } as React.CSSProperties} className={selection.length > 0 ? (detailsMobilesOuverts && !isPlanFullscreen ? 'fixed inset-x-2 bottom-[var(--details-plan-bas)] z-40 flex max-h-[var(--details-plan-hauteur)] min-w-0 max-w-full flex-col overflow-hidden rounded-xl border border-lin bg-craie shadow-xl' : 'hidden') + ' lg:static lg:block lg:max-h-none lg:overflow-visible lg:rounded-none lg:border-0 lg:bg-transparent lg:shadow-none' : ''} onKeyDown={event => { if (event.key === 'Escape' && window.matchMedia('(max-width: 1023px)').matches) { event.stopPropagation(); retourAuPlan() } }}>
              {selection.length > 0 && <div className="flex shrink-0 items-center justify-between gap-3 border-b border-lin px-4 py-2 lg:hidden"><div className="min-w-0"><h2 ref={titreDetailsRef} tabIndex={-1} className="truncate text-base font-semibold text-encre focus:outline-none">{nomSelection}</h2>{selectedPlancheData && <p className="text-xs text-ardoise">{selectedPlancheData.largeur != null ? formatNombre(selectedPlancheData.largeur, 2) : '–'} × {selectedPlancheData.longueur != null ? formatNombre(selectedPlancheData.longueur, 2) : '–'} m{selectedPlancheData.largeur != null && selectedPlancheData.longueur != null && <> · {(selectedPlancheData.largeur * selectedPlancheData.longueur).toLocaleString('fr-FR')} m²</>}</p>}</div><div className="flex shrink-0 items-center gap-1"><Button type="button" variant="ghost" size="icon" className="min-h-11 min-w-11" aria-label={detailsAgrandis ? "Réduire les détails" : "Agrandir les détails"} title={detailsAgrandis ? "Réduire les détails" : "Agrandir les détails"} aria-pressed={detailsAgrandis} onClick={() => setDetailsAgrandis(value => !value)}>{detailsAgrandis ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}</Button><Button type="button" variant="outline" size="sm" className="min-h-11 shrink-0" onClick={retourAuPlan}>Retour au plan</Button></div></div>}
              <div ref={contenuDetailsRef} className="min-h-0 min-w-0 overflow-x-hidden overflow-y-auto overscroll-contain [&_button]:min-h-11 [&_button]:min-w-11 [&_input]:min-h-11 lg:[&_button]:min-h-0 lg:[&_button]:min-w-0 lg:[&_input]:min-h-0 [&>div]:min-w-0 [&>div]:max-w-full [&>div]:rounded-none [&>div]:border-0 [&>div]:shadow-none lg:overflow-visible lg:[&>div]:rounded-xl lg:[&>div]:border lg:[&>div]:shadow">
                <ZoneSaisie espace="space-y-4 max-lg:[&>div]:rounded-none max-lg:[&>div]:border-0 max-lg:[&>div]:shadow-none" classeAvis="mx-3 mt-3 lg:m-0">
                {selectedPlancheData ? (
              <Card>
                <CardHeader className={renommageMobile ? "pb-2" : "hidden pb-2 lg:flex"}>
                  <div className="flex items-center justify-between gap-2">
                    {/* Nom modifiable sur place : sans ça, une planche mal
                        nommée à la duplication le restait définitivement. */}
                    <input
                      className="min-w-0 flex-1 rounded border border-transparent bg-transparent px-1 py-0.5 text-base font-semibold hover:border-slate-300 focus:border-slate-400 focus:bg-white focus:outline-none"
                      value={nomPlancheEdite ?? (selectedPlancheData.nom || selectedPlancheData.id)}
                      onChange={(e) => setNomPlancheEdite(e.target.value)}
                      onFocus={() => setNomPlancheEdite(selectedPlancheData.nom || selectedPlancheData.id)}
                      onBlur={() => void renommerPlanche()}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") e.currentTarget.blur()
                        if (e.key === "Escape") {
                          // Annuler la saisie, sans fermer la fiche de la planche.
                          e.stopPropagation()
                          annulationRenommageRef.current = true
                          setNomPlancheEdite(null)
                          e.currentTarget.blur()
                        }
                      }}
                      title="Cliquez pour renommer la planche"
                      id="nom-planche-selection"
                      aria-label="Nom de la planche"
                    />
                    {boutonDeselection}
                  </div>
                </CardHeader>
                <CardContent className="space-y-3">
                  <FicheArrosage
                    key={selectedPlancheData.id} etat={arrosage} plancheId={selectedPlancheData.id} peutEcrire={peutEcrire}
                    className="border-b border-lin pb-3 pt-1"
                  />
                  {selectedPlancheData.cultures.length > 0 ? (
                    <div>
                      <span className="text-sm text-muted-foreground">
                        Culture{selectedPlancheData.cultures.length > 1 ? 's' : ''} en {annee} ({selectedPlancheData.cultures.length}) :
                      </span>
                      <div className="space-y-1.5 mt-1">
                        {selectedPlancheData.cultures.map((culture) => {
                          const espacementRangs = culture.itp?.espacementRangs || 30
                          const largeurNecessaire = ((culture.nbRangs || 1) - 1) * espacementRangs / 100
                          const largeurPlanche = selectedPlancheData.largeur || 0.8
                          const ajuste = largeurNecessaire > largeurPlanche

                          return (
                            <Link
                              key={culture.id}
                              href={`/maraichage/cultures/${culture.id}`}
                              className="block"
                            >
                              <div className="flex items-center gap-2 p-2 rounded hover:bg-slate-100 transition-colors">
                                <div
                                  className="w-4 h-4 rounded flex-shrink-0"
                                  style={{
                                    backgroundColor:
                                      culture.espece.couleur ||
                                      culture.espece.famille?.couleur ||
                                      "#22c55e"
                                  }}
                                />
                                <div className="flex-1">
                                  <span className="font-medium text-sm block">{culture.espece.nom ?? culture.espece.id}</span>
                                  <span className="text-xs text-muted-foreground">
                                    {culture.nbRangs || 1} rang{(culture.nbRangs || 1) > 1 ? 's' : ''} × {espacementRangs}cm
                                    {ajuste && <span className="text-orange-600 ml-1">⚠ ajusté</span>}
                                  </span>
                                </div>
                              </div>
                            </Link>
                          )
                        })}
                      </div>
                    </div>
                  ) : (
                    <p className="text-sm text-muted-foreground italic">Aucune culture</p>
                  )}

                  <div className="grid grid-cols-2 gap-2 text-sm">
                    <div>
                      <label htmlFor="selection-planche-largeur" className="text-muted-foreground block text-xs">Largeur (m)</label>
                      <ChampNombre brut ignorerIllisible
                        step="any"
                        min="0.01"
                        className="w-full border rounded px-2 py-1 text-sm font-medium"
                        id="selection-planche-largeur"
                        value={selectedPlancheData.largeur || ""}
                        onChange={(e) => {
                          // « 0,8 » passe par un champ vide puis « 0 » : ni l'un ni l'autre n'est une cote.
                          const val = parseFloat(e.target.value)
                          if (!(val > 0)) return
                          setPlanches(prev => prev.map(p =>
                            p.id === selectedPlancheData.id ? { ...p, largeur: val } : p
                          ))
                          marquerChangement()
                        }}
                      />
                    </div>
                    <div>
                      <label htmlFor="selection-planche-longueur" className="text-muted-foreground block text-xs">Longueur (m)</label>
                      <ChampNombre brut ignorerIllisible
                        step="any"
                        min="0.01"
                        className="w-full border rounded px-2 py-1 text-sm font-medium"
                        id="selection-planche-longueur"
                        value={selectedPlancheData.longueur || ""}
                        onChange={(e) => {
                          // « 0,8 » passe par un champ vide puis « 0 » : ni l'un ni l'autre n'est une cote.
                          const val = parseFloat(e.target.value)
                          if (!(val > 0)) return
                          setPlanches(prev => prev.map(p =>
                            p.id === selectedPlancheData.id ? { ...p, longueur: val } : p
                          ))
                          marquerChangement()
                        }}
                      />
                    </div>
                    <div className="col-span-2">
                      <span className="text-muted-foreground">Surface:</span>
                      <span className="ml-1 font-medium">
                        {formatNombre((selectedPlancheData.largeur || 0) * (selectedPlancheData.longueur || 0), 1)} m²
                      </span>
                    </div>
                  </div>


                  {!renommageMobile && <Button type="button" variant="ghost" size="sm" className="w-full justify-start lg:hidden" onClick={() => {
                    setRenommageMobile(true)
                    requestAnimationFrame(() => document.getElementById('nom-planche-selection')?.focus())
                  }}>Renommer la planche</Button>}

                  {/* Pluviométrie */}
                  <div className="pt-2 border-t">
                    <PluviometriePlanche
                      plancheId={selectedPlancheData.id}
                      typePlanche={selectedPlancheData.type}
                      sansCumul7j={arrosage.etat === "pret" && !!arrosage.bilan.planches.get(selectedPlancheData.id)?.pluie}
                    />
                  </div>

                  <div className="space-y-2 pt-2 border-t">
                    {/* Rotation : angle libre + ±5° (ticket cmu4mp12y) */}
                    <RotationControl
                      idPrefix="planche"
                      angle={selectedPlancheData.rotation2D || 0}
                      onChange={handleSetRotationPlanche}
                    />
                    {/* Actions */}
                    <div className="flex gap-2">
                      <Button variant="outline" size="sm" className="flex-1" onClick={() => setShowNewCultureDialog(true)}>
                        <Plus className="h-4 w-4 mr-1" />
                        Culture
                      </Button>
                      <DropdownMenu open={menuCopiePlanche.open} onOpenChange={menuCopiePlanche.onOpenChange}>
                        <DropdownMenuTrigger {...menuCopiePlanche.declencheur} asChild>
                          <Button variant="outline" size="sm" title="Dupliquer">
                            <Copy className="h-4 w-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          {[1, 2, 3, 5, 10].map(n => (
                            <DropdownMenuItem key={n} onClick={() => handleDuplicatePlanche(n)}>
                              {n === 1 ? "Dupliquer" : `Dupliquer ×${n}`}
                            </DropdownMenuItem>
                          ))}
                        </DropdownMenuContent>
                      </DropdownMenu>
                      <Button variant="destructive" size="sm" onClick={handleDeletePlanche} aria-label="Supprimer la planche" title="Supprimer la planche">
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                    {/* Aucune culture en cours : la planche est peut-être un
                        élément du plan saisi comme planche, faute de type bâti
                        à l'époque. On propose de la reclasser sans perdre son
                        placement.
                        Attention : `cultures` ne porte ici que l'année choisie
                        non terminée et les vivaces en place (cf. /api/jardin),
                        ce n'est donc PAS une preuve d'absence d'historique. L'autorité reste la route
                        de conversion, qui refuse dès qu'une culture, une
                        fertilisation ou une analyse de sol existe. */}
                    {selectedPlancheData.cultures.length === 0 && (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="sm" className="w-full justify-start text-xs text-muted-foreground">
                            Ce n&apos;est pas une planche ?
                            <ChevronDown className="h-3 w-3 ml-auto" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="start">
                          <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
                            Reclasser en élément du plan
                          </DropdownMenuLabel>
                          {TYPES_CONVERSION_PLANCHE.map(value => (
                            <DropdownMenuItem key={value} onClick={() => handleConvertirPlanche(value)}>
                              {labelTypeObjet(value)}
                            </DropdownMenuItem>
                          ))}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    )}
                  </div>
                </CardContent>
              </Card>
            ) : selectedObjetData ? (
              <Card>
                <CardHeader className="pb-2">
                  <div className="flex items-center justify-between">
                    <CardTitle className="text-base">
                      {selectedObjetData.nom || labelTypeObjet(selectedObjetData.type)}
                    </CardTitle>
                    {boutonDeselection}
                  </div>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="space-y-3">
                    {/* Type */}
                    <div>
                      <Label className="text-xs text-muted-foreground">Type</Label>
                      <SelectTypeObjet
                        className="h-8 text-sm"
                        value={selectedObjetData.type}
                        onValueChange={(v) => {
                          setObjets(prev => prev.map(o =>
                            o.id === selectedObjet ? { ...o, type: v } : o
                          ))
                          marquerChangement()
                        }}
                      />
                      </div>

                      {/* Nom */}
                      <div>
                        <Label className="text-xs text-muted-foreground">Nom (optionnel)</Label>
                        <Input
                          className="h-8 text-sm"
                          value={selectedObjetData.nom || ""}
                          onChange={(e) => {
                            setObjets(prev => prev.map(o =>
                              o.id === selectedObjet ? { ...o, nom: e.target.value || null } : o
                            ))
                            marquerChangement()
                          }}
                          placeholder="Ex: Allee principale"
                        />
                      </div>

                      {/* Parcelle : seul moyen de rattacher un objet né sans elle */}
                      {parcelles.length > 0 && (
                        <div>
                          <Label htmlFor="inspecteur-objet-parcelle" className="text-xs text-muted-foreground">Parcelle</Label>
                          <Select
                            value={selectedObjetData.parcelleGeoId || "__none__"}
                            onValueChange={(v) => {
                              setObjets(prev => prev.map(o =>
                                o.id === selectedObjet ? { ...o, parcelleGeoId: v === "__none__" ? null : v } : o
                              ))
                              marquerChangement()
                            }}
                          >
                            <SelectTrigger id="inspecteur-objet-parcelle" className="h-8 text-sm">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="__none__">Sans parcelle</SelectItem>
                              {parcelles.map(p => (
                                <SelectItem key={p.id} value={p.id}>{p.nom}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                      )}

                      {/* Dimensions */}
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <Label className="text-xs text-muted-foreground">Largeur (m)</Label>
                          <ChampNombre ignorerIllisible
                            className="h-8 text-sm"
                            step="any"
                            min="0.01"
                            value={selectedObjetData.largeur}
                            onChange={(e) => {
                              const val = parseFloat(e.target.value)
                              if (!(val > 0)) return
                              setObjets(prev => prev.map(o =>
                                o.id === selectedObjet ? { ...o, largeur: val } : o
                              ))
                              marquerChangement()
                            }}
                          />
                        </div>
                        <div>
                          <Label className="text-xs text-muted-foreground">Longueur (m)</Label>
                          <ChampNombre ignorerIllisible
                            className="h-8 text-sm"
                            step="any"
                            min="0.01"
                            value={selectedObjetData.longueur}
                            onChange={(e) => {
                              const val = parseFloat(e.target.value)
                              if (!(val > 0)) return
                              setObjets(prev => prev.map(o =>
                                o.id === selectedObjet ? { ...o, longueur: val } : o
                              ))
                              marquerChangement()
                            }}
                          />
                        </div>
                      </div>

                      {/* Couleur personnalisee */}
                      <div>
                        <Label className="text-xs text-muted-foreground">Couleur</Label>
                        <div className="flex gap-2">
                          <input
                            type="color"
                            value={selectedObjetData.couleur || typeObjet(selectedObjetData.type).color}
                            onChange={(e) => {
                              setObjets(prev => prev.map(o =>
                                o.id === selectedObjet ? { ...o, couleur: e.target.value } : o
                              ))
                              marquerChangement()
                            }}
                            className="h-8 w-12 rounded border border-slate-300 cursor-pointer"
                          />
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-8 text-xs"
                            onClick={() => {
                              setObjets(prev => prev.map(o =>
                                o.id === selectedObjet ? { ...o, couleur: null } : o
                              ))
                              marquerChangement()
                            }}
                          >
                            Par défaut
                          </Button>
                        </div>
                      </div>

                      {/* Rotation : angle libre + ±5° (ticket cmu4mp12y) */}
                      <div className="pt-2 border-t">
                        <RotationControl
                          idPrefix="objet"
                          angle={selectedObjetData.rotation2D}
                          onChange={handleSetRotationObjet}
                        />
                      </div>

                      {/* Actions */}
                      <div className="flex gap-2">
                        <DropdownMenu open={menuCopieObjet.open} onOpenChange={menuCopieObjet.onOpenChange}>
                          <DropdownMenuTrigger {...menuCopieObjet.declencheur} asChild>
                            <Button variant="outline" size="sm" className="flex-1">
                              <Copy className="h-4 w-4 mr-2" />
                              Dupliquer
                              <ChevronDown className="h-4 w-4 ml-1" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="start">
                            {typeObjet(selectedObjetData.type).lineaire && (
                              <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
                                Copies enchaînées bout à bout
                              </DropdownMenuLabel>
                            )}
                            {[1, 2, 3, 5, 10].map(n => (
                              <DropdownMenuItem key={n} onClick={() => handleDuplicateObjet(n)}>
                                {n === 1 ? "Dupliquer" : `Dupliquer ×${n}`}
                              </DropdownMenuItem>
                            ))}
                          </DropdownMenuContent>
                        </DropdownMenu>
                        <Button variant="destructive" size="sm" onClick={handleDeleteObjet} className="flex-1">
                          <Trash2 className="h-4 w-4 mr-2" />
                          Supprimer
                        </Button>
                    </div>
                  </div>
                </CardContent>
              </Card>
            ) : selectedArbreData ? (
              <Card>
                <CardHeader className="pb-2">
                  <div className="flex items-center justify-between">
                    <CardTitle className="text-base">{selectedArbreData.nom}</CardTitle>
                    {boutonDeselection}
                  </div>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="space-y-3">
                    {/* Nom */}
                    <div>
                      <Label className="text-xs text-muted-foreground">Nom</Label>
                      <Input
                        className="h-8 text-sm"
                        value={selectedArbreData.nom}
                          onChange={(e) => {
                            setArbres(prev => prev.map(a =>
                              a.id === selectedArbre ? { ...a, nom: e.target.value } : a
                            ))
                            marquerChangement()
                          }}
                        />
                      </div>

                      {/* Type */}
                      <div>
                        <Label className="text-xs text-muted-foreground">Type</Label>
                        <Select
                          value={selectedArbreData.type}
                          onValueChange={(v) => {
                            setArbres(prev => prev.map(a =>
                              a.id === selectedArbre ? { ...a, type: v } : a
                            ))
                            marquerChangement()
                          }}
                        >
                          <SelectTrigger className="h-8 text-sm">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {TYPES_ARBRES.map(t => (
                              <SelectItem key={t.value} value={t.value}>
                                <div className="flex items-center gap-2">
                                  <div className="w-3 h-3 rounded-full" style={{ backgroundColor: t.color }} />
                                  {t.label}
                                </div>
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>

                      {/* Espece & Variete */}
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <Label className="text-xs text-muted-foreground">Espèce</Label>
                          <Combobox
                            value={selectedArbreData.espece || ""}
                            onValueChange={(v) => {
                              const avant = selectedArbreData.espece ?? ""
                              setVarieteChoisiePour((m) => ({ [selectedArbreData.id]: avant, ...m }))
                              setArbres(prev => prev.map(a =>
                                a.id === selectedArbre ? { ...a, espece: v || null } : a
                              ))
                              marquerChangement()
                            }}
                            options={arbreEspeceOptions}
                            placeholder="Ex: Pommier"
                            className="h-8 text-sm"
                          />
                        </div>
                        <div>
                          <Label className="text-xs text-muted-foreground">Variété</Label>
                          <Combobox
                            value={selectedArbreData.variete || ""}
                            onValueChange={(v) => {
                              setVarieteChoisiePour((m) => ({ ...m, [selectedArbreData.id]: selectedArbreData.espece ?? "" }))
                              setArbres(prev => prev.map(a =>
                                a.id === selectedArbre ? { ...a, variete: v || null } : a
                              ))
                              marquerChangement()
                            }}
                            options={varietesSelection}
                            placeholder="Ex: Golden"
                            className="h-8 text-sm"
                          />
                          {varieteIncertaine(selectedArbreData.id, selectedArbreData.variete, selectedArbreData.espece, varietesSelection) && (
                            <VarieteAConfirmer
                              variete={selectedArbreData.variete ?? ""}
                              choisiePour={varieteChoisiePour[selectedArbreData.id]}
                              espece={selectedArbreData.espece ?? ""}
                              onGarder={() => setVarieteChoisiePour((m) => ({ ...m, [selectedArbreData.id]: selectedArbreData.espece ?? "" }))}
                              onRetirer={() => {
                                setArbres(prev => prev.map(a => a.id === selectedArbre ? { ...a, variete: null } : a))
                                marquerChangement()
                              }}
                            />
                          )}
                        </div>
                      </div>

                      {/* Porte-greffe & conduite */}
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <Label htmlFor="inspecteur-porte-greffe" className="text-xs text-muted-foreground">Porte-greffe</Label>
                          {/* QA cmvkp3kqc (2026-10-23) — même champ que la fiche :
                              le libellé du référentiel (`porteGreffeRef`) s'affiche
                              quand la colonne texte est vide, et l'id n'est plus
                              effacé par une simple réouverture. */}
                          <ChampPorteGreffe
                            key={selectedArbreData.id}
                            choisiPourInitial={especeEnBase(selectedArbreData)}
                            onAConfirmer={noterQuestionPorteGreffe}
                            id="inspecteur-porte-greffe"
                            espece={selectedArbreData.espece}
                            porteGreffeId={selectedArbreData.porteGreffeId}
                            portGreffe={selectedArbreData.portGreffe}
                            porteGreffeNom={selectedArbreData.porteGreffeRef?.nom ?? null}
                            suggestions={arbrePortGreffeOptions}
                            onChange={(v) => {
                              setArbres(prev => prev.map(a =>
                                a.id === selectedArbre
                                  ? {
                                      ...a,
                                      ...v,
                                      porteGreffeRef: v.porteGreffeId && v.portGreffe ? { id: v.porteGreffeId, nom: v.portGreffe } : null,
                                    }
                                  : a
                              ))
                              marquerChangement()
                            }}
                            className="h-8 text-sm"
                          />
                        </div>
                        <div>
                          <Label className="text-xs text-muted-foreground">Conduite</Label>
                          <Select
                            value={selectedArbreData.formeTaille || "_none"}
                            onValueChange={(v) => {
                              setArbres(prev => prev.map(a =>
                                a.id === selectedArbre ? { ...a, formeTaille: v === "_none" ? null : v } : a
                              ))
                              marquerChangement()
                            }}
                          >
                            <SelectTrigger className="h-8 text-sm">
                              <SelectValue placeholder="—" />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="_none">— Non défini</SelectItem>
                              {CONDUITES_ARBRE.map(c => (
                                <SelectItem key={c} value={c}>{c}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                      </div>

                      <ChampsObtention
                        id="inspecteur"
                        arbre={selectedArbreData}
                        onChange={(valeurs) => {
                          setArbres(prev => prev.map(a => a.id === selectedArbre ? { ...a, ...valeurs } : a))
                          marquerChangement()
                        }}
                      />

                      {/* Parcelle du verger */}
                      <div>
                        <Label className="text-xs text-muted-foreground">Parcelle du verger</Label>
                        <Select
                          value={selectedArbreData.parcelleGeoId || "__none__"}
                          onValueChange={(v) => {
                            setArbres(prev => prev.map(a =>
                              a.id === selectedArbre ? { ...a, parcelleGeoId: v === "__none__" ? null : v } : a
                            ))
                            marquerChangement()
                          }}
                        >
                          <SelectTrigger className="h-8 text-sm">
                            <SelectValue placeholder="Aucune parcelle" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="__none__">Aucune parcelle</SelectItem>
                            {parcellesVergerOptions.map(p => (
                              <SelectItem key={p.id} value={p.id}>
                                {p.nom}{p.usage ? ` — ${p.usage}` : ""}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>

                      {/* GPS : lecture seule ici — la modification passe par le
                          déplacement sur le plan (avec confirmation) ou la fiche */}
                      {selectedArbreData.gpsLat != null && selectedArbreData.gpsLng != null && (
                        <p className="text-[11px] leading-snug text-muted-foreground">
                          GPS : {selectedArbreData.gpsLat.toFixed(6)}, {selectedArbreData.gpsLng.toFixed(6)} —
                          modifiable en déplaçant l&apos;arbre ou depuis la fiche complète.
                        </p>
                      )}

                      {/* Plantation */}
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <Label className="text-xs text-muted-foreground">Date plantation</Label>
                          <Input
                            className="h-8 text-sm"
                            type="date"
                            value={jourCivilStocke(selectedArbreData.datePlantation) ?? ""}
                            onChange={(e) => {
                              // À moitié écrite, la date rend « vide » : l'enregistrée reste.
                              if (e.target.validity.badInput) return
                              setArbres(prev => prev.map(a =>
                                a.id === selectedArbre ? { ...a, datePlantation: e.target.value || null } : a
                              ))
                              marquerChangement()
                            }}
                          />
                        </div>
                        <div>
                          <Label className="text-xs text-muted-foreground">Âge plantation (ans)</Label>
                          <ChampNombre entier ignorerIllisible
                            className="h-8 text-sm"
                            min="0"
                            value={selectedArbreData.age ?? ""}
                            onChange={(e) => {
                              const val = e.target.value ? parseInt(e.target.value) : null
                              setArbres(prev => prev.map(a =>
                                a.id === selectedArbre ? { ...a, age: val } : a
                              ))
                              marquerChangement()
                            }}
                          />
                        </div>
                      </div>

                      {/* Fournisseur */}
                      <div>
                        <Label className="text-xs text-muted-foreground">Fournisseur</Label>
                        <Combobox
                          value={selectedArbreData.fournisseur || ""}
                          onValueChange={(v) => {
                            setArbres(prev => prev.map(a =>
                              a.id === selectedArbre ? { ...a, fournisseur: v || null } : a
                            ))
                            marquerChangement()
                          }}
                          options={arbreFournisseurOptions}
                          placeholder="Ex: Pépinière locale"
                          className="h-8 text-sm"
                        />
                      </div>

                      {/* Achat */}
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <Label className="text-xs text-muted-foreground">Date d&apos;achat</Label>
                          <Input
                            className="h-8 text-sm"
                            type="date"
                            value={jourCivilStocke(selectedArbreData.dateAchat) ?? ""}
                            onChange={(e) => {
                              // À moitié écrite, la date rend « vide » : l'enregistrée reste.
                              if (e.target.validity.badInput) return
                              setArbres(prev => prev.map(a =>
                                a.id === selectedArbre ? { ...a, dateAchat: e.target.value || null } : a
                              ))
                              marquerChangement()
                            }}
                          />
                        </div>
                        <div>
                          <Label className="text-xs text-muted-foreground">Prix d&apos;achat ({symbole})</Label>
                          <ChampNombre ignorerIllisible
                            className="h-8 text-sm"
                            step="0.01"
                            min="0"
                            value={selectedArbreData.prixAchat ?? ""}
                            onChange={(e) => {
                              const val = e.target.value ? parseFloat(e.target.value) : null
                              setArbres(prev => prev.map(a =>
                                a.id === selectedArbre ? { ...a, prixAchat: val } : a
                              ))
                              marquerChangement()
                            }}
                          />
                        </div>
                      </div>

                      {/* Envergure actuelle + projection adulte (cercle pointillé) */}
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <Label className="text-xs text-muted-foreground">Envergure (m)</Label>
                          <ChampNombre ignorerIllisible
                            className="h-8 text-sm"
                            step="any"
                            min="0"
                            value={selectedArbreData.envergure}
                            onChange={(e) => {
                              // « 0,5 » passe par « 0 » : un repli sur 1 en cours de frappe donnait 1,5 m.
                              const val = parseFloat(e.target.value)
                              if (!(val > 0)) return
                              setArbres(prev => prev.map(a =>
                                a.id === selectedArbre ? { ...a, envergure: val } : a
                              ))
                              marquerChangement()
                            }}
                          />
                        </div>
                        <div>
                          <Label className="text-xs text-muted-foreground">Adulte (m)</Label>
                          <ChampNombre ignorerIllisible
                            className="h-8 text-sm"
                            step="any"
                            min="0"
                            value={selectedArbreData.envergureAdulte ?? ""}
                            placeholder={selectedArbreData.especeEtalement ? String(selectedArbreData.especeEtalement) : "—"}
                            onChange={(e) => {
                              const val = e.target.value ? parseFloat(e.target.value) : null
                              setArbres(prev => prev.map(a =>
                                a.id === selectedArbre ? { ...a, envergureAdulte: Number.isFinite(val as number) ? val : null } : a
                              ))
                              marquerChangement()
                            }}
                          />
                        </div>
                        <p className="col-span-2 text-[11px] leading-snug text-muted-foreground">
                          La taille adulte s&apos;affiche en pointillés sur le plan
                          {selectedArbreData.especeEtalement ? " (héritée de l'espèce si vide)" : ""}.
                        </p>
                      </div>

                      {/* Hauteur + circonférence */}
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <Label className="text-xs text-muted-foreground">Hauteur (m)</Label>
                          <ChampNombre ignorerIllisible
                            className="h-8 text-sm"
                            step="any"
                            min="0"
                            value={selectedArbreData.hauteur ?? ""}
                            onChange={(e) => {
                              const val = e.target.value ? parseFloat(e.target.value) : null
                              setArbres(prev => prev.map(a =>
                                a.id === selectedArbre ? { ...a, hauteur: val } : a
                              ))
                              marquerChangement()
                            }}
                          />
                        </div>
                        <div>
                          <Label className="text-xs text-muted-foreground">Circonf. tronc (cm)</Label>
                          <ChampNombre ignorerIllisible
                            className="h-8 text-sm"
                            step="any"
                            min="0"
                            value={selectedArbreData.circonferenceCm ?? ""}
                            onChange={(e) => {
                              const val = e.target.value ? parseFloat(e.target.value) : null
                              setArbres(prev => prev.map(a =>
                                a.id === selectedArbre ? { ...a, circonferenceCm: val } : a
                              ))
                              marquerChangement()
                            }}
                            placeholder="ex: 15"
                          />
                        </div>
                      </div>

                      {/* État + productif */}
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <Label className="text-xs text-muted-foreground">État</Label>
                          <Select
                            value={selectedArbreData.etat || ""}
                            onValueChange={(v) => {
                              setArbres(prev => prev.map(a =>
                                a.id === selectedArbre ? { ...a, etat: v } : a
                              ))
                              marquerChangement()
                            }}
                          >
                            <SelectTrigger className="h-8 text-sm">
                              <SelectValue placeholder="—" />
                            </SelectTrigger>
                            <SelectContent>
                              {ETATS_ARBRE.map(e => (
                                <SelectItem key={e.value} value={e.value}>{e.label}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                        <div>
                          <Label className="text-xs text-muted-foreground">Productif</Label>
                          <Select
                            value={selectedArbreData.productif ? "oui" : "non"}
                            onValueChange={(v) => {
                              setArbres(prev => prev.map(a =>
                                a.id === selectedArbre ? { ...a, productif: v === "oui" } : a
                              ))
                              marquerChangement()
                            }}
                          >
                            <SelectTrigger className="h-8 text-sm">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="oui">Oui</SelectItem>
                              <SelectItem value="non">Non</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                      </div>

                      {/* Production */}
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <Label className="text-xs text-muted-foreground">1re année de prod.</Label>
                          <ChampNombre entier ignorerIllisible
                            className="h-8 text-sm"
                            min="1900"
                            max="2100"
                            value={selectedArbreData.anneeProduction ?? ""}
                            onChange={(e) => {
                              const val = e.target.value ? parseInt(e.target.value) : null
                              setArbres(prev => prev.map(a =>
                                a.id === selectedArbre ? { ...a, anneeProduction: val } : a
                              ))
                              marquerChangement()
                            }}
                          />
                        </div>
                        <div>
                          <Label className="text-xs text-muted-foreground">Rendement (kg/an)</Label>
                          <ChampNombre ignorerIllisible
                            className="h-8 text-sm"
                            step="any"
                            min="0"
                            value={selectedArbreData.rendementMoyen ?? ""}
                            onChange={(e) => {
                              const val = e.target.value ? parseFloat(e.target.value) : null
                              setArbres(prev => prev.map(a =>
                                a.id === selectedArbre ? { ...a, rendementMoyen: val } : a
                              ))
                              marquerChangement()
                            }}
                          />
                        </div>
                      </div>

                      {/* Pollinisateur */}
                      <div>
                        <Label className="text-xs text-muted-foreground">Variété pollinisatrice</Label>
                        <Combobox
                          value={selectedArbreData.pollinisateur || ""}
                          onValueChange={(v) => {
                            setArbres(prev => prev.map(a =>
                              a.id === selectedArbre ? { ...a, pollinisateur: v || null } : a
                            ))
                            marquerChangement()
                          }}
                          options={varietesSelection}
                          placeholder="Ex: Granny Smith"
                          className="h-8 text-sm"
                        />
                      </div>

                      {/* Couleur personnalisee */}
                      <div>
                        <Label className="text-xs text-muted-foreground">Couleur</Label>
                        <div className="flex gap-2">
                          <input
                            type="color"
                            value={selectedArbreData.couleur || TYPES_ARBRES.find(t => t.value === selectedArbreData.type)?.color || "#22c55e"}
                            onChange={(e) => {
                              setArbres(prev => prev.map(a =>
                                a.id === selectedArbre ? { ...a, couleur: e.target.value } : a
                              ))
                              marquerChangement()
                            }}
                            className="h-8 w-12 rounded border border-slate-300 cursor-pointer"
                          />
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-8 text-xs"
                            onClick={() => {
                              setArbres(prev => prev.map(a =>
                                a.id === selectedArbre ? { ...a, couleur: null } : a
                              ))
                              marquerChangement()
                            }}
                          >
                            Par défaut
                          </Button>
                        </div>
                      </div>

                      {/* Notes */}
                      <div>
                        <Label className="text-xs text-muted-foreground">Notes</Label>
                        <Textarea
                          className="text-sm"
                          rows={3}
                          value={selectedArbreData.notes || ""}
                          onChange={(e) => {
                            setArbres(prev => prev.map(a =>
                              a.id === selectedArbre ? { ...a, notes: e.target.value || null } : a
                            ))
                            marquerChangement()
                          }}
                          placeholder="Notes..."
                        />
                      </div>

                      {/* Fiche complète : récoltes, opérations, GPS assisté… */}
                      <Button variant="outline" size="sm" asChild className="w-full">
                        <Link href={`/verger/${selectedArbreData.id}`}>
                          <ExternalLink className="h-4 w-4 mr-2" />
                          Fiche complète (récoltes, opérations…)
                        </Link>
                      </Button>

                      <div className="flex gap-2">
                        <MenuDuplicationArbre arbre={selectedArbreData} align="start" onDupliquer={handleDuplicateArbre}>
                          <Button variant="outline" size="sm" className="flex-1">
                            <Copy className="h-4 w-4 mr-2" />
                            Dupliquer
                          </Button>
                        </MenuDuplicationArbre>
                        <Button variant="destructive" size="sm" onClick={handleDeleteArbre} className="flex-1">
                          <Trash2 className="h-4 w-4 mr-2" />
                          Supprimer
                        </Button>
                      </div>
                  </div>
                </CardContent>
              </Card>
            ) : selection.length > 1 ? (
              <Card>
                <CardHeader className="pb-2">
                  <div className="flex items-center justify-between">
                    <CardTitle className="text-base">{selection.length} éléments</CardTitle>
                    {boutonDeselection}
                  </div>
                </CardHeader>
                <CardContent className="text-sm space-y-1">
                  {(() => {
                    const nbP = selection.filter(s => s.type === 'planche').length
                    const nbO = selection.filter(s => s.type === 'objet').length
                    const nbA = selection.filter(s => s.type === 'arbre').length
                    return (
                      <>
                        {nbP > 0 && <div>{nbP} planche{nbP > 1 ? 's' : ''}</div>}
                        {nbO > 0 && <div>{nbO} objet{nbO > 1 ? 's' : ''}</div>}
                        {nbA > 0 && <div>{nbA} arbre{nbA > 1 ? 's' : ''}</div>}
                      </>
                    )
                  })()}
                  <p className="text-xs text-muted-foreground pt-2">
                    Glissez pour déplacer le groupe
                  </p>
                </CardContent>
              </Card>
            ) : (
              <Card>
                <CardContent className="py-8 text-center text-sm text-muted-foreground">
                  Cliquez sur un élément pour voir ses détails
                </CardContent>
              </Card>
            )}
                </ZoneSaisie>
              </div>
            </div>

            <AnnonceArrosage etat={arrosage} />
            {/* Sous 1024 px, le bandeau en tête du plan dit la même chose. */}
            {pastilleArrosage("colonne", "hidden lg:block")}

            {/* Légende */}
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">Cultures en cours</CardTitle>
              </CardHeader>
              <CardContent>
                {legendItems.length === 0 ? (
                  <p className="text-sm text-muted-foreground">{isLoading ? "Chargement…" : "Aucune culture en place à cette date"}</p>
                ) : (
                  <ul className="space-y-0.5">
                    {legendItems.map(item => {
                      const active = especeEnSurbrillance(item.especeId)
                      return (
                        <li key={item.especeId}>
                          <button
                            type="button"
                            onClick={() => handleLegendClick(item.especeId)}
                            title={active ? "Retirer la surbrillance" : "Mettre les planches de cette culture en surbrillance"}
                            className={`flex w-full items-center justify-between gap-2 rounded px-1.5 py-1 text-left text-sm transition-colors ${
                              active
                                ? "bg-blue-50 ring-1 ring-inset ring-blue-300"
                                : "hover:bg-slate-100"
                            }`}
                          >
                            <div className="flex min-w-0 items-center gap-2">
                              <div className="h-3 w-3 shrink-0 rounded" style={{ backgroundColor: item.color }} />
                              <span className="truncate">{item.name}</span>
                            </div>
                            {item.count > 1 && (
                              <span className="text-xs text-muted-foreground">×{item.count}</span>
                            )}
                          </button>
                        </li>
                      )
                    })}
                  </ul>
                )}
              </CardContent>
            </Card>

            {/* Stats */}
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">Statistiques</CardTitle>
              </CardHeader>
              <CardContent className="text-sm space-y-1">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Planches</span>
                  <span className="font-medium">{isLoading ? "–" : planches.length}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Cultivées à cette date</span>
                  <span className="font-medium">{isLoading ? "–" : planchesProjetees.filter(p => p.cultures.length > 0).length}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Surface planches</span>
                  <span className="font-medium">
                    {isLoading ? "–" : `${formatNombre(planches.reduce((sum, p) => sum + (p.largeur || 0) * (p.longueur || 0), 0), 1)} m²`}
                  </span>
                </div>
                {arbres.length > 0 && (
                  <>
                    <div className="flex justify-between pt-1 border-t">
                      <span className="text-muted-foreground">Arbres</span>
                      <span className="font-medium">{arbresAffiches.length}</span>
                    </div>
                    {/* Feedback Marc 2026-05-16 — Bug 06 : la tuile Surface
                        n'affichait que les planches et tombait à 0 quand le
                        verger n'a pas de planches mais des arbres. On
                        ajoute une estimation surface canopée (envergure²). */}
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Surface canopée</span>
                      <span className="font-medium">
                        {formatNombre(arbresAffiches.reduce((sum, a) => sum + (a.envergure || 0) ** 2, 0), 1)} m²
                      </span>
                    </div>
                  </>
                )}
              </CardContent>
            </Card>

            {/* Instructions */}
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">Aide</CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground space-y-1">
                <p>• Glissez un élément pour le déplacer (au doigt, touchez-le d&apos;abord)</p>
                <p>• Glissez le fond pour déplacer la vue</p>
                <p>• Shift+clic pour multi-sélection</p>
                <p>• Maj+glissez pour sélectionner un groupe au rectangle</p>
                <p>• Glissez un élément du groupe pour tout déplacer</p>
                <p className="border-t pt-2 mt-2">
                  <span className="font-medium text-slate-700">Photo satellite en fond :</span>{" "}
                  dessinez votre parcelle dans la{" "}
                  <Link href="/jardin/carte" className="font-medium text-emerald-700 underline">
                    cartographie
                  </Link>{" "}
                  puis « Capturer le fond satellite » — la photo arrive ici avec l&apos;échelle
                  et le contour de la parcelle déjà calés.
                </p>
                <p>
                  • Vous pouvez aussi importer votre propre image (photo de drone…) via le
                  bouton « Fond », puis caler l&apos;échelle en cliquant 2 repères connus.
                </p>
                {arbresGpsProjetables > 0 && (
                  <p className="text-emerald-700">
                    • {arbresGpsProjetables} arbre{arbresGpsProjetables > 1 ? "s" : ""} avec relevé GPS{" "}
                    {arbresGpsProjetables > 1 ? "sont alignés" : "est aligné"} automatiquement sur
                    le fond géoréférencé.
                  </p>
                )}
                {arbresGpsHorsCadre > 0 && (
                  <p className="text-amber-700">
                    • {arbresGpsHorsCadre} arbre{arbresGpsHorsCadre > 1 ? "s" : ""} {arbresGpsHorsCadre > 1 ? "ont" : "a"} un
                    relevé GPS situé hors de cette parcelle : {arbresGpsHorsCadre > 1 ? "leur position" : "sa position"} sur{" "}
                    le plan n&apos;est pas significative. Corrigez le relevé depuis la fiche de l&apos;arbre plutôt
                    qu&apos;en le déplaçant ici, ce qui écraserait les coordonnées réelles.
                  </p>
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      </ConteneurPage>

      {/* Dialog création planche */}
      <Dialog open={showNewPlancheDialog} onOpenChange={setShowNewPlancheDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Nouvelle planche</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div>
              <Label htmlFor="planche-id">Nom</Label>
              <Input
                id="planche-id"
                value={newPlanche.nom}
                onChange={e => setNewPlanche(p => ({ ...p, nom: e.target.value }))}
                placeholder="Ex: P1, A-Nord..."
              />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label htmlFor="planche-largeur">Largeur (m)</Label>
                <ChampNombre
                  id="planche-largeur"
                  step="0.1"
                  value={newPlanche.largeur}
                  onChange={e => setNewPlanche(p => ({ ...p, largeur: parseFloat(e.target.value) || 0 }))}
                />
              </div>
              <div>
                <Label htmlFor="planche-longueur">Longueur (m)</Label>
                <ChampNombre
                  id="planche-longueur"
                  step="0.1"
                  value={newPlanche.longueur}
                  onChange={e => setNewPlanche(p => ({ ...p, longueur: parseFloat(e.target.value) || 0 }))}
                />
              </div>
            </div>
            <div className="text-sm text-muted-foreground">
              Surface : {formatNombre(newPlanche.largeur * newPlanche.longueur, 1)} m²
            </div>
            {parcelles.length > 0 && (
              <div>
                <Label htmlFor="planche-parcelle">Parcelle</Label>
                <Select
                  value={newPlanche.parcelleGeoId || undefined}
                  onValueChange={(v) => setNewPlanche(p => ({ ...p, parcelleGeoId: v }))}
                >
                  <SelectTrigger id="planche-parcelle">
                    <SelectValue placeholder="Choisir une parcelle…" />
                  </SelectTrigger>
                  <SelectContent>
                    {parcelles.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.nom}{p.usage ? ` (${p.usage})` : ""}
                      </SelectItem>
                    ))}
                    <SelectItem value="none">Sans parcelle</SelectItem>
                  </SelectContent>
                </Select>
                {newPlanche.parcelleGeoId === "none" && (
                  <p className="mt-1 text-xs text-muted-foreground">
                    Une planche sans parcelle n&apos;apparaît que dans « Toutes les parcelles » et « Non assigné ».
                  </p>
                )}
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowNewPlancheDialog(false)}>Annuler</Button>
            <Button onClick={handleCreatePlanche}>Créer</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog création objet */}
      <Dialog open={showNewObjetDialog} onOpenChange={setShowNewObjetDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Nouvel objet</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div>
              <Label htmlFor="objet-type">Type</Label>
              {/* Changer de type applique son gabarit : sans valeur de départ
                  crédible, on recrée un modèle par dimension au lieu d'en
                  redimensionner un. Les champs restent libres. */}
              <SelectTypeObjet
                id="objet-type"
                value={newObjet.type}
                onValueChange={v => setNewObjet(o => ({ ...o, type: v, ...gabaritObjet(v) }))}
              />
            </div>
            <div>
              <Label htmlFor="objet-nom">Nom (optionnel)</Label>
              <Input
                id="objet-nom"
                value={newObjet.nom}
                onChange={e => setNewObjet(o => ({ ...o, nom: e.target.value }))}
                placeholder="Ex: Allée principale..."
              />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label htmlFor="objet-largeur">Largeur (m)</Label>
                <ChampNombre
                  id="objet-largeur"
                  step="0.1"
                  value={newObjet.largeur}
                  onChange={e => setNewObjet(o => ({ ...o, largeur: parseFloat(e.target.value) || 0 }))}
                />
              </div>
              <div>
                <Label htmlFor="objet-longueur">Longueur (m)</Label>
                <ChampNombre
                  id="objet-longueur"
                  step="0.1"
                  value={newObjet.longueur}
                  onChange={e => setNewObjet(o => ({ ...o, longueur: parseFloat(e.target.value) || 0 }))}
                />
              </div>
            </div>
            {parcelleObjetAChoisir && (
              <div>
                <Label htmlFor="objet-parcelle">Parcelle</Label>
                <Select
                  value={parcelleNouvelObjet || undefined}
                  onValueChange={v => setNewObjet(o => ({ ...o, parcelleGeoId: v }))}
                >
                  <SelectTrigger id="objet-parcelle">
                    <SelectValue placeholder="Choisir une parcelle…" />
                  </SelectTrigger>
                  <SelectContent>
                    {parcelles.map(p => (
                      <SelectItem key={p.id} value={p.id}>{p.nom}</SelectItem>
                    ))}
                    <SelectItem value="none">Sans parcelle</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowNewObjetDialog(false)}>Annuler</Button>
            <Button onClick={handleCreateObjet}>Créer</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog création arbre */}
      <Dialog open={showNewArbreDialog} onOpenChange={setShowNewArbreDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Nouvel arbre / arbuste</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <ListesNonLues listes={referentielArbres} suite="Vous pouvez toujours écrire le nom vous-même." />
            <div>
              <Label htmlFor="arbre-nom">Nom *</Label>
              <Input
                id="arbre-nom"
                value={newArbre.nom}
                onChange={e => setNewArbre(a => ({ ...a, nom: e.target.value }))}
                placeholder="Ex: Pommier Golden, Framboisier..."
              />
            </div>
            <div>
              <Label htmlFor="arbre-type">Type</Label>
              <Select value={newArbre.type} onValueChange={v => setNewArbre(a => ({ ...a, type: v }))}>
                <SelectTrigger id="arbre-type">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {TYPES_ARBRES.map(t => (
                    <SelectItem key={t.value} value={t.value}>
                      <div className="flex items-center gap-2">
                        <div className="w-3 h-3 rounded-full" style={{ backgroundColor: t.color }} />
                        {t.label}
                      </div>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label htmlFor="arbre-espece">Espèce *</Label>
                <Combobox
                  id="arbre-espece"
                  value={newArbre.espece}
                  onValueChange={v => setNewArbre(a => ({ ...a, espece: v }))}
                  options={arbreEspeceOptions}
                  placeholder="Ex: Pommier"
                />
                <p className="text-xs text-muted-foreground mt-1">Génère le calendrier d&apos;entretien</p>
              </div>
              <div>
                <Label htmlFor="arbre-variete">Variété</Label>
                <Combobox
                  id="arbre-variete"
                  value={newArbre.variete}
                  onValueChange={v => {
                    setNewArbre(a => ({ ...a, variete: v }))
                    setVarieteChoisiePour((m) => ({ ...m, nouveau: newArbre.espece }))
                  }}
                  options={varietesNouvelArbre}
                  placeholder="Ex: Golden"
                />
                {varieteIncertaine("nouveau", newArbre.variete, newArbre.espece, varietesNouvelArbre) && (
                  <VarieteAConfirmer
                    variete={newArbre.variete}
                    choisiePour={varieteChoisiePour.nouveau}
                    espece={newArbre.espece}
                    onGarder={() => setVarieteChoisiePour((m) => ({ ...m, nouveau: newArbre.espece }))}
                    onRetirer={() => setNewArbre(a => ({ ...a, variete: "" }))}
                  />
                )}
              </div>
            </div>
            <div>
              <Label htmlFor="arbre-fournisseur">Fournisseur / Lieu d&apos;achat</Label>
              <Combobox
                id="arbre-fournisseur"
                value={newArbre.fournisseur}
                onValueChange={v => setNewArbre(a => ({ ...a, fournisseur: v }))}
                options={arbreFournisseurOptions}
                placeholder="Ex: Pépinière du coin"
              />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label htmlFor="arbre-envergure">Envergure (m)</Label>
                <ChampNombre
                  id="arbre-envergure"
                  step="any"
                  min="0.5"
                  value={newArbre.envergure}
                  onChange={e => {
                    const lue = parseFloat(e.target.value)
                    if (Number.isFinite(lue)) setNewArbre(a => ({ ...a, envergure: lue }))
                  }}
                />
                <p className="text-xs text-muted-foreground mt-1">Diamètre actuel de la couronne</p>
              </div>
              <div>
                <Label htmlFor="arbre-envergure-adulte">Envergure adulte (m)</Label>
                <ChampNombre
                  id="arbre-envergure-adulte"
                  step="any"
                  min="0.5"
                  placeholder="Ex : 4"
                  value={newArbre.envergureAdulte}
                  onChange={e => setNewArbre(a => ({ ...a, envergureAdulte: e.target.value }))}
                />
                <p className="text-xs text-muted-foreground mt-1">Projection en pointillés (sinon héritée de l&apos;espèce)</p>
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowNewArbreDialog(false)}>Annuler</Button>
            <Button onClick={handleCreateArbre}>Créer</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog image de fond (satellite / drone) */}
      <Dialog open={showFondDialog} onOpenChange={setShowFondDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Image de fond du plan</DialogTitle>
            <DialogDescription>
              Importez une photo satellite ou drone, puis calibrez son échelle pour la superposer au plan.
            </DialogDescription>
          </DialogHeader>
          <input
            ref={fondFileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="hidden"
            onChange={handleFondFileChange}
          />
          {fond ? (
            <div className="space-y-4 py-2">
              <div className="relative overflow-hidden rounded-lg border bg-slate-100">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={fond.image}
                  alt="Image de fond du plan"
                  className="mx-auto max-h-44 w-auto object-contain"
                />
              </div>
              {/* Tickets cmu6tpz93 / vigiebd96 : un compte alignait à tour de
                  rôle le fond de sa parcelle et le fond commun en déplaçant ses
                  planches, sans savoir que les deux images ont chacune leurs
                  réglages. On le dit, et on donne le geste qui aligne l'IMAGE. */}
              <p className="text-xs text-muted-foreground">
                {fond.source === 'parcelle'
                  ? "Fond propre à la parcelle sélectionnée : son échelle, son décalage et sa rotation sont indépendants du fond commun. Régler l'un ne touche pas l'autre."
                  : "Fond commun à toutes les parcelles : le régler ici le règle partout."}{" "}
                Échelle actuelle : {formatNombre(fond.scale, 3)} m/pixel.
              </p>
              <div>
                <Label className="mb-2 block text-xs text-muted-foreground">
                  Décalage de l&apos;image (m) — pour caler l&apos;image sous les planches sans les déplacer
                </Label>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-1">
                    <span className="text-xs text-muted-foreground">X</span>
                    <ChampNombre
                      negatif
                      step="any"
                      className="h-8 w-24 px-2 text-sm"
                      value={Math.round(fond.offsetX * 100) / 100}
                      min={-10000}
                      max={10000}
                      onChange={(e) => {
                        const v = parseFloat(e.target.value.replace(",", "."))
                        // Borné comme le serveur : au-delà, le plan appliquait un décalage
                        // refusé puis le perdait au rechargement (équipe debug, D157).
                        if (Number.isFinite(v)) majReglages({ offsetX: Math.min(10000, Math.max(-10000, v)) })
                      }}
                      aria-label="Décalage horizontal de l'image de fond (m)"
                    />
                  </div>
                  <div className="flex items-center gap-1">
                    <span className="text-xs text-muted-foreground">Y</span>
                    <ChampNombre
                      negatif
                      step="0.1"
                      className="h-8 w-24 px-2 text-sm"
                      value={Math.round(fond.offsetY * 100) / 100}
                      onChange={(e) => {
                        const v = parseFloat(e.target.value.replace(",", "."))
                        if (Number.isFinite(v)) majReglages({ offsetY: Math.min(10000, Math.max(-10000, v)) })
                      }}
                      aria-label="Décalage vertical de l'image de fond (m)"
                    />
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setShowFondDialog(false)
                      setTool('fond')
                    }}
                  >
                    <Move className="h-4 w-4 mr-2" />
                    Glisser sur le plan
                  </Button>
                </div>
              </div>
              <div>
                <Label className="mb-2 flex justify-between text-xs text-muted-foreground">
                  <span>Opacité</span>
                  <span>{Math.round(fond.opacity * 100)}%</span>
                </Label>
                <Slider
                  aria-label="Opacité du fond de plan"
                  aria-valuetext={`${Math.round(fond.opacity * 100)} %`}
                  value={[fond.opacity]}
                  onValueChange={([v]) => majReglages({ opacity: v })}
                  min={0.1}
                  max={1}
                  step={0.05}
                />
              </div>
              <div>
                <Label className="mb-2 flex justify-between text-xs text-muted-foreground">
                  <span>Rotation</span>
                  <span>{Math.round(fond.rotation)}°</span>
                </Label>
                <Slider
                  aria-label="Rotation du fond de plan"
                  aria-valuetext={`${Math.round(fond.rotation)} degrés`}
                  value={[fond.rotation]}
                  onValueChange={([v]) => majReglages({ rotation: v })}
                  min={-180}
                  max={180}
                  step={1}
                />
              </div>
              <div className="flex flex-wrap gap-2 border-t pt-3">
                <Button
                  size="sm"
                  onClick={() => {
                    setShowFondDialog(false)
                    setTool('calibrate')
                  }}
                >
                  <Ruler className="h-4 w-4 mr-2" />
                  Calibrer l&apos;échelle (2 points)
                </Button>
                <Button variant="outline" size="sm" onClick={() => fondFileInputRef.current?.click()}>
                  <Upload className="h-4 w-4 mr-2" />
                  Remplacer
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  className="text-red-600 hover:text-red-700"
                  onClick={handleFondRemove}
                >
                  <Trash2 className="h-4 w-4 mr-2" />
                  {fond.source === 'parcelle' ? "Retirer (revenir au fond commun)" : "Supprimer"}
                </Button>
              </div>
              {selectedParcelleId && selectedParcelleId !== 'none' && fond.source === 'global' && (
                <p className="text-xs text-muted-foreground">
                  Remplacer l&apos;image créera un fond propre à la parcelle sélectionnée ; les autres
                  parcelles garderont le fond commun.
                </p>
              )}
            </div>
          ) : (
            <div className="space-y-3 py-2">
              {fondNonLu && (
                <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
                  L&apos;image déjà enregistrée n&apos;a pas pu être lue. Réessayez depuis le plan avant d&apos;en importer
                  une autre : la nouvelle la remplacerait, échelle et décalage compris.
                </p>
              )}
              <div
                {...actionnable(() => fondFileInputRef.current?.click())}
                className="cursor-pointer rounded-lg border-2 border-dashed border-slate-300 p-8 text-center transition-colors hover:border-green-500 hover:bg-green-50"
              >
                <ImageIcon className="mx-auto mb-3 h-12 w-12 text-slate-400" />
                <p className="text-sm text-slate-600">
                  Cliquez pour importer une capture satellite (Google Maps, IGN…) ou une photo de drone
                </p>
                <p className="mt-1 text-xs text-slate-400">JPG, PNG, WebP — max 10 Mo</p>
              </div>
              <p className="text-xs text-muted-foreground">
                L&apos;image s&apos;affiche sous le plan, puis vous calez l&apos;échelle réelle en cliquant
                2 repères dont vous connaissez la distance (façade, portail…). Elle est enregistrée sur
                votre compte et synchronisée entre vos appareils.
              </p>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Dialog calibration 2 points */}
      <Dialog open={!!calibPoints} onOpenChange={(open) => { if (!open) setCalibPoints(null) }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Calibrer l&apos;échelle du fond</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <p className="text-sm text-muted-foreground">
              Distance actuelle entre les 2 points sur le plan :{" "}
              <span className="font-medium text-foreground">
                {calibPoints ? formatDistance(distance(calibPoints.p1, calibPoints.p2)) : "–"}
              </span>
            </p>
            <div>
              <Label htmlFor="calib-distance">Distance réelle entre ces 2 points (m)</Label>
              <Input
                id="calib-distance"
                type="text"
                inputMode="decimal"
                placeholder="Ex : 12,5"
                value={calibDistance}
                onChange={(e) => setCalibDistance(e.target.value)}
                autoFocus
              />
              <p className="mt-1 text-xs text-muted-foreground">
                L&apos;image sera redimensionnée pour respecter l&apos;échelle réelle ; le premier point
                cliqué reste en place.
              </p>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCalibPoints(null)}>Annuler</Button>
            <Button onClick={handleCalibrateApply}>Appliquer</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog nouvelle culture sur planche */}
      {selectedPlancheData && (
        <NewCultureDialog
          open={showNewCultureDialog}
          onOpenChange={setShowNewCultureDialog}
          plancheId={selectedPlancheData.id}
          plancheNom={selectedPlancheData.nom || selectedPlancheData.id}
          plancheLongueur={selectedPlancheData.longueur}
          annee={annee}
          onCreated={fetchPlanches}
        />
      )}
    </div>
  )
}
