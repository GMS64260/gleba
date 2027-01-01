"use client"

import { saisieInvalide } from "@/lib/saisie/saisies-invalides"
import { formatJourPiece } from "@/lib/facture-regles"
import { anneeAMemoriser, lireAnneeMemorisee } from "@/lib/annee-memorisee"
import { rangeeAilleurs } from "@/lib/rangement-annee"
import { bornesDateEcriture } from "@/lib/exercices"
import { lireNombreSaisi } from "@/lib/saisie/nombre"
import { ChampDecimal } from "@/components/ui/champ-decimal"
import { useAffichageProgressif } from "@/hooks/use-affichage-progressif"
import { AfficherPlus } from "@/components/ui/afficher-plus"
import { cibleReglementLigne } from "@/lib/comptabilite/cle-reglement"
import { ReglementsDialog } from "@/components/comptabilite/ReglementsDialog"
import { RepartirCharge } from "@/components/comptabilite/RepartirCharge"

/**
 * Page Transactions unifiée
 * Onglets: Revenus, Dépenses, Saisie
 */

import { lienSource } from "@/lib/comptabilite/lien-source"
import * as React from "react"
import { ZoneSaisie } from "@/components/exploitation/ZoneSaisie"
import { useDevise } from "@/hooks/use-devise"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { ArrowLeft, Receipt, RefreshCw, Filter, Plus, Sprout, TreeDeciduous, Bird, TrendingUp, TrendingDown, Store, Info, ChevronDown, ChevronUp, Pencil, Trash2, Loader2, FileText } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Skeleton } from "@/components/ui/skeleton"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { DeleteConfirmDialog } from "@/components/ui/delete-confirm-dialog"
import { SelectNatif } from "@/components/ui/select-natif"
import { useToast } from "@/hooks/use-toast"
import { envoiIncertain, STATUTS_SANS_VERDICT } from "@/lib/creation-cliente"
import { changerEncaissement, type Encaissement } from "@/lib/comptabilite/encaissement-vente"
import { MODULE_COMPTA_LABELS } from "@/lib/comptabilite/modules"
import { CHAMPS_DE_SUIVI_SAISIS_VENTE, type ChampSuiviSaisiVente } from "@/lib/comptabilite/ecriture-derivee"
import {
  compteVente,
  compteAchat,
  JOURNAUX,
  categorieDeLAutreSens,
} from "@/lib/comptabilite/plan-comptable-agricole"
import { formatMontantDevise, formatNombre, todayLocalISO } from '@/lib/format-utils'
import { jourCivilStocke } from '@/lib/jour-civil'
import { getAvailableYears } from "@/components/year-selector"
import { libellesTotauxParDevise, type SousTotalDevise } from "@/lib/comptabilite/totaux-devise"
import type { Devise } from "@/lib/territoires"
import { lignesDe } from "@/hooks/use-listes-de-choix"
import { avecEtatVu, CODE_FICHE_CHANGEE } from "@/lib/api/etat-vu"

// DEV1 #3 — Modes de règlement (lus par compteTresorerie pour générer
// la contrepartie 512 banque / 530 caisse / 411 client / 401 fournisseur).
const MODES_REGLEMENT = [
  { value: "Espèces", label: "Espèces" },
  { value: "Chèque", label: "Chèque" },
  { value: "Virement", label: "Virement" },
  { value: "CB", label: "Carte bancaire" },
  { value: "Prélèvement", label: "Prélèvement SEPA" },
  { value: "À crédit", label: "À crédit (pas de mouvement)" },
] as const

const TAUX_TVA = ["0", "2.1", "5.5", "10", "20"] as const

interface SourceBreakdown {
  module: string
  source: string
  label: string
  /** Devise figée du groupe ; `null` : devise historique inconnue. */
  monnaie?: Devise | null
  count: number
  montant: number
}

/** Revenus d'une devise, ventilés par module (GET /api/comptabilite/revenus). */
interface RevenusDevise {
  monnaie: Devise | null
  count: number
  total: number
  parModule: Record<string, number>
  /** Ventes passées par la boutique, déjà comptées dans `parModule` (revenus seulement). */
  boutique?: number
}

/** Agrégats renvoyés par GET /api/comptabilite/revenus et /depenses. */
interface StatsTransactions {
  /** `null` dès que deux devises coexistent (voir `parDevise`). */
  total: number | null
  count: number
  totalComptable?: number | null
  totalAnalytique?: number | null
  parModule: Record<string, number> | null
  /** Totaux par devise, jamais additionnés entre eux (dépenses : `totalAnalytique` en plus). */
  parDevise?: Array<RevenusDevise & { totalAnalytique?: number }>
  parCategorie: { categorie: string; montant: number }[]
}

interface Transaction {
  /** Revenus : devise figée de la pièce (GET revenus) ; `null` : inconnue. */
  monnaie?: Devise | null
  reglementsDisponibles?: boolean
  montantRegle?: number | null
  resteAPayer?: number | null
  /** Vente d'une commande en ligne annulée, ou l'écriture qui l'annule. */
  annulee?: boolean
  id: string
  source: string
  sourceId: number
  module: string
  date: string
  description: string
  quantite: number | null
  unite: string | null
  prixUnitaire: number | null
  montant: number
  /** Vente ou facture de plusieurs ateliers : la part de chacun. */
  ateliers?: Array<{ module: string; montant: number }>
  /** Sous un filtre d'atelier : la seule part de cette ligne qui lui revient. */
  montantAtelier?: number
  client?: string | null
  fournisseur?: string | null
  paye: boolean | null
  modeReglement?: string | null
  numeroPiece?: string | null
  tauxTVA?: number | null
  /** Taux de TVA que Gleba a supposé, faute de facture lue (dépenses). */
  tauxSuppose?: number
  /** Pièce justificative enregistrée avec l'écriture (D260). */
  pjUrl?: string | null
  categorie: string
  // false = coût interne de production : visible ici mais non ajouté au FEC,
  // à la TVA déductible ni au total comptable.
  comptable?: boolean
  /**
   * Écriture saisie à la main : corrigeable et supprimable ici (2026-08-13).
   * Calculé par l'API — une vente manuelle peut être AUTO (boutique,
   * réservation) et porter malgré tout le nom de source `VenteManuelle`.
   */
  corrigeable?: boolean
  /** Empreinte d'une écriture manuelle servie par la liste, rendue telle quelle à sa suppression. */
  vu?: string
  /** Écriture générée qu'aucune ligne de l'exercice ne représente (source supprimée ou datée d'un autre exercice). */
  sourceAbsente?: boolean
  /**
   * Écriture comptable d'une ligne dérivée (ticket cmvgdzsf7, 2026-10-20) :
   * son suivi (règlement, pièce, notes) se modifie ici, montant et date non.
   * Calculé par l'API (`chargerSuiviDesLignes`).
   */
  ecriture?: { id: number; suivi: Record<ChampSuiviVente, string | null>; vu?: string } | null
  /** Facture qui porte une vente dérivée facturée : le règlement s'y suit. */
  facture?: { id: number; numero: string } | null
}

/** Champs du formulaire « Règlement et pièce » : la liste blanche du serveur, pas une copie. */
type ChampSuiviVente = ChampSuiviSaisiVente

const LIBELLE_CHAMP_SUIVI: Record<ChampSuiviVente, string> = {
  modeReglement: "Mode de règlement",
  numeroPiece: "N° de pièce",
  notes: "Notes",
}

/**
 * Écrans où corriger une écriture dérivée. Deux utilisateurs ont demandé la
 * suppression d'une dépense sans jamais l'obtenir : quand l'action n'est pas
 * possible ici, l'écran doit dire OÙ elle l'est, pas se taire.
 */
/**
 * Modules proposés à la saisie et à la correction. Même liste que le
 * formulaire de saisie : ces quatre valeurs sont celles que la ventilation
 * comptable sait ranger (cf. src/lib/comptabilite/modules.ts).
 */
const MODULES_SAISIE = ["potager", "verger", "elevage", "autre"] as const


const ECRAN_SOURCE: Record<string, string> = {
  Recolte: "la récolte, dans Maraîchage > Récoltes",
  RecolteArbre: "la récolte, dans Verger > Récoltes",
  VenteProduit: "la vente, dans Élevage > Production",
  Abattage: "l'abattage, dans Élevage",
  ProductionBois: "la production, dans Verger > Bois",
  VenteManuelle: "sa source (commande boutique ou réservation)",
  CommandeBoutique: "la commande, dans Boutique",
  PaieLait: "la paie, dans Élevage > Production",
  SoinAnimal: "le soin, dans Élevage > Alimentation & Soins",
  ConsommationAliment: "la consommation, dans Élevage > Alimentation & Soins",
  Fertilisation: "l'intervention, dans Interventions",
  Intervention: "l'intervention, dans Interventions",
  InterventionTravail: "l'intervention, dans Interventions",
  OperationArbre: "l'opération, dans Verger > Opérations",
  LotAnimaux: "le prix d'achat du lot, dans Élevage > Animaux & Lots",
  Animal: "le prix d'achat de l'animal, sur sa fiche",
  Arbre: "l'arbre, sur sa fiche",
  CampagnePlantation: "la campagne, dans Verger > Plantations",
}

/** Ventes dont l'écriture porte elle-même le règlement. */
const VENTES_A_POINTER = { VenteProduit: 1, Abattage: 1, Recolte: 1, RecolteArbre: 1, ProductionBois: 1, PaieLait: 1 }

// Mêmes choix à la saisie et à la correction : deux clés pour les engrais
// envoyaient une dépense corrigée en charges diverses (FB-AGGHEX).
const CATEGORIES_VENTE = [
  ["legumes", "Légumes"], ["fruits", "Fruits"], ["oeufs", "Œufs"], ["viande", "Viande"],
  ["transformation", "Transformation"], ["service", "Service / prestation"],
  ["bois", "Bois et produits forestiers"], ["cession_materiel", "Vente d’un matériel"], ["autre", "Autre"],
] as const

const CATEGORIES_DEPENSE = [
  ["semences", "Semences et plants"], ["aliments", "Aliments animaux"], ["fertilisants", "Engrais et amendements"],
  ["phyto", "Produits phytosanitaires"], ["carburant", "Carburant"],
  ["energie", "Énergie (eau, élec, gaz)"], ["materiel", "Matériel agricole"],
  ["petit_outillage", "Petit outillage"], ["prestation", "Prestation / sous-traitance"],
  ["veterinaire", "Vétérinaire"], ["msa", "Cotisations MSA"],
  ["main_oeuvre", "Main d'œuvre"], ["abonnement", "Abonnement / services"], ["assurance", "Assurance"], ["autre", "Autre"],
] as const

const MODULE_ICONS: Record<string, React.ReactNode> = {
  potager: <Sprout className="h-4 w-4 text-green-600" />,
  verger: <TreeDeciduous className="h-4 w-4 text-lime-600" />,
  elevage: <Bird className="h-4 w-4 text-amber-600" />,
  boutique: <Store className="h-4 w-4 text-teal-600" />,
  autre: <Receipt className="h-4 w-4 text-blue-600" />,
}

// Bug R1 : libellé de module cohérent (le code interne « potager » s'affichait
// « Potager » dans les lignes mais « Maraîchage » dans les filtres/cartes).
const MODULE_LABELS: Record<string, string> = {
  potager: "Maraîchage",
  verger: "Verger",
  elevage: "Élevage",
  boutique: "Boutique",
  autre: "Autre",
}
const moduleLabel = (m: string) => MODULE_LABELS[m] ?? (m.charAt(0).toUpperCase() + m.slice(1))

export default function TransactionsPage() {
  return (
    <React.Suspense fallback={<div className="min-h-screen bg-slate-50" />}>
      <TransactionsPageInner />
    </React.Suspense>
  )
}

