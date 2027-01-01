"use client"

/**
 * Page Interventions - Suivi des interventions terrain
 * Semis, plantation, traitements, recoltes, etc.
 */

import { jourAffiche } from "@/lib/jour-civil"
import { useAffichageProgressif } from "@/hooks/use-affichage-progressif"
import { lireJson, useChargement } from "@/hooks/use-chargement"
import { BORNES_FILTRE, jourDeFiltre } from "@/lib/saisie/jour-de-filtre"
import { AfficherPlus } from "@/components/ui/afficher-plus"
import * as React from "react"
import { useDevise } from "@/hooks/use-devise"
import { PageEntete, ConteneurPage } from "@/components/shell/PageEntete"
import Link from "next/link"
import { useSession } from "next-auth/react"
import { LIBELLES_NATURE_PRODUIT, NATURES_PRODUIT_DECLAREES } from "@/lib/phyto/delai-avant-recolte"
import { getAvailableYears } from "@/components/year-selector"
import { rangeeAilleurs } from "@/lib/rangement-annee"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { ChampDecimal, ChampNombre } from "@/components/ui/champ-decimal"
import { lireNombreSaisi } from "@/lib/saisie/nombre"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Skeleton } from "@/components/ui/skeleton"
import { Badge } from "@/components/ui/badge"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DialogDescription,
} from "@/components/ui/dialog"
import { AppHeader } from "@/components/shell/AppHeader"

import { useToast } from "@/hooks/use-toast"
import { envoiIncertain, garderSousPortee, STATUTS_SANS_VERDICT } from "@/lib/creation-cliente"
import { lireConflitVersion } from "@/hooks/use-version-fiche"
import { alertDialog, confirmDialog } from "@/lib/global-dialog"
import { libelleCulture } from "@/lib/cultures/label"
import { lignesDe, lireListesDeChoix, useListesDeChoix } from "@/hooks/use-listes-de-choix"
import { ListesNonLues } from "@/components/ui/listes-non-lues"
import { CHAMPS_SEMENCES_VIDES, ErreurChampIntervention, UtilisationPhytoFields, type ErreurSaisieIntervention } from "@/components/phyto/UtilisationPhytoFields"
import { refusUtilisation, UTILISATION_SEMIS_TRAITE, UTILISATION_TRAITEMENT_SEMENCES } from "@/lib/tracabilite/utilisation-semences"
import { ZntFieldset } from "@/components/phyto/ZntFieldset"
import { DarField } from "@/components/phyto/DarField"
import { MotifRectificationField } from "@/components/phyto/MotifRectificationField"
import { interventionAuRegistre } from "@/lib/tracabilite/historique-phyto"
import { formatMontantDevise, todayLocalISO, formatNombre } from '@/lib/format-utils'
import { AIDE_COUT_TRAVAIL } from "@/lib/interventions/couts"
import { TYPES_INTERVENTION, libelleTypeIntervention } from "@/lib/interventions/types"
import { estFertilisation, type PoidsApport } from "@/lib/fertilisation/apports"
import { texteElements } from "@/lib/fertilisation/affichage"
import { LIBELLES_NON_CALCULE } from "@/lib/fertilisation/quantites"
import { NomIntrant } from "@/components/fertilisation/NomIntrant"
import type { StatsInterventions } from "@/lib/interventions/stats"
import {
  libellesEmplacement,
  termesRecherche,
  texteContientTermes,
  texteRechercheIntervention,
} from "@/lib/interventions/recherche"
import { EVENEMENT_NOUVELLE_INTERVENTION } from "@/lib/accueil/evenements"
import {
  Calendar,
  Clock,
  Euro,
  CheckCircle,
  Plus,
  Filter,
  Search,
  Hammer,
  Trash2,
  Pencil,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  X,
} from "lucide-react"
import { usePeutEcrire } from "@/components/exploitation/ZoneSaisie"
import { avecEtatVu, vueVersion } from "@/lib/api/etat-vu"

// ============================================================
// Types
// ============================================================

interface Intervention {
  id: number
  /** Version de fiche, renvoyée à la modification. */
  version?: number
  date: string
  type: string
  cultureId: number | null
  plancheId: string | null
  arbreId: number | null
  description: string | null
  dureeMinutes: number | null
  nbPersonnes: number | null
  coutMainOeuvre: number | null
  coutTotal: number | null
  datePrevue: string | null
  fait: boolean
  produitPhyto: string | null
  /** Nature déclarée du produit saisi librement (CR-DAR-01). */
  natureProduit?: string | null
  zntDistanceM?: number | null
  zntRespectee?: boolean | null
  numAMM: string | null
  cibleTraitement: string | null
  doseAppliquee: number | null
  uniteDose: string | null
  surfaceTraitee: number | null
  dar: number | null
  /** Délai ancien recopié du catalogue : indication, pas un délai saisi. */
  darIndicatif?: boolean
  delaiReentree: number | null
  conditionsMeteo: string | null
  intrantNom: string | null
  intrantQuantite: number | null
  intrantUnite: string | null
  intrantCout: number | null
  intrantNumLot: string | null
  /** Fiche du fertilisant épandu par une fertilisation (de la ferme ou du catalogue Gleba). */
  fertilisantId?: string | null
  /** Kilos de N, P2O5 et K2O apportés par une fertilisation, ou la raison de leur absence. */
  apport?: PoidsApport | null
  justification: string | null
  utilisationPhyto?: string | null
  substancesActives?: string | null
  quantiteSemences?: number | null
  uniteQuantiteSemences?: string | null
  densiteSemis?: number | null
  uniteDensiteSemis?: string | null
  gpsLat?: number | null
  gpsLng?: number | null
  rpgIlot?: string | null
  rpgParcelle?: string | null
  rpgCommuneInsee?: string | null
  // Arrêté du 24 décembre 2025, annexe I : mentions « le cas échéant ».
  stadeBBCH?: string | null
  heureDebut?: string | null
  heureFin?: string | null
  rentreeAnticipee?: string | null
  siretBeneficiaire?: string | null
  notes: string | null
  createdAt: string
  // Source tracking (virtual entries from other modules)
  source: 'intervention' | 'culture' | 'irrigation' | 'fertilisation' | 'operation_arbre' | 'soin_animal'
  sourceLabel: string | null
  /** Arrosage noté (« Noter ») : id de sa trace, modifiable ou supprimable ici. */
  irrigationId?: number
  cultureNom: string | null
  plancheNom: string | null
}

/**
 * QA 2026-07-30 — Ce type déclarait `nom`, `variete` et `plancheNom` en chaînes
 * alors que /api/cultures renvoie les enregistrements Prisma bruts : `espece`,
 * `variete` et `planche` sont des objets. Le sélecteur affichait donc
 * « [object Object] ». Le libellé passe par `libelleCulture`.
 */
interface Culture {
  id: number
  espece?: { id?: string | null; nom?: string | null } | string | null
  especeId?: string | null
  variete?: { id?: string | null; nom?: string | null } | string | null
  varieteId?: string | null
  planche?: { id?: string | null; nom?: string | null } | null
  plancheId?: string | null
}

interface Planche {
  id: string
  nom: string
}

/**
 * Valeur d'option du sélecteur Planche correspondant à la planche d'une culture.
 *
 * QA cmsiod5e8 (2026-08-07) — le sélecteur indexe ses options sur `nom || id`
 * (dette antérieure : `Intervention.plancheId` contient historiquement des noms
 * autant que des cuid). On résout donc la planche de la culture contre la liste
 * chargée pour produire exactement la valeur attendue par le `<select>` ; sans
 * cela l'option ne correspond à rien et le champ retombe sur « Aucune ».
 */
/**
 * Décimal saisi (« 2,50 ») tel que l'API le lit (« 2.5 »). Une saisie illisible
 * part telle quelle : le serveur la refuse en nommant le champ.
 */
function decimalPourEnvoi(saisie: string): string {
  const n = lireNombreSaisi(saisie)
  return n === null ? "" : Number.isNaN(n) ? saisie : String(n)
}

function valeurOptionPlanche(culture: Culture, planches: Planche[]): string {
  const id = culture.plancheId ?? culture.planche?.id ?? null
  const nom = culture.planche?.nom ?? null
  const match = planches.find((p) => (id && p.id === id) || (nom && p.nom === nom))
  if (match) return match.id
  return id || nom || ""
}

/**
 * Valeur d'option pour une référence de planche déjà stockée (id ou nom
 * historique) : l'option vaut désormais l'ID de la planche (QA 2026-09-28, le
 * registre phyto perdait l'emplacement d'un traitement saisi par nom).
 */
function valeurOptionPlancheRef(ref: string | null | undefined, planches: Planche[]): string {
  if (!ref) return ""
  const match = planches.find((p) => p.id === ref || p.nom === ref)
  return match ? match.id : ref
}

// ============================================================
// Constants
// ============================================================

// Liste partagée avec la traçabilité et l'accueil (QA cmv2r21ns).
const TYPE_OPTIONS = TYPES_INTERVENTION

const TYPE_COLORS: Record<string, { bg: string; text: string }> = {
  semis: { bg: "bg-green-100", text: "text-green-800" },
  repiquage: { bg: "bg-green-100", text: "text-green-800" },
  plantation: { bg: "bg-emerald-100", text: "text-emerald-800" },
  desherbage: { bg: "bg-yellow-100", text: "text-yellow-800" },
  binage: { bg: "bg-amber-100", text: "text-amber-800" },
  eclaircissage: { bg: "bg-amber-100", text: "text-amber-800" },
  paillage: { bg: "bg-orange-100", text: "text-orange-800" },
  traitement_phyto: { bg: "bg-red-100", text: "text-red-800" },
  fertilisation: { bg: "bg-purple-100", text: "text-purple-800" },
  recolte: { bg: "bg-blue-100", text: "text-blue-800" },
  taille: { bg: "bg-cyan-100", text: "text-cyan-800" },
  pincement: { bg: "bg-cyan-100", text: "text-cyan-800" },
  ebourgeonnage: { bg: "bg-cyan-100", text: "text-cyan-800" },
  arrosage: { bg: "bg-sky-100", text: "text-sky-800" },
  palissage: { bg: "bg-slate-100", text: "text-slate-800" },
  tuteurage: { bg: "bg-slate-100", text: "text-slate-800" },
  autre: { bg: "bg-slate-100", text: "text-slate-800" },
}

// QA Camille 2026-05-15 — bonus : plage factorisée [N+1 … N-4]
const currentYearNow = new Date().getFullYear()
const availableYears = getAvailableYears()

/**
 * Ticket QA cmv4z983m — l'URL est la source de vérité du filtre d'année
 * (`?annee=`), pour qu'un rechargement ou un lien partagé gardent 2025.
 * Les paramètres d'ouverture (`nouvelle`, `prefill`) sont retirés sans toucher
 * au reste de la requête.
 */
function urlSansOuverture(): string {
  const sp = new URLSearchParams(window.location.search)
  sp.delete("nouvelle")
  sp.delete("prefill")
  const q = sp.toString()
  return q ? `${window.location.pathname}?${q}` : window.location.pathname
}

// ============================================================
// Helper functions
// ============================================================

/**
 * Jour AAAA-MM-JJ d'une date d'intervention : une date de calendrier (minuit
 * UTC, formulaire) garde son jour ; un horodatage (assistant, ancien « Noter »)
 * prend le jour local. `split("T")` avançait d'un jour un arrosage du soir aux
 * Antilles, que la garde « date dans le futur » refusait ensuite (revue QA
 * cmv3jatw8).
 */
function jourSaisi(iso: string): string {
  return /T00:00:00(\.000)?Z$/.test(iso) ? iso.slice(0, 10) : new Date(iso).toLocaleDateString("sv-SE")
}

function formatDate(dateStr: string) {
  return jourAffiche(dateStr)
}

function formatDuration(minutes: number | null) {
  if (!minutes) return "-"
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  if (h === 0) return `${m}min`
  if (m === 0) return `${h}h`
  return `${h}h${m.toString().padStart(2, "0")}`
}

// ============================================================
// Main component
// ============================================================

