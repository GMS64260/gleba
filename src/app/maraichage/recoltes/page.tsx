"use client"

import { LienSuiviLot } from "@/components/blocage/LienSuiviLot"
import { LIBELLES_SORTIE_A_PART, sortiesAPart } from "@/lib/recolte/sorties-a-part"
import { refusVenteBloquee, repereBlocage, type BlocageActif } from "@/lib/blocage/blocage"
import { devisePieceAffichage, formatMontantPiece, type PieceAvecDevise } from "@/lib/comptabilite/devise-piece-affichage"
import { lignesRevenus, totauxRevenus } from "@/components/verger/SuiviVenteCommerciale"
import { listeVide } from "@/lib/elevage/liste-non-chargee"
import { useDevise } from "@/hooks/use-devise"
import { lectureRatee } from "@/hooks/use-listes-de-choix"

/**
 * Page Récoltes - Suivi de la production avec gestion stock/vente
 */

import * as React from "react"
import { arrondiDevise } from "@/lib/comptabilite/arrondi"
import Link from "next/link"
import { format, differenceInCalendarDays } from "date-fns"
import { jourCivilStocke, jourLocalISO } from "@/lib/jour-civil"
import { SelectNatif } from "@/components/ui/select-natif"
import { fr } from "date-fns/locale"
import { ArrowLeft, BarChart3, Package, ShoppingCart, Euro, Trash2, AlertTriangle, Plus, RefreshCw, FileText, Clock, Timer } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { Combobox } from "@/components/ui/combobox"
import { useToast } from "@/hooks/use-toast"
import { envoiIncertain, garderSousPortee, STATUTS_SANS_VERDICT } from "@/lib/creation-cliente"
import { ListesNonLues } from "@/components/ui/listes-non-lues"
import { nomEspece } from "@/lib/especes/affichage"
import { confirmDialog } from "@/lib/global-dialog"
import { EtiquettesCaisses } from "@/components/etiquettes/EtiquettesCaisses"
import { BoutonPartagerRecolte } from "@/components/avis/PartagerRecolte"
import { AppHeader, PageToolbar } from "@/components/shell/AppHeader"
import { getAvailableYears } from "@/components/year-selector"
import { libelleUniteQuantite, type UniteQuantite } from "@/lib/recolte/projection"
import { refusVentePeremption } from "@/lib/recolte/peremption"
import { symboleDevise, formatMontantDevise } from "@/lib/format-utils"
import type { Devise } from "@/lib/territoires"
import { formatPrixUnitaire } from "@/lib/comptabilite/prix-unitaire"
import {
  libelleCourtValorisation,
  libelleMethodesValorisation,
  libelleValorisationLot,
  prixProposeDeVente,
  type ValorisationLot,
} from "@/lib/recolte/valorisation"
import {
  ajouterQuantite,
  formatQuantite,
  formatQuantiteParUnite,
  saisieQuantite,
  type QuantiteParUnite,
} from "@/lib/recolte/quantites"
import { milliemesDuReste } from "@/lib/stocks/milliemes"
import { ChampNombre } from "@/components/ui/champ-decimal"
import {
  CLIENT_HOMONYME_A_CHOISIR,
  clientChoisi,
  nomDePlusieursFiches,
  optionsClients,
  type FicheAChoisir,
} from "@/lib/comptabilite/rattachement-client"
import { usePeutEcrire } from "@/components/exploitation/ZoneSaisie"
import { avecEtatVu, CODE_FICHE_CHANGEE, vueRecolte, vueVente } from "@/lib/api/etat-vu"
import { CODE_LOT_CHANGE } from "@/lib/api/lot-change"
import { CODE_DAR_A_CONFIRMER } from "@/lib/recolte/sortie-sous-dar"
import { CODE_STOCK_MIS_DE_COTE } from "@/lib/elevage/lait-indisponible"

/** Unité d'une ligne de récolte ; null = kg (lignes antérieures au 2026-08-20). */
const uniteRecolte = (unite: string | null | undefined): UniteQuantite =>
  (unite ?? 'kg') as UniteQuantite

/**
 * QA cmv2r1oao — la vente d'une récolte en tiges parlait de kilos (« Zinnia -
 * 5.00 kg », « Prix au kg ») : le prix porté par `prixKg` est un prix PAR UNITÉ
 * de la récolte, l'écran doit nommer cette unité.
 */
const prixParUnite = (unite: UniteQuantite): string =>
  unite === 'kg' ? 'au kg' : `par ${libelleUniteQuantite(unite, 1)}`

/** Sorties de stock hors vente : la vente, elle, crée une recette. */
type MotifSortie = "perte" | "consomme" | "don"
const MOTIFS_SORTIE: Record<MotifSortie, { libelle: string; fait: string; badge: string }> = {
  perte: { libelle: "Perte", fait: "Perte enregistrée", badge: "border-orange-300 text-orange-700" },
  consomme: { libelle: "Conso perso", fait: "Consommation perso enregistrée", badge: "border-sky-300 text-sky-700" },
  don: { libelle: "Don", fait: "Don enregistré", badge: "border-violet-300 text-violet-700" },
}

interface RecolteWithRelations extends PieceAvecDevise {
  /** Avoirs émis sur la facture de cette vente, pour sa part : son chiffre d'affaires en est net. */
  avoirsTTC?: number
  /** Version de la fiche : toute correction la change. */
  version?: number
  /** Récolte dont ce lot est un reliquat (vente ou sortie partielle), `null` pour la récolte saisie. */
  recolteOrigineId?: number | null
  id: number
  especeId: string
  cultureId: number
  date: string
  quantite: number
  stockDisponibleCommercial?: number | null
  produitsBoutique?: Array<{ id: number }>
  /** Lot dont le stock vit en boutique, hors du stock de l'espèce (même règle que lui, servie par `GET /api/recoltes`). */
  horsStock?: boolean
  /** Part confiée à la boutique et pas encore vendue, dans l'unité du lot. */
  stockBoutique?: number | null
  /** Sorties du journal d'un lot suivi, par nature (livraison, perte, don…). */
  sorties?: Record<string, number>
  blocage?: BlocageActif | null
  /** Unité figée à la saisie ; null = kg (lignes antérieures au 2026-08-20). */
  unite: string | null
  statut: string
  dateVente: string | null
  /** Jour d'une sortie hors vente (perte, consommation personnelle, don). */
  dateSortie?: string | null
  /** Sortie saisie dans Stocks > Consommations qui a pris ce lot : elle seule le rend au stock. */
  consommationId?: number | null
  prixKg: number | null
  prixTotal: number | null
  clientId: number | null
  clientNom: string | null
  factureId: number | null
  /** Facture annulée ou couverte en entier par des avoirs. */
  factureCouverte?: boolean
  datePeremption: string | null
  notes: string | null
  /**
   * Valeur d'un lot en stock servie par `GET /api/recoltes` (règle unique
   * `valoriserLot`, la même que Comptabilité > Stocks unifiés), source
   * toujours dite (`aucune` = sans prix dans son unité) ; null = lot sorti.
   */
  valorisation?: ValorisationLot | null
  espece: {
    nom: string | null
    id: string
    prixKg: number | null
    famille: { id: string; couleur: string | null } | null
  }
  /** null : lot d'inventaire, né d'un comptage du stock, sans culture d'origine. */
  culture: {
    id: number
    variete: { id: string; nom: string | null } | null
    planche: { id: string; nom: string } | null
  } | null
}

type Client = FicheAChoisir

/** Sorties (ventes, pertes, consommations) chargées au plus, les plus récentes d'abord. */
const PLAFOND_HISTORIQUE = 1000
const VENTE_SANS_REPONSE = "La confirmation n’est pas arrivée. Vérifiez le lot avant de recommencer pour éviter une deuxième vente."
const LECTURE_VENTE_IMPOSSIBLE = "Impossible de vérifier le lot. Réessayez la vérification dès que la connexion revient."
/** Ventes restées sans réponse, gardées le temps de l'onglet : seuls des identifiants de lot y figurent. */
const CLE_VENTES_A_VERIFIER = "gleba:ventes-a-verifier"
/** Un reliquat appartient à la récolte dont il vient : la vente à vérifier se suit par cette lignée. */
const ligneeDe = (r: { id: number; recolteOrigineId?: number | null }) => r.recolteOrigineId ?? r.id