const TRANSACTION_TABS = ["revenus", "depenses", "saisie"] as const
type TransactionTab = (typeof TRANSACTION_TABS)[number]
type ManualTransactionType = "vente" | "depense"

function isTransactionTab(value: string | null): value is TransactionTab {
  return value !== null && TRANSACTION_TABS.includes(value as TransactionTab)
}

/** Journal comptable proposé pour une saisie manuelle : ventes ou achats. */
function journalParDefaut(type: ManualTransactionType): string {
  return type === "vente" ? "VE" : "AC"
}

function isManualTransactionType(value: string | null): value is ManualTransactionType {
  return value === "vente" || value === "depense"
}

// TICKETS cmsog6ddw / cmsogfefz — le filtre de module est lié à l'URL comme
// tab/type : /comptabilite/transactions?module=boutique ouvre filtré Boutique
// et un F5 après filtrage conserve le filtre. Liste blanche = valeurs du
// Select ci-dessous ("all" = pas de filtre, jamais écrit dans l'URL).
const TRANSACTION_MODULES = ["all", "potager", "verger", "elevage", "boutique", "autre"] as const
type TransactionModule = (typeof TRANSACTION_MODULES)[number]

function isTransactionModule(value: string | null): value is TransactionModule {
  return value !== null && TRANSACTION_MODULES.includes(value as TransactionModule)
}