const AUCUNE_INTERVENTION: Intervention[] = []

/** Traitement noté ou fait après coup : les récoltes cueillies pendant son délai se disent dans une fenêtre, sans attendre qu'elle soit fermée. */
async function direRecoltesAVerifier(res: Response) {
  const ecrite = await res.json().catch(() => null)
  if (typeof ecrite?.recoltesAVerifier?.message === "string") void alertDialog(ecrite.recoltesAVerifier.message, { title: "Récoltes à vérifier" })
}

export default function InterventionsPage() {
  const peutEcrire = usePeutEcrire()
  const devise = useDevise()
  const formatMontant = (value: number) => devise === null ? "—" : formatMontantDevise(value, devise)
  const { data: session } = useSession()
  const { toast } = useToast()
  // Data state
  const [cultures, setCultures] = React.useState<Culture[]>([])
  const [planches, setPlanches] = React.useState<Planche[]>([])
  // D366 : arbres du verger, chargés seulement quand une fiche porte un arbre
  // (traitement déclenché depuis une observation de santé). `null` : pas encore lus.
  const [arbres, setArbres] = React.useState<{ id: number; nom: string | null }[] | null>(null)

  // Filter state
  const [filterType, setFilterType] = React.useState("")
  const [filterDateFrom, setFilterDateFrom] = React.useState("")
  const [filterDateTo, setFilterDateTo] = React.useState("")
  const [filterFait, setFilterFait] = React.useState<string>("all") // "all" | "true" | "false"
  const [selectedYear, setSelectedYear] = React.useState(currentYearNow)
  // Vrai une fois `?annee=` lu : la première lecture attend l'année de l'URL
  // au lieu de charger l'année courante puis la bonne (ticket cmv4z983m).
  const [anneeRestauree, setAnneeRestauree] = React.useState(false)
  const changerAnnee = React.useCallback((annee: number) => {
    setSelectedYear(annee)
    // La période Du / Au prime sur l'année : gardée, « 2025 » affichait encore
    // décembre 2026 (FB-VCOODJ). Choisir une année la remplace.
    setFilterDateFrom("")
    setFilterDateTo("")
    const sp = new URLSearchParams(window.location.search)
    sp.set("annee", String(annee))
    // Un filtre n'encombre pas l'historique (replace) ; l'API History suffit,
    // `router.replace` sur le même chemin est ignoré après préchargement.
    // État `null` et non celui de Next : avec lui, le routeur ne voit pas la
    // nouvelle URL et la réécrirait sans `annee` à sa prochaine mise à jour
    // (cf. use-annee-planification.ts, relecture du 2026-10-12).
    window.history.replaceState(null, "", `${window.location.pathname}?${sp.toString()}`)
  }, [])
  const [searchText, setSearchText] = React.useState("")

  // La dernière demande gagne : une réponse lente pour d'autres dates
  // remplaçait la liste des dates affichées (suites de FB-VCOODJ).
  const demande = new URLSearchParams({ annee: String(selectedYear) })
  if (filterType) demande.set("type", filterType)
  if (jourDeFiltre(filterDateFrom)) demande.set("dateFrom", filterDateFrom)
  if (jourDeFiltre(filterDateTo)) demande.set("dateTo", filterDateTo)
  if (filterFait !== "all") demande.set("fait", filterFait)
  const urlListe = `/api/interventions?${demande}`
  const { donnees, erreur: erreurListe, enChargement: isLoading, recharger: fetchInterventions } = useChargement(
    session?.user && anneeRestauree ? urlListe : null,
    (signal) => lireJson<{ data: Intervention[]; stats: StatsInterventions | null; total?: number; porteeSaisie?: string }>(urlListe, signal),
  )
  // Sous cette portée, la clé d'une intervention envoyée est gardée jusqu'à sa réponse, rechargement compris.
  React.useEffect(() => {
    if (donnees?.porteeSaisie) garderSousPortee("/api/interventions", donnees.porteeSaisie)
  }, [donnees?.porteeSaisie])
  const interventions = donnees?.data ?? AUCUNE_INTERVENTION
  const stats = donnees?.stats ?? null
  const nonAffichees = Math.max(0, (donnees?.total ?? 0) - interventions.length)
  React.useEffect(() => {
    if (erreurListe) toast({ variant: "destructive", title: "Erreur", description: "Impossible de charger les interventions" })
  }, [erreurListe, toast])

  // UI state
  const [expandedRow, setExpandedRow] = React.useState<number | null>(null)
  const [dialogOpen, setDialogOpen] = React.useState(false)
  const [editingIntervention, setEditingIntervention] = React.useState<Intervention | null>(null)
  // Arrosage noté en cours de complément : l'intervention créée le remplace.
  const [arrosageAComplete, setArrosageAComplete] = React.useState<number | null>(null)
  const [isSubmitting, setIsSubmitting] = React.useState(false)

  // Form state
  const emptyForm = {
    date: todayLocalISO(),
    type: "autre",
    cultureId: "",
    plancheId: "",
    description: "",
    dureeHeures: "",
    dureeMinutesForm: "",
    nbPersonnes: "1",
    coutMainOeuvre: "",
    fait: true,
    // Phyto
    ...CHAMPS_SEMENCES_VIDES,
    produitPhyto: "",
    natureProduit: "",
    numAMM: "",
    cibleTraitement: "",
    doseAppliquee: "",
    uniteDose: "L/ha",
    surfaceTraitee: "",
    dar: "",
    darConfirme: false,
    motif: "",
    conditionsMeteo: "",
    zntDistanceM: null as number | null,
    zntRespectee: null as boolean | null,
    stadeBBCH: "",
    heureDebut: "",
    heureFin: "",
    rentreeAnticipee: "",
    siretBeneficiaire: "",
    // Intrants
    intrantNom: "",
    intrantQuantite: "",
    intrantUnite: "kg",
    intrantCout: "",
    intrantNumLot: "",
    fertilisantId: "",
    notes: "",
    // PROMPT 11 LOT D — Champs de traçabilité pré-remplis depuis Observation Santé
    arbreId: "",
    observationLieeId: "",
    justification: "",
  }
  const [form, setForm] = React.useState(emptyForm)
  const [erreurSaisie, setErreurSaisie] = React.useState<ErreurSaisieIntervention>(null)
  const [arbresNonLus, setArbresNonLus] = React.useState<string[]>([])
  const erreurChamp = (champ: string) => <ErreurChampIntervention champ={champ} erreur={erreurSaisie} />
  React.useEffect(() => { setErreurSaisie(null) }, [form, dialogOpen])

  const ficheAvecArbre = dialogOpen && Boolean(form.arbreId || form.observationLieeId)
  React.useEffect(() => {
    if (!ficheAvecArbre || arbres !== null) return
    let actif = true
    void lireListesDeChoix({ "arbres": { url: "/api/arbres", recevoir: (json) => setArbres(lignesDe<{ id: number; nom: string | null }>(json)) } }, () => actif)
      .then((echecs) => {
        if (!actif) return
        setArbresNonLus(echecs)
        if (echecs.length > 0) setArbres([])
      })
    return () => { actif = false }
  }, [ficheAvecArbre, arbres])
  React.useEffect(() => {
    if (erreurSaisie) document.getElementsByName(erreurSaisie.champ)[0]?.focus()
  }, [erreurSaisie])
  const rectificationPhyto = editingIntervention !== null && interventionAuRegistre(editingIntervention)

  // PROMPT 11 LOT D — Si un param `?prefill=` est présent (depuis le bouton
  // "Déclencher un traitement" sur la fiche Observation Santé), ouvrir le
  // dialog pré-rempli en mode "traitement_phyto".
  // Note : on lit `window.location.search` plutôt que `useSearchParams` pour
  // éviter d'avoir à envelopper toute la page dans un <Suspense> (Next 16).
  React.useEffect(() => {
    if (typeof window === "undefined") return
    const sp = new URLSearchParams(window.location.search)
    // Ticket cmv4z983m — année du deep-link, si elle est dans la plage du sélecteur.
    const anneeUrl = Number.parseInt(sp.get("annee") ?? "", 10)
    if (availableYears.includes(anneeUrl)) setSelectedYear(anneeUrl)
    setAnneeRestauree(true)
    // QA cmv2r57qk — « Noter une intervention » depuis la navigation de
    // l'accueil (palette, Tâches) ouvre directement une fiche vierge.
    if (sp.get("nouvelle") === "1") {
      setDialogOpen(true)
      window.history.replaceState(null, "", urlSansOuverture())
      return
    }
    const prefill = sp.get("prefill")
    if (!prefill) return
    const params = new URLSearchParams(prefill)
    setForm((f) => ({
      ...f,
      type: params.get("type") || "traitement_phyto",
      arbreId: params.get("arbreId") || "",
      // QA cmsbu1q0s — deep-link depuis la fiche culture maraîchère.
      cultureId: params.get("cultureId") || "",
      plancheId: params.get("plancheId") || "",
      cibleTraitement: params.get("cible") || "",
      justification: params.get("justification") || "",
      observationLieeId: params.get("observationLieeId") || "",
      // Traitement daté de l'avenir, saisi depuis Verger > Santé : il arrive planifié, avec sa saisie.
      ...(params.get("planifie") === "1" ? {
        fait: false,
        date: params.get("date") || f.date,
        description: params.get("description") || "",
        notes: params.get("notes") || "",
        produitPhyto: params.get("produit") || "",
        natureProduit: params.get("nature") || "",
        numAMM: params.get("amm") || "",
        doseAppliquee: params.get("dose") || "",
        uniteDose: params.get("unite") || f.uniteDose,
        surfaceTraitee: params.get("surface") || "",
        dar: params.get("dar") || "",
        zntDistanceM: /^\d+$/.test(params.get("znt") ?? "") ? Number(params.get("znt")) : null,
        zntRespectee: params.has("zntRespectee") ? params.get("zntRespectee") === "1" : null,
      } : {}),
    }))
    setDialogOpen(true)
    // QA cmsno1hct — sans nettoyage, `?prefill=` survivait au reload : la
    // modale se rouvrait pré-remplie après F5, donnant l'impression que la
    // saisie précédente n'avait jamais été enregistrée.
    window.history.replaceState(null, "", urlSansOuverture())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // QA cmsiod5e8 — « Traitement phyto » depuis une fiche culture n'envoie que
  // `cultureId` : la planche restait « Aucune » et un traitement phyto pouvait
  // être enregistré sans planche, donc sans localisation traçable. La planche
  // est déduite de la culture, ici plutôt que dans chaque deep-link, ce qui
  // couvre aussi la sélection manuelle d'une culture dans le formulaire.
  // Le ref évite de réécraser un choix « Aucune » fait volontairement après.
  const plancheAutoRef = React.useRef<string | null>(null)
  // D351 — planche que la culture précédente avait posée d'office : changer de
  // culture la remplace, alors qu'une planche choisie à la main reste.
  const plancheDeduiteRef = React.useRef<string | null>(null)
  React.useEffect(() => {
    // Formulaire remis à zéro : la même culture choisie de nouveau doit
    // retrouver sa planche (équipe debug, D139).
    if (!form.cultureId) { plancheAutoRef.current = null; plancheDeduiteRef.current = null; return }
    if (plancheAutoRef.current === form.cultureId) return
    const culture = cultures.find((c) => String(c.id) === form.cultureId)
    if (!culture) return // référentiel pas encore chargé : on retentera
    plancheAutoRef.current = form.cultureId
    const valeur = valeurOptionPlanche(culture, planches)
    if (!valeur) return
    const deduiteAvant = plancheDeduiteRef.current
    plancheDeduiteRef.current = valeur
    setForm((f) => (f.plancheId && f.plancheId !== deduiteAvant ? f : { ...f, plancheId: valeur }))
  }, [form.cultureId, cultures, planches])

  // Fiche du 2027-01-01 : radis de la planche A notés sur la planche B, sans un mot ; le serveur le refuse aussi.
  const cultureChoisie = form.cultureId && form.plancheId ? cultures.find((c) => String(c.id) === form.cultureId) : undefined
  const plancheDeLaCulture = cultureChoisie ? valeurOptionPlanche(cultureChoisie, planches) : ""
  // Ligne ancienne dont la culture a changé de planche depuis : elle dit où le travail a eu lieu, rien à corriger.
  const referencesInchangees = !!editingIntervention && form.cultureId === (editingIntervention.cultureId?.toString() || "") && form.plancheId === valeurOptionPlancheRef(editingIntervention.plancheId, planches)
  const plancheContredite = plancheDeLaCulture && plancheDeLaCulture !== form.plancheId && !referencesInchangees
    ? `Cette culture est sur la planche « ${planches.find((p) => p.id === plancheDeLaCulture)?.nom ?? cultureChoisie?.planche?.nom ?? "d’origine"} ». Choisissez-la, ou videz la culture si le travail concerne toute cette planche-ci.`
    : null

  // QA cmswubyce — deux cultures homonymes (même espèce/variété/planche)
  // étaient indiscernables dans le sélecteur : on suffixe l'identifiant
  // uniquement quand le libellé est porté par plusieurs cultures.
  const libelleCultureUnique = React.useMemo(() => {
    const compte = new Map<string, number>()
    for (const c of cultures) {
      const l = libelleCulture(c)
      compte.set(l, (compte.get(l) ?? 0) + 1)
    }
    return (c: Culture) => {
      const l = libelleCulture(c)
      return (compte.get(l) ?? 0) > 1 ? `${l} — #${c.id}` : l
    }
  }, [cultures])

  // ============================================================
  // Data fetching
  // ============================================================

  // Planche absente de la liste (non lue, ou au-delà de 500) : son nom enregistré, jamais son identifiant.
  const nomPlancheOuverte = (ref: string) => (editingIntervention?.plancheId && valeurOptionPlancheRef(editingIntervention.plancheId, planches) === ref ? editingIntervention.plancheNom : null) ?? "Planche enregistrée"

  const connecte = !!session?.user
  const listes = useListesDeChoix(React.useCallback(async () => connecte
    ? lireListesDeChoix({
        "cultures": { url: "/api/cultures?pageSize=500", recevoir: (json) => setCultures(lignesDe<Culture>(json)) },
        "planches": { url: "/api/planches?pageSize=500", recevoir: (json) => setPlanches(lignesDe<Planche>(json)) },
      })
    : [], [connecte]))

  // ============================================================
  // Actions
  // ============================================================

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault()
    if (isSubmitting) return
    setErreurSaisie(null)
    if (form.utilisationPhyto === UTILISATION_SEMIS_TRAITE) {
      if (!(Number(form.densiteSemis.replace(",", ".")) > 0)) {
        setErreurSaisie({ champ: "densiteSemis", message: "Renseignez une densité de semis supérieure à zéro." })
        return
      }
      if (!form.uniteDensiteSemis.trim()) {
        setErreurSaisie({ champ: "uniteDensiteSemis", message: "Renseignez l’unité de la densité de semis." })
        return
      }
    }
    if (rectificationPhyto && !form.motif.trim()) {
      toast({ title: "Renseignez le motif de la rectification", variant: "destructive" })
      return
    }
    // Ticket QA cmv3jatw8 : une intervention réalisée datée d'après aujourd'hui
    // (arrosage du 12/10 coché « réalisé » le 11/10) brouillait le dernier
    // arrosage du conseil d'irrigation.
    // Seulement sur un geste de l'utilisateur : une intervention déjà réalisée
    // dont ni la date ni l'état ne changent s'enregistre telle quelle (revue).
    const dateOuEtatChange =
      !editingIntervention || !editingIntervention.fait || form.date !== jourSaisi(editingIntervention.date)
    if (form.fait && dateOuEtatChange && form.date > todayLocalISO()) {
      toast({
        variant: "destructive",
        title: "Date dans le futur",
        description: "Une intervention réalisée se date au plus tard aujourd'hui. Datez-la du jour où elle a été faite, ou laissez-la planifiée.",
      })
      return
    }

    const dureeMinutes =
      (form.dureeHeures ? parseInt(form.dureeHeures) * 60 : 0) +
      (form.dureeMinutesForm ? parseInt(form.dureeMinutesForm) : 0)

    // D362 — « 2,50 » se lit comme « 2.50 » : le champ numérique du navigateur
    // avalait la virgule et la dose partait à 250.
    const coutMainOeuvre = lireNombreSaisi(form.coutMainOeuvre) || 0

    const body = {
      date: form.date,
      type: form.type,
      cultureId: form.cultureId ? parseInt(form.cultureId) : null,
      plancheId: form.plancheId || null,
      description: form.description,
      dureeMinutes: dureeMinutes || null,
      nbPersonnes: form.nbPersonnes ? parseInt(form.nbPersonnes) : 1,
      // Le total se calcule au serveur : l'envoyer d'ici effacerait un montant
      // global enregistré sans détail (FB-9TU9GV).
      coutMainOeuvre: coutMainOeuvre || null,
      fait: form.fait,
      // Phyto : les chaînes numériques sont normalisées par le schéma de l’API.
      utilisationPhyto: form.utilisationPhyto || null,
      // Hors C/D, le champ est masqué : un PATCH conserve la substance
      // historique, également utilisée par les traitements de surface.
      ...(form.utilisationPhyto
        ? { substancesActives: form.substancesActives }
        : editingIntervention ? {} : { substancesActives: null }),
      quantiteSemences: form.utilisationPhyto === UTILISATION_TRAITEMENT_SEMENCES ? form.quantiteSemences : null,
      uniteQuantiteSemences: form.utilisationPhyto === UTILISATION_TRAITEMENT_SEMENCES ? form.uniteQuantiteSemences : null,
      densiteSemis: form.utilisationPhyto === UTILISATION_SEMIS_TRAITE ? form.densiteSemis : null,
      uniteDensiteSemis: form.utilisationPhyto === UTILISATION_SEMIS_TRAITE ? form.uniteDensiteSemis : null,
      gpsLat: form.utilisationPhyto ? form.gpsLat : null,
      gpsLng: form.utilisationPhyto ? form.gpsLng : null,
      rpgIlot: form.utilisationPhyto === UTILISATION_SEMIS_TRAITE ? form.rpgIlot : null,
      rpgParcelle: form.utilisationPhyto === UTILISATION_SEMIS_TRAITE ? form.rpgParcelle : null,
      rpgCommuneInsee: form.utilisationPhyto === UTILISATION_SEMIS_TRAITE ? form.rpgCommuneInsee : null,
      produitPhyto: form.produitPhyto,
      // La nature reste déclarable pour les semences traitées (C/D).
      natureProduit: form.type === "traitement_phyto" || form.utilisationPhyto ? form.natureProduit : "",
      numAMM: form.numAMM,
      cibleTraitement: form.cibleTraitement,
      doseAppliquee: decimalPourEnvoi(form.doseAppliquee),
      uniteDose: form.uniteDose,
      surfaceTraitee: decimalPourEnvoi(form.surfaceTraitee),
      dar: form.dar.trim() === "" ? null : Number(form.dar),
      // Contre-revue ADV221 : le même délai renvoyé reste une indication du
      // catalogue, sauf confirmation expresse de l'exploitant.
      ...(editingIntervention?.darIndicatif && form.darConfirme ? { darConfirme: true } : {}),
      ...(rectificationPhyto ? { motif: form.motif.trim() } : {}),
      conditionsMeteo: form.conditionsMeteo,
      zntDistanceM: form.zntDistanceM,
      zntRespectee: form.zntRespectee,
      stadeBBCH: form.stadeBBCH,
      heureDebut: form.heureDebut,
      heureFin: form.heureFin,
      rentreeAnticipee: form.rentreeAnticipee,
      siretBeneficiaire: form.siretBeneficiaire,
      // Intrant
      intrantNom: form.intrantNom,
      intrantQuantite: decimalPourEnvoi(form.intrantQuantite),
      intrantUnite: form.intrantUnite,
      intrantCout: decimalPourEnvoi(form.intrantCout),
      intrantNumLot: form.intrantNumLot,
      // Le lien au catalogue ne vaut que pour une fertilisation.
      fertilisantId: estFertilisation(form.type) ? form.fertilisantId : "",
      notes: form.notes,
      // PROMPT 11 LOT D — Traçabilité origine observation santé (verger)
      arbreId: form.arbreId ? parseInt(form.arbreId) : null,
      observationLieeId: form.observationLieeId ? parseInt(form.observationLieeId) : null,
      justification: form.justification || null,
    }

    setIsSubmitting(true)
    try {
      const url = editingIntervention
        ? "/api/interventions"
        : "/api/interventions"
      const method = editingIntervention ? "PATCH" : "POST"
      const payload = editingIntervention
        // La version de la ligne ouverte part avec la modification : le serveur
        // refuse si l'intervention a été modifiée ailleurs depuis.
        ? { id: editingIntervention.id, ...body, ...(typeof editingIntervention.version === "number" ? { versionLue: editingIntervention.version } : {}) }
        : arrosageAComplete
          ? { ...body, remplaceArrosageNoteId: arrosageAComplete }
          : body

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      })
      // Une passerelle qui répond à la place du serveur ne dit pas si l'intervention est créée.
      if (!editingIntervention && STATUTS_SANS_VERDICT.includes(res.status)) throw new TypeError("Réponse de passerelle")

      if (res.ok) {
        toast({
          title: editingIntervention ? "Modifié" : "Créé",
          description: [editingIntervention ? "Intervention modifiée." : "Intervention créée.", rangeeAilleurs(form.date, selectedYear)].filter(Boolean).join(" "),
        })
        setDialogOpen(false)
        setEditingIntervention(null)
        setArrosageAComplete(null)
        setForm(emptyForm)
        // Traitement noté après coup : les récoltes cueillies pendant son délai, parties ou non, se disent ici.
        await direRecoltesAVerifier(res)
        // Attendue : rouvrir la ligne avant la relecture renverrait son
        // ancienne version, refusée par sa propre écriture.
        await fetchInterventions()
      } else {
        // QA cmsno1hct — le corps d'erreur du serveur (validation zod…) était
        // jeté : toute 400 était indiscernable d'une panne réseau.
        const d = await res.json().catch(() => ({}))
        if (res.status === 409 && d.code === "MODIFIE_AILLEURS") {
          // La saisie reste ouverte. La ligne ouverte adopte la version
          // actuelle : un second « Enregistrer » impose la saisie en
          // connaissance de cause, fermer le formulaire montre la ligne à jour.
          if (editingIntervention && typeof d.versionActuelle === "number") {
            setEditingIntervention({ ...editingIntervention, version: d.versionActuelle })
          }
          toast({ variant: "destructive", title: "Intervention modifiée ailleurs", description: `${d.error} Enregistrez de nouveau pour imposer votre saisie, ou fermez ce formulaire pour voir l'intervention à jour.` })
          fetchInterventions()
          return
        }
        if (res.status === 400 && typeof d.champ === "string") {
          setErreurSaisie({ champ: d.champ, message: d.error || "Vérifiez ce champ." })
          toast({ variant: "destructive", title: "Erreur", description: d.error || "Vérifiez le champ indiqué." })
          return
        }
        throw new Error(d.error ?? `Erreur ${res.status}`)
      }
    } catch (e) {
      // Réponse non reçue : l'intervention est peut-être créée. Ressaisie après rechargement, elle comptait
      // deux fois ses heures et sa dépense (fiche du 2026-12-31). La liste se relit derrière la saisie.
      const sansReponse = !editingIntervention && envoiIncertain(e)
      toast({
        variant: "destructive",
        title: sansReponse ? "Réponse non reçue" : "Erreur",
        description: sansReponse
          ? "L'intervention est peut-être enregistrée : la liste se relit, vérifiez-la avant de recommencer. Un nouvel essai avec les mêmes valeurs ne sera pas compté deux fois sans vous le demander, même après avoir rechargé la page."
          : e instanceof Error && e.message ? e.message : "Impossible d'enregistrer l'intervention",
        ...(sansReponse ? { duration: 30_000 } : {}),
      })
      if (sansReponse) void fetchInterventions()
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleMarkDone = async (intervention: Intervention) => {
    // Ticket QA cmv2resok : une intervention réalisée exige sa durée (coût de
    // main-d'œuvre). Sans durée, ce bouton échouait sur un « Impossible de
    // modifier » muet : on ouvre la fiche, cochée « Réalisée », pour la saisir.
    if (!intervention.dureeMinutes) {
      handleEdit(intervention)
      // Réalisée maintenant : une date prévue plus tard devient celle du jour (QA cmv3jatw8).
      setForm((f) => ({ ...f, fait: true, date: f.date > todayLocalISO() ? todayLocalISO() : f.date }))
      toast({ title: "Durée à renseigner", description: "Indiquez le temps passé pour marquer l'intervention comme réalisée." })
      return
    }
    try {
      const res = await fetch("/api/interventions", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: intervention.id,
          fait: true,
          date: todayLocalISO(),
          // La version de la ligne affichée : corrigée ou déjà marquée faite sur un autre poste, elle n'est
          // pas redatée à aujourd'hui. Un binage fait en mars passait en décembre, sa dépense avec lui
          // (fiche du 2026-12-31).
          ...(typeof intervention.version === "number" ? { versionLue: intervention.version } : {}),
        }),
      })
      if (res.ok) {
        toast({ title: "Fait", description: "Intervention marquée comme réalisée" })
        await direRecoltesAVerifier(res)
        fetchInterventions()
      } else if (await lireConflitVersion(res)) {
        // Rien n'est imposé ici : la ligne à jour se relit, la décision se reprend sur elle.
        toast({ variant: "destructive", title: "Intervention modifiée ailleurs", description: "Elle a été corrigée ou déjà marquée faite sur un autre poste. Rien n'est changé : la liste vient d'être relue." })
        await fetchInterventions()
      } else {
        const d = await res.json().catch(() => ({}))
        throw new Error(d.error ?? `Erreur ${res.status}`)
      }
    } catch (e) {
      toast({
        variant: "destructive",
        title: "Erreur",
        description: e instanceof Error && e.message ? e.message : "Impossible de modifier",
      })
    }
  }

  // Ticket QA cmv2rfmzl : un arrosage noté se complète (volume, durée,
  // méthode) en intervention « arrosage », qui le remplace au registre et
  // dans le bilan hydrique, ou se supprime.
  const handleCompleterArrosage = (intervention: Intervention) => {
    if (!intervention.irrigationId) return
    setEditingIntervention(null)
    setArrosageAComplete(intervention.irrigationId)
    setForm({
      ...emptyForm,
      date: intervention.date ? jourSaisi(intervention.date) : todayLocalISO(),
      type: "arrosage",
      cultureId: intervention.cultureId?.toString() || "",
      plancheId: valeurOptionPlancheRef(intervention.plancheId, planches),
      fait: true,
      intrantNom: "Eau",
      intrantUnite: "L",
      notes: intervention.notes && intervention.notes !== "Arrosage noté" ? intervention.notes : "",
    })
    setDialogOpen(true)
  }

  const handleSupprimerArrosage = async (intervention: Intervention) => {
    if (!intervention.irrigationId) return
    if (!(await confirmDialog("Supprimer cet arrosage noté ? « Noter » arrose toute la planche : il est retiré pour toutes ses cultures, et le conseil d'irrigation est recalculé sans lui."))) return
    try {
      const res = await fetch(`/api/cultures/irriguer?traceId=${intervention.irrigationId}`, { method: "DELETE" })
      if (!res.ok) {
        const d = await res.json().catch(() => ({}))
        throw new Error(d.error ?? `Erreur ${res.status}`)
      }
      toast({ title: "Supprimé", description: "Arrosage noté supprimé" })
      window.dispatchEvent(new CustomEvent("gleba:irrigation-updated", { detail: { source: "interventions" } }))
      fetchInterventions()
    } catch (e) {
      toast({
        variant: "destructive",
        title: "Erreur",
        description: e instanceof Error && e.message ? e.message : "Impossible de supprimer l'arrosage",
      })
    }
  }

  const handleDelete = async (fiche: Pick<Intervention, "id" | "version">) => {
    // La version affichée part avec la réponse : corrigée ou réalisée depuis, l'intervention n'est pas emportée.
    const url = `/api/interventions?id=${fiche.id}`
    if (!(await confirmDialog("Supprimer cette intervention ?"))) return

    try {
      const res = await fetch(typeof fiche.version === "number" ? avecEtatVu(url, vueVersion(fiche)) : url, { method: "DELETE" })
      if (res.ok) {
        toast({ title: "Supprimé", description: "Intervention supprimée" })
        fetchInterventions()
      } else {
        const corps = await res.json().catch(() => null)
        if (res.status === 409 || res.status === 404) fetchInterventions()
        throw new Error(corps?.error || "Impossible de supprimer l'intervention.")
      }
    } catch (e) {
      toast({ variant: "destructive", title: "Suppression impossible", description: e instanceof TypeError || !(e instanceof Error) ? "Vérifiez votre connexion, puis réessayez." : e.message })
    }
  }

  const handleEdit = (intervention: Intervention) => {
    const totalMin = intervention.dureeMinutes || 0
    setArrosageAComplete(null)
    setEditingIntervention(intervention)
    setForm({
      date: intervention.date ? jourSaisi(intervention.date) : todayLocalISO(),
      type: intervention.type,
      cultureId: intervention.cultureId?.toString() || "",
      plancheId: valeurOptionPlancheRef(intervention.plancheId, planches),
      description: intervention.description || "",
      dureeHeures: totalMin >= 60 ? Math.floor(totalMin / 60).toString() : "",
      dureeMinutesForm: (totalMin % 60).toString() || "",
      nbPersonnes: (intervention.nbPersonnes || 1).toString(),
      coutMainOeuvre: intervention.coutMainOeuvre?.toString() || "",
      fait: intervention.fait,
      utilisationPhyto: intervention.utilisationPhyto || "",
      substancesActives: intervention.substancesActives || "",
      quantiteSemences: intervention.quantiteSemences?.toString() ?? "",
      uniteQuantiteSemences: intervention.uniteQuantiteSemences || "",
      densiteSemis: intervention.densiteSemis?.toString() ?? "",
      uniteDensiteSemis: intervention.uniteDensiteSemis || "",
      gpsLat: intervention.gpsLat?.toString() ?? "",
      gpsLng: intervention.gpsLng?.toString() ?? "",
      rpgIlot: intervention.rpgIlot || "",
      rpgParcelle: intervention.rpgParcelle || "",
      rpgCommuneInsee: intervention.rpgCommuneInsee || "",
      produitPhyto: intervention.produitPhyto || "",
      natureProduit: intervention.natureProduit || "",
      numAMM: intervention.numAMM || "",
      cibleTraitement: intervention.cibleTraitement || "",
      doseAppliquee: intervention.doseAppliquee?.toString() || "",
      uniteDose: intervention.uniteDose || "L/ha",
      surfaceTraitee: intervention.surfaceTraitee?.toString() || "",
      dar: intervention.dar?.toString() || "",
      darConfirme: false,
      motif: "",
      conditionsMeteo: intervention.conditionsMeteo || "",
      zntDistanceM: intervention.zntDistanceM ?? null,
      zntRespectee: intervention.zntRespectee ?? null,
      stadeBBCH: intervention.stadeBBCH || "",
      heureDebut: intervention.heureDebut || "",
      heureFin: intervention.heureFin || "",
      rentreeAnticipee: intervention.rentreeAnticipee || "",
      siretBeneficiaire: intervention.siretBeneficiaire || "",
      intrantNom: intervention.intrantNom || "",
      intrantQuantite: intervention.intrantQuantite?.toString() || "",
      intrantUnite: intervention.intrantUnite || "kg",
      intrantCout: intervention.intrantCout?.toString() || "",
      intrantNumLot: intervention.intrantNumLot || "",
      fertilisantId: intervention.fertilisantId || "",
      notes: intervention.notes || "",
      // PROMPT 11 LOT D — Champs PBI (recharger si présents sur la fiche)
      arbreId: (intervention as Intervention & { arbreId?: number | null }).arbreId?.toString() || "",
      observationLieeId:
        (intervention as Intervention & { observationLieeId?: number | null }).observationLieeId?.toString() || "",
      justification: intervention.justification || "",
    })
    setDialogOpen(true)
  }

  const handleOpenNew = () => {
    setEditingIntervention(null)
    setArrosageAComplete(null)
    setForm(emptyForm)
    setDialogOpen(true)
  }

  // QA cmv2r57qk — « Noter une intervention » depuis la palette alors que le
  // registre est déjà affiché : pas de remontage, donc pas de `?nouvelle=1`.
  const ouvrirNouvelleRef = React.useRef(handleOpenNew)
  ouvrirNouvelleRef.current = handleOpenNew
  React.useEffect(() => {
    const ouvrir = () => ouvrirNouvelleRef.current()
    window.addEventListener(EVENEMENT_NOUVELLE_INTERVENTION, ouvrir)
    return () => window.removeEventListener(EVENEMENT_NOUVELLE_INTERVENTION, ouvrir)
  }, [])

  const clearFilters = () => {
    setFilterType("")
    setFilterDateFrom("")
    setFilterDateTo("")
    setFilterFait("all")
    setSearchText("")
  }

  // ============================================================
  // Filtered interventions (client-side text search)
  // ============================================================

  const culturesParId = React.useMemo(
    () => new Map(cultures.map((c) => [c.id, c])),
    [cultures],
  )

  // Ticket QA du 2026-10-19 : la recherche ignorait la colonne « Culture /
  // Planche » (« Courge » ne retrouvait pas les arrosages de la courge). Elle
  // porte désormais sur ce que la ligne affiche, sans casse ni accents
  // (`src/lib/interventions/recherche.ts`). Elle filtre ce que l'API a
  // renvoyé pour l'année et les filtres de type, dates et statut : au plus
  // 500 interventions saisies (les plus récentes) plus les lignes dérivées.
  // Le texte replié de chaque ligne est calculé une fois par chargement.
  const lignesRecherche = React.useMemo(
    () =>
      interventions.map((intervention) => ({
        intervention,
        texte: texteRechercheIntervention(
          intervention,
          intervention.cultureId ? culturesParId.get(intervention.cultureId) : null,
        ),
      })),
    [interventions, culturesParId],
  )
  const filteredInterventions = React.useMemo(() => {
    const termes = termesRecherche(searchText)
    if (termes.length === 0) return interventions
    return lignesRecherche
      .filter((ligne) => texteContientTermes(ligne.texte, termes))
      .map((ligne) => ligne.intervention)
  }, [interventions, lignesRecherche, searchText])
  // Liste longue (près de 300 lignes sur la démo) : 50 lignes, puis à la demande.
  const interventionsAffichees = useAffichageProgressif(
    filteredInterventions, `${selectedYear}:${filterType}:${filterDateFrom}:${filterDateTo}:${filterFait}:${searchText}`)

  // ============================================================
  // Render
  // ============================================================

  if (!session) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <p>Chargement...</p>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-slate-50 aurora-bg-subtle">
      <div className="fixed inset-0 dot-grid opacity-40 pointer-events-none" aria-hidden="true" />
      <AppHeader />
      <PageEntete id="interventions" actions={<div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Année affichée"
              value={selectedYear}
              onChange={(e) => changerAnnee(parseInt(e.target.value))}
              className="h-9 rounded-md border border-input bg-background px-3 text-sm"
            >
              {availableYears.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
            <Dialog open={dialogOpen} onOpenChange={(open) => {
              setDialogOpen(open)
              if (!open) {
                setEditingIntervention(null)
                setArrosageAComplete(null)
                setForm(emptyForm)
              }
            }}>
              {peutEcrire && <DialogTrigger asChild>
                <Button
                  className="bg-orange-600 hover:bg-orange-700 text-white"
                  onClick={handleOpenNew}
                >
                  <Plus className="h-4 w-4 mr-1" />
                  Nouvelle intervention
                </Button>
              </DialogTrigger>}
              <DialogContent className="max-w-2xl max-h-[90dvh] overflow-y-auto">
                <DialogHeader>
                  <DialogTitle>
                    {editingIntervention
                      ? "Modifier l'intervention"
                      : arrosageAComplete
                        ? "Compléter l'arrosage noté"
                        : "Nouvelle intervention"}
                  </DialogTitle>
                  <DialogDescription>
                    {editingIntervention ? "Modifiez les champs puis enregistrez." : "Remplissez les informations de l'intervention."}
                  </DialogDescription>
                </DialogHeader>
                <form onSubmit={handleCreate} className="min-w-0 space-y-4 [&_.grid>div]:min-w-0 [&_[role=radiogroup]]:flex-wrap">
                  {/* PROMPT 11 LOT D — Bannière de traçabilité si l'intervention
                      est déclenchée depuis une observation santé verger. */}
                  {form.observationLieeId && (
                    <div className="rounded-md border border-orange-300 bg-orange-50 p-3 text-sm text-orange-900">
                      <p className="font-medium">🔗 Lié à l&apos;observation santé #{form.observationLieeId}</p>
                      <p className="text-xs mt-1">
                        L&apos;arbre cible et la justification sont pré-remplis. Vous pouvez les ajuster avant validation.
                      </p>
                    </div>
                  )}
                  {/* Row 1: Date, Type, Status */}
                  <div className="grid gap-4 sm:grid-cols-3">
                    <div>
                      <Label>Date</Label>
                      <Input
                        type="date"
                        name="date"
                        aria-invalid={erreurSaisie?.champ === "date" || undefined}
                        aria-describedby={erreurSaisie?.champ === "date" ? "erreur-intervention-date" : undefined}
                        value={form.date}
                        // Une date future se planifie : « Réalisée » se décoche (QA cmv3jatw8).
                        onChange={(e) =>
                          setForm({ ...form, date: e.target.value, ...(e.target.value > todayLocalISO() ? { fait: false } : {}) })
                        }
                        required
                      />
                      {erreurChamp("date")}
                    </div>
                    <div>
                      <Label htmlFor="type-intervention">Type</Label>
                      <select
                        id="type-intervention"
                        name="type"
                        aria-invalid={erreurSaisie?.champ === "type" || undefined}
                        aria-describedby={erreurSaisie?.champ === "type" ? "erreur-intervention-type" : undefined}
                        value={form.type}
                        onChange={(e) =>
                          setForm({
                            ...form,
                            type: e.target.value,
                            utilisationPhyto: refusUtilisation(e.target.value, form.utilisationPhyto || null) ? "" : form.utilisationPhyto,
                            // Un arrosage se compte en litres, pas en « kg » (unité par défaut).
                            ...(e.target.value === "arrosage" && form.intrantUnite === "kg" && !form.intrantQuantite
                              ? { intrantUnite: "L", intrantNom: form.intrantNom || "Eau" }
                              : {}),
                            // Le fertilisant choisi reste en mémoire : il revient si le type redevient
                            // « Fertilisation », et ne part au serveur que pour ce type (envoi du formulaire).
                          })
                        }
                        className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm"
                        required
                      >
                        {TYPE_OPTIONS.map((t) => (
                          <option key={t.value} value={t.value}>
                            {t.label}
                          </option>
                        ))}
                      </select>
                      {erreurChamp("type")}
                    </div>
                    <div className="flex items-end gap-2">
                      <label className="flex items-center gap-2 cursor-pointer h-9">
                        <input
                          type="checkbox"
                          checked={form.fait}
                          // Réalisée : au plus tard aujourd'hui (QA cmv3jatw8).
                          onChange={(e) =>
                            setForm({
                              ...form,
                              fait: e.target.checked,
                              ...(e.target.checked && form.date > todayLocalISO() ? { date: todayLocalISO() } : {}),
                            })
                          }
                          className="rounded"
                        />
                        <span className="text-sm">{form.fait ? "Réalisée" : "Planifiée"}</span>
                      </label>
                      {/* Ticket QA cmv2resok : passer en « Réalisée » exige la durée (refus serveur sinon). */}
                      {form.fait && editingIntervention && !editingIntervention.fait && !form.dureeHeures && !Number(form.dureeMinutesForm) && (
                        <span className="text-xs text-amber-700 pb-2">Durée requise</span>
                      )}
                    </div>
                  </div>

                  <ListesNonLues listes={listes} />
                  {ficheAvecArbre && <ListesNonLues listes={{ nonLues: arbresNonLus, enCours: false, reessayer: () => { setArbresNonLus([]); setArbres(null) } }} />}

                  {/* Row 2: Culture, Planche */}
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <Label>Culture</Label>
                      <select
                        name="cultureId"
                        aria-invalid={erreurSaisie?.champ === "cultureId" || undefined}
                        aria-describedby={erreurSaisie?.champ === "cultureId" ? "erreur-intervention-cultureId" : undefined}
                        value={form.cultureId}
                        onChange={(e) => setForm({ ...form, cultureId: e.target.value })}
                        className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm"
                      >
                        <option value="">-- Aucune --</option>
                        {/* Liste non lue, ou de plus de 500 cultures : la valeur enregistrée reste affichée. */}
                        {form.cultureId && !cultures.some((c) => String(c.id) === form.cultureId) && (
                          <option value={form.cultureId}>Culture n° {form.cultureId}</option>
                        )}
                        {cultures.map((c) => (
                          <option key={c.id} value={c.id}>
                            {libelleCultureUnique(c)}
                          </option>
                        ))}
                      </select>
                      {erreurChamp("cultureId")}
                    </div>
                    <div>
                      <Label>Planche</Label>
                      <select
                        name="plancheId"
                        aria-invalid={erreurSaisie?.champ === "plancheId" || undefined}
                        aria-describedby={erreurSaisie?.champ === "plancheId" ? "erreur-intervention-plancheId" : undefined}
                        value={form.plancheId}
                        onChange={(e) => setForm({ ...form, plancheId: e.target.value })}
                        className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm"
                      >
                        <option value="">-- Aucune --</option>
                        {form.plancheId && !planches.some((p) => p.id === form.plancheId) && (
                          <option value={form.plancheId}>{nomPlancheOuverte(form.plancheId)}</option>
                        )}
                        {planches.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.nom || p.id}
                          </option>
                        ))}
                      </select>
                      {erreurChamp("plancheId")}
                      {/* Une planche choisie à la main reste quand la culture change : le désaccord se voit avant l'envoi. */}
                      <p role="status" className={plancheContredite ? "mt-1 text-sm text-amber-800" : "sr-only"}>{plancheContredite ?? ""}</p>
                    </div>
                  </div>

                  {/* D366 : l'arbre de l'observation liée est montré et modifiable,
                      comme l'annonce le bandeau. */}
                  {(form.arbreId || form.observationLieeId) && (
                    <div>
                      <Label htmlFor="intervention-arbre">Arbre</Label>
                      <select
                        id="intervention-arbre"
                        name="arbreId"
                        aria-invalid={erreurSaisie?.champ === "arbreId" || undefined}
                        aria-describedby={erreurSaisie?.champ === "arbreId" ? "erreur-intervention-arbreId" : undefined}
                        value={form.arbreId}
                        onChange={(e) => setForm({ ...form, arbreId: e.target.value })}
                        className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm"
                      >
                        <option value="">-- Aucun --</option>
                        {(arbres ?? []).map((a) => (
                          <option key={a.id} value={String(a.id)}>
                            {a.nom || `Arbre n° ${a.id}`}
                          </option>
                        ))}
                        {form.arbreId && !(arbres ?? []).some((a) => String(a.id) === form.arbreId) && (
                          <option value={form.arbreId}>
                            {arbres === null ? "Chargement de l'arbre…" : `Arbre n° ${form.arbreId}`}
                          </option>
                        )}
                      </select>
                      {erreurChamp("arbreId")}
                    </div>
                  )}

                  {/* Description */}
                  <div>
                    <Label>Description</Label>
                    <Textarea
                      name="description"
                      aria-invalid={erreurSaisie?.champ === "description" || undefined}
                      aria-describedby={erreurSaisie?.champ === "description" ? "erreur-intervention-description" : undefined}
                      value={form.description}
                      onChange={(e) => setForm({ ...form, description: e.target.value })}
                      placeholder="Détails de l'intervention..."
                      rows={2}
                    />
                    {erreurChamp("description")}
                  </div>

                  {/* Row 3: Duration, Nb personnes, Cost */}
                  <div className="grid gap-4 sm:grid-cols-4">
                    <div>
                      <Label>Heures</Label>
                      <ChampNombre entier
                        min="0"
                        name="dureeHeures"
                        aria-invalid={erreurSaisie?.champ === "dureeHeures" || undefined}
                        aria-describedby={erreurSaisie?.champ === "dureeHeures" ? "erreur-intervention-dureeHeures" : undefined}
                        value={form.dureeHeures}
                        onChange={(e) => setForm({ ...form, dureeHeures: e.target.value })}
                        placeholder="0"
                      />
                      {erreurChamp("dureeHeures")}
                    </div>
                    <div>
                      <Label>Minutes</Label>
                      <ChampNombre entier
                        min="0"
                        max="59"
                        name="dureeMinutes"
                        aria-invalid={erreurSaisie?.champ === "dureeMinutes" || undefined}
                        aria-describedby={erreurSaisie?.champ === "dureeMinutes" ? "erreur-intervention-dureeMinutes" : undefined}
                        value={form.dureeMinutesForm}
                        onChange={(e) => setForm({ ...form, dureeMinutesForm: e.target.value })}
                        placeholder="0"
                      />
                      {erreurChamp("dureeMinutes")}
                    </div>
                    <div>
                      <Label>Nb personnes</Label>
                      <ChampNombre entier
                        min="1"
                        name="nbPersonnes"
                        aria-invalid={erreurSaisie?.champ === "nbPersonnes" || undefined}
                        aria-describedby={erreurSaisie?.champ === "nbPersonnes" ? "erreur-intervention-nbPersonnes" : undefined}
                        value={form.nbPersonnes}
                        onChange={(e) => setForm({ ...form, nbPersonnes: e.target.value })}
                      />
                      {erreurChamp("nbPersonnes")}
                    </div>
                    <div>
                      <Label>Coût main d&apos;œuvre ({devise ?? "…"})</Label>
                      <ChampDecimal
                        name="coutMainOeuvre"
                        aria-invalid={erreurSaisie?.champ === "coutMainOeuvre" || undefined}
                        aria-describedby={`${erreurSaisie?.champ === "coutMainOeuvre" ? "erreur-intervention-coutMainOeuvre " : ""}aide-cout-main-oeuvre`}
                        value={form.coutMainOeuvre}
                        onValeur={(v) => setForm({ ...form, coutMainOeuvre: v })}
                        placeholder="0.00"
                      />
                      {erreurChamp("coutMainOeuvre")}
                    </div>
                  </div>
                  {/* Sous la grille : ses colonnes sont trop étroites pour ce texte. */}
                  <p id="aide-cout-main-oeuvre" className="!mt-1.5 text-xs text-muted-foreground sm:text-right">{AIDE_COUT_TRAVAIL}</p>

                  {["traitement_phyto", "semis", "plantation"].includes(form.type) && (
                    <UtilisationPhytoFields
                      value={form}
                      typeIntervention={form.type}
                      erreur={erreurSaisie}
                      onChange={(next) => setForm({
                        ...form,
                        ...next,
                        ...(next.utilisationPhyto === UTILISATION_TRAITEMENT_SEMENCES ? { type: "traitement_phyto" } : {}),
                        ...(next.utilisationPhyto === UTILISATION_SEMIS_TRAITE ? { type: form.type === "plantation" ? "plantation" : "semis" } : {}),
                      })}
                    />
                  )}

                  {/* Phyto section - conditional */}
                  {(form.type === "traitement_phyto" || form.utilisationPhyto !== "") && (
                    <div className="border rounded-lg p-4 bg-red-50/50 space-y-4">
                      <h3 className="text-sm font-semibold text-red-800 flex items-center gap-2">
                        <ClipboardList className="h-4 w-4" />
                        Traitement phytosanitaire
                      </h3>
                      <div className="grid gap-4 sm:grid-cols-2">
                        <div>
                          <Label>Produit</Label>
                          <Input
                            name="produitPhyto"
                            aria-invalid={erreurSaisie?.champ === "produitPhyto" || undefined}
                            aria-describedby={erreurSaisie?.champ === "produitPhyto" ? "erreur-intervention-produitPhyto" : undefined}
                            value={form.produitPhyto}
                            onChange={(e) => setForm({ ...form, produitPhyto: e.target.value })}
                            placeholder="Nom commercial"
                          />
                          {erreurChamp("produitPhyto")}
                        </div>
                        <div>
                          <Label>Num AMM</Label>
                          <Input
                            name="numAMM"
                            aria-invalid={erreurSaisie?.champ === "numAMM" || undefined}
                            aria-describedby={erreurSaisie?.champ === "numAMM" ? "erreur-intervention-numAMM" : undefined}
                            value={form.numAMM}
                            onChange={(e) => setForm({ ...form, numAMM: e.target.value })}
                            placeholder="Autorisation de mise sur le marché"
                          />
                          {erreurChamp("numAMM")}
                        </div>
                      </div>
                      {/* Contre-revue CR-DAR-01 : la nature se DÉCLARE (le nom
                          libre ne classe rien) et décide du contrôle du délai
                          avant récolte à la saisie d'une récolte. */}
                      <div>
                        <Label htmlFor="nature-produit">Nature du produit</Label>
                        <select
                          id="nature-produit"
                          name="natureProduit"
                          aria-invalid={erreurSaisie?.champ === "natureProduit" || undefined}
                          aria-describedby={erreurSaisie?.champ === "natureProduit" ? "erreur-intervention-natureProduit" : undefined}
                          value={form.natureProduit}
                          onChange={(e) => setForm({ ...form, natureProduit: e.target.value })}
                          className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm"
                        >
                          <option value="">Non précisée (traitée comme un produit avec AMM)</option>
                          {NATURES_PRODUIT_DECLAREES.map((nature) => (
                            <option key={nature} value={nature}>
                              {LIBELLES_NATURE_PRODUIT[nature]}
                            </option>
                          ))}
                        </select>
                        {erreurChamp("natureProduit")}
                        {form.natureProduit === "substance_base" && (
                          <p className="mt-1 text-xs text-slate-600">
                            Une substance de base s’emploie dans les conditions de son approbation : renseignez le
                            délai avant récolte qu’elles prévoient pour cet usage, ou 0 s’il n’y en a pas. Sans délai
                            saisi, la récolte suivante rappellera de les vérifier.
                          </p>
                        )}
                        {form.natureProduit === "biostimulant" && (
                          <p className="mt-1 text-xs text-slate-600">
                            Un biostimulant n’est pas un produit phytopharmaceutique : aucun délai avant récolte ne
                            s’applique, sauf si vous en saisissez un.
                          </p>
                        )}
                      </div>
                      <div className="grid gap-4 sm:grid-cols-2">
                        <div>
                          <Label>Cible</Label>
                          <Input
                            name="cibleTraitement"
                            aria-invalid={erreurSaisie?.champ === "cibleTraitement" || undefined}
                            aria-describedby={erreurSaisie?.champ === "cibleTraitement" ? "erreur-intervention-cibleTraitement" : undefined}
                            value={form.cibleTraitement}
                            onChange={(e) => setForm({ ...form, cibleTraitement: e.target.value })}
                            placeholder="Ravageur / maladie"
                          />
                          {erreurChamp("cibleTraitement")}
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <Label>Dose</Label>
                            <ChampDecimal
                              name="doseAppliquee"
                              aria-invalid={erreurSaisie?.champ === "doseAppliquee" || undefined}
                              aria-describedby={erreurSaisie?.champ === "doseAppliquee" ? "erreur-intervention-doseAppliquee" : undefined}
                              value={form.doseAppliquee}
                              onValeur={(v) => setForm({ ...form, doseAppliquee: v })}
                              placeholder="0"
                            />
                            {erreurChamp("doseAppliquee")}
                          </div>
                          <div>
                            <Label>Unité</Label>
                            <select
                              name="uniteDose"
                              aria-invalid={erreurSaisie?.champ === "uniteDose" || undefined}
                              aria-describedby={erreurSaisie?.champ === "uniteDose" ? "erreur-intervention-uniteDose" : undefined}
                              value={form.uniteDose}
                              onChange={(e) => setForm({ ...form, uniteDose: e.target.value })}
                              className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm"
                            >
                              <option value="L/ha">L/ha</option>
                              <option value="kg/ha">kg/ha</option>
                              <option value="g/L">g/L</option>
                              <option value="mL/L">mL/L</option>
                            </select>
                            {erreurChamp("uniteDose")}
                          </div>
                        </div>
                      </div>
                      <div className="grid gap-4 sm:grid-cols-3">
                        <div>
                          <Label>Surface traitée (m²)</Label>
                          <ChampDecimal
                            name="surfaceTraitee"
                            aria-invalid={erreurSaisie?.champ === "surfaceTraitee" || undefined}
                            aria-describedby={erreurSaisie?.champ === "surfaceTraitee" ? "erreur-intervention-surfaceTraitee" : undefined}
                            value={form.surfaceTraitee}
                            onValeur={(v) => setForm({ ...form, surfaceTraitee: v })}
                            placeholder="0"
                          />
                          {erreurChamp("surfaceTraitee")}
                        </div>
                        <div>
                          <DarField value={form.dar} onChange={(dar) => setForm({ ...form, dar })} />
                          {erreurChamp("dar")}
                          {editingIntervention?.darIndicatif && form.dar === (editingIntervention.dar?.toString() ?? "") && form.dar !== "" && (
                            <div className="mt-2 rounded-md border border-amber-200 bg-amber-50 p-2 text-xs text-amber-900">
                              <p>
                                Ce délai a été recopié du catalogue Gleba : c’est un ordre de grandeur, il ne bloque pas la vente.
                                Le délai qui s’impose est celui de l’étiquette (AMM) du produit.
                              </p>
                              <label className="mt-2 flex cursor-pointer items-center gap-2">
                                <input
                                  type="checkbox"
                                  checked={form.darConfirme}
                                  onChange={(e) => setForm({ ...form, darConfirme: e.target.checked })}
                                  className="rounded"
                                />
                                J’ai vérifié : ce délai est celui de l’étiquette du produit
                              </label>
                            </div>
                          )}
                        </div>
                        <div>
                          <Label>Conditions météo</Label>
                          <Input
                            name="conditionsMeteo"
                            aria-invalid={erreurSaisie?.champ === "conditionsMeteo" || undefined}
                            aria-describedby={erreurSaisie?.champ === "conditionsMeteo" ? "erreur-intervention-conditionsMeteo" : undefined}
                            value={form.conditionsMeteo}
                            onChange={(e) => setForm({ ...form, conditionsMeteo: e.target.value })}
                            placeholder="Soleil, vent faible..."
                          />
                          {erreurChamp("conditionsMeteo")}
                        </div>
                      </div>
                      {/* QA 2026-07-30 — La ZNT (distance aux points d'eau) est
                          une donnée réglementaire attendue au même titre que
                          l'AMM et le DAR. Les colonnes existaient en base et
                          l'export du registre les restituait déjà, mais aucun
                          champ ne permettait de les saisir. Fieldset partagé
                          avec le module Verger. */}
                      <ZntFieldset
                        distanceM={form.zntDistanceM}
                        respectee={form.zntRespectee}
                        onChange={(next) => setForm({ ...form, zntDistanceM: next.distanceM, zntRespectee: next.respectee })}
                      />
                      {erreurChamp("zntDistanceM")}
                      {erreurChamp("zntRespectee")}
                      {/* Arrêté du 24 décembre 2025 (registre d'utilisation des
                          produits phytopharmaceutiques), annexe I : mentions à
                          renseigner « le cas échéant ». */}
                      <div className="space-y-3">
                        <p className="text-xs text-muted-foreground">
                          À renseigner si l&apos;AMM ou la réglementation le prévoit (stade, horaires),
                          en cas de rentrée anticipée sur la parcelle, ou pour une prestation de service.
                        </p>
                        <div className="grid gap-4 sm:grid-cols-3">
                          <div>
                            <Label htmlFor="phyto-bbch">Stade BBCH</Label>
                            <Input
                              id="phyto-bbch"
                              inputMode="numeric"
                              maxLength={2}
                              name="stadeBBCH"
                              aria-invalid={erreurSaisie?.champ === "stadeBBCH" || undefined}
                              aria-describedby={erreurSaisie?.champ === "stadeBBCH" ? "erreur-intervention-stadeBBCH" : undefined}
                              value={form.stadeBBCH}
                              onChange={(e) => setForm({ ...form, stadeBBCH: e.target.value.replace(/\D/g, "") })}
                              placeholder="65"
                            />
                            {erreurChamp("stadeBBCH")}
                          </div>
                          <div>
                            <Label htmlFor="phyto-debut">Début</Label>
                            <Input
                              id="phyto-debut"
                              type="time"
                              name="heureDebut"
                              aria-invalid={erreurSaisie?.champ === "heureDebut" || undefined}
                              aria-describedby={erreurSaisie?.champ === "heureDebut" ? "erreur-intervention-heureDebut" : undefined}
                              value={form.heureDebut}
                              onChange={(e) => setForm({ ...form, heureDebut: e.target.value })}
                            />
                            {erreurChamp("heureDebut")}
                          </div>
                          <div>
                            <Label htmlFor="phyto-fin">Fin</Label>
                            <Input
                              id="phyto-fin"
                              type="time"
                              name="heureFin"
                              aria-invalid={erreurSaisie?.champ === "heureFin" || undefined}
                              aria-describedby={erreurSaisie?.champ === "heureFin" ? "erreur-intervention-heureFin" : undefined}
                              value={form.heureFin}
                              onChange={(e) => setForm({ ...form, heureFin: e.target.value })}
                            />
                            {erreurChamp("heureFin")}
                          </div>
                        </div>
                        <div className="grid gap-4 sm:grid-cols-2">
                          <div>
                            <Label htmlFor="phyto-siret-beneficiaire">SIRET du bénéficiaire (prestation)</Label>
                            <Input
                              id="phyto-siret-beneficiaire"
                              inputMode="numeric"
                              name="siretBeneficiaire"
                              aria-invalid={erreurSaisie?.champ === "siretBeneficiaire" || undefined}
                              aria-describedby={erreurSaisie?.champ === "siretBeneficiaire" ? "erreur-intervention-siretBeneficiaire" : undefined}
                              value={form.siretBeneficiaire}
                              onChange={(e) => setForm({ ...form, siretBeneficiaire: e.target.value })}
                              placeholder="14 chiffres"
                            />
                            {erreurChamp("siretBeneficiaire")}
                          </div>
                          <div>
                            <Label htmlFor="phyto-rentree">Rentrée anticipée</Label>
                            <Input
                              id="phyto-rentree"
                              name="rentreeAnticipee"
                              aria-invalid={erreurSaisie?.champ === "rentreeAnticipee" || undefined}
                              aria-describedby={erreurSaisie?.champ === "rentreeAnticipee" ? "erreur-intervention-rentreeAnticipee" : undefined}
                              value={form.rentreeAnticipee}
                              onChange={(e) => setForm({ ...form, rentreeAnticipee: e.target.value })}
                              placeholder="Moment, lieu, motif, mesures de protection"
                            />
                            {erreurChamp("rentreeAnticipee")}
                          </div>
                        </div>
                      </div>
                      {/* PROMPT 11 LOT B/D — Justification du traitement (obligatoire en PBI). */}
                      <div>
                        <Label>Justification du traitement</Label>
                        <Textarea
                          name="justification"
                          aria-invalid={erreurSaisie?.champ === "justification" || undefined}
                          aria-describedby={erreurSaisie?.champ === "justification" ? "erreur-intervention-justification" : undefined}
                          value={form.justification}
                          onChange={(e) => setForm({ ...form, justification: e.target.value })}
                          placeholder="Ex: Seuil PBI franchi (5 captures/piège/semaine), BSV régional du 12/05, observation #42"
                          rows={2}
                        />
                        {erreurChamp("justification")}
                      </div>
                    </div>
                  )}

                  {/* Intrant section */}
                  <div className="border rounded-lg p-4 bg-slate-50/50 space-y-4">
                    <h3 className="text-sm font-semibold text-slate-700">Intrant utilisé</h3>
                    <div className="grid gap-4 sm:grid-cols-3">
                      <NomIntrant
                        fertilisation={estFertilisation(form.type)}
                        valeur={{ fertilisantId: form.fertilisantId, intrantNom: form.intrantNom }}
                        quantite={form.intrantQuantite}
                        unite={form.intrantUnite}
                        erreur={erreurSaisie}
                        onChange={(valeur) => setForm({ ...form, ...valeur })}
                      >
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <Label>Quantité</Label>
                          <ChampDecimal
                            name="intrantQuantite"
                            aria-invalid={erreurSaisie?.champ === "intrantQuantite" || undefined}
                            aria-describedby={erreurSaisie?.champ === "intrantQuantite" ? "erreur-intervention-intrantQuantite" : undefined}
                            value={form.intrantQuantite}
                            onValeur={(v) => setForm({ ...form, intrantQuantite: v })}
                            placeholder="0"
                          />
                          {erreurChamp("intrantQuantite")}
                        </div>
                        <div>
                          <Label>Unité</Label>
                          <select
                            name="intrantUnite"
                            aria-invalid={erreurSaisie?.champ === "intrantUnite" || undefined}
                            aria-describedby={erreurSaisie?.champ === "intrantUnite" ? "erreur-intervention-intrantUnite" : undefined}
                            value={form.intrantUnite}
                            onChange={(e) => setForm({ ...form, intrantUnite: e.target.value })}
                            className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm"
                          >
                            <option value="kg">kg</option>
                            <option value="L">L</option>
                            <option value="g">g</option>
                            <option value="unites">unités</option>
                            <option value="m3">m³</option>
                            <option value="T">T</option>
                          </select>
                          {erreurChamp("intrantUnite")}
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <Label>Coût ({devise ?? "…"})</Label>
                          <ChampDecimal
                            name="intrantCout"
                            aria-invalid={erreurSaisie?.champ === "intrantCout" || undefined}
                            aria-describedby={erreurSaisie?.champ === "intrantCout" ? "erreur-intervention-intrantCout" : undefined}
                            value={form.intrantCout}
                            onValeur={(v) => setForm({ ...form, intrantCout: v })}
                            placeholder="0.00"
                          />
                          {erreurChamp("intrantCout")}
                        </div>
                        {!form.utilisationPhyto && <div>
                          <Label>N° de lot</Label>
                          <Input
                            name="intrantNumLot"
                            aria-invalid={erreurSaisie?.champ === "intrantNumLot" || undefined}
                            aria-describedby={erreurSaisie?.champ === "intrantNumLot" ? "erreur-intervention-intrantNumLot" : undefined}
                            value={form.intrantNumLot}
                            onChange={(e) => setForm({ ...form, intrantNumLot: e.target.value })}
                            placeholder="Traçabilité"
                          />
                          {erreurChamp("intrantNumLot")}
                        </div>}
                      </div>
                      </NomIntrant>
                    </div>
                  </div>

                  {/* Notes */}
                  <div>
                    <Label>Notes</Label>
                    <Textarea
                      name="notes"
                      aria-invalid={erreurSaisie?.champ === "notes" || undefined}
                      aria-describedby={erreurSaisie?.champ === "notes" ? "erreur-intervention-notes" : undefined}
                      value={form.notes}
                      onChange={(e) => setForm({ ...form, notes: e.target.value })}
                      placeholder="Remarques supplémentaires…"
                      rows={2}
                    />
                    {erreurChamp("notes")}
                  </div>

                  {/* Submit */}
                  {rectificationPhyto && (
                    <MotifRectificationField value={form.motif} onChange={(motif) => setForm({ ...form, motif })} />
                  )}
                  <div className="flex justify-end gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => {
                        setDialogOpen(false)
                        setEditingIntervention(null)
                        setForm(emptyForm)
                      }}
                    >
                      Annuler
                    </Button>
                    <Button type="submit" className="bg-orange-600 hover:bg-orange-700" disabled={isSubmitting}>
                      <Plus className="h-4 w-4 mr-1" />
                      {isSubmitting ? "Enregistrement..." : (editingIntervention ? "Enregistrer" : "Créer")}
                    </Button>
                  </div>
                </form>
              </DialogContent>
            </Dialog>
          </div>} />

      <ConteneurPage className="py-6">
        {/* Title + Year + Add button */}
        {/* QA cmswxlath — cette ligne ne repliait pas : titre (≈180 px) + année +
            bouton « Nouvelle intervention » (≈195 px) ne tiennent pas dans les
            344 px utiles d'un écran de 375 px, et rien ici n'est réductible
            (min-width auto). Le document mesurait 502 px et la saisie au champ
            partait hors écran. */}


        {/* Stats cards */}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 mb-6">
          {isLoading ? (
            [...Array(4)].map((_, i) => (
              <Card key={i}>
                <CardHeader className="pb-2">
                  <Skeleton className="h-4 w-24" />
                </CardHeader>
                <CardContent>
                  <Skeleton className="h-8 w-20" />
                </CardContent>
              </Card>
            ))
          ) : stats ? (
            <>
              <Card className="bg-gradient-to-br from-orange-500 to-orange-600 text-white">
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm font-medium text-orange-100 flex items-center gap-2">
                    <Hammer className="h-4 w-4" />
                    Total interventions
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <p className="text-3xl font-bold">{stats.total}</p>
                </CardContent>
              </Card>
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2">
                    <Clock className="h-4 w-4" />
                    Heures travaillées
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <p className="text-2xl font-bold text-orange-700">
                    {formatNombre(stats.heuresTravaillees, 1)} h
                  </p>
                </CardContent>
              </Card>
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2">
                    <Euro className="h-4 w-4" />
                    Coût réalisé
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <p className="text-2xl font-bold text-orange-700">{formatMontant(stats.coutTotal)}</p>
                </CardContent>
              </Card>
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2">
                    <Calendar className="h-4 w-4" />
                    Planifiées
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <p className="text-2xl font-bold text-orange-700">{stats.planifiees}</p>
                  <p className="mt-2 text-sm text-muted-foreground">
                    Heures planifiées : <span className="font-semibold text-orange-700">{formatNombre(stats.heuresPlanifiees, 1)} h</span>
                  </p>
                </CardContent>
              </Card>
            </>
          ) : null}
        </div>

        {/* Filters row */}
        <Card className="mb-6">
          <CardContent className="py-4">
            <div className="flex flex-wrap items-end gap-3">
              <div className="flex items-center gap-1 text-sm text-muted-foreground">
                <Filter className="h-4 w-4" />
                Filtres
              </div>
              <div>
                <select
                  aria-label="Type d'intervention"
                  value={filterType}
                  onChange={(e) => setFilterType(e.target.value)}
                  className="h-9 rounded-md border border-input bg-background px-3 text-sm"
                >
                  <option value="">Tous les types</option>
                  {TYPE_OPTIONS.map((t) => (
                    <option key={t.value} value={t.value}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <Input
                  type="date"
                  {...BORNES_FILTRE}
                  aria-label="Du"
                  value={filterDateFrom}
                  onChange={(e) => setFilterDateFrom(e.target.value)}
                  className="h-9 w-[150px]"
                  placeholder="Du"
                />
              </div>
              <div>
                <Input
                  type="date"
                  {...BORNES_FILTRE}
                  aria-label="Au"
                  value={filterDateTo}
                  onChange={(e) => setFilterDateTo(e.target.value)}
                  className="h-9 w-[150px]"
                  placeholder="Au"
                />
              </div>
              <div>
                <select
                  aria-label="Planifiées ou réalisées"
                  value={filterFait}
                  onChange={(e) => setFilterFait(e.target.value)}
                  className="h-9 rounded-md border border-input bg-background px-3 text-sm"
                >
                  <option value="all">Toutes</option>
                  <option value="false">Planifiées uniquement</option>
                  <option value="true">Réalisées</option>
                </select>
              </div>
              <div className="relative">
                <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input
                  aria-label="Rechercher une intervention"
                  value={searchText}
                  onChange={(e) => setSearchText(e.target.value)}
                  placeholder="Rechercher..."
                  className="h-9 pl-8 w-[180px]"
                />
              </div>
              {(filterType || filterDateFrom || filterDateTo || filterFait !== "all" || searchText) && (
                <Button variant="ghost" size="sm" onClick={clearFilters} className="text-muted-foreground">
                  <X className="h-4 w-4 mr-1" />
                  Effacer
                </Button>
              )}
              {(jourDeFiltre(filterDateFrom) || jourDeFiltre(filterDateTo)) && (
                <p role="status" className="basis-full text-sm text-muted-foreground">
                  Dates saisies : elles remplacent l&apos;année {selectedYear}.
                </p>
              )}
            </div>
          </CardContent>
        </Card>

        {/* Interventions table */}
        <Card>
          <CardHeader className="flex-row items-center justify-between gap-2">
            <CardTitle className="text-base">
              Interventions ({filteredInterventions.length})
            </CardTitle>
            {/* QA cmswueqe1 — le registre réglementaire complet (AMM, dose,
                DAR, ZNT en colonnes) vit sur /tracabilite : lien explicite. */}
            <Link href={`/tracabilite?registre=phyto&annee=${selectedYear}`} className="text-xs text-primary underline underline-offset-2 whitespace-nowrap">
              Registre phyto complet
            </Link>
          </CardHeader>
          <CardContent className="p-0">
            {nonAffichees > 0 && (
              <p role="status" className="border-y bg-amber-50 px-4 py-2 text-sm text-amber-900">
                Seules les {interventions.length} interventions les plus récentes sont listées et recherchées ici, sur {formatNombre(interventions.length + nonAffichees, 0)}.
                Choisissez des dates plus rapprochées ou un type pour voir les autres.
              </p>
            )}
            {isLoading ? (
              <div className="p-8 space-y-4">
                {[...Array(5)].map((_, i) => (
                  <Skeleton key={i} className="h-12 w-full" />
                ))}
              </div>
            ) : erreurListe ? (
              <p role="alert" className="py-12 text-center text-muted-foreground">
                Impossible de charger les interventions. Actualisez la page.
              </p>
            ) : filteredInterventions.length === 0 ? (
              <div className="text-center py-12 text-muted-foreground">
                <Hammer className="h-12 w-12 mx-auto mb-3 text-slate-300" />
                <p>Aucune intervention trouvée</p>
                {peutEcrire && <Button
                  variant="outline"
                  size="sm"
                  className="mt-4"
                  onClick={handleOpenNew}
                >
                  <Plus className="h-4 w-4 mr-1" />
                  Ajouter une intervention
                </Button>}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-[40px]"></TableHead>
                      <TableHead>Date</TableHead>
                      <TableHead>Type</TableHead>
                      <TableHead>Culture / Planche</TableHead>
                      <TableHead>Description</TableHead>
                      <TableHead className="text-right">Durée</TableHead>
                      <TableHead className="text-right">Coût</TableHead>
                      <TableHead>Statut</TableHead>
                      <TableHead className="text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {interventionsAffichees.visibles.map((intervention) => {
                      const isExpanded = expandedRow === intervention.id
                      const typeColor = TYPE_COLORS[intervention.type] || TYPE_COLORS.autre
                      const typeLabel = libelleTypeIntervention(intervention.type)

                      // Try to find culture name
                      const isVirtual = intervention.source !== 'intervention'
                      const culture = intervention.cultureId
                        ? culturesParId.get(intervention.cultureId)
                        : null
                      // Mêmes libellés que la recherche (`libellesEmplacement`).
                      const { culture: cultureLabel, planche: plancheLabel } =
                        libellesEmplacement(intervention, culture)
                      // Nom de la ligne pour ses boutons-icônes : « Arrosage du 12/02/2026, Carotte ».
                      const nomLigne = [`${typeLabel} du ${formatDate(intervention.date)}`, cultureLabel || plancheLabel]
                        .filter(Boolean).join(", ")

                      return (
                        <React.Fragment key={intervention.id}>
                          <TableRow
                            className="cursor-pointer hover:bg-orange-50/50"
                            onClick={() =>
                              setExpandedRow(isExpanded ? null : intervention.id)
                            }
                          >
                            <TableCell className="px-2">
                              {/* Pour le clavier : son clic remonte à la ligne, qui ouvre le détail (FB-Y82UNE). */}
                              <button
                                type="button"
                                aria-expanded={isExpanded}
                                aria-label={`Détail : ${nomLigne}`}
                                className="flex h-6 w-6 items-center justify-center rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                              >
                                {isExpanded ? (
                                  <ChevronUp className="h-4 w-4 text-muted-foreground" />
                                ) : (
                                  <ChevronDown className="h-4 w-4 text-muted-foreground" />
                                )}
                              </button>
                            </TableCell>
                            <TableCell className="whitespace-nowrap">
                              {formatDate(intervention.date)}
                            </TableCell>
                            <TableCell>
                              <div className="flex items-center gap-1">
                                <Badge className={`${typeColor.bg} ${typeColor.text} border-0`}>
                                  {typeLabel}
                                </Badge>
                                {isVirtual && (
                                  <Badge variant="outline" className="text-[10px] px-1 py-0 text-muted-foreground border-dashed">
                                    {intervention.source === 'culture' ? 'Culture' : intervention.source === 'irrigation' ? 'Irrig.' : intervention.source === 'fertilisation' ? 'Fertil.' : intervention.source === 'operation_arbre' ? 'Arbre' : intervention.source === 'soin_animal' ? 'Élevage' : ''}
                                  </Badge>
                                )}
                              </div>
                            </TableCell>
                            <TableCell className="max-w-[150px] truncate">
                              {cultureLabel || plancheLabel || "-"}
                            </TableCell>
                            <TableCell className="max-w-[200px] truncate">
                              {intervention.description || "-"}
                            </TableCell>
                            <TableCell className="text-right whitespace-nowrap">
                              {formatDuration(intervention.dureeMinutes)}
                            </TableCell>
                            <TableCell className="text-right whitespace-nowrap">
                              {intervention.coutTotal
                                ? formatMontant(intervention.coutTotal)
                                : "-"}
                            </TableCell>
                            <TableCell>
                              {intervention.fait ? (
                                <Badge className="bg-green-100 text-green-800 border-0">
                                  <CheckCircle className="h-3 w-3 mr-1" />
                                  Fait
                                </Badge>
                              ) : (
                                <Badge className="bg-amber-100 text-amber-800 border-0">
                                  <Calendar className="h-3 w-3 mr-1" />
                                  Planifié
                                </Badge>
                              )}
                            </TableCell>
                            <TableCell className="text-right">
                              <div
                                className="flex items-center justify-end gap-1"
                                onClick={(e) => e.stopPropagation()}
                              >
                                {!peutEcrire && !isVirtual ? null : peutEcrire && intervention.source === 'irrigation' && intervention.irrigationId ? (
                                  <>
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      className="h-7 px-2 text-blue-700 hover:text-blue-800 hover:bg-blue-50"
                                      onClick={() => handleCompleterArrosage(intervention)}
                                      title="Compléter (volume, durée, méthode)"
                                      aria-label={`Compléter : ${nomLigne}`}
                                    >
                                      <Pencil className="h-4 w-4" />
                                    </Button>
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      className="h-7 px-2 text-red-700 hover:text-red-800 hover:bg-red-50"
                                      onClick={() => handleSupprimerArrosage(intervention)}
                                      title="Supprimer l'arrosage noté"
                                      aria-label={`Supprimer : ${nomLigne}`}
                                    >
                                      <Trash2 className="h-4 w-4" />
                                    </Button>
                                  </>
                                ) : isVirtual ? (
                                  <span className="text-xs text-muted-foreground italic">
                                    {intervention.source === 'culture' ? 'via Cultures' : intervention.source === 'irrigation' ? 'via Irrigations' : intervention.source === 'fertilisation' ? 'via Fertilisations' : intervention.source === 'operation_arbre' ? 'via Verger' : intervention.source === 'soin_animal' ? 'via Élevage' : ''}
                                  </span>
                                ) : (
                                  <>
                                    {!intervention.fait && (
                                      <Button
                                        variant="ghost"
                                        size="sm"
                                        className="h-7 px-2 text-green-700 hover:text-green-800 hover:bg-green-50"
                                        onClick={() => handleMarkDone(intervention)}
                                        title="Marquer comme fait"
                                        aria-label={`Marquer comme fait : ${nomLigne}`}
                                      >
                                        <CheckCircle className="h-4 w-4" />
                                      </Button>
                                    )}
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      className="h-7 px-2 text-blue-700 hover:text-blue-800 hover:bg-blue-50"
                                      onClick={() => handleEdit(intervention)}
                                      title="Modifier"
                                      aria-label={`Modifier : ${nomLigne}`}
                                    >
                                      <Pencil className="h-4 w-4" />
                                    </Button>
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      className="h-7 px-2 text-red-700 hover:text-red-800 hover:bg-red-50"
                                      onClick={() => handleDelete(intervention)}
                                      title="Supprimer"
                                      aria-label={`Supprimer : ${nomLigne}`}
                                    >
                                      <Trash2 className="h-4 w-4" />
                                    </Button>
                                  </>
                                )}
                              </div>
                            </TableCell>
                          </TableRow>

                          {/* Expanded details */}
                          {isExpanded && (
                            <TableRow className="bg-orange-50/30">
                              <TableCell colSpan={9} className="p-4">
                                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 text-sm">
                                  {/* General info */}
                                  <div className="space-y-1">
                                    <p className="font-medium text-slate-700">Informations générales</p>
                                    <p>
                                      <span className="text-muted-foreground">Nb personnes :</span>{" "}
                                      {intervention.nbPersonnes || 1}
                                    </p>
                                    {intervention.coutMainOeuvre !== null && (
                                      <p>
                                        <span className="text-muted-foreground">Coût main d&apos;œuvre :</span>{" "}
                                        {formatMontant(intervention.coutMainOeuvre)}
                                      </p>
                                    )}
                                    {intervention.datePrevue && (
                                      <p>
                                        <span className="text-muted-foreground">Date prévue :</span>{" "}
                                        {formatDate(intervention.datePrevue)}
                                      </p>
                                    )}
                                    {intervention.notes && (
                                      <p>
                                        <span className="text-muted-foreground">Notes :</span>{" "}
                                        {intervention.notes}
                                      </p>
                                    )}
                                  </div>

                                  {/* Intrant info */}
                                  {(intervention.intrantNom || intervention.intrantNumLot || intervention.apport) && (
                                    <div className="space-y-1">
                                      <p className="font-medium text-slate-700">Intrant</p>
                                      {intervention.intrantNom && (
                                        <p>
                                          <span className="text-muted-foreground">Nom :</span>{" "}
                                          {intervention.intrantNom}
                                        </p>
                                      )}
                                      {intervention.intrantQuantite !== null && (
                                        <p>
                                          <span className="text-muted-foreground">Quantité :</span>{" "}
                                          {formatNombre(intervention.intrantQuantite, 6)} {intervention.intrantUnite}
                                        </p>
                                      )}
                                      {intervention.apport && (
                                        <p>
                                          <span className="text-muted-foreground">Apport :</span>{" "}
                                          {intervention.apport.nonCalcule
                                            ? `non compté (${LIBELLES_NON_CALCULE[intervention.apport.nonCalcule]})`
                                            : texteElements(intervention.apport)}
                                        </p>
                                      )}
                                      {intervention.intrantCout !== null && (
                                        <p>
                                          <span className="text-muted-foreground">Coût :</span>{" "}
                                          {formatMontant(intervention.intrantCout)}
                                        </p>
                                      )}
                                      {intervention.intrantNumLot && (
                                        <p>
                                          <span className="text-muted-foreground">Num lot :</span>{" "}
                                          {intervention.intrantNumLot}
                                        </p>
                                      )}
                                    </div>
                                  )}

                                  {/* Phyto info — QA cmswueqe1 : le bloc réglementaire
                                      disparaissait entièrement quand le produit était
                                      vide alors qu'AMM/dose/DAR/ZNT étaient renseignés. */}
                                  {intervention.type === "traitement_phyto" &&
                                    (intervention.produitPhyto || intervention.numAMM ||
                                      intervention.doseAppliquee != null || intervention.dar != null ||
                                      intervention.zntDistanceM != null) && (
                                    <div className="space-y-1">
                                      <p className="font-medium text-red-700">Traitement phytosanitaire</p>
                                      <p>
                                        <span className="text-muted-foreground">Produit :</span>{" "}
                                        {intervention.produitPhyto}
                                      </p>
                                      {intervention.natureProduit && intervention.natureProduit in LIBELLES_NATURE_PRODUIT && (
                                        <p>
                                          <span className="text-muted-foreground">Nature :</span>{" "}
                                          {LIBELLES_NATURE_PRODUIT[intervention.natureProduit as keyof typeof LIBELLES_NATURE_PRODUIT]}
                                        </p>
                                      )}
                                      {intervention.numAMM && (
                                        <p>
                                          <span className="text-muted-foreground">AMM :</span>{" "}
                                          {intervention.numAMM}
                                        </p>
                                      )}
                                      {intervention.cibleTraitement && (
                                        <p>
                                          <span className="text-muted-foreground">Cible :</span>{" "}
                                          {intervention.cibleTraitement}
                                        </p>
                                      )}
                                      {intervention.doseAppliquee !== null && (
                                        <p>
                                          <span className="text-muted-foreground">Dose :</span>{" "}
                                          {formatNombre(intervention.doseAppliquee, 6)} {intervention.uniteDose}
                                        </p>
                                      )}
                                      {intervention.surfaceTraitee !== null && (
                                        <p>
                                          <span className="text-muted-foreground">Surface :</span>{" "}
                                          {formatNombre(intervention.surfaceTraitee, 3)} m2
                                        </p>
                                      )}
                                      {intervention.dar !== null && (
                                        <p>
                                          <span className="text-muted-foreground">DAR :</span>{" "}
                                          {intervention.dar} jours
                                        </p>
                                      )}
                                      {intervention.conditionsMeteo && (
                                        <p>
                                          <span className="text-muted-foreground">Météo :</span>{" "}
                                          {intervention.conditionsMeteo}
                                        </p>
                                      )}
                                      {(intervention.zntDistanceM != null || intervention.zntRespectee != null) && (
                                        <p>
                                          <span className="text-muted-foreground">ZNT cours d&apos;eau :</span>{" "}
                                          {intervention.zntDistanceM != null ? `${formatNombre(intervention.zntDistanceM, 2)} m` : "—"}
                                          {intervention.zntRespectee != null && (
                                            <Badge
                                              variant="outline"
                                              className={`ml-1 text-xs ${
                                                intervention.zntRespectee
                                                  ? "text-green-700 border-green-300"
                                                  : "text-red-700 border-red-300"
                                              }`}
                                            >
                                              {intervention.zntRespectee ? "Respectée" : "Non respectée"}
                                            </Badge>
                                          )}
                                        </p>
                                      )}
                                      {intervention.justification && (
                                        <p>
                                          <span className="text-muted-foreground">Justification :</span>{" "}
                                          {intervention.justification}
                                        </p>
                                      )}
                                    </div>
                                  )}
                                </div>
                              </TableCell>
                            </TableRow>
                          )}
                        </React.Fragment>
                      )
                    })}
                  </TableBody>
                </Table>
                <AfficherPlus {...interventionsAffichees} nom="interventions" />
              </div>
            )}
          </CardContent>
        </Card>
      </ConteneurPage>

      {/* Footer */}
      <footer className="border-t mt-8 py-4 text-center text-sm text-slate-500">
        <p>Gleba v1.1.0</p>
      </footer>
    </div>
  )
}