export default function RecoltesPage() {
  const peutEcrire = usePeutEcrire()
  const devise = useDevise()
  const symbole = devise === null ? "—" : symboleDevise(devise)
  const formatMontant = (value: number) => devise === null ? "—" : formatMontantDevise(value, devise)
  const formatPrixVente = (recolte: RecolteWithRelations) => {
    const monnaie = devisePieceAffichage(recolte, devise)
    return monnaie === null ? "—" : `${formatPrixUnitaire(recolte.prixKg ?? 0, monnaie)} ${symboleDevise(monnaie)} / ${libelleUniteQuantite(uniteRecolte(recolte.unite), 1)}`
  }
  const { toast } = useToast()
  const [data, setData] = React.useState<RecolteWithRelations[]>([])
  const [clients, setClients] = React.useState<Client[]>([])
  const [clientsNonLus, setClientsNonLus] = React.useState(false)
  const [isLoading, setIsLoading] = React.useState(true)
  // Un échec de chargement est dit dans les onglets : « Aucune récolte en
  // stock » sous une erreur laissait croire le stock vide.
  const [erreurChargement, setErreurChargement] = React.useState(false)
  // Seule la dernière demande écrit (année ou espèce changée entre-temps).
  const demandeRef = React.useRef(0)
  const [activeTab, setActiveTab] = React.useState("stock")

  const [selectedAnnee, setSelectedAnnee] = React.useState<string>('all')
  // Nombre total de sorties quand l'historique chargé est tronqué (sinon null).
  const [historiqueTronque, setHistoriqueTronque] = React.useState<number | null>(null)
  const [selectedEspece, setSelectedEspece] = React.useState<string>('all')
  const [especes, setEspeces] = React.useState<{ id: string; nom: string | null }[]>([])

  // Dialog vente
  const [showVenteDialog, setShowVenteDialog] = React.useState(false)
  const [selectedRecolte, setSelectedRecolte] = React.useState<RecolteWithRelations | null>(null)
  const [venteData, setVenteData] = React.useState({
    // Texte du champ Client : une fiche de la liste, ou un nom saisi librement.
    client: "",
    prixKg: "",
    quantiteVendue: "",
    // Jour de la vente (AAAA-MM-JJ), proposé à aujourd'hui.
    dateVente: "",
    creerFacture: false,
  })
  const [venteSubmitting, setVenteSubmitting] = React.useState(false)
  const [verificationVente, setVerificationVente] = React.useState<string | null>(null)
  // Une fenêtre peut se fermer avant la fin d'un PATCH. Ne jamais appliquer
  // sa réponse à la vente suivante, même si plusieurs lots sont à vérifier.
  // Lignée de la récolte → lot dont la vente est restée sans réponse. Une vente
  // partielle aboutie laisse un reliquat sous un NOUVEL identifiant : suivi par
  // son seul identifiant, le lot à vérifier n'était plus dans la liste, et
  // « Vendre » sur le reliquat repartait pour une seconde vente et une seconde
  // facture (contre-revue du 2026-12-31). Gardé dans l'onglet : un rechargement
  // ne l'oublie pas.
  const ventesAVerifier = React.useRef<Map<number, number> | null>(null)
  const lireVentesAVerifier = () => {
    if (!ventesAVerifier.current) {
      let lues: unknown = []
      try { lues = JSON.parse(window.sessionStorage.getItem(CLE_VENTES_A_VERIFIER) ?? "[]") } catch { /* stockage refusé ou illisible : la page ouverte suffit */ }
      ventesAVerifier.current = new Map(Array.isArray(lues)
        ? lues.filter((l): l is [number, number] => Array.isArray(l) && l.length === 2 && l.every((n) => Number.isInteger(n) && n > 0))
        : [])
    }
    return ventesAVerifier.current
  }
  const noterVenteAVerifier = (lignee: number, lotId: number | null) => {
    const ventes = lireVentesAVerifier()
    if (lotId === null) ventes.delete(lignee)
    else ventes.set(lignee, lotId)
    try { window.sessionStorage.setItem(CLE_VENTES_A_VERIFIER, JSON.stringify([...ventes])) } catch { /* idem */ }
  }
  const venteFermee = React.useRef(false)


  // Dialog sortie hors vente (perte, consommation personnelle, don)
  const [sortieRecolte, setSortieRecolte] = React.useState<RecolteWithRelations | null>(null)
  const [sortieData, setSortieData] = React.useState({ motif: "perte" as MotifSortie, quantite: "", date: "", notes: "" })
  const [sortieSubmitting, setSortieSubmitting] = React.useState(false)

  const years = getAvailableYears()

  // Charger les données
  const fetchData = React.useCallback(async () => {
    const demande = ++demandeRef.current
    setIsLoading(true)
    try {
      // Revue du 2026-11-04 — deux lectures : les lots EN STOCK sans plafond
      // (un lot de septembre 2025 encore en stock sortait des 500 dernières
      // récoltes, donc de l'onglet Stock, et ne pouvait plus être vendu d'ici),
      // et l'historique des sorties, borné et signalé quand il est tronqué.
      let filtres = ""
      if (selectedAnnee && selectedAnnee !== 'all') {
        filtres += `&annee=${selectedAnnee}`
      }
      if (selectedEspece && selectedEspece !== 'all') {
        filtres += `&especeId=${encodeURIComponent(selectedEspece)}`
      }

      const [stockRes, historiqueRes, clientsRes] = await Promise.all([
        fetch(`/api/recoltes?statut=en_stock&pageSize=5000${filtres}`),
        fetch(`/api/recoltes?statut=vendu,consomme,perte,don,ecart,a_completer&pageSize=${PLAFOND_HISTORIQUE}&anneeSur=sortie${filtres}`),
        fetch("/api/comptabilite/clients?actif=true"),
      ])

      if (stockRes.ok && historiqueRes.ok) {
        const [stock, historique] = await Promise.all([stockRes.json(), historiqueRes.json()])
        if (demande !== demandeRef.current) return
        setErreurChargement(false)
        // La perte d'un lot déjà livré part vers Consommations : sa clé est gardée sous la portée reçue ici.
        if (stock.porteeSortie) garderSousPortee("/api/consommations", stock.porteeSortie)
        setData([...(stock.data || []), ...(historique.data || [])])
        setHistoriqueTronque(
          typeof historique.total === "number" && historique.total > (historique.data?.length ?? 0)
            ? historique.total
            : null,
        )
        if (stock.especes) {
          setEspeces(stock.especes)
        }
      } else {
        throw new Error("Récoltes indisponibles")
      }
      const clientsLus = clientsRes.ok ? await clientsRes.json().catch(() => null) : null
      if (demande !== demandeRef.current) return
      setClientsNonLus(clientsRes.ok ? clientsLus === null : lectureRatee(clientsRes))
      if (clientsLus) setClients(clientsLus.data || [])
    } catch {
      if (demande !== demandeRef.current) return
      // Les lignes d'un autre filtre ne restent pas sous le nouveau.
      setData([])
      setHistoriqueTronque(null)
      setErreurChargement(true)
      toast({
        variant: "destructive",
        title: "Erreur",
        description: "Impossible de charger les récoltes",
      })
    } finally {
      if (demande === demandeRef.current) setIsLoading(false)
    }
  }, [selectedAnnee, selectedEspece, toast])

  /** Texte d'un onglet sans ligne : chargement, échec, ou vraiment vide. */
  const messageSansLigne = (vide: string) =>
    isLoading
      ? "Chargement..."
      : erreurChargement
        ? "Les récoltes n'ont pas pu être chargées. Changez de filtre ou rechargez la page pour réessayer."
        : listeVide(vide, {
            annee: selectedAnnee && selectedAnnee !== "all" ? Number(selectedAnnee) : null,
            selection: !!selectedEspece && selectedEspece !== "all",
          })

  React.useEffect(() => {
    fetchData()
  }, [fetchData])

  // Filtrer par statut
  const stockRecoltes = data.filter(r => (!r.statut || r.statut === "en_stock") && !r.horsStock && (r.stockDisponibleCommercial ?? r.quantite) > 0).map(r => ({ ...r, quantite: r.stockDisponibleCommercial ?? r.quantite }))
  // Lots dont le stock vit en boutique : ni au stock de l'espèce, ni vendus, ni
  // sortis. Ils n'étaient dans aucun onglet, et le registre semblait vide pour
  // une récolte bien réalisée (fiche du 2026-12-30). Montrés en lecture seule.
  // Une part seulement confiée s'y montre aussi : elle n'est ni à la ferme, ni vendue, et Sorties la disait
  // « Livrée ou facturée » avant toute commande (fiche du 2026-12-31).
  const enBoutiqueRecoltes = data.filter(r => (!r.statut || r.statut === "en_stock") && (r.horsStock || (r.stockBoutique ?? 0) > 0))
  // Un lot en partie à la ferme et en partie en boutique est dans les deux tableaux : il compte une fois.
  const nombreEnStock = new Set([...stockRecoltes, ...enBoutiqueRecoltes].map((r) => r.id)).size
  const venduRecoltes = data.filter(r => r.statut === "vendu")
  // QA 2026-07-30 — L'auto-consommation était rangée avec les pertes : le KPI
  // annonçait « Pertes 0,8 kg » pour une récolte simplement consommée à la
  // ferme. Ce sont deux notions de gestion différentes ; la distinction existe
  // déjà en base (statut « consomme » vs « perte »).
  const perteRecoltes = data.filter(r => r.statut === "perte")
  const consoPersoRecoltes = data.filter(r => r.statut === "consomme")
  const donRecoltes = data.filter(r => r.statut === "don")
  // Écarts d'inventaire : ce qu'un comptage n'a pas retrouvé, à part des pertes.
  const ecartRecoltes = data.filter(r => r.statut === "ecart")
  // « À compléter » : demandé à l'API, ce statut n'était rangé dans aucun onglet.
  const aCompleterRecoltes = data.filter(r => r.statut === "a_completer")
  const sortiesRecoltes = [...perteRecoltes, ...consoPersoRecoltes, ...donRecoltes, ...ecartRecoltes, ...aCompleterRecoltes]
  // Part d'un lot en stock sortie par un bon, une facture, la caisse ou le
  // journal : son statut ne change pas, et un lot ainsi soldé n'apparaissait
  // dans aucun onglet (fiche du 2026-12-31).
  const partsSorties = sortiesAPart(data)
  const nombreSorties = sortiesRecoltes.length + partsSorties.length

  const clientOptions = React.useMemo(() => optionsClients(clients), [clients])

  // Compter les périmés et proches de péremption.
  // Audit fuseaux #77 : la DLC est une date « jour seul » stockée à minuit UTC.
  // On reconstruit son jour calendaire en date LOCALE et on compare en JOURS :
  // un lot n'est périmé qu'APRÈS son jour de DLC (pas dès 00:00/02:00 le jour
  // même), et le décompte n'est plus faussé en Outre-mer.
  const now = new Date()
  // Reconstruit le jour calendaire (stocké minuit UTC) en date LOCALE, pour
  // affichage et comparaison sans décalage de fuseau.
  const jourLocal = (iso: string) => {
    const d = new Date(iso)
    return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())
  }
  const joursAvantDLC = (iso: string) => differenceInCalendarDays(jourLocal(iso), now)
  const perimesCount = stockRecoltes.filter(r => r.datePeremption && joursAvantDLC(r.datePeremption) < 0).length
  const bientotPerimesCount = stockRecoltes.filter(r => {
    if (!r.datePeremption) return false
    const days = joursAvantDLC(r.datePeremption)
    return days >= 0 && days <= 3
  }).length

  // Stats. Les quantités sont VENTILÉES par unité : depuis le 2026-08-20 une
  // récolte peut être comptée en tiges, pièces ou bottes, et un total unique
  // additionnerait des tiges de dahlia à des kilos de carotte.
  // Les montants en euros, eux, restent additionnables : `prixKg` est un prix
  // PAR UNITÉ de la récolte, quelle que soit cette unité.
  const ventiler = (lignes: RecolteWithRelations[]) =>
    lignes.reduce<QuantiteParUnite>(
      (acc, r) => ajouterQuantite(acc, uniteRecolte(r.unite), r.quantite),
      {},
    )
  const stockParUnite = ventiler(stockRecoltes)
  // La boutique tient le reste des mêmes récoltes : dit à part, le chiffre de la ferme ne change pas de sens.
  const boutiqueParUnite = ventiler(enBoutiqueRecoltes.flatMap((r) => ((r.stockBoutique ?? 0) > 0 ? [{ ...r, quantite: r.stockBoutique! }] : [])))
  const venduParUnite = ventiler(venduRecoltes)
  // Chiffre d'affaires par devise, net des avoirs. Une vente à la devise inconnue
  // se signale à part : elle ne masque plus le total des autres.
  const revenusVentes = devise === null ? null : totauxRevenus(
    venduRecoltes.map((r) => ({ montant: (r.prixTotal || 0) - (r.avoirsTTC || 0), devise: devisePieceAffichage(r, devise) })), [], devise)
  const avoirsVentes = venduRecoltes.reduce((sum, r) => sum + (r.avoirsTTC || 0), 0)
  // Ticket cmvnvaal2 — la valeur d'un lot vient du serveur (`valoriserLot`),
  // jamais de `quantité × Espece.prixKg` : ce prix de catalogue est en €/kg
  // (dahlia à 30) et faisait valoir 30 € à une tige. Même règle et même
  // chiffre que Comptabilité > Stocks unifiés, méthode dite à l'écran.
  const stockValeur =
    Math.round(stockRecoltes.reduce((sum, r) => sum + (r.valorisation?.valeur ?? 0), 0) * 100) / 100
  const stockMethode = libelleMethodesValorisation(
    stockRecoltes.flatMap((r) => (r.valorisation ? [r.valorisation] : [])),
  )

  // Lot corrigé ailleurs pendant qu'une fenêtre le montrait (vente ou sortie refusée) : elle reprend le lot du
  // moment, ou se ferme s'il n'est plus en stock ou ne se relit pas. Jamais un lot qu'on sait changé à l'écran.
  const relireLotOuvert = async (lot: RecolteWithRelations): Promise<RecolteWithRelations | null> => {
    void fetchData()
    const lu = await fetch(`/api/recoltes/${lot.id}`, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null)
    return lu?.id === lot.id && lu.statut === "en_stock" ? { ...lot, ...lu, valorisation: null } : null
  }
  /** Quantité déjà saisie : elle suit le lot quand c'était le lot entier, sinon elle reste celle de la personne. */
  const quantiteSuivie = (saisie: string, avant: number, apres: number) =>
    milliemesDuReste(parseFloat(saisie.replace(",", "."))) === milliemesDuReste(avant) ? apres.toString() : saisie

  const handleDelete = async (id: number) => {
    const ligne = data.find((r) => r.id === id)
    if (!ligne) return
    // La réponse vaut pour la récolte montrée ici : vendue ou corrigée ailleurs
    // pendant que la question reste ouverte, elle n'est pas emportée.
    const vu = vueRecolte(ligne)
    if (!(await confirmDialog(ligne.statut === "vendu" ? "Supprimer cette récolte et sa vente ? La recette correspondante est retirée de vos comptes." : "Supprimer cette récolte ?"))) return

    try {
      const response = await fetch(avecEtatVu(`/api/recoltes/${id}`, vu), { method: "DELETE" })
      if (response.ok) {
        setData((courant) => courant.filter(r => r.id !== id))
        toast({ title: "Récolte supprimée" })
      } else {
        const payload = await response.json().catch(() => null)
        if (response.status === 409 || response.status === 404) void fetchData()
        toast({
          variant: "destructive",
          title: "Erreur",
          description: payload?.error || "La suppression a échoué",
        })
      }
    } catch {
      toast({ variant: "destructive", title: "Erreur" })
    }
  }

  const openVenteDialog = (recolte: RecolteWithRelations) => {
    if (venteSubmitting) return
    venteFermee.current = false
    setVerificationVente(lireVentesAVerifier().has(ligneeDe(recolte)) ? VENTE_SANS_REPONSE : null)
    setSelectedRecolte(recolte)
    setVenteData({
      client: "",
      // Prix proposé = prix de valorisation du lot DANS SON UNITÉ, limité aux
      // sources admises pour une vente (`prixProposeDeVente`, la même liste que
      // la boutique) : jamais le barème indicatif ni un prix au kilo pour des tiges.
      prixKg: String(prixProposeDeVente(recolte.valorisation) ?? ""),
      quantiteVendue: recolte.quantite.toString(),
      dateVente: recolte.blocage ? "" : jourLocalISO(new Date()),
      creerFacture: false,
    })
    setShowVenteDialog(true)
  }

  // Même règle que le serveur : un lot périmé ou bloqué se note vendu s'il l'a été à temps.
  const refusJourVente = selectedRecolte && venteData.dateVente
    ? refusVenteBloquee(selectedRecolte.blocage, venteData.dateVente) ?? refusVentePeremption(selectedRecolte.datePeremption, venteData.dateVente)
    : null

  // Un PATCH de vente peut déjà avoir scindé le lot et émis une facture.
  // Une lecture du lot initial suffit à décider quoi montrer : c'est LUI qu'on
  // relit, même depuis son reliquat, qui répondrait toujours « en stock ». Ne
  // jamais réémettre la vente automatiquement ni la reporter sur le reliquat.
  const verifierVente = async () => {
    if (!selectedRecolte || venteSubmitting) return
    const lignee = ligneeDe(selectedRecolte)
    const aRelire = lireVentesAVerifier().get(lignee) ?? selectedRecolte.id
    setVenteSubmitting(true)
    try {
      const reponse = await fetch(`/api/recoltes/${aRelire}`, { cache: "no-store" })
      if (reponse.status === 404) {
        // Le lot a été supprimé depuis : il n'y a plus de vente à retrouver.
        noterVenteAVerifier(lignee, null)
        setVerificationVente(null)
        setShowVenteDialog(false)
        setSelectedRecolte(null)
        toast({ title: "Le lot a changé", description: "Ce lot n’existe plus. Vérifiez le stock avant de reprendre la vente." })
        void fetchData()
        return
      }
      const lot = reponse.ok ? await reponse.json() : null
      if (lot?.id !== aRelire || !lot.statut) {
        setVerificationVente(LECTURE_VENTE_IMPOSSIBLE)
        return
      }
      noterVenteAVerifier(lignee, null)
      setVerificationVente(null)
      if (aRelire === selectedRecolte.id && lot.statut === "en_stock" && lot.quantite === selectedRecolte.quantite &&
          uniteRecolte(lot.unite) === uniteRecolte(selectedRecolte.unite)) {
        toast({ title: "Lot toujours en stock", description: "Vérifiez votre saisie, puis confirmez la vente si besoin." })
        return
      }
      // Le lot peut aussi avoir été vendu ailleurs. N'attribuer ni la vente
      // ni sa facture à la tentative dont la réponse s'est perdue.
      const vendu = lot.statut === "vendu"
      setShowVenteDialog(false)
      setSelectedRecolte(null)
      setActiveTab(vendu ? "vendu" : "stock")
      toast(vendu
        ? { title: "Lot déjà vendu", description: "Vérifiez le client et le montant dans l’onglet Vendu." }
        : { title: "Le lot a changé", description: "Vérifiez le stock avant de reprendre la vente." })
      void fetchData()
    } catch {
      setVerificationVente(LECTURE_VENTE_IMPOSSIBLE)
    } finally {
      setVenteSubmitting(false)
    }
  }

  const handleVendre = async () => {
    if (!selectedRecolte || venteSubmitting || verificationVente) return

    // Règle projet (famille C) : pas de bouton grisé muet — gardes
    // early-return avec toast au submit. Le serveur exige prix + date +
    // client (recoltePatchSchema), on valide donc les trois ici.
    const unite = uniteRecolte(selectedRecolte.unite)
    const prixKg = parseFloat(venteData.prixKg)
    if (!prixKg || prixKg <= 0) {
      toast({
        variant: "destructive",
        title: "Prix manquant",
        description: `Saisissez un prix ${prixParUnite(unite)} supérieur à 0 ${symbole}.`,
      })
      return
    }
    const quantite = parseFloat(venteData.quantiteVendue)
    if (!quantite || quantite <= 0 || (unite !== 'kg' && !Number.isInteger(quantite))) {
      toast({
        variant: "destructive",
        title: "Quantité invalide",
        description: unite === 'kg'
          ? "Saisissez la quantité vendue en kg."
          : `Saisissez un nombre entier de ${libelleUniteQuantite(unite, 2)} vendu(e)s.`,
      })
      return
    }
    // Au gramme, comme le poids affiché : la route prend alors le lot entier.
    if (milliemesDuReste(quantite) > milliemesDuReste(selectedRecolte.quantite)) {
      toast({
        variant: "destructive",
        title: "Quantité trop élevée",
        description: `Maximum disponible : ${formatQuantite(selectedRecolte.quantite, unite)}.`,
      })
      return
    }
    if (!venteData.dateVente) {
      toast({
        variant: "destructive",
        title: "Jour de la vente manquant",
        description: "Indiquez le jour où la vente a eu lieu.",
      })
      return
    }
    if (!venteData.client.trim()) {
      toast({
        variant: "destructive",
        title: "Client manquant",
        description: "Sélectionnez un client ou saisissez son nom.",
      })
      return
    }
    // Deux fiches du même nom : la vente ne part pas à la première venue.
    const client = clientChoisi(clientOptions, venteData.client)
    if (!client && nomDePlusieursFiches(clients, venteData.client)) {
      toast({ variant: "destructive", title: "Client à préciser", description: CLIENT_HOMONYME_A_CHOISIR })
      return
    }
    // D394 — au centime, comme l'écriture de recette : le dialogue annonçait
    // 10,67 € pour une vente enregistrée à 10,68 €. Au franc en francs Pacifique.
    const prixTotal = arrondiDevise(prixKg * quantite, devise)

    const signalerVenteIncertaine = () => {
      noterVenteAVerifier(ligneeDe(selectedRecolte), selectedRecolte.id)
      setVerificationVente(VENTE_SANS_REPONSE)
      if (venteFermee.current) {
        toast({ title: "Vente à vérifier", description: VENTE_SANS_REPONSE })
        void fetchData()
      }
    }
    setVenteSubmitting(true)
    try {
      const envoyerVente = (confirmerMisDeCote = false) => fetch(`/api/recoltes/${selectedRecolte.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          statut: "vendu",
          // La vente vaut pour le lot affiché : corrigé depuis (autre culture, autre espèce), le serveur refuse.
          versionLue: selectedRecolte.version,
          ...(confirmerMisDeCote ? { confirmerMisDeCote: true } : {}),
          // Le jour saisi, pas l'instant du clic : une vente de la veille
          // saisie le 1er tombait dans le mois suivant (revue du 2026-12-19).
          dateVente: venteData.dateVente,
          prixKg,
          prixTotal,
          quantiteVendue: quantite,
          clientId: client?.id ?? null,
          clientNom: client?.nom ?? venteData.client,
          creerFacture: venteData.creerFacture,
        }),
      })
      let res = await envoyerVente()
      // Lot mis de côté pour une commande : comme à la livraison, la vente n'y prend que sur décision.
      // Refusée, rien n'est vendu ; confirmée, la commande entamée repasse « à préparer ».
      if (res.status === 422) {
        const refus = await res.clone().json().catch(() => null)
        if (refus?.code === CODE_STOCK_MIS_DE_COTE) {
          const confirme = await confirmDialog(String(refus.error), {
            title: "Mis de côté pour une commande",
            confirmLabel: "Vendre quand même",
            cancelLabel: "Garder pour la commande",
            variant: "warning",
          })
          if (!confirme) return
          res = await envoyerVente(true)
        }
      }

      if (res.ok) {
        const rendu = await res.clone().json().catch(() => null)
        const caisses = Array.isArray(rendu?.caissesARefaire) && rendu.caissesARefaire.length > 0
          ? rendu.caissesARefaire.length > 1
            ? `Caisses à refaire pour ${rendu.caissesARefaire.join(", ")} : ces commandes sont repassées « à préparer ».`
            : `Caisse à refaire pour ${rendu.caissesARefaire[0]} : la commande est repassée « à préparer ».`
          : null
        setShowVenteDialog(false)
        setSelectedRecolte(null)
        toast({
          title: "Vente enregistrée",
          description: [venteData.creerFacture ? "Facture créée" : null, caisses].filter(Boolean).join(" · ") || undefined,
          ...(caisses ? { duration: 20_000 } : {}),
        })
        // Une vente partielle scinde la récolte (reliquat en stock) → on
        // recharge la liste plutôt que de patcher la ligne localement.
        fetchData()
      } else if (res.status >= 500 || res.status === 408) {
        signalerVenteIncertaine()
      } else {
        const payload = await res.json().catch(() => null)
        // Fiche client renommée pendant la saisie : rien n'est vendu. La liste des
        // clients est relue, le champ prend le nom du moment, et la vente se valide à nouveau.
        const renomme = payload?.code === "CLIENT_CHANGE" && typeof payload.clientNomActuel === "string"
        const corrige = payload?.code === CODE_LOT_CHANGE
        toast({
          variant: "destructive",
          title: corrige ? "Lot modifié" : renomme ? "Client renommé" : "Erreur",
          description: payload?.error || "La vente n'a pas pu être enregistrée",
          ...(corrige || renomme ? { duration: 15_000 } : {}),
        })
        if (corrige) {
          const lot = await relireLotOuvert(selectedRecolte)
          if (!lot) {
            setShowVenteDialog(false)
            setSelectedRecolte(null)
            return
          }
          // Le prix saisi était celui des radis : pour une autre espèce ou une autre unité, il se redonne.
          const memeProduit = lot.especeId === selectedRecolte.especeId && uniteRecolte(lot.unite) === unite
          setVenteData((v) => ({ ...v, prixKg: memeProduit ? v.prixKg : "", quantiteVendue: quantiteSuivie(v.quantiteVendue, selectedRecolte.quantite, lot.quantite) }))
          setSelectedRecolte(lot)
        }
        if (renomme) {
          // La fiche prend son nom du moment ici même : si la relecture échoue,
          // le champ ne doit pas porter un nom qu'aucune fiche de la liste ne
          // porte, la vente partirait alors sans fiche (ni SIRET, ni adresse,
          // ni exonération). Fiche absente de la liste : le champ se vide.
          setClients((liste) => liste.map((c) => (c.id === client?.id ? { ...c, nom: payload.clientNomActuel } : c)))
          setVenteData((v) => ({ ...v, client: client ? payload.clientNomActuel : "" }))
          void fetchData()
        }
      }
    } catch {
      signalerVenteIncertaine()
    } finally {
      setVenteSubmitting(false)
    }
  }

  const ouvrirSortie = (recolte: RecolteWithRelations, motif: MotifSortie) => {
    setSortieRecolte(recolte)
    setSortieData({ motif, quantite: (recolte.stockDisponibleCommercial ?? recolte.quantite).toString(), date: jourLocalISO(new Date()), notes: "" })
  }

  // Sortie en tout ou partie, à son jour : la partie sortie garde la ligne, le
  // reste redevient un lot en stock (le serveur scinde, comme pour une vente).
  const handleSortir = async () => {
    if (!sortieRecolte || sortieSubmitting) return
    const quantite = parseFloat(sortieData.quantite.replace(",", "."))
    if (!Number.isFinite(quantite) || quantite <= 0) {
      toast({ variant: "destructive", title: "Quantité invalide", description: "Indiquez une quantité supérieure à zéro." })
      return
    }
    setSortieSubmitting(true)
    try {
      // Déjà livré en partie, le lot garde sa fiche avec ses documents : la perte
      // de son reste passe par Consommations, qui la montre et l'annule.
      const requeteDe = (darVu?: string, confirmerMisDeCote = false): [string, RequestInit] => sortieRecolte.stockDisponibleCommercial != null ? ["/api/consommations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          especeId: sortieRecolte.especeId, recolteId: sortieRecolte.id, destinationId: "Pertes", quantite, unite: uniteRecolte(sortieRecolte.unite),
          ...(confirmerMisDeCote ? { confirmerMisDeCote: true } : {}),
          date: sortieData.date && sortieData.date !== jourLocalISO(new Date()) ? sortieData.date : undefined,
          ...(sortieData.notes.trim() ? { notes: sortieData.notes.trim() } : {}),
        }),
      }] : [`/api/recoltes/${sortieRecolte.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          statut: sortieData.motif,
          // Comme la vente : la sortie vaut pour le lot affiché.
          versionLue: sortieRecolte.version,
          quantiteSortie: quantite,
          // Aujourd'hui (jour du navigateur) : pas de date, le serveur garde l'instant.
          dateSortie: sortieData.date && sortieData.date !== jourLocalISO(new Date()) ? sortieData.date : undefined,
          ...(sortieData.notes.trim() ? { notes: sortieData.notes.trim() } : {}),
          ...(darVu !== undefined ? { confirmerDar: true, darVu } : {}),
          ...(confirmerMisDeCote ? { confirmerMisDeCote: true } : {}),
        }),
      }]
      let res = await fetch(...requeteDe())
      // Lot mis de côté pour une commande : la sortie n'y prend que sur décision, comme une vente.
      let misDeCoteConfirme = false
      if (res.status === 422) {
        const refus = await res.clone().json().catch(() => null)
        if (refus?.code === CODE_STOCK_MIS_DE_COTE) {
          const confirme = await confirmDialog(String(refus.error), {
            title: "Mis de côté pour une commande",
            confirmLabel: "Sortir quand même",
            cancelLabel: "Garder pour la commande",
            variant: "warning",
          })
          if (!confirme) return
          misDeCoteConfirme = true
          res = await fetch(...requeteDe(undefined, true))
        }
      }
      // Don ou consommation d'un lot pesé pendant un délai avant récolte : le
      // serveur montre le délai, et n'enregistre qu'une fois la décision confirmée.
      // La confirmation vaut pour le délai montré : changé entre-temps, il se remontre (trois fois au plus).
      for (let essai = 0; essai < 3 && res.status === 409; essai++) {
        const refus = await res.clone().json().catch(() => null)
        if (refus?.code !== CODE_DAR_A_CONFIRMER) break
        const confirme = await confirmDialog(refus.error, {
          title: "Délai avant récolte en cours",
          confirmLabel: sortieData.motif === "don" ? "Enregistrer le don" : "Enregistrer la consommation",
          cancelLabel: "Ne rien enregistrer",
          variant: "warning",
        })
        if (!confirme) return
        res = await fetch(...requeteDe(typeof refus.darVu === "string" ? refus.darVu : "", misDeCoteConfirme))
      }
      // Une passerelle qui répond à la place du serveur ne dit pas si la sortie est enregistrée.
      if (STATUTS_SANS_VERDICT.includes(res.status)) throw new TypeError("Réponse de passerelle")
      if (res.ok) {
        setSortieRecolte(null)
        toast({ title: MOTIFS_SORTIE[sortieData.motif].fait })
        fetchData()
      } else {
        const payload = await res.json().catch(() => null)
        const corrige = payload?.code === CODE_LOT_CHANGE
        toast({ variant: "destructive", title: corrige ? "Lot modifié" : "Erreur", description: payload?.error || "La sortie n'a pas pu être enregistrée", ...(corrige ? { duration: 15_000 } : {}) })
        if (corrige) {
          const lot = await relireLotOuvert(sortieRecolte)
          if (lot) setSortieData((s) => ({ ...s, quantite: quantiteSuivie(s.quantite, sortieRecolte.quantite, lot.quantite) }))
          setSortieRecolte(lot)
        }
      }
    } catch (cause) {
      // Réponse non reçue : la sortie est peut-être enregistrée. Ressaisie après rechargement, la même casse
      // était déduite deux fois (fiche du 2026-12-31). La liste se relit derrière la saisie.
      const sansReponse = envoiIncertain(cause)
      toast({
        variant: "destructive",
        title: sansReponse ? "Réponse non reçue" : "Erreur",
        // Seule la perte d'un lot déjà livré part avec une clé (Consommations) : la sortie d'un lot entier
        // modifie sa fiche, et rien ne la reconnaîtrait si elle était renvoyée.
        description: sansReponse
          ? sortieRecolte.stockDisponibleCommercial != null
            ? "La sortie est peut-être enregistrée : la liste se relit, vérifiez le reste du lot avant de recommencer. Un nouvel essai avec les mêmes valeurs ne sera pas compté deux fois sans vous le demander, même après avoir rechargé la page."
            : "La sortie est peut-être enregistrée : la liste se relit. Vérifiez le reste du lot avant de recommencer : renvoyée, la même sortie serait déduite une seconde fois."
          : "La sortie n'a pas pu être enregistrée.",
        ...(sansReponse ? { duration: 30_000 } : {}),
      })
      if (sansReponse) fetchData()
    } finally {
      setSortieSubmitting(false)
    }
  }

  // Une vente saisie par erreur s'annule ici, comme au verger ; facturée, elle se corrige par un avoir.
  const handleAnnulerVente = async (recolte: RecolteWithRelations) => {
    // La question peut rester ouverte : la réponse vaut pour la vente affichée ici,
    // pas pour celle qu'un autre poste aurait refaite entre-temps.
    const vu = vueVente({ statut: recolte.statut, version: recolte.version, clientId: recolte.clientId, clientNom: recolte.clientNom, dateVente: recolte.dateVente, montant: recolte.prixTotal, factureId: recolte.factureId })
    const quoi = `la vente de ${formatQuantite(recolte.quantite, uniteRecolte(recolte.unite))} de ${nomEspece({ id: recolte.especeId, nom: recolte.espece?.nom })}${recolte.clientNom ? ` à ${recolte.clientNom}` : ""}${recolte.dateVente ? `, du ${format(jourLocal(jourCivilStocke(recolte.dateVente) ?? recolte.dateVente), "dd/MM/yyyy", { locale: fr })}` : ""}`
    if (!(await confirmDialog(`Annuler ${quoi} ? Le lot revient en stock et sa recette est retirée de la comptabilité.`, { confirmLabel: "Annuler la vente", cancelLabel: "Conserver la vente", variant: "warning" }))) return
    try {
      const res = await fetch(`/api/recoltes/${recolte.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        // Rien de la vente ne reste sur le lot : son prix servait ensuite à valoriser le stock.
        body: JSON.stringify({ statut: "en_stock", prixKg: null, prixTotal: null, dateVente: null, clientId: null, clientNom: null, vu }),
      })
      if (!res.ok) {
        const payload = await res.json().catch(() => null)
        toast({ variant: "destructive", title: "Annulation refusée", description: payload?.error || "La vente n’a pas pu être annulée.", ...(payload?.code === CODE_FICHE_CHANGEE ? { duration: 15_000 } : {}) })
        // Vente refaite ailleurs : la liste montre celle du moment avant toute nouvelle question.
        if (payload?.code === CODE_FICHE_CHANGEE) fetchData()
        return
      }
      toast({ title: "Vente annulée", description: "Le lot est revenu en stock." })
      fetchData()
    } catch {
      toast({ title: "Erreur", description: "Gleba ne répond pas. Vérifiez votre connexion, puis réessayez.", variant: "destructive" })
    }
  }

  const handleRemettreEnStock = async (recolte: RecolteWithRelations) => {
    // Même garde que l'annulation d'une vente : remis en stock puis vendu ailleurs
    // pendant que la question reste ouverte, le lot n'est plus celui-là.
    const vu = vueVente({ statut: recolte.statut, version: recolte.version, clientId: recolte.clientId, clientNom: recolte.clientNom, dateVente: recolte.dateVente, montant: recolte.prixTotal, factureId: recolte.factureId })
    if (!(await confirmDialog("Remettre ce lot en stock ? La sortie sera annulée."))) return
    try {
      const res = await fetch(`/api/recoltes/${recolte.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ statut: "en_stock", vu }),
      })
      if (res.ok) {
        toast({ title: "Lot remis en stock" })
        fetchData()
      } else {
        const payload = await res.json().catch(() => null)
        toast({ variant: "destructive", title: "Erreur", description: payload?.error || "Le lot n'a pas pu être remis en stock", ...(payload?.code === CODE_FICHE_CHANGEE ? { duration: 15_000 } : {}) })
        if (payload?.code === CODE_FICHE_CHANGEE) fetchData()
      }
    } catch {
      toast({ title: "Erreur", variant: "destructive" })
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 aurora-bg-subtle">
      <div className="fixed inset-0 dot-grid opacity-40 pointer-events-none" aria-hidden="true" />
      {/* Header */}
      <AppHeader current="maraichage" showLune />
      <PageToolbar>
        <div className="flex items-center gap-4">
          <Link href="/">
            <Button variant="ghost" size="sm">
              <ArrowLeft className="h-4 w-4 mr-2" />
              Accueil
            </Button>
          </Link>
          <div className="flex items-center gap-2">
            <BarChart3 className="h-6 w-6 text-green-600" />
            <h1 className="text-xl font-bold">Récoltes</h1>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={fetchData} aria-label="Actualiser" title="Actualiser">
            <RefreshCw className="h-4 w-4" />
          </Button>
          {peutEcrire && <Link href="/maraichage/recoltes/saisie">
            <Button className="bg-green-600 hover:bg-green-700">
              <Plus className="h-4 w-4 mr-1" />
              Nouvelle récolte
            </Button>
          </Link>}
        </div>
      </PageToolbar>

      <main className="container mx-auto px-4 py-6 space-y-6">
        {/* Filtres */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <div className="flex items-center gap-2">
            <span className="text-sm text-muted-foreground">Année :</span>
            <Select value={selectedAnnee} onValueChange={(v) => setSelectedAnnee(v)}>
              <SelectTrigger className="w-[120px]">
                <SelectValue placeholder="Toutes" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Toutes</SelectItem>
                {years.map((year) => (
                  <SelectItem key={year} value={year.toString()}>{year}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-sm text-muted-foreground">Espèce :</span>
            <Select value={selectedEspece} onValueChange={(v) => setSelectedEspece(v)}>
              <SelectTrigger className="w-[180px]">
                <SelectValue placeholder="Toutes" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Toutes</SelectItem>
                {especes.map((e) => (
                  <SelectItem key={e.id} value={e.id}>{nomEspece(e)}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {selectedAnnee !== "all" && <p className="w-full text-sm text-muted-foreground">Le stock suit l’année de récolte ; les ventes et les autres sorties, l’année où elles ont eu lieu.</p>}
        </div>

        {/* Stats : non lues, elles diraient « 0 kg en stock ». */}
        {!erreurChargement && <div className="grid grid-cols-2 gap-3 md:gap-4 max-md:[&>*>*]:px-3 max-md:[&>*>*:first-child]:pt-3 max-md:[&>*>*:last-child]:pb-3 max-md:[&_.text-2xl]:text-xl md:grid-cols-4">
          <Card className="border-green-200 bg-green-50">
            <CardContent className="pt-4">
              <div className="flex items-center gap-2 mb-1">
                <Package className="h-4 w-4 text-green-600" />
                <p className="text-sm text-green-700">En stock</p>
              </div>
              <p className="text-2xl font-bold text-green-800">
                {formatQuantiteParUnite(stockParUnite)}
              </p>
              {Object.keys(boutiqueParUnite).length > 0 && <p className="text-xs text-green-700">et {formatQuantiteParUnite(boutiqueParUnite)} en boutique</p>}
              <p className="text-xs text-green-600">Valeur : {formatMontant(stockValeur)}</p>
              {stockMethode && (
                <p className="text-[11px] text-green-700/80">{stockMethode}</p>
              )}
              {(perimesCount > 0 || bientotPerimesCount > 0) && (
                <div className="mt-1 flex gap-2 text-xs">
                  {perimesCount > 0 && (
                    <span className="text-red-600">{perimesCount} périmé(s)</span>
                  )}
                  {bientotPerimesCount > 0 && (
                    <span className="text-amber-600">{bientotPerimesCount} bientôt</span>
                  )}
                </div>
              )}
            </CardContent>
          </Card>
          <Card className="border-blue-200 bg-blue-50">
            <CardContent className="pt-4">
              <div className="flex items-center gap-2 mb-1">
                <ShoppingCart className="h-4 w-4 text-blue-600" />
                <p className="text-sm text-blue-700">Vendu</p>
              </div>
              <p className="text-2xl font-bold text-blue-800">
                {formatQuantiteParUnite(venduParUnite)}
              </p>
              <p className="text-xs text-blue-600">{venduRecoltes.length} vente(s)</p>
            </CardContent>
          </Card>
          <Card className="border-emerald-200 bg-emerald-50">
            <CardContent className="pt-4">
              <div className="flex items-center gap-2 mb-1">
                <Euro className="h-4 w-4 text-emerald-600" />
                <p className="text-sm text-emerald-700">CA Ventes</p>
              </div>
              {revenusVentes === null ? <p className="text-2xl font-bold text-emerald-800">—</p> : (
                <div data-testid="ca-ventes">
                  {lignesRevenus(revenusVentes.montants, devise!).map(([monnaie, montant]) => (
                    <p key={monnaie} className="text-2xl font-bold text-emerald-800">{formatMontantDevise(montant, monnaie as Devise)}</p>
                  ))}
                  {avoirsVentes > 0 && <p className="text-[11px] text-emerald-700/80">Net des avoirs émis sur ces ventes</p>}
                  {revenusVentes.aVerifier > 0 && <p className="text-[11px] text-amber-800">{revenusVentes.aVerifier} vente(s) hors total : devise à vérifier</p>}
                </div>
              )}
              {historiqueTronque !== null && (
                <p className="text-[11px] text-emerald-700/80">
                  Sur les {PLAFOND_HISTORIQUE} sorties les plus récentes ({historiqueTronque} au total) : choisissez une année pour le détail.
                </p>
              )}
            </CardContent>
          </Card>
          <Card className="border-orange-200 bg-orange-50">
            <CardContent className="pt-4">
              <div className="flex items-center gap-2 mb-1">
                <AlertTriangle className="h-4 w-4 text-orange-600" />
                <p className="text-sm text-orange-700">Pertes</p>
              </div>
              <p className="text-2xl font-bold text-orange-800">
                {formatQuantiteParUnite(ventiler(perteRecoltes))}
              </p>
              {consoPersoRecoltes.length > 0 && (
                <p className="mt-1 text-xs text-orange-700/80">
                  dont conso perso à part : {formatQuantiteParUnite(ventiler(consoPersoRecoltes))}
                </p>
              )}
              {donRecoltes.length > 0 && (
                <p className="mt-1 text-xs text-orange-700/80">
                  dons à part : {formatQuantiteParUnite(ventiler(donRecoltes))}
                </p>
              )}
              {ecartRecoltes.length > 0 && (
                <p className="mt-1 text-xs text-orange-700/80">
                  écarts d&apos;inventaire à part : {formatQuantiteParUnite(ventiler(ecartRecoltes))}
                </p>
              )}
            </CardContent>
          </Card>
        </div>}

        {/* Tabs */}
        <Tabs value={activeTab} onValueChange={setActiveTab}>
          {/* Responsive 360px — 3 onglets + compteurs : TabsList inline-flex h-9 clippe sinon */}
          <TabsList className="mb-4 flex-wrap h-auto gap-y-1">
            <TabsTrigger value="stock" className="flex items-center gap-2">
              <Package className="h-4 w-4" />
              Stock ({nombreEnStock})
            </TabsTrigger>
            <TabsTrigger value="vendu" className="flex items-center gap-2">
              <ShoppingCart className="h-4 w-4" />
              Vendu ({venduRecoltes.length})
            </TabsTrigger>
            <TabsTrigger value="perte" className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4" />
              Sorties ({nombreSorties})
            </TabsTrigger>
          </TabsList>

          {/* Stock */}
          <TabsContent value="stock">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Récoltes en stock</CardTitle>
              </CardHeader>
              <CardContent>
                {data.some((r) => r.produitsBoutique?.length) && <p className="mb-3 text-sm text-muted-foreground">Les récoltes mises en boutique sont suivies dans leur catalogue. <Link className="text-primary underline" href="/boutique?tab=produits">Voir les stocks boutique</Link></p>}
                {enBoutiqueRecoltes.length > 0 && (
                  <Table className="mb-4" data-testid="recoltes-en-boutique">
                    <TableHeader>
                      <TableRow>
                        <TableHead>Date</TableHead>
                        <TableHead>Espèce</TableHead>
                        <TableHead>Variété</TableHead>
                        <TableHead>Planche</TableHead>
                        <TableHead className="text-right">Récolté</TableHead>
                        <TableHead>Suivi</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {enBoutiqueRecoltes.map((r) => (
                        <TableRow key={r.id}>
                          <TableCell>
                            <Link className="text-primary underline" href={`/maraichage/recoltes/${r.id}`} title="Ouvrir la fiche de cette récolte">
                              {format(jourLocal(r.date), "dd/MM/yyyy", { locale: fr })}
                            </Link>
                          </TableCell>
                          <TableCell>
                            <span className="font-medium">{nomEspece({ id: r.especeId, nom: r.espece?.nom })}</span>
                            <LienSuiviLot type="recolte" id={r.id} nom={`${nomEspece({ id: r.especeId, nom: r.espece?.nom })}, ${format(jourLocal(r.date), "dd/MM/yyyy", { locale: fr })}`} />
                          </TableCell>
                          <TableCell>{r.culture?.variete?.nom ?? r.culture?.variete?.id ?? "-"}</TableCell>
                          <TableCell>{r.culture?.planche?.nom || "-"}</TableCell>
                          <TableCell className="text-right">{formatQuantite(r.quantite, uniteRecolte(r.unite))}{!r.horsStock && <span className="block text-xs text-muted-foreground">dont {formatQuantite(r.stockBoutique ?? 0, uniteRecolte(r.unite))} en boutique</span>}</TableCell>
                          <TableCell><Badge variant="outline" className="border-blue-300 text-blue-800" title="Son stock se suit et se corrige sur son produit de la boutique">En boutique</Badge></TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
                {isLoading || stockRecoltes.length === 0 ? (
                  <p className="text-muted-foreground" role={erreurChargement ? "alert" : undefined}>
                    {messageSansLigne(enBoutiqueRecoltes.length > 0 ? "Aucune autre récolte en stock" : "Aucune récolte en stock")}
                  </p>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Date</TableHead>
                        <TableHead>Espèce</TableHead>
                        <TableHead>Variété</TableHead>
                        <TableHead>Planche</TableHead>
                        <TableHead className="text-right">Quantité</TableHead>
                        <TableHead>Péremption</TableHead>
                        <TableHead className="text-right">Valeur est.</TableHead>
                        <TableHead className="text-right">Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {stockRecoltes.map((r) => {
                        const isPerime = r.datePeremption ? joursAvantDLC(r.datePeremption) < 0 : false
                        const daysLeft = r.datePeremption ? joursAvantDLC(r.datePeremption) : null
                        const isBientotPerime = daysLeft !== null && daysLeft >= 0 && daysLeft <= 3

                        return (
                          <TableRow
                            key={r.id}
                            className={isPerime ? "bg-red-50" : isBientotPerime ? "bg-amber-50" : ""}
                          >
                            <TableCell>
                              {/* Seul accès à la fiche de la récolte (correction de la date, de la quantité, des notes). */}
                              <Link
                                className="text-primary underline"
                                href={`/maraichage/recoltes/${r.id}`}
                                title="Ouvrir la fiche de cette récolte"
                              >
                                {format(jourLocal(r.date), "dd/MM/yyyy", { locale: fr })}
                              </Link>
                            </TableCell>
                            <TableCell>
                              <div className="flex items-center gap-2">
                                <div
                                  className="w-3 h-3 rounded-full"
                                  style={{ backgroundColor: r.espece?.famille?.couleur || '#888' }}
                                />
                                <span className="font-medium">{nomEspece({ id: r.especeId, nom: r.espece?.nom })}</span>
                              </div>
                              <LienSuiviLot type="recolte" id={r.id} nom={`${nomEspece({ id: r.especeId, nom: r.espece?.nom })}, ${format(jourLocal(r.date), "dd/MM/yyyy", { locale: fr })}`} />
                            </TableCell>
                            <TableCell>{r.culture?.variete?.nom ?? r.culture?.variete?.id ?? "-"}</TableCell>
                            <TableCell>
                              {r.culture
                                ? r.culture.planche?.nom || "-"
                                : <Badge variant="outline" className="border-slate-300 text-slate-600" title="Lot né d'un comptage du stock, sans récolte d'origine">Comptage</Badge>}
                            </TableCell>
                            <TableCell className="text-right font-medium text-green-600">
                              {formatQuantite(r.quantite, uniteRecolte(r.unite))}
                            </TableCell>
                            <TableCell>
                              {r.datePeremption ? (
                                <div className="flex items-center gap-1">
                                  {isPerime ? (
                                    <AlertTriangle className="h-4 w-4 text-red-500" />
                                  ) : isBientotPerime ? (
                                    <Timer className="h-4 w-4 text-amber-500" />
                                  ) : (
                                    <Clock className="h-4 w-4 text-slate-400" />
                                  )}
                                  <span className={
                                    isPerime ? "text-red-600 font-medium" :
                                    isBientotPerime ? "text-amber-600" :
                                    "text-slate-600"
                                  }>
                                    {format(jourLocal(r.datePeremption), "dd/MM", { locale: fr })}
                                    {daysLeft !== null && daysLeft >= 0 && (
                                      <span className="text-xs ml-1">
                                        ({daysLeft === 0 ? "aujourd'hui" : `J-${daysLeft}`})
                                      </span>
                                    )}
                                    {isPerime && <span className="text-xs ml-1">(périmé)</span>}
                                  </span>
                                </div>
                              ) : (
                                <span className="text-muted-foreground">-</span>
                              )}
                            </TableCell>
                            <TableCell className="text-right text-blue-600">
                              {r.valorisation && r.valorisation.source !== "aucune" ? (
                                <span title={libelleValorisationLot(r.valorisation, devise)}>
                                  {formatMontant(r.valorisation.valeur)}
                                  <span className="block text-[10px] text-muted-foreground">
                                    {devise === null ? "—" : formatPrixUnitaire(r.valorisation.prixUnitaire, devise)} {symbole} / {libelleUniteQuantite(r.valorisation.unite, 1)}, {libelleCourtValorisation(r.valorisation)}
                                  </span>
                                </span>
                              ) : (
                                <span className="text-muted-foreground">
                                  -
                                  <span className="block text-[10px]">
                                    sans prix en {libelleUniteQuantite(uniteRecolte(r.unite), 2)}
                                  </span>
                                </span>
                              )}
                            </TableCell>
                            <TableCell className="text-right">
                              {r.blocage
                                ? <span className="block text-xs text-red-700">{repereBlocage(r.blocage)}</span>
                                : <Link className="block text-sm text-primary underline" href={`/comptabilite/factures?tab=livraisons&stock=recolte:${r.id}`}>Préparer un BL</Link>}
                              <div className="flex flex-wrap justify-end gap-1">
                                <BoutonPartagerRecolte recolteId={r.id} />
                                <EtiquettesCaisses
                                  api={`/api/recoltes/${r.id}`}
                                  quantite={r.quantite}
                                  nom={`${nomEspece({ id: r.especeId, nom: r.espece?.nom })}, ${format(jourLocal(r.date), "dd/MM/yyyy", { locale: fr })}`}
                                />
                                <Button variant="outline" size="sm" disabled={r.stockDisponibleCommercial != null || venteSubmitting || isLoading} onClick={() => openVenteDialog(r)}>
                                  <Euro className="h-4 w-4 mr-1" />
                                  Vendre
                                </Button>
                                <Button variant="ghost" size="sm" disabled={r.stockDisponibleCommercial != null} onClick={() => ouvrirSortie(r, "consomme")}>
                                  Conso perso
                                </Button>
                                <Button variant="ghost" size="sm" disabled={r.stockDisponibleCommercial != null} onClick={() => ouvrirSortie(r, "don")}>
                                  Don
                                </Button>
                                <Button variant="ghost" size="sm" disabled={r.horsStock || r.stockDisponibleCommercial === 0} title={r.horsStock ? "Son stock est en boutique : corrigez-le sur le produit" : undefined} onClick={() => ouvrirSortie(r, "perte")}>
                                  Perte
                                </Button>
                                <Button variant="ghost" size="sm" aria-label={`Supprimer la récolte : ${nomEspece({ id: r.especeId, nom: r.espece?.nom })}, ${format(jourLocal(r.date), "dd/MM/yyyy", { locale: fr })}`} disabled={!peutEcrire || r.stockDisponibleCommercial != null || r.culture == null} title={r.culture == null ? "Lot né d'un comptage : corrigez le stock par un nouveau comptage" : undefined} onClick={() => handleDelete(r.id)}>
                                  <Trash2 className="h-4 w-4 text-red-500" />
                                </Button>
                              </div>
                            </TableCell>
                          </TableRow>
                        )
                      })}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>
          </TabsContent>

          {/* Vendu */}
          <TabsContent value="vendu">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Récoltes vendues</CardTitle>
              </CardHeader>
              <CardContent>
                {venduRecoltes.length === 0 ? (
                  <p className="text-muted-foreground" role={erreurChargement ? "alert" : undefined}>
                    {messageSansLigne("Aucune vente enregistrée")}
                  </p>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Date vente</TableHead>
                        <TableHead>Espèce</TableHead>
                        <TableHead className="text-right">Quantité</TableHead>
                        <TableHead className="text-right">Prix unitaire</TableHead>
                        <TableHead className="text-right">Total</TableHead>
                        <TableHead>Client</TableHead>
                        <TableHead>Facture</TableHead>
                        <TableHead>Communauté</TableHead>
                        <TableHead className="text-right">Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {venduRecoltes.map((r) => (
                        <TableRow key={r.id}>
                          <TableCell>
                            {r.dateVente ? format(jourLocal(jourCivilStocke(r.dateVente) ?? r.dateVente), "dd/MM/yyyy", { locale: fr }) : "-"}
                          </TableCell>
                          <TableCell>
                            <div className="flex items-center gap-2">
                              <div
                                className="w-3 h-3 rounded-full"
                                style={{ backgroundColor: r.espece?.famille?.couleur || '#888' }}
                              />
                              <span>{nomEspece({ id: r.especeId, nom: r.espece?.nom })}</span>
                            </div>
                            <LienSuiviLot type="recolte" id={r.id} nom={`${nomEspece({ id: r.especeId, nom: r.espece?.nom })}, ${format(jourLocal(r.date), "dd/MM/yyyy", { locale: fr })}`} />
                          </TableCell>
                          <TableCell className="text-right">
                            {formatQuantite(r.quantite, uniteRecolte(r.unite))}
                          </TableCell>
                          <TableCell className="text-right">
                            {r.prixKg ? formatPrixVente(r) : "-"}
                          </TableCell>
                          <TableCell className="text-right font-medium text-green-600">
                            {r.prixTotal ? formatMontantPiece(r.prixTotal, r, devise) : "-"}
                            {!!r.avoirsTTC && <span className="block text-xs font-normal text-muted-foreground">dont {formatMontantPiece(r.avoirsTTC, r, devise)} d’avoir</span>}
                          </TableCell>
                          <TableCell>{r.clientNom || "-"}</TableCell>
                          <TableCell>
                            {r.factureId ? (
                              <Link href={`/comptabilite/factures?id=${r.factureId}`}>
                                <Button variant="ghost" size="sm" aria-label={`Voir la facture de la vente : ${nomEspece({ id: r.especeId, nom: r.espece?.nom })}`}>
                                  <FileText className="h-4 w-4" />
                                </Button>
                              </Link>
                            ) : "-"}
                          </TableCell>
                          <TableCell><BoutonPartagerRecolte recolteId={r.id} /></TableCell>
                          <TableCell className="text-right">
                            {(!r.factureId || r.factureCouverte) && (
                              <Button variant="ghost" size="sm" className="text-red-700" disabled={!peutEcrire} onClick={() => handleAnnulerVente(r)}>
                                Annuler la vente
                              </Button>
                            )}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>
          </TabsContent>

          {/* Pertes */}
          <TabsContent value="perte">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Sorties de stock</CardTitle>
              </CardHeader>
              <CardContent>
                {nombreSorties === 0 ? (
                  <p className="text-muted-foreground" role={erreurChargement ? "alert" : undefined}>
                    {messageSansLigne("Aucune perte, consommation personnelle ni don enregistré")}
                  </p>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Date récolte</TableHead>
                        <TableHead>Sortie le</TableHead>
                        <TableHead>Type</TableHead>
                        <TableHead>Espèce</TableHead>
                        <TableHead>Variété</TableHead>
                        <TableHead className="text-right">Quantité</TableHead>
                        <TableHead>Notes</TableHead>
                        <TableHead>Communauté</TableHead>
                        <TableHead className="text-right">Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {sortiesRecoltes.map((r) => (
                        <TableRow key={r.id}>
                          {/* Jour civil stocké : `new Date(r.date)` reculait d'un jour à l'ouest d'UTC. */}
                          <TableCell>{format(jourLocal(r.date), "dd/MM/yyyy", { locale: fr })}</TableCell>
                          {/* Jour seul (minuit UTC) ou instant d'une sortie du jour : `jourCivilStocke` lit les deux. */}
                          <TableCell>{r.dateSortie ? format(jourLocal(jourCivilStocke(r.dateSortie) ?? r.dateSortie), "dd/MM/yyyy", { locale: fr }) : "-"}</TableCell>
                          <TableCell>
                            {r.statut === "ecart" ? (
                              <Badge variant="outline" className="border-slate-300 text-slate-600">Écart d&apos;inventaire</Badge>
                            ) : r.statut === "a_completer" ? (
                              <Badge variant="outline" className="border-amber-300 text-amber-800">À compléter</Badge>
                            ) : (
                              <Badge variant="outline" className={MOTIFS_SORTIE[r.statut as MotifSortie]?.badge ?? ""}>
                                {MOTIFS_SORTIE[r.statut as MotifSortie]?.libelle ?? r.statut}
                              </Badge>
                            )}
                          </TableCell>
                          <TableCell>{nomEspece({ id: r.especeId, nom: r.espece?.nom })}</TableCell>
                          <TableCell>{r.culture?.variete?.nom ?? r.culture?.variete?.id ?? "-"}</TableCell>
                          <TableCell className={`text-right ${r.statut === "perte" ? "text-orange-600" : r.statut === "don" ? "text-violet-700" : r.statut === "ecart" ? "text-slate-600" : "text-sky-700"}`}>
                            {formatQuantite(r.quantite, uniteRecolte(r.unite))}
                          </TableCell>
                          <TableCell className="text-muted-foreground">{r.notes || "-"}</TableCell>
                          <TableCell><BoutonPartagerRecolte recolteId={r.id} /></TableCell>
                          <TableCell className="text-right">
                            {r.statut === "ecart" ? (
                              <span className="text-xs text-muted-foreground">Corrigé par un comptage</span>
                            ) : r.consommationId != null ? (
                              <span className="text-xs text-muted-foreground">Via Stocks &gt; Consommations</span>
                            ) : (
                              <Button variant="ghost" size="sm" disabled={!peutEcrire} onClick={() => handleRemettreEnStock(r)}>
                                Remettre en stock
                              </Button>
                            )}
                          </TableCell>
                        </TableRow>
                      ))}
                      {/* Lecture seule : le mouvement se corrige sur son bon, sa facture ou sa sortie. */}
                      {partsSorties.map(({ lot: r, poste, unite, quantite }) => (
                        <TableRow key={`${r.id}-${poste}-${unite}`} data-testid="sortie-a-part">
                          <TableCell>{format(jourLocal(r.date), "dd/MM/yyyy", { locale: fr })}</TableCell>
                          <TableCell>-</TableCell>
                          <TableCell><Badge variant="outline" className="border-blue-300 text-blue-800">{LIBELLES_SORTIE_A_PART[poste] ?? poste}</Badge></TableCell>
                          <TableCell>{nomEspece({ id: r.especeId, nom: r.espece?.nom })}</TableCell>
                          <TableCell>{r.culture?.variete?.nom ?? r.culture?.variete?.id ?? "-"}</TableCell>
                          <TableCell className="text-right">{formatQuantite(quantite, unite)}</TableCell>
                          <TableCell className="text-muted-foreground">
                            Part d’un lot de {formatQuantite(r.quantite, uniteRecolte(r.unite))}
                            {(r.stockDisponibleCommercial ?? 0) > 0 ? `, ${formatQuantite(r.stockDisponibleCommercial!, uniteRecolte(r.unite))} encore en stock` : (r.stockBoutique ?? 0) > 0 ? "" : ", soldé"}{(r.stockBoutique ?? 0) > 0 && `, ${formatQuantite(r.stockBoutique!, uniteRecolte(r.unite))} en boutique`}
                          </TableCell>
                          <TableCell>-</TableCell>
                          <TableCell className="text-right">
                            <LienSuiviLot type="recolte" id={r.id} nom={`${nomEspece({ id: r.especeId, nom: r.espece?.nom })}, ${format(jourLocal(r.date), "dd/MM/yyyy", { locale: fr })}`} />
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>

        {/* Dialog Sortie hors vente */}
        <Dialog open={sortieRecolte !== null} onOpenChange={(ouvert) => { if (!ouvert) setSortieRecolte(null) }}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Sortir du stock</DialogTitle>
              <DialogDescription>{sortieRecolte?.stockDisponibleCommercial != null ? "Perte ou destruction de ce qu’il reste d’un lot déjà livré en partie." : "Perte, consommation personnelle ou don : la vente se fait par le bouton Vendre."}</DialogDescription>
            </DialogHeader>
            {sortieRecolte && (
              <form noValidate className="space-y-4" onSubmit={(e) => { e.preventDefault(); handleSortir() }}>
                <div className="p-3 bg-orange-50 rounded-lg">
                  <p className="text-sm text-orange-800">
                    {nomEspece({ id: sortieRecolte.especeId, nom: sortieRecolte.espece?.nom })} - {formatQuantite(sortieRecolte.stockDisponibleCommercial ?? sortieRecolte.quantite, uniteRecolte(sortieRecolte.unite))} en stock
                    {sortieRecolte.culture?.variete && ` (${sortieRecolte.culture.variete.nom ?? sortieRecolte.culture.variete.id})`}
                  </p>
                </div>
                {sortieRecolte.stockDisponibleCommercial == null && <div>
                  <Label htmlFor="sortie-motif">Motif</Label>
                  <SelectNatif id="sortie-motif" value={sortieData.motif} onChange={(e) => setSortieData({ ...sortieData, motif: e.target.value as MotifSortie })}>
                    {(Object.keys(MOTIFS_SORTIE) as MotifSortie[]).map((motif) => (
                      <option key={motif} value={motif}>{MOTIFS_SORTIE[motif].libelle}</option>
                    ))}
                  </SelectNatif>
                </div>}
                <div className="grid grid-cols-1 gap-4 min-[360px]:grid-cols-2">
                  <div>
                    <Label htmlFor="sortie-quantite">Quantité ({libelleUniteQuantite(uniteRecolte(sortieRecolte.unite), 2)})</Label>
                    <ChampNombre
                      id="sortie-quantite"
                      {...saisieQuantite(uniteRecolte(sortieRecolte.unite))}
                      value={sortieData.quantite}
                      onChange={(e) => setSortieData({ ...sortieData, quantite: e.target.value })}
                    />
                  </div>
                  <div>
                    <Label htmlFor="sortie-date">Jour de la sortie</Label>
                    <Input
                      id="sortie-date"
                      type="date"
                      required
                      max={jourLocalISO(new Date())}
                      value={sortieData.date}
                      onChange={(e) => setSortieData({ ...sortieData, date: e.target.value })}
                    />
                  </div>
                </div>
                <div>
                  <Label htmlFor="sortie-notes">Note (facultatif)</Label>
                  <Textarea id="sortie-notes" rows={2} maxLength={500} value={sortieData.notes} onChange={(e) => setSortieData({ ...sortieData, notes: e.target.value })} />
                </div>
                <p className="text-xs text-muted-foreground">
                  Une sortie partielle laisse le reste du lot en stock. Elle s&apos;annule depuis {sortieRecolte.stockDisponibleCommercial != null ? "Stocks, dans Consommations" : "l’onglet Sorties"}.
                </p>
                <Button type="submit" className="w-full" disabled={sortieSubmitting}>
                  {sortieSubmitting ? "Enregistrement…" : "Enregistrer la sortie"}
                </Button>
              </form>
            )}
          </DialogContent>
        </Dialog>

        {/* Dialog Vente */}
        <Dialog open={showVenteDialog} onOpenChange={(ouvert) => {
          venteFermee.current = !ouvert
          if (!ouvert && verificationVente) void fetchData()
          setShowVenteDialog(ouvert)
        }}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Vendre cette récolte</DialogTitle>
              <DialogDescription>
                Indiquez le client, le prix et le jour où la vente a eu lieu.
              </DialogDescription>
            </DialogHeader>
            {selectedRecolte && (
              <div className="space-y-4">
                <div className="p-3 bg-green-50 rounded-lg">
                  <p className="text-sm text-green-700">
                    {nomEspece({ id: selectedRecolte.especeId, nom: selectedRecolte.espece?.nom })} - {formatQuantite(selectedRecolte.quantite, uniteRecolte(selectedRecolte.unite))}
                    {selectedRecolte.culture?.variete && ` (${selectedRecolte.culture.variete.nom ?? selectedRecolte.culture.variete.id})`}
                  </p>
                </div>
                <ListesNonLues
                  listes={{ nonLues: clientsNonLus ? ["clients"] : [], enCours: isLoading, reessayer: () => void fetchData() }}
                  suite="Un nom tapé ici n’est pas relié à une fiche client."
                />
                <div>
                  <Label htmlFor="vente-client">Client</Label>
                  <Combobox
                    id="vente-client"
                    value={venteData.client}
                    onValueChange={(v) => setVenteData({ ...venteData, client: v })}
                    options={clientOptions}
                    placeholder="Nom du client"
                  />
                  {!clientChoisi(clientOptions, venteData.client) && nomDePlusieursFiches(clients, venteData.client) && (
                    <p role="status" className="mt-1 text-sm text-amber-800">{CLIENT_HOMONYME_A_CHOISIR}</p>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <Label htmlFor="vente-prix">Prix {prixParUnite(uniteRecolte(selectedRecolte.unite))} ({symbole})</Label>
                    <ChampNombre
                      id="vente-prix"
                      step="0.01"
                      min="0"
                      value={venteData.prixKg}
                      onChange={(e) => setVenteData({ ...venteData, prixKg: e.target.value })}
                    />
                  </div>
                  <div>
                    <Label htmlFor="vente-quantite">Quantité vendue ({libelleUniteQuantite(uniteRecolte(selectedRecolte.unite), 2)})</Label>
                    <ChampNombre
                      id="vente-quantite"
                      {...saisieQuantite(uniteRecolte(selectedRecolte.unite))}
                      value={venteData.quantiteVendue}
                      onChange={(e) => setVenteData({ ...venteData, quantiteVendue: e.target.value })}
                    />
                  </div>
                </div>
                <div>
                  <Label htmlFor="vente-date">Jour de la vente</Label>
                  <Input
                    id="vente-date"
                    type="date"
                    required
                    min={jourCivilStocke(selectedRecolte.date) ?? undefined}
                    max={jourLocalISO(new Date())}
                    value={venteData.dateVente}
                    onChange={(e) => setVenteData({ ...venteData, dateVente: e.target.value })}
                    aria-describedby={refusJourVente ? "vente-jour-refus" : undefined}
                  />
                  {refusJourVente
                    ? <p id="vente-jour-refus" role="status" className="mt-1 text-sm text-amber-800">{refusJourVente}</p>
                    : selectedRecolte.blocage && <p className="mt-1 text-sm text-amber-800">{repereBlocage(selectedRecolte.blocage)}. Seule une vente faite avant ce jour peut être notée.</p>}
                </div>
                {venteData.prixKg && venteData.quantiteVendue && (
                  <div className="p-3 bg-blue-50 rounded-lg">
                    <p className="text-sm text-blue-700">
                      Total: <span className="font-bold">
                        {formatMontant(arrondiDevise(parseFloat(venteData.prixKg) * parseFloat(venteData.quantiteVendue), devise))}
                      </span>
                    </p>
                  </div>
                )}
                <div className="flex items-center space-x-2">
                  <Checkbox
                    id="creerFacture"
                    checked={venteData.creerFacture}
                    onCheckedChange={(checked) => setVenteData({ ...venteData, creerFacture: checked === true })}
                  />
                  <label htmlFor="creerFacture" className="text-sm">
                    Créer une facture automatiquement
                  </label>
                </div>
                {verificationVente && (
                  <p role="alert" className="text-sm text-amber-900 dark:text-amber-200">
                    <strong>Vente à vérifier.</strong> {verificationVente}
                  </p>
                )}
                <Button
                  onClick={verificationVente ? verifierVente : handleVendre}
                  className="w-full min-h-11"
                  disabled={venteSubmitting}
                >
                  {verificationVente
                    ? venteSubmitting ? "Vérification…" : "Vérifier le lot"
                    : venteSubmitting ? "Enregistrement…" : "Confirmer la vente"}
                </Button>
              </div>
            )}
          </DialogContent>
        </Dialog>
      </main>
    </div>
  )
}