function TransactionsPageInner() {
  const devise = useDevise()
  const formatMontant = (value: number) => devise === null ? "—" : formatMontantDevise(value, devise)
  // La devise figée projetée par l'API (`monnaie`) fait foi ; l'instantané
  // émetteur ne quitte plus le serveur (lot devise-totaux-api).
  // undefined = réponse sans `monnaie` (dépenses : pas de devise figée), devise
  // courante ; null/'' = devise historique inconnue.
  const monnaieTransaction = (transaction: Transaction): string | null | undefined => "monnaie" in transaction
    ? transaction.monnaie
    : undefined
  // Toutes les surfaces d'une transaction (ligne, correction, suivi, notifications)
  // passent par ici : jamais la devise courante pour une pièce figée ailleurs.
  const formatTransaction = (value: number, transaction: Transaction) => {
    const monnaie = monnaieTransaction(transaction)
    if (monnaie === undefined) return formatMontant(value)
    return monnaie === "EUR" || monnaie === "XPF"
      ? formatMontantDevise(value, monnaie)
      : "Montant indisponible : devise historique inconnue"
  }
  // Un total de revenus mêle des pièces figées dans des devises différentes :
  // un sous-total par devise, jamais réétiqueté dans la devise courante.
  const totauxRevenus = (valeur: (g: RevenusDevise) => number) => {
    if (!statsRevenus) return null
    const groupes: RevenusDevise[] = statsRevenus.parDevise
      ?? [{ monnaie: devise, count: statsRevenus.count, total: statsRevenus.total ?? 0, parModule: statsRevenus.parModule ?? {} }]
    const sousTotaux: SousTotalDevise[] = groupes.map(g => ({ monnaie: g.monnaie, montant: valeur(g) }))
    return libellesTotauxParDevise(sousTotaux, devise).map((l, i) => <span key={i} className="block">{l}</span>)
  }
  // Dépenses : même règle, une dépense réglée garde la devise de son dossier
  // de règlement (GET dépenses, lot devise-totaux-api tour 2).
  const totauxDepenses = (valeur: (g: RevenusDevise & { totalAnalytique?: number }) => number) => {
    if (!statsDepenses) return null
    const groupes = statsDepenses.parDevise
      ?? [{ monnaie: devise, count: statsDepenses.count, total: statsDepenses.total ?? 0, totalAnalytique: statsDepenses.totalAnalytique ?? 0, parModule: statsDepenses.parModule ?? {} }]
    return libellesTotauxParDevise(groupes.map(g => ({ monnaie: g.monnaie, montant: valeur(g) })), devise)
      .map((l, i) => <span key={i} className="block">{l}</span>)
  }
  const formatSource = (s: SourceBreakdown) => s.monnaie === undefined
    ? formatMontant(s.montant)
    : libellesTotauxParDevise([{ monnaie: s.monnaie, montant: s.montant }], devise)[0]
  const totauxSources = () => {
    const parMonnaie = new Map<Devise | null, number>()
    for (const s of sourcesBreakdown) {
      const m = s.monnaie === undefined ? devise : s.monnaie
      parMonnaie.set(m, (parMonnaie.get(m) ?? 0) + s.montant)
    }
    return libellesTotauxParDevise([...parMonnaie].map(([monnaie, montant]) => ({ monnaie, montant })), devise)
      .map((l, i) => <span key={i} className="block">{l}</span>)
  }
  const { toast } = useToast()
  // Dates d'écriture bornées aux exercices que le sélecteur sait ouvrir (D73).
  const bornesDates = React.useMemo(() => bornesDateEcriture(), [])
  const router = useRouter()
  const searchParams = useSearchParams()
  const requestedTab = searchParams.get("tab")
  const requestedType = searchParams.get("type")
  const requestedModule = searchParams.get("module")
  const searchQuery = searchParams.toString()
  const [activeTab, setActiveTab] = React.useState<TransactionTab>(
    isTransactionTab(requestedTab) ? requestedTab : "revenus",
  )
  const [isLoading, setIsLoading] = React.useState(true)
  const [revenus, setRevenus] = React.useState<Transaction[]>([])
  const [depenses, setDepenses] = React.useState<Transaction[]>([])
  const [statsRevenus, setStatsRevenus] = React.useState<StatsTransactions | null>(null)
  const [statsDepenses, setStatsDepenses] = React.useState<StatsTransactions | null>(null)
  const [sourcesBreakdown, setSourcesBreakdown] = React.useState<SourceBreakdown[]>([])
  const [sourcesOpen, setSourcesOpen] = React.useState(false)
  // Bug R2 : l'année choisie sur le dashboard Compta se propage aux sous-pages
  // via localStorage (partagé), au lieu de toujours réinitialiser à l'année courante.
  // QA cmsnny4pl / cmsnoctbj — la page LISAIT la préférence mais ne l'écrivait
  // jamais : changer d'année ici ne persistait rien, et le reload retombait sur
  // la valeur écrite par une autre page. Même motif que /comptabilite : lecture
  // au montage (client-only), persistance des changements après hydratation.
  const [selectedYear, setSelectedYear] = React.useState(new Date().getFullYear())
  // QA cmsoamukd — state et non ref : le fetch du montage ne doit partir
  // qu'APRÈS l'hydratation, sinon une salve « année par défaut » peut revenir
  // après celle de l'année choisie et l'écraser.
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
  // TICKETS cmsog6ddw / cmsogfefz — initialisé depuis l'URL (validé contre la
  // liste blanche), et resynchronisé si l'URL change (lien profond, retour).
  const [selectedModule, setSelectedModule] = React.useState<string>(
    isTransactionModule(requestedModule) ? requestedModule : "all",
  )
  // Listes longues (200 lignes sur la démo) : 50 lignes, puis à la demande.
  const revenusAffiches = useAffichageProgressif(revenus, `revenus:${selectedYear}:${selectedModule}`)
  // Rapports > TVA envoie ici pour vérifier les taux que Gleba a supposés.
  const tauxSupposes = searchParams.get("taux") === "suppose"
  const depensesListees = React.useMemo(() => tauxSupposes ? depenses.filter((d) => d.tauxSuppose !== undefined) : depenses, [depenses, tauxSupposes])
  const depensesAffichees = useAffichageProgressif(depensesListees, `depenses:${selectedYear}:${selectedModule}:${tauxSupposes}`)

  // Form states for manual entry (DEV1 #3 — refonte conforme)
  const [formType, setFormType] = React.useState<ManualTransactionType>(
    isManualTransactionType(requestedType) ? requestedType : "vente",
  )
  const [formData, setFormData] = React.useState({
    date: todayLocalISO(),
    categorie: "",
    description: "",
    quantite: "",
    unite: "",
    prixUnitaire: "",
    montant: "",
    client: "",
    fournisseur: "",
    module: "potager",
    paye: true,
    // DEV1 #3 — nouveaux champs réglementaires
    tauxTVA: "5.5",
    // FB-XI4PM0 : le journal part du type demandé par le lien. Arrivé par
    // « ?type=depense », le formulaire naissait en « VE » puis basculait en
    // « AC » au montage ; le sélecteur répondait par une valeur vide, et la
    // dépense était refusée (« Données invalides »).
    journal: journalParDefaut(isManualTransactionType(requestedType) ? requestedType : "vente"),
    modeReglement: "",
    numeroPiece: "",
    pjUrl: "",
    pjFilename: "",
  })
  // La date proposée est celle du jour où l'on ouvre Saisie, pas celle du chargement de la page : ouverte la
  // veille, la page datait du 31 décembre la première dépense du 1er janvier (fiche du 2026-12-31). Une date
  // choisie et un brouillon commencé sont gardés.
  const dateChoisie = React.useRef(false)
  React.useEffect(() => {
    if (activeTab !== "saisie" || dateChoisie.current) return
    const aujourdhui = todayLocalISO()
    setFormData((prev) => prev.date === aujourdhui || prev.categorie || prev.description || prev.montant || prev.quantite || prev.prixUnitaire ? prev : { ...prev, date: aujourdhui })
  }, [activeTab])
  const [pjUploading, setPjUploading] = React.useState(false)
  const [isSubmitting, setIsSubmitting] = React.useState(false)

  // Correction et suppression d'une écriture saisie à la main (2026-08-13).
  // Frictions réelles : « SUPPRIME LA DEPENSE DE 5€ » et « mes dépenses restent
  // à 3 433 € » — l'écran listait les écritures sans jamais permettre de les
  // corriger, et l'assistant n'avait aucun outil pour le faire non plus.
  const [editing, setEditing] = React.useState<Transaction | null>(null)
  const monnaieEdition = editing ? monnaieTransaction(editing) : undefined
  const libelleDeviseEdition = monnaieEdition === undefined
    ? devise ?? "…"
    : monnaieEdition === "EUR" || monnaieEdition === "XPF" ? monnaieEdition : "devise historique inconnue"
  // Ticket cmsx5xjhn — la correction ne portait que sur cinq champs : une
  // erreur de taux de TVA ou d'imputation obligeait à supprimer puis ressaisir
  // l'écriture. Les champs ajoutés ici sont ceux que le PATCH accepte
  // réellement. Seuls les champs changés partent ; vider le tiers, le n° de
  // pièce ou le mode de règlement les efface.
  const editFormVide = {
    date: "",
    description: "",
    montant: "",
    quantite: "",
    unite: "",
    categorie: "",
    module: "",
    tauxTVA: "",
    modeReglement: "",
    numeroPiece: "",
    tiers: "",
    paye: "true",
  }
  const [editForm, setEditForm] = React.useState(editFormVide)
  // Valeurs du formulaire à son ouverture : seuls les champs changés depuis
  // partent au serveur. Tout renvoyer faisait réécrire à un onglet resté ouvert
  // le montant qu'un autre venait de corriger (équipe debug, D208).
  const editInitial = React.useRef(editFormVide)
  const [isSavingEdit, setIsSavingEdit] = React.useState(false)
  const [deleting, setDeleting] = React.useState<Transaction | null>(null)

  // Ticket cmvgdzsf7 (2026-10-20) — une ligne dérivée n'offrait rien : ni
  // bouton ni formulaire, alors que le serveur accepte son suivi (règlement,
  // pièce, notes). Le formulaire ne porte que les champs de la liste blanche
  // (`CHAMPS_DE_SUIVI_SAISIS_VENTE`) ; montant, date et client restent à la source.
  const suiviVide = Object.fromEntries(CHAMPS_DE_SUIVI_SAISIS_VENTE.map((c) => [c, ""])) as Record<ChampSuiviVente, string>
  const [suivant, setSuivant] = React.useState<Transaction | null>(null)
  const [suiviForm, setSuiviForm] = React.useState<Record<ChampSuiviVente, string>>(suiviVide)
  const [erreurSuivi, setErreurSuivi] = React.useState<string | null>(null)
  const [isSavingSuivi, setIsSavingSuivi] = React.useState(false)
  const [suiviPaye, setSuiviPaye] = React.useState(false)
  // Un acompte de réservation est une somme reçue : jamais « À crédit » (refusé aussi par le serveur).
  const modesDuSuivi = MODES_REGLEMENT.filter((m) => m.value !== "À crédit" || suivant?.reglementsDisponibles !== false)
  // Noms proposés à la saisie d'une dépense. Le champ reste libre : sans cette
  // liste (panne, module fermé), on tape le nom comme avant, sans avertissement.
  const [nomsFournisseurs, setNomsFournisseurs] = React.useState<string[]>([])
  React.useEffect(() => {
    let utile = true
    fetch("/api/comptabilite/fournisseurs?actif=true")
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => { if (utile && json) setNomsFournisseurs([...new Set(lignesDe<{ nom: string }>(json).map((f) => f.nom))]) })
      .catch(() => {})
    return () => { utile = false }
  }, [])
  // Listes que le serveur n'a pas rendues : à distinguer d'une liste vide.
  const [nonLus, setNonLus] = React.useState({ revenus: false, depenses: false, sources: false })
  // Le règlement d'une vente d'atelier se pointe ici : décocher en fait une vente
  // à crédit (décision du 2026-10-30), cocher la rend encaissée. Une commande se
  // règle dans la boutique, un acompte est déjà reçu.
  const peutPointer = (t: Transaction) => t.source in VENTES_A_POINTER || (t.source !== 'VenteManuelle' && t.comptable === true)

  const endpointFor = (t: Transaction) =>
    t.source === "VenteManuelle"
      ? "/api/comptabilite/ventes-manuelles"
      : "/api/comptabilite/depenses-manuelles"

  const valeursDe = (t: Transaction): typeof editFormVide => ({
      ...editFormVide,
      date: jourCivilStocke(t.date) ?? "",
      description: t.description ?? "",
      montant: String(t.montant ?? ""),
      quantite: t.quantite == null ? "" : String(t.quantite),
      unite: t.unite ?? "",
      // La liste affiche un libellé ; la valeur canonique n'est pas rendue, on
      // laisse donc le choix vide plutôt que de deviner une catégorie fausse.
      categorie: "",
      // Le module, lui, est renvoyé tel quel par l'API. Une valeur hors des
      // quatre postes de saisie (`general`, `boutique`) laisse le champ vide :
      // on ne réimpute pas une écriture sans que l'utilisateur le demande.
      module: (MODULES_SAISIE as readonly string[]).includes(t.module) ? t.module : "",
      tiers: (t.source === "VenteManuelle" ? t.client : t.fournisseur) ?? "",
      paye: t.paye === false ? "false" : "true",
      modeReglement: t.modeReglement ?? "",
      numeroPiece: t.numeroPiece ?? "",
      tauxTVA: t.tauxTVA == null ? "" : String(t.tauxTVA),
  })

  const openEdit = (t: Transaction) => {
    const initial = valeursDe(t)
    setEditForm(initial)
    editInitial.current = initial
    setEditing(t)
  }

  // « À crédit » et « payé » s'excluent : choisir l'un défait l'autre (comme à la vente d'élevage).
  const changerReglementEdite = (choix: Partial<Encaissement>) => setEditForm((f) => {
    const { paye, ...mode } = changerEncaissement({ paye: f.paye === "true", modeReglement: f.modeReglement }, choix)
    return { ...f, ...mode, ...(paye === undefined ? {} : { paye: String(paye) }) }
  })

  /**
   * Écriture corrigée ailleurs pendant que la fenêtre était ouverte : rien n'est enregistré. La fenêtre prend ses
   * valeurs du moment, montant compris, et garde ce qui a été changé ici : on confirme en le voyant.
   */
  const reprendreEdition = async (ouverte: Transaction) => {
    const lues = await lireDonnees(false)
    if (!lues) {
      toast({ variant: "destructive", title: "Écriture modifiée ailleurs", description: "Rien n’a été enregistré, et la liste n’a pas pu être relue. Votre saisie est gardée : réessayez une fois la connexion revenue." })
      return
    }
    const relue = lues.find((t) => t.source === ouverte.source && t.sourceId === ouverte.sourceId && t.corrigeable)
    if (!relue) {
      setEditing(null)
      toast({ variant: "destructive", title: "Écriture modifiée ailleurs", description: "Rien n’a été enregistré. Elle n’est plus dans cette liste : sa date ou son atelier a changé, ou elle a été supprimée." })
      return
    }
    const avant = editInitial.current, actuelles = valeursDe(relue)
    setEditForm((f) => ({ ...actuelles, ...Object.fromEntries((Object.keys(actuelles) as Array<keyof typeof editFormVide>).filter((champ) => f[champ].trim() !== avant[champ].trim()).map((champ) => [champ, f[champ]])) }))
    editInitial.current = actuelles
    setEditing(relue)
    const montant = `Son montant est ${relue.montant === ouverte.montant ? "toujours" : "maintenant"} de ${formatTransaction(relue.montant, relue)}.`
    toast({ variant: "destructive", title: "Écriture modifiée ailleurs", description: `Rien n’a été enregistré. ${montant} Vos changements sont gardés : vérifiez, puis enregistrez de nouveau.`, duration: 20_000 })
  }

  const saveEdit = async () => {
    if (!editing || isSavingEdit || saisieInvalide()) return
    const change = (champ: keyof typeof editFormVide) => editForm[champ].trim() !== editInitial.current[champ].trim()
    // Même lecture qu'à la saisie : « 1 250,00 » s'enregistrait 1 €.
    const montant = lireNombreSaisi(editForm.montant) ?? NaN
    if (change("montant") && (!Number.isFinite(montant) || montant < 0)) {
      toast({ variant: "destructive", title: "Montant invalide", description: "Saisissez un montant, par exemple 2,50." })
      return
    }
    const quantite = lireNombreSaisi(editForm.quantite)
    if (change("quantite") && quantite !== null && !(quantite > 0)) {
      toast({ variant: "destructive", title: "Quantité invalide", description: "Saisissez une quantité, par exemple 2,50, ou videz le champ." })
      return
    }
    if (!editForm.description.trim()) {
      toast({ variant: "destructive", title: "Description manquante", description: "Dites en quelques mots ce que cette écriture enregistre." })
      return
    }
    if (change("date") && Number.isNaN(new Date(editForm.date).getTime())) {
      toast({ variant: "destructive", title: "Date invalide", description: "Saisissez une date valide." })
      return
    }
    setIsSavingEdit(true)
    try {
      const body: Record<string, unknown> = { id: editing.sourceId }
      if (change("date")) body.date = new Date(editForm.date).toISOString()
      if (change("description")) body.description = editForm.description.trim()
      if (change("montant")) body.montant = montant
      // Le prix unitaire se déduit de la quantité et du total enregistrés.
      if (editing.source === "VenteManuelle" && change("quantite")) body.quantite = quantite
      if (editing.source === "VenteManuelle" && change("unite")) body.unite = editForm.unite.trim() || null
      if (change("paye")) body.paye = editForm.paye === "true"
      if (editForm.categorie) body.categorie = editForm.categorie
      if (editForm.module && change("module")) body.module = editForm.module
      if (editForm.modeReglement !== (editing.modeReglement ?? "")) body.modeReglement = editForm.modeReglement || null
      if (editForm.numeroPiece.trim() !== (editing.numeroPiece ?? "")) body.numeroPiece = editForm.numeroPiece.trim() || null
      if (editForm.tauxTVA && change("tauxTVA")) {
        const taux = parseFloat(editForm.tauxTVA.replace(",", "."))
        if (!Number.isFinite(taux) || taux < 0 || taux > 100) {
          toast({ variant: "destructive", title: "Taux de TVA invalide", description: "Saisissez un taux entre 0 et 100." })
          setIsSavingEdit(false)
          return
        }
        body.tauxTVA = taux
      }
      // Vidé, le nom part aussi : l'écran disait « corrigée » et gardait l'ancien.
      if (change("tiers")) {
        const tiers = editForm.tiers.trim() || null
        if (editing.source === "VenteManuelle") body.clientNom = tiers
        else body.fournisseurNom = tiers
      }
      if (Object.keys(body).length === 1) {
        // Rien n'a changé : pas d'appel, donc rien à réécrire.
        setEditing(null)
        return
      }
      const res = await fetch(editing.vu ? avecEtatVu(endpointFor(editing), editing.vu) : endpointFor(editing), {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      })
      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        if (data.code === CODE_FICHE_CHANGEE) return await reprendreEdition(editing)
        throw new Error(data.error || "Correction refusée")
      }
      toast({
        title: "Écriture corrigée",
        description: [
          `${formatTransaction(change("montant") ? montant : editing.montant, editing)}.`,
          change("date") && rangeeAilleurs(editForm.date, selectedYear),
        ].filter(Boolean).join(" "),
      })
      setEditing(null)
      fetchData()
    } catch (err) {
      toast({ variant: "destructive", title: "Erreur", description: err instanceof Error ? err.message : "Correction impossible" })
    } finally {
      setIsSavingEdit(false)
    }
  }

  const confirmDelete = async () => {
    if (!deleting) return
    // L'empreinte servie avec la ligne part avec la suppression : la réponse vaut pour l'écriture affichée.
    const adresse = `${endpointFor(deleting)}?id=${deleting.sourceId}`
    const res = await fetch(deleting.vu ? avecEtatVu(adresse, deleting.vu) : adresse, { method: "DELETE" })
    if (!res.ok) {
      const data = await res.json().catch(() => ({}))
      toast({ variant: "destructive", title: "Suppression refusée", description: data.error || "Erreur" })
      // Corrigée ailleurs depuis : la question se referme sur l'ancienne écriture et la liste se relit.
      if (data.code === CODE_FICHE_CHANGEE) {
        setDeleting(null)
        fetchData()
      }
      return
    }
    toast({ title: "Écriture supprimée", description: formatTransaction(deleting.montant, deleting) })
    setDeleting(null)
    fetchData()
  }

  const openSuivi = (t: Transaction) => {
    if (!t.ecriture) return
    setSuiviPaye(t.paye === true)
    const valeurs = t.ecriture.suivi
    setSuiviForm(
      Object.fromEntries(CHAMPS_DE_SUIVI_SAISIS_VENTE.map((c) => [c, valeurs[c] ?? ""])) as Record<ChampSuiviVente, string>,
    )
    setErreurSuivi(null)
    setSuivant(t)
  }

  const changerSuivi = (champ: ChampSuiviVente, valeur: string) => {
    // Un message d'erreur appartient à un essai : il s'efface à la modification.
    setErreurSuivi(null)
    setSuiviForm((prev) => ({ ...prev, [champ]: valeur }))
  }

  const changerReglementSuivi = (choix: Partial<Encaissement>) => {
    const { paye, modeReglement } = changerEncaissement({ paye: suiviPaye, modeReglement: suiviForm.modeReglement }, choix)
    setErreurSuivi(null)
    if (paye !== undefined) setSuiviPaye(paye)
    if (modeReglement !== undefined) setSuiviForm((prev) => ({ ...prev, modeReglement }))
  }

  const saveSuivi = async () => {
    if (!suivant?.ecriture || isSavingSuivi) return
    // Seuls les champs modifiés partent : une valeur stockée hors de la liste
    // des modes (ancienne saisie) n'est pas renvoyée telle qu'affichée.
    const body: Record<string, unknown> = { id: suivant.ecriture.id }
    for (const champ of CHAMPS_DE_SUIVI_SAISIS_VENTE) {
      const saisi = suiviForm[champ].trim()
      if (saisi !== (suivant.ecriture.suivi[champ] ?? "")) body[champ] = saisi || null
    }
    if (peutPointer(suivant) && suiviPaye !== suivant.paye) body.paye = suiviPaye
    if (Object.keys(body).length === 1) {
      setSuivant(null)
      return
    }
    setIsSavingSuivi(true)
    setErreurSuivi(null)
    try {
      const adresse = suivant.comptable === true ? "/api/comptabilite/depenses-manuelles" : "/api/comptabilite/ventes-manuelles"
      const res = await fetch(suivant.ecriture.vu ? avecEtatVu(adresse, suivant.ecriture.vu) : adresse, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      })
      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        if (data.code === CODE_FICHE_CHANGEE) {
          // Montant changé à la source pendant que la fenêtre était ouverte : elle le montre, et garde ce qui y est saisi.
          const ouverte = suivant, relue = (await lireDonnees(false))?.find((t) => t.source === ouverte.source && t.sourceId === ouverte.sourceId && t.ecriture)
          if (relue) setSuivant(relue)
          setErreurSuivi(relue
            ? `Cette écriture a été modifiée ailleurs : rien n’a été enregistré. Son montant est ${relue.montant === ouverte.montant ? "toujours" : "maintenant"} de ${formatTransaction(relue.montant, relue)}. Votre saisie est gardée : vérifiez, puis enregistrez de nouveau.`
            : "Cette écriture a été modifiée ailleurs : rien n’a été enregistré. Fermez cette fenêtre et relisez la liste.")
          return
        }
        const champsInvalides = data?.details?.fieldErrors as Record<string, string[]> | undefined
        const premier = champsInvalides ? Object.keys(champsInvalides)[0] : undefined
        setErreurSuivi(
          premier
            ? `Données invalides — ${LIBELLE_CHAMP_SUIVI[premier as ChampSuiviVente] ?? premier} : ${champsInvalides?.[premier]?.[0] ?? "valeur refusée"}`
            : data.error || "Enregistrement refusé",
        )
        return
      }
      toast({ title: "Règlement et pièce enregistrés", description: suivant.description })
      setSuivant(null)
      fetchData()
    } catch (err) {
      setErreurSuivi(err instanceof Error ? err.message : "Enregistrement impossible")
    } finally {
      setIsSavingSuivi(false)
    }
  }

  /** Cellule d'actions : corriger/supprimer, suivi d'une ligne dérivée, ou dire où corriger. */
  const anciennesActions = (t: Transaction) =>
    t.corrigeable ? (
      <div className="flex justify-end gap-1">
        <Button variant="ghost" size="sm" className="h-8 w-8 p-0" title="Corriger cette écriture" onClick={() => openEdit(t)}>
          <Pencil className="h-4 w-4" />
        </Button>
        <Button variant="ghost" size="sm" className="h-8 w-8 p-0 text-red-600 hover:bg-red-100 hover:text-red-700" title="Supprimer cette écriture" onClick={() => setDeleting(t)}>
          <Trash2 className="h-4 w-4" />
        </Button>
      </div>
    ) : t.ecriture ? (
      <div className="flex flex-col items-end gap-0.5">
        <Button
          variant="outline"
          size="sm"
          className="h-8"
          title="Suivre le règlement, le numéro de pièce et les notes"
          onClick={() => openSuivi(t)}
        >
          <FileText className="h-4 w-4 mr-1" />
          Règlement et pièce
        </Button>
        <span className="text-[11px] text-muted-foreground text-right">
          Générée · montant et date : {ECRAN_SOURCE[t.source] ?? "sa source"}
        </span>
      </div>
    ) : t.facture ? (
      <span className="text-xs text-muted-foreground" title="Une vente facturée se règle sur sa facture.">
        Facturée ·{" "}
        <a
          href={`/api/comptabilite/factures/${t.facture.id}/pdf`}
          target="_blank"
          rel="noopener noreferrer"
          className="underline"
          title={`Ouvrir la facture ${t.facture.numero}`}
        >
          {t.facture.numero}
        </a>
        {" "}: règlement dans <Link href={`/comptabilite/factures?id=${t.facture.id}`} className="underline">Factures</Link>
      </span>
    ) : t.sourceAbsente ? (
      <span className="text-xs text-muted-foreground" title="Écriture générée par Gleba dont l'élément d'origine a été supprimé ou est daté d'un autre exercice. Elle reste comptée dans cet exercice.">
        Générée · sans source sur cet exercice
      </span>
    ) : (
      <span className="text-xs text-muted-foreground" title={`Écriture générée par Gleba : corrigez ${ECRAN_SOURCE[t.source] ?? "sa source"}.`}>
        Générée · corriger {ECRAN_SOURCE[t.source] ?? "sa source"}
      </span>
    )


  // Les raccourcis et résultats de recherche peuvent ouvrir directement la
  // saisie voulue. L'URL reste synchronisée aussi lors des clics dans la page.
  React.useEffect(() => {
    setActiveTab(isTransactionTab(requestedTab) ? requestedTab : "revenus")
    if (isManualTransactionType(requestedType)) {
      setFormType(requestedType)
      setFormData((prev) => categorieDeLAutreSens(prev.categorie, requestedType) ? { ...prev, categorie: "" } : prev)
    }
    setSelectedModule(isTransactionModule(requestedModule) ? requestedModule : "all")
  }, [requestedTab, requestedType, requestedModule])

  const cellulActions = (t: Transaction, nature: 'vente' | 'depense') => {
    const cible = cibleReglementLigne(t, nature)
    return <div className="flex flex-wrap items-center justify-end gap-2">
      {t.pjUrl && (
        <a
          href={t.pjUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="text-sm text-blue-700 underline underline-offset-2 hover:text-blue-900"
          aria-label={`Ouvrir le justificatif de « ${t.description} »`}
        >
          Justificatif
        </a>
      )}
      {cible && t.montant > 0 && <ReglementsDialog type={cible.type} id={cible.id} onChange={relireApresReglement} />}
      {nature === 'depense' && t.corrigeable && t.comptable !== false && t.montant > 0 && <RepartirCharge depenseId={t.sourceId} partagee={!!t.ateliers} onChange={relireApresReglement} />}
      {anciennesActions(t)}
    </div>
  }


  const handleTabChange = React.useCallback((value: string) => {
    if (!isTransactionTab(value)) return
    setActiveTab(value)
    const params = new URLSearchParams(searchQuery)
    params.set("tab", value)
    if (value !== "saisie") params.delete("type")
    if (value !== "depenses") params.delete("taux")
    router.replace(`/comptabilite/transactions?${params.toString()}`, { scroll: false })
  }, [router, searchQuery])

  // TICKETS cmsog6ddw / cmsogfefz — même motif URL que handleTabChange :
  // chaque changement de filtre module est reflété dans l'URL (en préservant
  // tab/type déjà présents dans searchQuery). "all" retire le paramètre.
  const handleModuleChange = React.useCallback((value: string) => {
    if (!isTransactionModule(value)) return
    setSelectedModule(value)
    const params = new URLSearchParams(searchQuery)
    if (value === "all") params.delete("module")
    else params.set("module", value)
    const qs = params.toString()
    router.replace(qs ? `/comptabilite/transactions?${qs}` : "/comptabilite/transactions", { scroll: false })
  }, [router, searchQuery])

  const voirToutesDepenses = () => {
    const params = new URLSearchParams(searchQuery)
    params.delete("taux")
    router.replace(`/comptabilite/transactions?${params.toString()}`, { scroll: false })
  }

  const handleFormTypeChange = React.useCallback((value: ManualTransactionType) => {
    setFormType(value)
    // La catégorie de l'autre sens ne figure plus dans la liste : la garder en
    // mémoire enregistrait une dépense sous une catégorie de vente masquée (D290).
    setFormData((prev) => categorieDeLAutreSens(prev.categorie, value) ? { ...prev, categorie: "" } : prev)
    const params = new URLSearchParams(searchQuery)
    params.set("tab", "saisie")
    params.set("type", value)
    router.replace(`/comptabilite/transactions?${params.toString()}`, { scroll: false })
  }, [router, searchQuery])

  // DEV1 #3 — Synchroniser le journal par défaut avec le type d'opération.
  React.useEffect(() => {
    setFormData((prev) => {
      const defaultJournal = journalParDefaut(formType)
      // Ne change que si l'utilisateur n'a pas explicitement choisi autre chose
      // (un journal vide n'est pas un choix).
      if (prev.journal !== defaultJournal && (prev.journal === "VE" || prev.journal === "AC" || prev.journal === "")) {
        return { ...prev, journal: defaultJournal }
      }
      return prev
    })
  }, [formType])

  // QA cmsqltuok / cmsqm3cry — même SSOT d'exercices que le dashboard et les
  // rapports, avec lesquels cet écran partage la clé `gleba_compta_year`.
  const years = getAvailableYears()

  const demandeDonnees = React.useRef(0)
  // `squelette` à faux : relecture après un règlement (D374). Le tableau reste
  // monté, donc la fenêtre des règlements ouverte dans sa ligne aussi, et
  // l'utilisateur relit le versement et le reste à payer qu'elle vient de recharger.
  /** Rend les lignes lues ; `undefined` si une liste n'a pas été lue, ou si une autre lecture a pris la suite. */
  const lireDonnees = React.useCallback(async (squelette: boolean): Promise<Transaction[] | undefined> => {
    const numero = ++demandeDonnees.current
    if (squelette) setIsLoading(true)
    const params = new URLSearchParams({ year: selectedYear.toString() })
    if (selectedModule && selectedModule !== 'all') params.set('module', selectedModule)

    // `null` : lecture refusée ou coupée, à distinguer d'une liste vide.
    const lire = (url: string) => fetch(url).then((r) => (r.ok ? r.json() : null)).catch(() => null)
    // Les trois corps sont lus avant toute écriture d'état, puis écartés si
    // un autre exercice ou un autre module a été demandé entre-temps (D207).
    const [revenusLus, depensesLues, sourcesLues] = await Promise.all([
      // Tout l'exercice, comme l'export des Rapports : à 200 lignes par défaut,
      // les plus anciennes écritures manquaient sous des cartes de total qui
      // les comptent (FB-7C4K9D). L'affichage reste progressif.
      lire(`/api/comptabilite/revenus?${params}&limit=5000`),
      lire(`/api/comptabilite/depenses?${params}&limit=5000`),
      // Même exercice et même atelier que les deux listes (D231).
      lire(`/api/comptabilite/sources?${params}`),
    ])
    if (numero !== demandeDonnees.current) return undefined
    // Une liste non lue se vide et le dit : ni « aucun revenu », ni les lignes
    // de l'exercice précédent. Après un règlement, la liste affichée reste.
    if (revenusLus || squelette) {
      setRevenus(revenusLus?.data ?? [])
      setStatsRevenus(revenusLus?.stats ?? null)
    }
    if (depensesLues || squelette) {
      setDepenses(depensesLues?.data ?? [])
      setStatsDepenses(depensesLues?.stats ?? null)
    }
    if (sourcesLues || squelette) setSourcesBreakdown(sourcesLues?.sources ?? [])
    setNonLus((avant) => ({
      revenus: !revenusLus && (squelette || avant.revenus),
      depenses: !depensesLues && (squelette || avant.depenses),
      sources: !sourcesLues && (squelette || avant.sources),
    }))
    if (!revenusLus || !depensesLues || !sourcesLues) {
      toast({ variant: "destructive", title: "Erreur", description: "Impossible de charger toutes les données" })
    }
    setIsLoading(false)
    return revenusLus && depensesLues ? [...revenusLus.data, ...depensesLues.data] : undefined
  }, [selectedYear, selectedModule, toast])
  const fetchData = React.useCallback(() => lireDonnees(true), [lireDonnees])
  const relireApresReglement = React.useCallback(() => { void lireDonnees(false) }, [lireDonnees])

  // QA cmsoamukd — pas de fetch avant l'hydratation de l'année persistée.
  React.useEffect(() => {
    if (yearHydrated) fetchData()
  }, [yearHydrated, fetchData])

  // DEV1 #3 — Upload PJ (PDF / JPG / PNG, max 10 Mo, Art. L102 B LPF).
  const handlePjUpload = async (file: File) => {
    setPjUploading(true)
    try {
      const fd = new FormData()
      fd.append("file", file)
      const res = await fetch("/api/upload/justificatif", { method: "POST", body: fd })
      if (!res.ok) {
        const err = await res.json().catch(() => ({}))
        throw new Error(err.error || "Échec de l'upload")
      }
      const data = await res.json()
      setFormData((prev) => ({ ...prev, pjUrl: data.url, pjFilename: data.filename }))
      toast({ title: "Pièce justificative jointe", description: data.filename })
    } catch (err) {
      toast({
        variant: "destructive",
        title: "Erreur upload PJ",
        description: err instanceof Error ? err.message : "Inconnue",
      })
    } finally {
      setPjUploading(false)
    }
  }

  // DEV1 #3 — Compte PCA dérivé pour affichage temps réel sous le sélecteur.
  const comptePCADerivé = React.useMemo(() => {
    if (!formData.categorie) return null
    return formType === "vente"
      ? compteVente(formData.categorie)
      : compteAchat(formData.categorie)
  }, [formType, formData.categorie])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()

    if (!formData.categorie) {
      toast({
        variant: "destructive",
        title: "Catégorie requise",
        description: "Veuillez choisir une catégorie avant d'enregistrer.",
      })
      return
    }

    // Montant et quantité lus par le parseur commun : « 2,50 » vaut 2,5 (D72).
    const montantLu = lireNombreSaisi(formData.montant)
    const quantiteLue = lireNombreSaisi(formData.quantite)
    if (montantLu !== null && montantLu < 0) {
      toast({ variant: "destructive", title: "Montant négatif", description: "Un montant se saisit en positif. Pour annuler une vente, émettez un avoir ou supprimez l'écriture." })
      return
    }
    if (quantiteLue !== null && quantiteLue < 0) {
      toast({ variant: "destructive", title: "Quantité négative", description: "Saisissez une quantité positive." })
      return
    }
    if (montantLu === null || !Number.isFinite(montantLu)) {
      toast({ variant: "destructive", title: "Montant invalide", description: "Saisissez un montant, par exemple 2,50." })
      return
    }
    if (quantiteLue !== null && !Number.isFinite(quantiteLue)) {
      toast({ variant: "destructive", title: "Quantité invalide", description: "Saisissez un nombre, par exemple 2,5." })
      return
    }

    const endpoint = formType === "vente"
      ? "/api/comptabilite/ventes-manuelles"
      : "/api/comptabilite/depenses-manuelles"

    const tauxTVA = parseFloat(formData.tauxTVA) || 0

    const commonExtras = {
      tauxTVA,
      journal: formData.journal || journalParDefaut(formType),
      modeReglement: formData.modeReglement || null,
      numeroPiece: formData.numeroPiece || null,
      pjUrl: formData.pjUrl || null,
    }

    const body = formType === "vente" ? {
      date: formData.date,
      categorie: formData.categorie,
      description: formData.description,
      quantite: quantiteLue,
      unite: formData.unite || null,
      prixUnitaire: lireNombreSaisi(formData.prixUnitaire),
      montant: montantLu,
      clientNom: formData.client || null,
      module: formData.module,
      paye: formData.paye,
      ...commonExtras,
    } : {
      date: formData.date,
      categorie: formData.categorie,
      description: formData.description,
      montant: montantLu,
      fournisseurNom: formData.fournisseur || null,
      module: formData.module,
      paye: formData.paye,
      ...commonExtras,
    }

    if (isSubmitting) return
    setIsSubmitting(true)
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      })
      // Une passerelle qui répond à la place du serveur ne dit pas si la transaction est enregistrée.
      if (STATUTS_SANS_VERDICT.includes(res.status)) throw new TypeError("Réponse de passerelle")

      if (res.ok) {
        toast({
          title: "Enregistré",
          description: [`${formType === "vente" ? "Vente" : "Dépense"} ajoutée.`, rangeeAilleurs(formData.date, selectedYear)].filter(Boolean).join(" "),
        })
        dateChoisie.current = false
        setFormData({
          date: todayLocalISO(),
          categorie: "",
          description: "",
          quantite: "",
          unite: "",
          prixUnitaire: "",
          montant: "",
          client: "",
          fournisseur: "",
          module: "potager",
          paye: true,
          tauxTVA: "5.5",
          journal: journalParDefaut(formType),
          modeReglement: "",
          numeroPiece: "",
          pjUrl: "",
          pjFilename: "",
        })
        fetchData()
      } else {
        const data = await res.json().catch(() => ({}))
        throw new Error(data.error || `Erreur ${res.status}`)
      }
    } catch (err) {
      // Réponse non reçue : la transaction est peut-être enregistrée. Ressaisie après rechargement, le même
      // achat inscrivait deux dettes et deux charges (fiche du 2026-12-31). La liste se relit derrière la saisie.
      const sansReponse = envoiIncertain(err)
      toast({
        variant: "destructive",
        title: sansReponse ? "Réponse non reçue" : "Erreur",
        description: sansReponse
          ? `La ${formType === "vente" ? "vente" : "dépense"} est peut-être enregistrée : la liste se relit, vérifiez-la (et son numéro de pièce) avant de recommencer. Un nouvel essai avec les mêmes valeurs ne sera pas compté deux fois sans vous le demander, même après avoir rechargé la page.`
          : err instanceof Error ? err.message : "Impossible d'enregistrer",
        ...(sansReponse ? { duration: 30_000 } : {}),
      })
      if (sansReponse) fetchData()
    } finally {
      setIsSubmitting(false)
    }
  }

  // Part des revenus et des dépenses qu'aucun atelier ne porte, quelle que soit la devise.
  const revenusSansAtelier = (statsRevenus?.parDevise ?? [{ parModule: statsRevenus?.parModule }]).some(g => g.parModule?.autre)
  const depensesSansAtelier = (statsDepenses?.parDevise ?? [{ parModule: statsDepenses?.parModule }]).some(g => g.parModule?.autre)

  return (
    <div className="min-h-screen bg-slate-50 aurora-bg-subtle">
      <div className="fixed inset-0 dot-grid opacity-40 pointer-events-none" aria-hidden="true" />
      <header className="border-b border-b-2 border-b-blue-500 bg-white/80 backdrop-blur-sm sticky top-0 z-50">
        {/* QA cmsqlx0t7 — à 375 px l'en-tête dépassait 600 px de large :
            les filtres Année/Module sortaient de l'écran. flex-wrap au lieu
            d'une seule ligne rigide. */}
        <div className="container mx-auto px-4 py-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-4 min-w-0">
            <Link href="/comptabilite"><Button variant="ghost" size="sm"><ArrowLeft className="h-4 w-4 mr-2" />Comptabilité</Button></Link>
            <div className="flex items-center gap-2 min-w-0">
              <Receipt className="h-6 w-6 text-blue-600 shrink-0" />
              <h1 className="text-xl font-bold truncate">Transactions</h1>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Select value={selectedYear.toString()} onValueChange={(v) => setSelectedYear(parseInt(v))}>
              <SelectTrigger className="w-[100px]"><SelectValue /></SelectTrigger>
              <SelectContent>
                {years.map(y => <SelectItem key={y} value={y.toString()}>{y}</SelectItem>)}
              </SelectContent>
            </Select>
            <Select value={selectedModule} onValueChange={handleModuleChange}>
              <SelectTrigger className="w-[130px]">
                <Filter className="h-4 w-4 mr-2" />
                <SelectValue placeholder="Tous" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Tous</SelectItem>
                <SelectItem value="potager">Maraîchage</SelectItem>
                <SelectItem value="verger">Verger</SelectItem>
                <SelectItem value="elevage">Élevage</SelectItem>
                <SelectItem value="boutique">Boutique</SelectItem>
                <SelectItem value="autre">Autre</SelectItem>
              </SelectContent>
            </Select>
            <Button variant="outline" size="sm" onClick={fetchData} aria-label="Actualiser" title="Actualiser"><RefreshCw className="h-4 w-4" /></Button>
          </div>
        </div>
      </header>

      {/* QA cmsw9fo4j — pb-24 : le bouton feedback flottant recouvrait
          « Enregistrer la vente » en bas du formulaire de saisie à 375 px.
          Même pattern que /maraichage/recoltes/saisie (QA cmsbu4f00). */}
      <div className="container mx-auto px-4 py-6 pb-24">
        <Tabs value={activeTab} onValueChange={handleTabChange}>
          <TabsList className="mb-6">
            <TabsTrigger value="revenus" className="flex items-center gap-2">
              <TrendingUp className="h-4 w-4" />
              Revenus
            </TabsTrigger>
            <TabsTrigger value="depenses" className="flex items-center gap-2">
              <TrendingDown className="h-4 w-4" />
              Dépenses
            </TabsTrigger>
            <TabsTrigger value="saisie" className="flex items-center gap-2">
              <Plus className="h-4 w-4" />
              Saisie
            </TabsTrigger>
          </TabsList>

          {/* Onglet Revenus */}
          <TabsContent value="revenus">
            {/* Card "Source de vérité" - explique d'où viennent les chiffres */}
            <Card className="mb-6 border-blue-200 bg-blue-50/40">
              <CardHeader className="py-4">
                {/* Un vrai bouton : le détail était inaccessible au clavier (D232). */}
                <button
                  type="button"
                  onClick={() => setSourcesOpen(o => !o)}
                  aria-expanded={sourcesOpen}
                  aria-controls="sources-revenus-detail"
                  className="flex w-full items-center justify-between gap-2 rounded-md text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                >
                  <span className="flex items-center gap-2">
                    <Info aria-hidden="true" className="h-5 w-5 text-blue-600" />
                    <CardTitle className="text-base">D&apos;où viennent ces chiffres ?</CardTitle>
                  </span>
                  {sourcesOpen ? (
                    <ChevronUp aria-hidden="true" className="h-4 w-4 text-muted-foreground" />
                  ) : (
                    <ChevronDown aria-hidden="true" className="h-4 w-4 text-muted-foreground" />
                  )}
                </button>
              </CardHeader>
              {sourcesOpen && (
                <CardContent id="sources-revenus-detail" className="space-y-4 text-sm">
                  <p className="text-muted-foreground">
                    Ce total agrège toutes vos ventes, qu&apos;elles proviennent du potager,
                    du verger, de l&apos;élevage, de la boutique en ligne ou de saisies manuelles.
                  </p>

                  <div className="grid gap-2 md:grid-cols-2">
                    <div className="flex items-start gap-2">
                      <Sprout className="h-4 w-4 text-green-600 mt-0.5 flex-shrink-0" />
                      <span><strong>Potager</strong> — récoltes au statut « vendu » (avec prix renseigné).</span>
                    </div>
                    <div className="flex items-start gap-2">
                      <TreeDeciduous className="h-4 w-4 text-lime-600 mt-0.5 flex-shrink-0" />
                      <span><strong>Verger (fruits)</strong> — récoltes d&apos;arbres au statut « vendu ».</span>
                    </div>
                    <div className="flex items-start gap-2">
                      <TreeDeciduous className="h-4 w-4 text-amber-800 mt-0.5 flex-shrink-0" />
                      <span><strong>Verger (bois)</strong> — productions de bois avec destination « vente ».</span>
                    </div>
                    <div className="flex items-start gap-2">
                      <Bird className="h-4 w-4 text-amber-600 mt-0.5 flex-shrink-0" />
                      <span><strong>Élevage (produits)</strong> — œufs, lait, animaux vivants…</span>
                    </div>
                    <div className="flex items-start gap-2">
                      <Bird className="h-4 w-4 text-red-600 mt-0.5 flex-shrink-0" />
                      <span><strong>Élevage (viande)</strong> — abattages avec destination « vente ».</span>
                    </div>
                    <div className="flex items-start gap-2">
                      <Store className="h-4 w-4 text-teal-600 mt-0.5 flex-shrink-0" />
                      <span><strong>Boutique en ligne</strong> — commandes payées ou livrées.</span>
                    </div>
                    <div className="flex items-start gap-2 md:col-span-2">
                      <Receipt className="h-4 w-4 text-blue-600 mt-0.5 flex-shrink-0" />
                      <span><strong>Saisies manuelles</strong> — ventes ajoutées via l&apos;onglet Saisie (hors automatiques).</span>
                    </div>
                  </div>

                  <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-amber-900 text-xs">
                    Une commande boutique apparaît ici <strong>dès que son paiement est confirmé,
                    ou à défaut quand elle est « livrée »</strong>. Avant cela, elle est visible dans{' '}
                    <Link href="/boutique" className="underline font-medium">
                      /boutique → Commandes
                    </Link>
                    .
                  </div>

                  {/* Mini tableau de réconciliation */}
                  <div>
                    <p className="font-medium mb-2">Détail par source ({selectedYear})</p>
                    <div className="overflow-x-auto border rounded-md bg-white">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Module</TableHead>
                            <TableHead>Source</TableHead>
                            <TableHead className="text-right">Nb</TableHead>
                            <TableHead className="text-right">Montant</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {sourcesBreakdown.map((s) => (
                            <TableRow key={`${s.module}-${s.source}`}>
                              <TableCell>
                                <div className="flex items-center gap-1.5">
                                  {MODULE_ICONS[s.module] || MODULE_ICONS.autre}
                                  <span className="capitalize text-xs">{moduleLabel(s.module)}</span>
                                </div>
                              </TableCell>
                              <TableCell className="text-xs">{s.label}</TableCell>
                              <TableCell className="text-right text-xs">{s.count}</TableCell>
                              <TableCell className="text-right font-semibold">
                                {formatSource(s)}
                              </TableCell>
                            </TableRow>
                          ))}
                          {sourcesBreakdown.length === 0 && (
                            <TableRow>
                              <TableCell colSpan={4} className="text-center py-4 text-muted-foreground text-xs">
                                {nonLus.sources ? "Impossible de charger ce détail. Actualisez la page." : "Aucune donnée pour cette année"}
                              </TableCell>
                            </TableRow>
                          )}
                          {sourcesBreakdown.length > 0 && (
                            <TableRow className="bg-slate-50 font-semibold">
                              <TableCell colSpan={2}>Total</TableCell>
                              {/* Une pièce partagée entre deux ateliers a une ligne pour chacun : elle ne compte qu'une fois ici. */}
                              <TableCell className="text-right">
                                {statsRevenus?.count ?? sourcesBreakdown.reduce((s, x) => s + x.count, 0)}
                              </TableCell>
                              <TableCell className="text-right text-blue-700">
                                {totauxSources()}
                              </TableCell>
                            </TableRow>
                          )}
                        </TableBody>
                      </Table>
                    </div>
                  </div>
                </CardContent>
              )}
            </Card>

            {statsRevenus && (
              <div className={`grid grid-cols-2 gap-3 md:gap-4 max-md:[&>*>*]:px-3 max-md:[&>*>*:first-child]:pt-3 max-md:[&>*>*:last-child]:pb-3 max-md:[&_.text-2xl]:text-xl ${revenusSansAtelier ? 'md:grid-cols-6' : 'max-md:[&>*:first-child]:col-span-2 md:grid-cols-5'} mb-6`}>
                <Card className="bg-gradient-to-br from-blue-500 to-blue-600 text-white">
                  <CardHeader className="pb-2"><CardTitle className="text-sm text-blue-100">Total</CardTitle></CardHeader>
                  <CardContent><p className="text-2xl font-bold">{totauxRevenus(g => g.total)}</p></CardContent>
                </Card>
                <Card>
                  <CardHeader className="pb-2"><CardTitle className="text-sm text-muted-foreground">Maraîchage</CardTitle></CardHeader>
                  <CardContent><p className="text-xl font-bold text-green-600">{totauxRevenus(g => g.parModule?.potager || 0)}</p></CardContent>
                </Card>
                <Card>
                  <CardHeader className="pb-2"><CardTitle className="text-sm text-muted-foreground">Verger</CardTitle></CardHeader>
                  <CardContent><p className="text-xl font-bold text-lime-600">{totauxRevenus(g => g.parModule?.verger || 0)}</p></CardContent>
                </Card>
                <Card>
                  <CardHeader className="pb-2"><CardTitle className="text-sm text-muted-foreground">Élevage</CardTitle></CardHeader>
                  <CardContent><p className="text-xl font-bold text-amber-600">{totauxRevenus(g => g.parModule?.elevage || 0)}</p></CardContent>
                </Card>
                {/* FB-K0MBA3 : ce qui ne revient à aucun atelier se voit, au lieu
                    de manquer entre le total et les cartes d'atelier. */}
                {revenusSansAtelier && (
                  <Card>
                    <CardHeader className="pb-2"><CardTitle className="text-sm text-muted-foreground">Autre</CardTitle></CardHeader>
                    <CardContent><p className="text-xl font-bold text-blue-600">{totauxRevenus(g => g.parModule?.autre || 0)}</p><p className="text-xs text-muted-foreground">sans atelier</p></CardContent>
                  </Card>
                )}
                {/* Bug feedback cmpkyeynq — Card Boutique manquait : Total ≠ somme
                    des modules visibles. Pour la démo Marie Dubois/Jean Bertin…,
                    389 € de revenus boutique n'apparaissaient nulle part. */}
                <Card>
                  <CardHeader className="pb-2"><CardTitle className="text-sm text-muted-foreground">Boutique</CardTitle></CardHeader>
                  <CardContent><p className="text-xl font-bold text-teal-600">{totauxRevenus(g => g.boutique || 0)}</p><p className="text-xs text-muted-foreground">déjà comptée dans les autres cartes</p></CardContent>
                </Card>
              </div>
            )}
            <Card>
              <CardHeader><CardTitle>Revenus{nonLus.revenus ? "" : ` (${revenus.length})`}</CardTitle></CardHeader>
              <CardContent className="p-0">
                {isLoading ? (
                  <div className="p-8 space-y-4">{[...Array(5)].map((_, i) => <Skeleton key={i} className="h-12 w-full" />)}</div>
                ) : nonLus.revenus ? (
                  <p role="alert" className="p-8 text-center text-red-700">Impossible de charger les revenus. Actualisez la page.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Date</TableHead>
                          <TableHead>Module</TableHead>
                          <TableHead>Description</TableHead>
                          <TableHead className="text-right">Montant</TableHead>
                          <TableHead>Client</TableHead>
                          <TableHead>Mode de règlement</TableHead>
                          <TableHead>Statut</TableHead>
                          <TableHead className="text-right">Actions</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {revenusAffiches.visibles.map((r) => (
                          <TableRow key={r.id}>
                            <TableCell className="whitespace-nowrap">{formatJourPiece(r.date)}</TableCell>
                            <TableCell>
                              {(r.ateliers ?? [{ module: r.module, montant: r.montant }]).map((a) => (
                                <div key={a.module} className="flex items-center gap-1">
                                  {MODULE_ICONS[a.module]}
                                  <span className="capitalize text-sm">{moduleLabel(a.module)}</span>
                                  {r.ateliers && <span className="whitespace-nowrap text-xs text-muted-foreground">{formatTransaction(a.montant, r)}</span>}
                                </div>
                              ))}
                            </TableCell>
                            <TableCell className="max-w-[250px] truncate">{r.description}</TableCell>
                            <TableCell className="text-right font-bold text-green-600">
                              {formatTransaction(r.montantAtelier ?? r.montant, r)}
                              {r.montantAtelier != null && <p className="whitespace-nowrap text-xs font-normal text-muted-foreground">sur {formatTransaction(r.montant, r)}</p>}
                              {/* Bug cmp8skoaa (Marc 2026-05-16) — badge sur les
                                  transactions à 0 € marquées Payé : héritées de
                                  l'ancienne saisie permissive (bug 13). */}
                              {r.montant === 0 && r.paye === true && (
                                <span
                                  className="ml-1 inline-block text-amber-600"
                                  title={`Transaction à ${formatTransaction(0, r)} marquée Payé — à vérifier (saisie probablement incomplète)`}
                                >
                                  ⚠
                                </span>
                              )}
                            </TableCell>
                            <TableCell>{r.client || '-'}</TableCell>
                            <TableCell className="whitespace-nowrap">{r.modeReglement || r.ecriture?.suivi.modeReglement || 'Non renseigné'}</TableCell>
                            <TableCell>
                              {r.facture ? <Badge variant="outline">Facturée</Badge> : r.annulee ? <Badge variant="outline">{r.montant < 0 ? 'Annulation' : (r.montantRegle ?? 0) > 0 ? 'Annulée · à rembourser' : 'Annulée'}</Badge> : r.montantRegle != null && r.montantRegle > 0 && (r.resteAPayer ?? 0) > 0 ? <Badge className="bg-amber-100 text-amber-800">Partiel · reste {formatTransaction(r.resteAPayer!, r)}</Badge> : r.paye === null ? (
                                <Badge variant="outline">Non suivi</Badge>
                              ) : r.paye ? (
                                <><Badge className="bg-green-100 text-green-800">{r.montantRegle == null ? 'Déclaré encaissé' : 'Encaissé'}</Badge>{r.montantRegle == null && r.montant > 0 && <p className="mt-1 text-xs text-muted-foreground">Pointage sans détail. À vérifier dans Règlements.</p>}</>
                              ) : (
                                <Badge className="bg-orange-100 text-orange-800">À encaisser</Badge>
                              )}
                            </TableCell>
                            <TableCell className="text-right">{cellulActions(r, 'vente')}</TableCell>
                          </TableRow>
                        ))}
                        {revenus.length === 0 && (
                          <TableRow><TableCell colSpan={8} className="text-center py-8 text-muted-foreground">Aucun revenu</TableCell></TableRow>
                        )}
                      </TableBody>
                    </Table>
                    <AfficherPlus {...revenusAffiches} nom="revenus" />
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>

          {/* Onglet Dépenses */}
          <TabsContent value="depenses">
            {statsDepenses && (
              <div className={`grid grid-cols-2 gap-3 md:gap-4 max-md:[&>*>*]:px-3 max-md:[&>*>*:first-child]:pt-3 max-md:[&>*>*:last-child]:pb-3 max-md:[&_.text-2xl]:text-xl ${depensesSansAtelier ? 'md:grid-cols-6' : 'max-md:[&>*:first-child]:col-span-2 md:grid-cols-5'} mb-6`}>
                <Card className="bg-gradient-to-br from-red-500 to-red-600 text-white">
                  <CardHeader className="pb-2"><CardTitle className="text-sm text-red-100">Total comptable</CardTitle></CardHeader>
                  <CardContent><p className="text-2xl font-bold">{totauxDepenses(g => g.total)}</p></CardContent>
                </Card>
                <Card>
                  <CardHeader className="pb-2"><CardTitle className="text-sm text-muted-foreground">Coûts analytiques</CardTitle></CardHeader>
                  <CardContent>
                    <p className="text-xl font-bold text-amber-600">{totauxDepenses(g => g.totalAnalytique || 0)}</p>
                    <p className="text-xs text-muted-foreground">Non cumulés au total comptable</p>
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="pb-2"><CardTitle className="text-sm text-muted-foreground">Maraîchage</CardTitle></CardHeader>
                  <CardContent><p className="text-xl font-bold text-red-600">{totauxDepenses(g => g.parModule?.potager || 0)}</p></CardContent>
                </Card>
                <Card>
                  <CardHeader className="pb-2"><CardTitle className="text-sm text-muted-foreground">Verger</CardTitle></CardHeader>
                  <CardContent><p className="text-xl font-bold text-red-600">{totauxDepenses(g => g.parModule?.verger || 0)}</p></CardContent>
                </Card>
                <Card>
                  <CardHeader className="pb-2"><CardTitle className="text-sm text-muted-foreground">Élevage</CardTitle></CardHeader>
                  <CardContent><p className="text-xl font-bold text-red-600">{totauxDepenses(g => g.parModule?.elevage || 0)}</p></CardContent>
                </Card>
                {depensesSansAtelier && (
                  <Card>
                    <CardHeader className="pb-2"><CardTitle className="text-sm text-muted-foreground">Autre</CardTitle></CardHeader>
                    <CardContent><p className="text-xl font-bold text-red-600">{totauxDepenses(g => g.parModule?.autre || 0)}</p><p className="text-xs text-muted-foreground">sans atelier</p></CardContent>
                  </Card>
                )}
              </div>
            )}
            <Card>
              <CardHeader>
                <CardTitle>{tauxSupposes ? "Dépenses au taux de TVA supposé" : "Dépenses"}{nonLus.depenses ? "" : ` (${depensesListees.length})`}</CardTitle>
                {tauxSupposes && (
                  <p className="text-sm text-muted-foreground">
                    Comparez chaque ligne avec sa facture d’achat.{" "}
                    <button type="button" className="underline underline-offset-2" onClick={voirToutesDepenses}>Voir toutes les dépenses</button>
                  </p>
                )}
              </CardHeader>
              <CardContent className="p-0">
                {isLoading ? (
                  <div className="p-8 space-y-4">{[...Array(5)].map((_, i) => <Skeleton key={i} className="h-12 w-full" />)}</div>
                ) : nonLus.depenses ? (
                  <p role="alert" className="p-8 text-center text-red-700">Impossible de charger les dépenses. Actualisez la page.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Date</TableHead>
                          <TableHead>Module</TableHead>
                          <TableHead>Description</TableHead>
                          <TableHead className="text-right">Montant</TableHead>
                          <TableHead>Fournisseur</TableHead>
                          <TableHead>Mode de règlement</TableHead>
                          <TableHead>Statut</TableHead>
                          <TableHead className="text-right">Actions</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {depensesAffichees.visibles.map((d) => (
                          <TableRow key={d.id}>
                            <TableCell className="whitespace-nowrap">{formatJourPiece(d.date)}</TableCell>
                            <TableCell>
                              {(d.ateliers ?? [{ module: d.module, montant: d.montant }]).map((a) => (
                                <div key={a.module} className="flex items-center gap-1">
                                  {MODULE_ICONS[a.module]}
                                  <span className="capitalize text-sm">{moduleLabel(a.module)}</span>
                                  {d.ateliers && <span className="whitespace-nowrap text-xs text-muted-foreground">{formatTransaction(a.montant, d)}</span>}
                                </div>
                              ))}
                            </TableCell>
                            <TableCell className="max-w-[250px]">
                              <div className="truncate">{d.description}</div>
                              {d.tauxSuppose !== undefined && <div className="text-xs text-amber-800">TVA {formatNombre(d.tauxSuppose, 1)} % supposée</div>}
                            </TableCell>
                            <TableCell className="text-right font-bold text-red-600">
                              {formatTransaction(d.montantAtelier ?? d.montant, d)}
                              {d.montantAtelier != null && <p className="whitespace-nowrap text-xs font-normal text-muted-foreground">sur {formatTransaction(d.montant, d)}</p>}
                            </TableCell>
                            <TableCell>{d.fournisseur || '-'}</TableCell>
                            <TableCell className="whitespace-nowrap">{d.comptable === false ? 'Coût interne' : d.modeReglement || d.ecriture?.suivi.modeReglement || 'Non renseigné'}</TableCell>
                            <TableCell>
                              {d.comptable === false ? (
                                <Badge className="bg-amber-100 text-amber-800">Analytique</Badge>
                              ) : d.montantRegle != null && d.montantRegle > 0 && (d.resteAPayer ?? 0) > 0 ? (
                                <Badge className="bg-amber-100 text-amber-800">Partiel · reste {formatTransaction(d.resteAPayer!, d)}</Badge>
                              ) : d.paye === null ? (
                                <Badge variant="outline">N/A</Badge>
                              ) : d.paye ? (
                                <Badge className="bg-green-100 text-green-800">Payé</Badge>
                              ) : (
                                <Badge className="bg-orange-100 text-orange-800">À payer</Badge>
                              )}
                            </TableCell>
                            <TableCell className="text-right">{cellulActions(d, 'depense')}</TableCell>
                          </TableRow>
                        ))}
                        {depensesListees.length === 0 && (
                          <TableRow><TableCell colSpan={8} className="text-center py-8 text-muted-foreground">Aucune dépense</TableCell></TableRow>
                        )}
                      </TableBody>
                    </Table>
                    <AfficherPlus {...depensesAffichees} nom="dépenses" />
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>

          {/* Onglet Saisie */}
          <TabsContent value="saisie">
            <ZoneSaisie espace="space-y-4">
            <Card>
              <CardHeader>
                <div className="flex items-center justify-between">
                  <CardTitle>Nouvelle transaction</CardTitle>
                  <div className="flex gap-2">
                    <Button
                      variant={formType === "vente" ? "default" : "outline"}
                      size="sm"
                      onClick={() => handleFormTypeChange("vente")}
                      className={formType === "vente" ? "bg-green-600" : ""}
                    >
                      <TrendingUp className="h-4 w-4 mr-1" />
                      Vente
                    </Button>
                    <Button
                      variant={formType === "depense" ? "default" : "outline"}
                      size="sm"
                      onClick={() => handleFormTypeChange("depense")}
                      className={formType === "depense" ? "bg-red-600" : ""}
                    >
                      <TrendingDown className="h-4 w-4 mr-1" />
                      Dépense
                    </Button>
                  </div>
                </div>
              </CardHeader>
              <CardContent>
                <form onSubmit={handleSubmit} className="space-y-4">
                  <div className="grid gap-4 md:grid-cols-3">
                    <div>
                      <Label>Date</Label>
                      <Input
                        type="date"
                        min={bornesDates.min}
                        max={bornesDates.max}
                        value={formData.date}
                        onChange={(e) => { dateChoisie.current = true; setFormData({ ...formData, date: e.target.value }) }}
                        required
                      />
                    </div>
                    <div>
                      <Label>Module</Label>
                      <Select value={formData.module} onValueChange={(v) => setFormData({ ...formData, module: v })}>
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="potager">Maraîchage</SelectItem>
                          <SelectItem value="verger">Verger</SelectItem>
                          <SelectItem value="elevage">Élevage</SelectItem>
                          <SelectItem value="autre">Autre</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div>
                      <Label>Catégorie</Label>
                      <Select value={formData.categorie} onValueChange={(v) => setFormData({ ...formData, categorie: v })}>
                        <SelectTrigger><SelectValue placeholder="— Choisir une catégorie —" /></SelectTrigger>
                        <SelectContent>
                          {(formType === "vente" ? CATEGORIES_VENTE : CATEGORIES_DEPENSE).map(([valeur, libelle]) => (
                            <SelectItem key={valeur} value={valeur}>{libelle}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      {/* DEV1 #3 — Compte PCA dérivé affiché en temps réel */}
                      {comptePCADerivé && (
                        <p className="text-[11px] text-muted-foreground mt-1">
                          PCA : <span className="font-mono font-medium">{comptePCADerivé.num}</span> · {comptePCADerivé.lib}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* DEV1 #3 — Bloc compta réglementaire : Journal / Mode règlement / N° pièce / TVA */}
                  <div className="grid gap-4 md:grid-cols-4 border-t pt-4">
                    <div>
                      <Label>Journal *</Label>
                      <Select
                        value={formData.journal}
                        // Le sélecteur peut émettre une valeur vide quand la sienne
                        // change sans clic : elle ne remplace jamais un journal.
                        onValueChange={(v) => { if (v) setFormData((prev) => ({ ...prev, journal: v })) }}
                      >
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent>
                          {Object.entries(JOURNAUX).map(([code, lib]) => (
                            <SelectItem key={code} value={code}>{code} — {lib}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div>
                      <Label>Mode de règlement</Label>
                      <Select
                        value={formData.modeReglement}
                        onValueChange={(v) => setFormData({ ...formData, ...changerEncaissement(formData, { modeReglement: v }) })}
                      >
                        <SelectTrigger><SelectValue placeholder="—" /></SelectTrigger>
                        <SelectContent>
                          {MODES_REGLEMENT.map((m) => (
                            <SelectItem key={m.value} value={m.value}>{m.label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div>
                      <Label>N° pièce justificative</Label>
                      <Input
                        value={formData.numeroPiece}
                        onChange={(e) => setFormData({ ...formData, numeroPiece: e.target.value })}
                        placeholder={formType === "vente" ? "Auto" : "Ex: FA-2026-042"}
                      />
                    </div>
                    <div>
                      <Label>Taux TVA (%)</Label>
                      <Select
                        value={formData.tauxTVA}
                        onValueChange={(v) => setFormData({ ...formData, tauxTVA: v })}
                      >
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent>
                          {TAUX_TVA.map((t) => (
                            <SelectItem key={t} value={t}>{t.replace(".", ",")} %</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>

                  {/* DEV1 #3 — Upload pièce justificative (Art. L102 B LPF) */}
                  <div>
                    <Label>Pièce justificative (PDF / JPG / PNG, max 10 Mo)</Label>
                    <div className="flex items-center gap-2 mt-1">
                      <Input
                        type="file"
                        accept="application/pdf,image/jpeg,image/png"
                        disabled={pjUploading}
                        onChange={(e) => {
                          const f = e.target.files?.[0]
                          if (f) handlePjUpload(f)
                        }}
                        className="flex-1"
                      />
                      {formData.pjUrl && (
                        <>
                          <a
                            href={formData.pjUrl}
                            target="_blank"
                            className="text-xs text-blue-600 hover:underline whitespace-nowrap"
                          >
                            📎 {formData.pjFilename || "PJ jointe"}
                          </a>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() => setFormData({ ...formData, pjUrl: "", pjFilename: "" })}
                          >
                            Retirer
                          </Button>
                        </>
                      )}
                    </div>
                    {pjUploading && (
                      <p className="text-xs text-muted-foreground mt-1">Upload en cours…</p>
                    )}
                  </div>

                  <div>
                    <Label>Description</Label>
                    <Textarea
                      value={formData.description}
                      onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                      placeholder={formType === "vente" ? "Ex: Panier légumes famille Martin" : "Ex: Sac granulés pondeuses 25kg"}
                      required
                    />
                  </div>

                  <div className="grid gap-4 md:grid-cols-4">
                    <div>
                      <Label>Montant ({devise ?? "…"})</Label>
                      <ChampDecimal
                        value={formData.montant}
                        onValeur={(montant) => setFormData({ ...formData, montant })}
                        placeholder="0,00"
                        required
                      />
                    </div>
                    {formType === "vente" && (
                      <>
                        <div>
                          <Label>Quantité</Label>
                          <ChampDecimal
                            value={formData.quantite}
                            onValeur={(quantite) => setFormData({ ...formData, quantite })}
                            placeholder="Optionnel"
                          />
                        </div>
                        <div>
                          <Label>Unité</Label>
                          <Input
                            value={formData.unite}
                            onChange={(e) => setFormData({ ...formData, unite: e.target.value })}
                            placeholder="kg, unité..."
                          />
                        </div>
                        <div>
                          <Label>Client</Label>
                          <Input
                            value={formData.client}
                            onChange={(e) => setFormData({ ...formData, client: e.target.value })}
                            placeholder="Nom client"
                          />
                        </div>
                      </>
                    )}
                    {formType === "depense" && (
                      <div>
                        <Label htmlFor="depense-fournisseur">Fournisseur</Label>
                        <Input
                          id="depense-fournisseur"
                          list="depense-fournisseurs-fiches"
                          autoComplete="off"
                          value={formData.fournisseur}
                          onChange={(e) => setFormData({ ...formData, fournisseur: e.target.value })}
                          placeholder="Nom fournisseur"
                        />
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-4">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={formData.paye}
                        onChange={(e) => setFormData({ ...formData, ...changerEncaissement(formData, { paye: e.target.checked }) })}
                        className="rounded"
                      />
                      <span className="text-sm">Payé</span>
                    </label>
                  </div>

                  <Button type="submit" disabled={isSubmitting} className={formType === "vente" ? "bg-green-600 hover:bg-green-700" : "bg-red-600 hover:bg-red-700"}>
                    <Plus className="h-4 w-4 mr-2" />
                    {isSubmitting ? "Enregistrement..." : `Enregistrer ${formType === "vente" ? "la vente" : "la dépense"}`}
                  </Button>
                </form>
              </CardContent>
            </Card>
            </ZoneSaisie>
          </TabsContent>
        </Tabs>
      </div>

      {/* Correction d'une écriture manuelle. Les écritures dérivées ne sont
          jamais proposées ici : leur montant appartient à leur source, et le
          serveur les refuse (lib/comptabilite/ecriture-derivee.ts). */}
      <Dialog open={editing !== null} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Corriger l&apos;écriture</DialogTitle>
            <DialogDescription>
              {/* FB-J0K81H : « un champ laissé vide reste inchangé » était faux pour
                  le tiers et le n° de pièce, que l'enregistrement efface. */}
              {editing?.source === "VenteManuelle" ? "Vente" : "Dépense"} saisie à la main.
              Vider {editing?.source === "VenteManuelle" ? "le client" : "le fournisseur"} ou le
              n° de pièce l&apos;efface. Une liste laissée sur « Inchangé » garde sa valeur. Le HT
              et la TVA sont recalculés dès que le montant ou le taux change.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <Label htmlFor="edit-date">Date</Label>
              <Input id="edit-date" type="date" required min={bornesDates.min} max={bornesDates.max} value={editForm.date} onChange={(e) => setEditForm({ ...editForm, date: e.target.value })} />
            </div>
            <div>
              <Label htmlFor="edit-description">Description</Label>
              <Input id="edit-description" value={editForm.description} onChange={(e) => setEditForm({ ...editForm, description: e.target.value })} />
            </div>
            <div>
              <Label htmlFor="edit-montant">Montant TTC ({libelleDeviseEdition})</Label>
              <ChampDecimal id="edit-montant" value={editForm.montant} onValeur={(montant) => setEditForm({ ...editForm, montant })} />
            </div>
            {editing?.source === "VenteManuelle" && (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label htmlFor="edit-quantite">Quantité</Label>
                  <ChampDecimal id="edit-quantite" placeholder="Aucune" value={editForm.quantite} onValeur={(quantite) => setEditForm({ ...editForm, quantite })} />
                </div>
                <div>
                  <Label htmlFor="edit-unite">Unité</Label>
                  <Input id="edit-unite" placeholder="kg, pièce…" maxLength={50} value={editForm.unite} onChange={(e) => setEditForm({ ...editForm, unite: e.target.value })} />
                </div>
              </div>
            )}
            <div>
              <Label htmlFor="edit-categorie">Catégorie</Label>
              <Select value={editForm.categorie} onValueChange={(v) => setEditForm({ ...editForm, categorie: v })}>
                <SelectTrigger id="edit-categorie" name="categorie">
                  <SelectValue placeholder="Inchangée" />
                </SelectTrigger>
                <SelectContent>
                  {(editing?.source === "VenteManuelle" ? CATEGORIES_VENTE : CATEGORIES_DEPENSE).map(([valeur, libelle]) => (
                    <SelectItem key={valeur} value={valeur}>{libelle}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label htmlFor="edit-module">Imputation (module)</Label>
              <Select value={editForm.module} onValueChange={(v) => setEditForm({ ...editForm, module: v })}>
                <SelectTrigger id="edit-module" name="module">
                  <SelectValue placeholder="Inchangée" />
                </SelectTrigger>
                <SelectContent>
                  {MODULES_SAISIE.map((m) => (
                    <SelectItem key={m} value={m}>{MODULE_COMPTA_LABELS[m]}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-[11px] text-muted-foreground mt-1">
                Décide de la ligne du compte de résultat où la somme apparaît.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label htmlFor="edit-taux">Taux de TVA</Label>
                <Select value={editForm.tauxTVA} onValueChange={(v) => setEditForm({ ...editForm, tauxTVA: v })}>
                  <SelectTrigger id="edit-taux" name="tauxTVA">
                    <SelectValue placeholder="Inchangé" />
                  </SelectTrigger>
                  <SelectContent>
                    {TAUX_TVA.map((t) => (
                      <SelectItem key={t} value={t}>{t.replace(".", ",")} %</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label htmlFor="edit-piece">N° de pièce</Label>
                <Input
                  id="edit-piece"
                  placeholder="Aucun"
                  value={editForm.numeroPiece}
                  onChange={(e) => setEditForm({ ...editForm, numeroPiece: e.target.value })}
                />
              </div>
            </div>
            <div>
              <Label htmlFor="edit-tiers">
                {editing?.source === "VenteManuelle" ? "Client" : "Fournisseur"}
              </Label>
              <Input
                id="edit-tiers"
                list={editing?.source === "VenteManuelle" ? undefined : "depense-fournisseurs-fiches"}
                autoComplete="off"
                placeholder="Aucun"
                value={editForm.tiers}
                onChange={(e) => setEditForm({ ...editForm, tiers: e.target.value })}
              />
            </div>
            <div>
              <Label htmlFor="edit-mode">Mode de règlement</Label>
              <SelectNatif id="edit-mode" name="modeReglement" value={editForm.modeReglement} onChange={(e) => changerReglementEdite({ modeReglement: e.target.value })}>
                  <option value="">Non renseigné</option>
                  {MODES_REGLEMENT.map((m) => (
                    <option key={m.value} value={m.value}>{m.label}</option>
                  ))}
              </SelectNatif>
            </div>
            <div>
              <Label htmlFor="edit-paye">Règlement</Label>
              <Select value={editForm.paye} onValueChange={(v) => changerReglementEdite({ paye: v === "true" })}>
                <SelectTrigger id="edit-paye" name="paye"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="true">{editing?.source === 'VenteManuelle' ? 'Encaissé' : 'Payé'}</SelectItem>
                  <SelectItem value="false">{editing?.source === 'VenteManuelle' ? 'À encaisser' : 'À payer'}</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditing(null)} disabled={isSavingEdit}>Annuler</Button>
            <Button onClick={saveEdit} disabled={isSavingEdit}>
              {isSavingEdit && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              {isSavingEdit ? "Enregistrement..." : "Enregistrer"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Suivi d'une écriture dérivée (ticket cmvgdzsf7) : seuls les champs que
          le serveur accepte sur une ligne générée (CHAMPS_DE_SUIVI_SAISIS_VENTE). */}
      <Dialog open={suivant !== null} onOpenChange={(open) => !open && setSuivant(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Règlement et pièce</DialogTitle>
            <DialogDescription>
              Écriture générée par Gleba. Le montant, la date et le client appartiennent à la
              source : corrigez {suivant ? ECRAN_SOURCE[suivant.source] ?? "sa source" : "sa source"}, l&apos;écriture suivra.
            </DialogDescription>
          </DialogHeader>
          {suivant && (
            <div className="space-y-3">
              <dl className="grid grid-cols-[auto,1fr] gap-x-3 gap-y-1 rounded-md border bg-slate-50 p-3 text-sm">
                <dt className="text-muted-foreground">Date</dt>
                <dd>{formatJourPiece(suivant.date)}</dd>
                <dt className="text-muted-foreground">Libellé</dt>
                <dd className="break-words">{suivant.description}</dd>
                <dt className="text-muted-foreground">Montant</dt>
                <dd className="font-semibold">{formatTransaction(suivant.montant, suivant)}</dd>
                <dt className="text-muted-foreground">Client</dt>
                <dd className="break-words">{suivant.client || "—"}</dd>
              </dl>
              {lienSource(suivant.source, suivant.date) && (
                <Link href={lienSource(suivant.source, suivant.date)!} className="inline-block text-sm text-teal-700 underline">
                  Ouvrir la source
                </Link>
              )}
              {peutPointer(suivant) && (
                <div>
                  <label htmlFor="suivi-paye" className="flex items-center gap-2 text-sm font-medium">
                    <input id="suivi-paye" type="checkbox" checked={suiviPaye} onChange={(e) => changerReglementSuivi({ paye: e.target.checked })} />
                    {suivant.comptable === true ? 'Paiement confirmé' : 'Encaissement confirmé'}
                  </label>
                  <p className="mt-1 text-xs text-muted-foreground">Pointage manuel à vérifier sur votre compte ou en caisse.{suivant.source === 'VenteProduit' && ' Le statut sera aussi mis à jour dans l’atelier d’élevage.'}</p>
                </div>
              )}
              {CHAMPS_DE_SUIVI_SAISIS_VENTE.map((champ) => (
                <div key={champ}>
                  <Label htmlFor={`suivi-${champ}`}>{LIBELLE_CHAMP_SUIVI[champ]}</Label>
                  {champ === "modeReglement" ? (
                    <SelectNatif
                      id={`suivi-${champ}`}
                      name={champ}
                      value={suiviForm[champ]}
                      onChange={(e) => changerReglementSuivi({ modeReglement: e.target.value })}
                    >
                      <option value="">Non renseigné</option>
                      {modesDuSuivi.map((m) => (
                        <option key={m.value} value={m.value}>{m.label}</option>
                      ))}
                      {/* Valeur ancienne hors liste : affichée telle quelle, jamais renvoyée sans changement. */}
                      {suiviForm[champ] && !modesDuSuivi.some((m) => m.value === suiviForm[champ]) && (
                        <option value={suiviForm[champ]}>{suiviForm[champ]}</option>
                      )}
                    </SelectNatif>
                  ) : champ === "notes" ? (
                    <Textarea
                      id={`suivi-${champ}`}
                      name={champ}
                      rows={3}
                      maxLength={5000}
                      value={suiviForm[champ]}
                      onChange={(e) => changerSuivi(champ, e.target.value)}
                    />
                  ) : (
                    <Input
                      id={`suivi-${champ}`}
                      name={champ}
                      maxLength={50}
                      value={suiviForm[champ]}
                      onChange={(e) => changerSuivi(champ, e.target.value)}
                    />
                  )}
                </div>
              ))}
              {erreurSuivi && (
                <p role="alert" className="text-sm text-red-600">{erreurSuivi}</p>
              )}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setSuivant(null)} disabled={isSavingSuivi}>Annuler</Button>
            <Button onClick={saveSuivi} disabled={isSavingSuivi}>
              {isSavingSuivi && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              {isSavingSuivi ? "Enregistrement..." : "Enregistrer"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <datalist id="depense-fournisseurs-fiches">
        {nomsFournisseurs.map((nom) => <option key={nom} value={nom} />)}
      </datalist>

      <DeleteConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        entityLabel={
          deleting
            ? `${deleting.source === "VenteManuelle" ? "la vente" : "la dépense"} « ${deleting.description} » du ${formatJourPiece(deleting.date)}`
            : ""
        }
        warning="Le montant sera retiré de vos totaux, de la TVA et de l'export FEC de l'année."
        onConfirm={confirmDelete}
      />
    </div>
  )
}
