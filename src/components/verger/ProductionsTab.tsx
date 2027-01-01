"use client"

/**
 * Onglet Productions - Récoltes fruits + Production bois
 */

import { LienSuiviLot } from "@/components/blocage/LienSuiviLot"
import { saisieInvalide } from "@/lib/saisie/saisies-invalides"
import { arrondiDevise } from "@/lib/comptabilite/arrondi"
import * as React from "react"
import { useSearchParams } from "next/navigation"
import { ReglementVente, paiementVenteInitial } from "./ReglementVente"
import { ReglementsDialog } from "@/components/comptabilite/ReglementsDialog"
import { EchecChargement } from './EchecChargement'
import { ListesNonLues } from '@/components/ui/listes-non-lues'
import { envoyerAvecConfirmationLait } from '@/lib/elevage/confirmation-lait'
import { MontantCommercial, PiecesCommerciales, QuantiteCommerciale, RevenusProductions } from './SuiviVenteCommerciale'
import type { MarcheDeCloture, VenteCommercialeVerger } from '@/lib/verger/suivi-commercial-types'
import { envoyerAvecReclassement } from '@/lib/verger/demande-reclassement'
import { montantVenteFruit } from '@/lib/verger/montant-vente'
import { quantiteBois } from "@/lib/commercial/stock-types"
import Link from "next/link"
import { joursAvantPeremptionLot } from "@/lib/verger/disponibilite-lot"
import { stockVendable } from "@/lib/verger/stock-vendable"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { confirmDialog } from "@/lib/global-dialog"
import { alerteSaisonRecolteArbre, retirerMarqueSaison, type PeriodeRecolteVariete } from "@/lib/verger/saison-recolte-arbre"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { ChampDecimal, ChampNombre } from "@/components/ui/champ-decimal"
import { Label } from "@/components/ui/label"
import { Checkbox } from "@/components/ui/checkbox"
import { Badge } from "@/components/ui/badge"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { SelectNatif } from "@/components/ui/select-natif"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { EtiquettesCaisses } from "@/components/etiquettes/EtiquettesCaisses"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import {
  Apple,
  Axe,
  Trash2,
  Package,
  ShoppingCart,
  AlertTriangle,
  Euro,
  FileText,
  Plus,
  Sprout,
  Home,
  Pencil,
  RotateCcw,
  FlaskConical,
} from "lucide-react"
import { ProduitsTransformesSubTab, TransformationDialog } from "./ProduitsTransformes"
import { Combobox } from "@/components/ui/combobox"
import { useToast } from "@/hooks/use-toast"
import { usePeutEcrire } from "@/components/exploitation/ZoneSaisie"
import { TITRE_FICHE_MODIFIEE, avecVersionLigne, conflitDansDialogue } from "@/hooks/use-version-fiche"
import { AssistantPlantationDialog } from "./AssistantPlantationDialog"
import { todayLocalISO, formatNombre, symboleDevise } from '@/lib/format-utils'
import { useDevise } from "@/hooks/use-devise"
import type { Devise } from "@/lib/territoires"
import { lectureRatee } from "@/hooks/use-listes-de-choix"
import { updateDashboardSearchParams } from '@/lib/dashboard-navigation'
import { estSortieDeCloture, labelStatutRecolteArbre, recolteArbreAVenir, resteLotRecolteArbre } from '@/lib/verger/statut-recolte-arbre'
import { refusBoisAvantPlantation, refusProductionBoisFuture, refusRecolteArbreFuture, refusRecolteAvantPlantation } from '@/lib/verger/date-recolte-arbre'
import { estTypeArbreFruitier } from '@/lib/verger/types-arbre'
import { apresChangementDeChoix } from '@/lib/saisie/changement-de-choix'
import { jourAffiche, jourCivilStocke } from '@/lib/jour-civil'
import { refusVenteBloquee, repereBlocage, type BlocageActif } from '@/lib/blocage/blocage'
import { avecEtatVu, vueLot, vueVente } from '@/lib/api/etat-vu'
import { CODE_LOT_CHANGE } from '@/lib/api/lot-change'
import { CODE_ENVOI_ANNULE } from '@/lib/creation-cliente'
import { cibleDe, lireValeurCible, motifRefusEffectifSaisi, nombreArbres, valeurCible, type LigneCiblee } from '@/lib/verger/cible'
import { lireNoterOuverture } from '@/lib/verger/noter-sur-lot'
import { ArbreChoisi, effectifLotAu, lireLotsArbres, lotChoisi, NomCible, OptionsCibles, PrecisionLot, type LotArbresChoix } from '@/components/verger/ChoixCible'
import { ecartIdentiteFruit } from '@/lib/verger/identite-fruit'
// QA cmsjhmi58 puis cmvnp0dm9 — type et volume d'un lot de bois affichés par
// la source partagée avec la facture (« Élagage », « 0,2 m³ »), jamais par la
// valeur technique.
import {
  libellePoidsBois,
  libelleTypeBois,
  libelleVolumeBois,
  resumeLotBois,
  TYPES_PRODUCTION_BOIS,
} from '@/lib/verger/production-bois'
import {
  CLIENT_HOMONYME_A_CHOISIR,
  clientChoisi,
  nomDePlusieursFiches,
  optionsClients,
  type FicheAChoisir,
} from '@/lib/comptabilite/rattachement-client'

// ============================================================
// Types
// ============================================================

interface Arbre {
  id: number
  nom: string
  type: string
  espece?: string | null
  variete?: string | null
  /** Période de récolte de la variété (référentiel), servie par GET /api/arbres. */
  periodeRecolteVariete?: PeriodeRecolteVariete | null
  parcelleGeo?: { id: string; nom: string } | null
  datePlantation?: string | null
  rang?: string | null
  place?: number | null
}

interface ParcelleOption {
  id: string
  nom: string
}

type Client = FicheAChoisir

interface SortieVerger { id: string; nature: string; quantite: number; unite: string; date: string; notes: string | null; marche?: MarcheDeCloture }

/** Numéro du lot sous son nom : deux caisses du même arbre et du même jour se distinguent (fiche du 2026-12-27). */
/** Une clé par sortie voulue, gardée jusqu'à sa confirmation : recommencée après une coupure, la même sortie ne compte qu'une fois. */
function useCleDeSortie() {
  const derniere = React.useRef<{ sortie: string; cle: string } | null>(null)
  return {
    lire: (...sortie: (string | number)[]) => {
      const voulue = sortie.join("|")
      if (derniere.current?.sortie !== voulue) derniere.current = { sortie: voulue, cle: crypto.randomUUID() }
      return derniere.current.cle
    },
    oublier: () => { derniere.current = null },
  }
}

function NumeroLot({ lot, id, type = "fruit" }: { lot?: string | null; id: number; type?: "fruit" | "bois" }) {
  return <span className="block text-xs font-normal text-muted-foreground">{lot && `Lot ${lot} `}<LienSuiviLot type={type} id={id} nom={lot ?? `n° ${id}`} /></span>
}

/** Sortie notée à la clôture d'un marché : définitive, elle se consulte dans le bilan de ce marché. */
function SortieDeCloture({ marche }: { marche?: MarcheDeCloture }) {
  return (
    <span className="block text-xs text-muted-foreground">
      {marche && <Link className="block text-primary underline" href={marche.href}>Bilan : {marche.nom}</Link>}
      Clôture définitive, sans annulation
    </span>
  )
}

interface RecolteArbre extends LigneCiblee {
  /** Version de fiche, renvoyée à la modification. */
  version?: number
  ventesCommerciales?: VenteCommercialeVerger[]
  mouvementsCommerciaux?: SortieVerger[]
  /** Lot livré par BL ou facture : ni correction ni suppression (calculé par l'API). */
  figeCommercial?: boolean
  ecriture?: { id: number } | null
  warnings?: string[]
  stockDisponibleCommercial?: number | null
  id: number
  arbreId: number | null
  lotArbresId?: number | null
  date: string
  quantite: number
  qualite: string | null
  prixKg: number | null
  statut: string
  dateVente: string | null
  prixTotal: number | null
  clientId: number | null
  clientNom: string | null
  factureId: number | null
  /** Facture annulée ou couverte en entier par des avoirs. */
  factureCouverte?: boolean
  datePeremption: string | null
  notes: string | null
  parcelleId?: string | null
  numLot?: string | null
  statutBioSnapshot?: string | null
  categorieCommerciale?: string | null
  destinationCommerce?: string | null
  conditionnement?: string | null
  /** Un arbre, ou un lot d'arbres (`lotArbres`) : l'un des deux. */
  arbre: Arbre | null
  /** Vente directe facturée : avoirs TTC à déduire, et devise de la pièce ou de l'écriture (`null` : inconnue). */
  avoirsTTC?: number
  devise?: string | null
  /** Espèce et variété notées à la pesée : ce que dit l'étiquette. */
  especeSnapshot?: string | null
  varieteSnapshot?: string | null
  /** Lot bloqué à la main : seule une vente faite avant peut se noter. */
  blocage?: BlocageActif | null
  /** Lot en stock : ce qui en limite la vente (`stock-vendable.ts`). */
  groupeVente?: string | null
  promisBoutique?: number | null
  affecteMarche?: number | null
  delaiAvantRecolte?: boolean
}

/** Sous la date de vente d'un lot bloqué : ce qui peut encore se noter, puis le refus du jour choisi. */
function AvisBlocage({ blocage, jour }: { blocage: BlocageActif | null | undefined; jour: string }) {
  if (!blocage) return null
  const refus = jour ? refusVenteBloquee(blocage, jour) : null
  return <p role="status" className="mt-1 text-sm text-amber-800">{refus ?? `${repereBlocage(blocage)}. Seule une vente faite avant ce jour peut être notée.`}</p>
}

/** Dernier jour où ce lot pouvait se vendre : aujourd'hui, ou celui de sa péremption. */
const dernierJourDeVente = (r: { datePeremption: string | null }) => {
  const aujourdhui = todayLocalISO(), limite = jourCivilStocke(r.datePeremption)
  return limite && limite < aujourdhui ? limite : aujourdhui
}

const valeurRecolte = (r: RecolteArbre) => valeurCible({ arbreId: r.arbreId, lotArbresId: r.lotArbresId ?? null })

// Formulaire vierge d'une récolte (création) — une seule définition pour les
// trois usages : état initial, remise à zéro après envoi, fermeture du dialogue.
function formulaireRecolteVierge() {
  return {
    /** « 12 » pour un arbre, « lot-3 » pour un lot (`valeurCible`). */
    cible: "",
    /** Arbres du lot concernés ; `null` tant que l'on n'y a pas touché : tout le lot. */
    effectifConcerne: null as string | null,
    date: todayLocalISO(),
    quantite: "",
    qualite: "",
    prixKg: "",
    datePeremption: "",
    notes: "",
    statutBioSnapshot: "" as string, // auto depuis parcelle si vide
    parcelleId: "",
    numLot: "", // auto-généré si vide
    categorieCommerciale: "",
    destinationCommerce: "",
    conditionnement: "",
  }
}

interface ProductionBois extends LigneCiblee {
  ventesCommerciales?: VenteCommercialeVerger[]
  mouvementsCommerciaux?: SortieVerger[]
  /** Lot livré par BL ou facture : ni correction ni suppression (calculé par l'API). */
  figeCommercial?: boolean
  ecriture?: { id: number } | null
  stockDisponibleCommercial?: number | null
  id: number
  arbreId: number | null
  lotArbresId?: number | null
  date: string
  type: string
  volumeM3: number | null
  volumeStere: number | null
  poidsKg: number | null
  statut: string
  destination: string | null
  dateVente: string | null
  prixVente: number | null
  /** Avoirs TTC émis sur la facture de la vente directe du lot. */
  avoirsTTC?: number
  /** Devise de la vente : celle de sa facture ou de son écriture (`null` : inconnue). */
  devise?: string | null
  clientId: number | null
  clientNom: string | null
  factureId: number | null
  /** Facture annulée ou couverte en entier par des avoirs. */
  factureCouverte?: boolean
  notes: string | null
  arbre: Arbre | null
  /** Lot bloqué à la main : seule une vente faite avant peut se noter. */
  blocage?: BlocageActif | null
}

const DESTINATIONS_UTILISATION = [
  { value: "chauffage", label: "Bois de chauffage (perso)" },
  { value: "BRF", label: "BRF / Paillage" },
  { value: "construction", label: "Construction" },
]
/** Choix à part dans la même liste : une perte n'est pas un usage. */
const PERTE_BOIS = "perte"

function labelDestinationBois(destination: string | null): string {
  if (!destination) return "-"
  return DESTINATIONS_UTILISATION.find((d) => d.value === destination)?.label ?? destination
}

// ============================================================
// Main component
// ============================================================

const SOUS_ONGLETS: readonly string[] = ["recoltes", "bois", "transformes"]

export function ProductionsTab() {
  // Sous-onglet porté par l'adresse (`?sub=bois`) : le lien du guide vers le
  // bois ouvrait les récoltes de fruits (FB-I21D3Q). Sans lui, le dernier
  // sous-onglet consulté revient (mémoire de `Tabs`).
  const demande = useSearchParams()?.get("sub") ?? ""
  const [onglet, setOnglet] = React.useState(SOUS_ONGLETS.includes(demande) ? demande : "recoltes")
  React.useEffect(() => {
    if (SOUS_ONGLETS.includes(demande)) setOnglet(demande)
  }, [demande])
  const choisirOnglet = (choix: string) => {
    setOnglet(choix)
    const params = new URLSearchParams(window.location.search)
    params.set("sub", choix)
    updateDashboardSearchParams(params, "replace")
  }

  return (
    <Tabs value={onglet} onValueChange={choisirOnglet} className="space-y-4">
      {/* Trois onglets dépassent 390 px : ils passent à la ligne plutôt que
          d'élargir la page (sonde de production du 2026-10-30). */}
      <TabsList className="flex-wrap h-auto gap-y-1">
        <TabsTrigger value="recoltes" className="flex items-center gap-1.5">
          <Apple className="h-4 w-4" />
          Récoltes Fruits
        </TabsTrigger>
        <TabsTrigger value="bois" className="flex items-center gap-1.5">
          <Axe className="h-4 w-4" />
          Production Bois
        </TabsTrigger>
        <TabsTrigger value="transformes" className="flex items-center gap-1.5">
          <FlaskConical className="h-4 w-4" />
          Produits transformés
        </TabsTrigger>
      </TabsList>

      <TabsContent value="recoltes">
        <RecoltesFruitsSubTab />
      </TabsContent>
      <TabsContent value="bois">
        <ProductionBoisSubTab />
      </TabsContent>
      <TabsContent value="transformes">
        <ProduitsTransformesSubTab />
      </TabsContent>
    </Tabs>
  )
}

// ============================================================
// Recoltes Fruits
// ============================================================

function RecoltesFruitsSubTab() {
  const devise = useDevise()
  const symbole = devise === null ? "—" : symboleDevise(devise)
  /** Symbole de la devise d'une vente : la sienne si elle est connue, sinon celle de la ferme. */
  // `null` : devise de la vente illisible, jamais celle de la ferme. Absente : lot non vendu.
  const symboleVente = (d?: string | null) => (d ? symboleDevise(d as Devise) : d === null ? "(devise à vérifier)" : symbole)
  const peutEcrire = usePeutEcrire()
  const { toast } = useToast()
  const [recoltes, setRecoltes] = React.useState<RecolteArbre[]>([])
  const [arbres, setArbres] = React.useState<Arbre[]>([])
  const [lots, setLots] = React.useState<LotArbresChoix[]>([])
  const [clients, setClients] = React.useState<Client[]>([])
  const [loading, setLoading] = React.useState(true)
  const [activeTab, setActiveTab] = React.useState("stock")
  const [showDialog, setShowDialog] = React.useState(false)
  // Production 2026-09-04 : une récolte saisie avec la mauvaise date ne
  // pouvait qu'être supprimée puis re-saisie ; l'utilisateur a re-saisi sans
  // supprimer, d'où un doublon en stock. Le même dialogue sert désormais à
  // modifier une récolte existante.
  const [sortieEnCours, setSortieEnCours] = React.useState(false)
  // Retour FB-8CXUUN (2026-10-30) : le produit obtenu entre en stock.
  const [lotATransformer, setLotATransformer] = React.useState<number | null>(null)
  const [editingRecolte, setEditingRecolte] = React.useState<RecolteArbre | null>(null)
  const [parcelles, setParcelles] = React.useState<ParcelleOption[]>([])
  const [isSubmitting, setIsSubmitting] = React.useState(false)
  const [showVenteDialog, setShowVenteDialog] = React.useState(false)
  const [selectedRecolte, setSelectedRecolte] = React.useState<RecolteArbre | null>(null)
  const [venteData, setVenteData] = React.useState({
    // Texte du champ Client : une fiche de la liste, ou un nom saisi librement.
    client: "",
    prixKg: "",
    dateVente: todayLocalISO(),
    creerFacture: false, ...paiementVenteInitial(),
  })
  // DEV3 #4 — Champs traçabilité AB (audit Marc 2026-05-14)
  const [newRecolte, setNewRecolte] = React.useState(formulaireRecolteVierge)
  /** Modification : reprendre sur l'étiquette l'espèce et la variété que la fiche de l'arbre porte aujourd'hui. */
  const [reprendreIdentite, setReprendreIdentite] = React.useState(false)

  const [echec, setEchec] = React.useState(false)
  // Listes des formulaires : non lues, elles ne passent pas pour « aucun arbre » ou « aucun client ».
  const [nonLues, setNonLues] = React.useState<string[]>([])
  const lotsCharges = React.useRef(false)

  const fetchData = React.useCallback(async () => {
    setLoading(true)
    try {
      const [recoltesRes, arbresRes, clientsRes, parcellesRes, lotsRes] = await Promise.all([
        fetch("/api/arbres/recoltes"),
        fetch("/api/arbres"),
        fetch("/api/comptabilite/clients?actif=true"),
        fetch("/api/carte"),
        fetch("/api/arbres/lots"),
      ])
      setEchec(!recoltesRes.ok)
      if (recoltesRes.ok) setRecoltes(await recoltesRes.json())
      if (arbresRes.ok) setArbres(await arbresRes.json())
      const lotsLus = await lireLotsArbres(lotsRes)
      lotsCharges.current = lotsLus !== null
      if (lotsLus) setLots(lotsLus)
      setNonLues([
        ...(arbresRes.ok ? [] : ["arbres"]), ...(lotsLus ? [] : ["lots d’arbres"]),
        ...(parcellesRes.ok ? [] : ["parcelles"]), ...(lectureRatee(clientsRes) ? ["clients"] : []),
      ])
      if (parcellesRes.ok) {
        const brut = await parcellesRes.json()
        const liste: ParcelleOption[] = Array.isArray(brut?.data) ? brut.data : Array.isArray(brut) ? brut : []
        setParcelles(liste.map((p) => ({ id: p.id, nom: p.nom })))
      }
      if (clientsRes.ok) {
        const result = await clientsRes.json()
        setClients(result.data || [])
      }
    } catch {
      setEchec(true)
    } finally {
      setLoading(false)
    }
  }, [])

  React.useEffect(() => {
    fetchData()
  }, [fetchData])

  const stockRecoltes = recoltes.filter(r => resteLotRecolteArbre(r) > 0).map(r => ({ ...r, quantite: resteLotRecolteArbre(r) }))
  // FB-EFZIYD : un ancien lot daté après aujourd'hui reste listé pour être corrigé, sans compter dans le disponible.
  const stockPresent = stockRecoltes.filter(r => !recolteArbreAVenir(r))
  const nbAVenir = stockRecoltes.length - stockPresent.length
  const venduRecoltes = recoltes.filter(r => r.statut === "vendu" && !r.ventesCommerciales?.some(v => v.facture?.id === r.factureId))
  const livraisonsFruits = recoltes.flatMap(lot => (lot.ventesCommerciales ?? []).map(vente => ({ lot, vente })))
  const nombreVentesFruits = venduRecoltes.length + livraisonsFruits.length
  const perteRecoltes = [
    ...recoltes.filter(r => r.statut === "perte" || r.statut === "consomme").map(r => ({ ...r, cleHistorique: `lot-${r.id}`, sortieId: null as string | null, marche: undefined as MarcheDeCloture | undefined })),
    ...recoltes.flatMap(r => (r.mouvementsCommerciaux ?? []).map(m => ({ ...r, cleHistorique: m.id, sortieId: m.id as string | null, marche: m.marche,
      // D401 — la ligne prend la date de la sortie ; la saison, elle, se juge
      // toujours à la date de RÉCOLTE du lot.
      statut: m.nature, date: m.date, dateRecolte: r.date as string | undefined, quantite: m.quantite, notes: m.notes }))),
  ].sort((a, b) => b.date.localeCompare(a.date))

  const now = new Date()
  const perimesCount = stockRecoltes.filter(r => r.datePeremption && joursAvantPeremptionLot(r.datePeremption, now) < 0).length
  const bientotPerimesCount = stockRecoltes.filter(r => {
    if (!r.datePeremption) return false
    const days = joursAvantPeremptionLot(r.datePeremption, now)
    return days >= 0 && days <= 3
  }).length

  const stock = stockVendable(recoltes, now)
  const venduKg = venduRecoltes.reduce((sum, r) => sum + r.quantite, 0) + livraisonsFruits.reduce((sum, r) => sum + r.vente.quantiteNette, 0)
  // Net des avoirs, dans la devise de chaque vente (les kilos livrés, eux, restent).
  const ventesDirectes = venduRecoltes.map((r) => ({ montant: montantVenteFruit(r) - (r.avoirsTTC ?? 0), devise: r.devise }))
  const perteKg = perteRecoltes.reduce((sum, r) => sum + r.quantite, 0)

  const clientOptions = React.useMemo(() => optionsClients(clients), [clients])

  const arbresFruitiers = arbres.filter((a) => estTypeArbreFruitier(a.type))

  // Feedback cmpky7zmy — l'alerte hors saison reste visible après coup dans la
  // liste. Calculée à l'affichage par la même règle que le formulaire et la
  // route (revue du 2026-10-23) : elle suit la date corrigée, au lieu d'une
  // mention figée dans les notes.
  const alerteSaisonDe = (r: RecolteArbre & { dateRecolte?: string }) => {
    const arbre = r.lotArbresId != null ? lots.find((l) => l.id === r.lotArbresId) : arbres.find((a) => a.id === r.arbreId)
    return arbre
      ? alerteSaisonRecolteArbre({ espece: arbre.espece, variete: arbre.periodeRecolteVariete, date: new Date(r.dateRecolte ?? r.date) })
      : null
  }
  const celluleDate = (r: RecolteArbre & { dateRecolte?: string }) => {
    const alerte = alerteSaisonDe(r)
    return (
      <span className="inline-flex items-center gap-1">
        {jourAffiche(r.date)}
        {alerte && (
          <span title={alerte.message} className="inline-flex text-amber-600">
            <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="sr-only">Hors saison : {alerte.message}</span>
          </span>
        )}
      </span>
    )
  }

  const dispo = (r: { id: number }) => stock.parLot.get(r.id)
  const getPeremptionBadge = (datePeremption: string | null) => {
    if (!datePeremption) return null
    // Jours civils, comme la règle de vente : le jour de la péremption est le
    // dernier jour vendable, pas un lot périmé (D109).
    const days = joursAvantPeremptionLot(datePeremption, now)
    if (days < 0) {
      return <Badge variant="destructive" className="text-xs">Périmé</Badge>
    }
    if (days <= 3) {
      return <Badge className="bg-orange-500 text-xs">{days === 0 ? "Dernier jour" : `${days}j restants`}</Badge>
    }
    return null
  }

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (isSubmitting) return
    // QA cmv2ejjvp — filet FormData (même règle que le soin, cmsp5ckbx) : la
    // date visible dans le champ gagne sur l'état React, qu'un remplissage
    // sans onChange laissait à aujourd'hui. Lu avant tout await.
    const formulaireSoumis = e.currentTarget
    const champsSoumis = new FormData(formulaireSoumis)
    for (const [champName, label] of [
      ["date", "de récolte"],
      ["datePeremption", "de péremption"],
    ] as const) {
      const champ = formulaireSoumis.elements.namedItem(champName) as HTMLInputElement | null
      if (champ?.validity?.badInput) {
        toast({
          title: `Date ${label} incomplète`,
          description: "Saisissez jj/mm/aaaa ou utilisez le calendrier.",
          variant: "destructive",
        })
        return
      }
    }
    const dateSoumise = String(champsSoumis.get("date") || "").trim() || newRecolte.date
    const peremptionSoumise =
      String(champsSoumis.get("datePeremption") || "").trim() || newRecolte.datePeremption
    // Famille C — au lieu d'un bouton grisé muet, on valide explicitement
    // l'arbre requis avec un message clair.
    const cible = lireValeurCible(newRecolte.cible)
    if (!cible) {
      toast({ title: lots.length > 0 ? "Sélectionnez un arbre ou un lot" : "Sélectionnez un arbre", variant: "destructive" })
      document.getElementById("recolte-arbre-arbre")?.focus()
      return
    }
    const lot = lotChoisi(lots, newRecolte.cible)
    const cibleChange = !editingRecolte || valeurRecolte(editingRecolte) !== newRecolte.cible
    // Jugé sur l'effectif du jour de la récolte : une récolte de septembre garde
    // les arbres de septembre, même si le lot en a perdu depuis.
    const jourChange = !!editingRecolte && jourCivilStocke(editingRecolte.date) !== dateSoumise
    const effectifDuJour = lot ? effectifLotAu(lot, dateSoumise) : 0
    const dejaNote = cibleChange || jourChange ? null : editingRecolte?.effectifConcerne
    // Même récolte, champ non touché : rien n'est renvoyé, rien n'est à juger.
    const intouche = !cibleChange && !jourChange && newRecolte.effectifConcerne === null
    const refusEffectif = !lot ? null
      : effectifDuJour <= 0 && dejaNote == null && !intouche ? "Ce lot ne comptait aucun arbre ce jour-là. Choisissez un autre jour, ou un autre lot."
      : motifRefusEffectifSaisi(newRecolte.effectifConcerne, effectifDuJour, dejaNote)
    if (refusEffectif) {
      toast({ title: "Arbres concernés à corriger", description: refusEffectif, variant: "destructive" })
      return
    }
    // QA cmsw8t3wk (même famille) — noValidate + revalidation explicite :
    // le step="0.1" natif refusait « 1,25 kg » sans message perceptible.
    const quantite = parseFloat(newRecolte.quantite.replace(",", "."))
    if (!Number.isFinite(quantite) || quantite <= 0) {
      toast({
        title: "Quantité invalide",
        description: "Saisissez un poids en kg supérieur à 0 (ex. 1,25).",
        variant: "destructive",
      })
      return
    }
    // Même contrôle qu'au serveur, si la date ou la cible change (FB-EFZIYD, FB-LSBHGO).
    const dateChange = !editingRecolte || jourCivilStocke(editingRecolte.date) !== dateSoumise
    const refusDate = (dateChange && dateSoumise > todayLocalISO() ? refusRecolteArbreFuture(dateSoumise) ?? "Datez la récolte au plus tard aujourd’hui." : null)
      ?? (dateSoumise && (dateChange || cibleChange)
        ? refusRecolteAvantPlantation(dateSoumise, (lot ?? arbres.find((a) => a.id === cible.arbreId))?.datePlantation, lot ? "lot" : "arbre")
        : null)
    if (refusDate) {
      toast({ title: "Date de récolte à corriger", description: refusDate, variant: "destructive" })
      return
    }
    setIsSubmitting(true)
    const modification = editingRecolte !== null
    try {
      const corps = {
        // Un lot reçoit UNE récolte : le poids est celui de l'ensemble.
        ...(cible.lotArbresId != null
          // En modification, l'effectif affiché part toujours : revenu au lot après
          // un autre choix, le formulaire montrait 20 et l'ancien 12 restait. C'est
          // celui du jour de la récolte, comme à l'affichage, pas celui d'aujourd'hui.
          ? { lotArbresId: cible.lotArbresId, ...(newRecolte.effectifConcerne ? { effectifConcerne: Number(newRecolte.effectifConcerne) } : modification && lot && effectifDuJour > 0 ? { effectifConcerne: effectifDuJour } : {}) }
          : { arbreId: cible.arbreId }),
        date: dateSoumise,
        quantite,
        qualite: newRecolte.qualite || null,
        prixKg: newRecolte.prixKg ? parseFloat(newRecolte.prixKg) : null,
        datePeremption: peremptionSoumise || null,
        notes: newRecolte.notes || null,
        // DEV3 #4 — traçabilité AB
        statutBioSnapshot: newRecolte.statutBioSnapshot || null,
        numLot: newRecolte.numLot || null,
        categorieCommerciale: newRecolte.categorieCommerciale || null,
        destinationCommerce: newRecolte.destinationCommerce || null,
        conditionnement: newRecolte.conditionnement || null,
        ...(modification && reprendreIdentite ? { reprendreIdentite: true } : {}),
      }
      // Lot d'avant le suivi de l'origine des numéros : le serveur demande si son
      // numéro, à la forme d'un numéro généré, se renumérote ou se garde.
      // L'accord donné au reclassement des produits transformés est gardé : la
      // seconde demande ne le fait pas redemander.
      let accordReclassement = false
      const modifier = (numeroLotAncien?: "renumeroter" | "garder") => envoyerAvecReclassement((reclasserTransformes) => {
        accordReclassement ||= reclasserTransformes
        return fetch(`/api/arbres/recoltes/${editingRecolte!.id}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          // En modification la parcelle est envoyée telle quelle (vide = retirée).
          body: JSON.stringify(avecVersionLigne({ ...corps, parcelleId: newRecolte.parcelleId || null, ...(accordReclassement ? { reclasserTransformes: accordReclassement } : {}), ...(numeroLotAncien ? { numeroLotAncien } : {}) }, editingRecolte!)),
        })
      })
      const modifierEnDemandantLeNumero = async () => {
        const premiere = await modifier()
        if (!premiere || premiere.status !== 409) return premiere
        const refus = await premiere.clone().json().catch(() => null)
        if (refus?.code !== "NUMERO_LOT_A_CONFIRMER") return premiere
        if (await confirmDialog(
          `Le lot porte le numéro « ${refus.numLot} », qui a la forme d’un numéro généré par Gleba. Le remplacer par un numéro à jour de cette correction ?`,
          { title: "Renuméroter ce lot ?", confirmLabel: "Renuméroter", cancelLabel: "Non", variant: "warning" },
        )) return modifier("renumeroter")
        // Fermer une question n'enregistre rien : garder le numéro se confirme.
        const garder = await confirmDialog(
          `Enregistrer la correction en gardant le numéro « ${refus.numLot} » ? C’est le bon choix s’il a été saisi à la main (référence d’un client, d’une étiquette) : Gleba ne le renumérotera plus.`,
          { title: "Garder ce numéro ?", confirmLabel: "Garder ce numéro", cancelLabel: "Ne rien enregistrer", variant: "warning" },
        )
        if (!garder) {
          toast({ title: "Correction non enregistrée", description: "Rien n’a été modifié." })
          return null
        }
        return modifier("garder")
      }
      const res = modification
        ? await modifierEnDemandantLeNumero()
        : await fetch("/api/arbres/recoltes", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              ...corps,
              // On n'envoie la parcelle que si elle est renseignée, pour laisser
              // l'API appliquer le défaut (parcelle de l'arbre) — sinon le N° de
              // lot tombait en "-NA-" (traçabilité AB cassée).
              ...(newRecolte.parcelleId ? { parcelleId: newRecolte.parcelleId } : {}),
            }),
          })
      if (!res) return
      if (res.ok) {
        // Feedback Marc 2026-05-16 — Bug 08 : si l'API a retourné un
        // warning saisonnier, on l'affiche en plus du toast de succès
        // (récolte hors saison agronomique de la variété).
        const payload = (await res.json().catch(() => null)) as
          | { warnings?: string[]; avertissements?: string[] }
          | null
        fermerDialogue()
        // Un seul message tient à l'écran : l'avis de doublon remplaçait le délai
        // avant récolte (fiche du 2026-12-27). Tout part ensemble, les délais qui
        // bloquent la vente en tête (`warnings`), puis les avertissements de
        // saisie (arbre sans parcelle, doublon récent).
        const aVerifier = [...(payload?.warnings ?? []), ...(payload?.avertissements ?? [])]
        const fait = modification ? "Récolte modifiée" : "Récolte enregistrée"
        toast(aVerifier.length === 0 ? { title: fait } : {
          title: `${fait}, à vérifier`,
          description: aVerifier.length === 1 ? aVerifier[0] : (
            <ul className="list-disc space-y-1 pl-4">{aVerifier.map((message) => <li key={message}>{message}</li>)}</ul>
          ),
          variant: payload?.warnings?.length ? "destructive" : "default",
          duration: 60_000,
        })
        fetchData()
      } else {
        const conflit = await conflitDansDialogue(res, editingRecolte)
        if (conflit) {
          setEditingRecolte(conflit.ligne)
          toast({ title: TITRE_FICHE_MODIFIEE, description: conflit.message, variant: "destructive" })
          return
        }
        const data = await res.json().catch(() => ({}))
        toast({
          title: modification ? "Échec de la modification" : "Échec de l'enregistrement",
          description: data.error || `Erreur ${res.status}`,
          variant: "destructive",
        })
      }
    } catch {
      toast({ title: "Erreur", variant: "destructive" })
    } finally {
      setIsSubmitting(false)
    }
  }

  const fermerDialogue = () => {
    setShowDialog(false)
    setEditingRecolte(null)
    setReprendreIdentite(false)
    setNewRecolte(formulaireRecolteVierge())
  }

  const ouvrirCreation = () => {
    setEditingRecolte(null)
    setReprendreIdentite(false)
    setNewRecolte(formulaireRecolteVierge())
    setShowDialog(true)
  }

  const ouvrirModification = (r: RecolteArbre) => {
    setEditingRecolte(r)
    setReprendreIdentite(false)
    setNewRecolte({
      cible: valeurRecolte(r),
      effectifConcerne: r.effectifConcerne != null ? String(r.effectifConcerne) : null,
      date: jourCivilStocke(r.date) ?? todayLocalISO(),
      quantite: String(r.quantite),
      qualite: r.qualite ?? "",
      prixKg: r.prixKg != null ? String(r.prixKg) : "",
      datePeremption: jourCivilStocke(r.datePeremption) ?? "",
      notes: retirerMarqueSaison(r.notes) ?? "",
      statutBioSnapshot: r.statutBioSnapshot ?? "",
      parcelleId: r.parcelleId ?? "",
      numLot: r.numLot ?? "",
      categorieCommerciale: r.categorieCommerciale ?? "",
      destinationCommerce: r.destinationCommerce ?? "",
      conditionnement: r.conditionnement ?? "",
    })
    setShowDialog(true)
  }

  // Sélection d'un arbre : la parcelle d'origine est la sienne. S'il n'en a pas,
  // seule une parcelle choisie à la main reste : celle de l'arbre précédent
  // donnait au lot un autre numéro et un autre statut bio.
  const origineDe = (valeur: string) => lotChoisi(lots, valeur) ?? arbresFruitiers.find((a) => String(a.id) === valeur)
  const choisirCible = (cible: string) => {
    const parcelleDe = (valeur: string) => origineDe(valeur)?.parcelleGeo?.id ?? ""
    setNewRecolte((courant) => ({
      ...courant,
      cible,
      effectifConcerne: null,
      parcelleId: parcelleDe(cible) || apresChangementDeChoix(courant.parcelleId, parcelleDe(courant.cible), ""),
    }))
  }

  // « Noter une récolte » depuis la carte d'un lot : le formulaire s'ouvre une
  // fois les lots lus, ce lot et sa parcelle déjà choisis.
  const [cibleANoter, setCibleANoter] = React.useState<string | null>(null)
  React.useEffect(() => {
    const { valeur, requete } = lireNoterOuverture(window.location.search)
    if (requete === null) return
    setCibleANoter(valeur)
    updateDashboardSearchParams(requete, "replace")
  }, [])
  React.useEffect(() => {
    // Lots non lus : la demande attend « Actualiser », l'échec est déjà dit.
    if (!cibleANoter || loading || !lotsCharges.current) return
    setCibleANoter(null)
    const lot = lotChoisi(lots, cibleANoter)
    if (!lot) {
      toast({ variant: "destructive", title: "Lot d’arbres introuvable", description: "Il a peut-être été supprimé. Choisissez un arbre ou un lot dans la liste." })
      return
    }
    setEditingRecolte(null)
    setNewRecolte({ ...formulaireRecolteVierge(), cible: cibleANoter, parcelleId: lot.parcelleGeo.id })
    setShowDialog(true)
  }, [cibleANoter, loading, lots, toast])

  const lotSelectionne = lotChoisi(lots, newRecolte.cible)
  const arbreSelectionne = origineDe(newRecolte.cible)
  // Même cible qu'à l'enregistrement : l'étiquette et la fiche peuvent avoir divergé.
  const ecartEtiquette = editingRecolte && valeurRecolte(editingRecolte) === newRecolte.cible && arbreSelectionne
    ? ecartIdentiteFruit(editingRecolte, arbreSelectionne) : null
  const arbreSansParcelle = Boolean(arbreSelectionne) && !arbreSelectionne?.parcelleGeo && !newRecolte.parcelleId

  const handleDelete = async (id: number) => {
    const lot = recoltes.find((r) => r.id === id)
    if (!lot) return
    // Revue du 2026-10-29 : un lot sans BL ni facture se supprime avec ses sorties.
    const sorties = lot.mouvementsCommerciaux?.length ?? 0
    // La question peut rester ouverte : la réponse vaut pour ce qui est affiché ici.
    const vu = vueLot({ statut: lot.statut, reste: resteLotRecolteArbre(lot), sorties, version: lot.version })
    if (!(await confirmDialog(`Supprimer la récolte du ${jourAffiche(lot.date)}, ${formatNombre(lot.quantite, 3)} kg de ${cibleDe(lot).nom}${lot.numLot ? ` (lot ${lot.numLot})` : ""} ?${sorties ? " Ses pertes et usages internes enregistrés seront supprimés aussi." : ""}`))) return
    try {
      const res = await fetch(avecEtatVu(`/api/arbres/recoltes/${id}`, vu), { method: "DELETE" })
      if (res.ok) {
        setRecoltes((courant) => courant.filter((r) => r.id !== id))
        toast({ title: "Récolte supprimée" })
      } else {
        const data = await res.json().catch(() => ({}))
        toast({ title: "Échec de la suppression", description: data.error || `Erreur ${res.status}`, variant: "destructive" })
        // Vendue, entamée ou corrigée entre-temps : la liste montre l'état du moment.
        if (res.status === 409 || res.status === 404) void fetchData()
      }
    } catch {
      toast({ title: "Erreur", variant: "destructive" })
    }
  }

  const openVenteDialog = (recolte: RecolteArbre) => {
    setSelectedRecolte(recolte)
    setVenteData({
      client: "",
      prixKg: recolte.prixKg?.toString() || "",
      // Lot périmé ou bloqué : la vente d'hier peut encore se noter, celle d'aujourd'hui non.
      dateVente: recolte.blocage || dernierJourDeVente(recolte) < todayLocalISO() ? "" : todayLocalISO(),
      creerFacture: false, ...paiementVenteInitial(),
    })
    setShowVenteDialog(true)
  }

  const [venteEnCours, setVenteEnCours] = React.useState(false)

  const handleVendre = async () => {
    if (!selectedRecolte || venteEnCours || saisieInvalide()) return
    const prixKg = parseFloat(venteData.prixKg) || 0
    const prixTotal = arrondiDevise(prixKg * selectedRecolte.quantite, devise)
    if (!Number.isFinite(prixKg) || prixKg <= 0) { toast({ title: "Saisissez un prix supérieur à zéro", variant: "destructive" }); return }
    // Deux fiches du même nom : la vente ne part pas à la première venue.
    const client = clientChoisi(clientOptions, venteData.client)
    if (!client && nomDePlusieursFiches(clients, venteData.client)) { toast({ title: "Client à préciser", description: CLIENT_HOMONYME_A_CHOISIR, variant: "destructive" }); return }
    setVenteEnCours(true)
    try {
      const envoi = await envoyerAvecConfirmationLait((_, confirmations) => fetch(`/api/arbres/recoltes/${selectedRecolte.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          statut: "vendu",
          confirmerStockPromis: confirmations.stockPromis,
          // La vente porte le lot entier : le serveur refuse si ce poids a changé.
          quantiteLue: selectedRecolte.quantite,
          // … et s'il a été corrigé depuis l'ouverture (autre fruit, autre parcelle).
          versionLue: selectedRecolte.version,
          dateVente: venteData.dateVente,
          prixKg,
          prixTotal,
          clientId: client?.id ?? null,
          clientNom: client?.nom ?? (venteData.client || null),
          creerFacture: venteData.creerFacture,
          paye: venteData.paye,
          modeReglement: venteData.modeReglement || null,
          datePaiement: venteData.paye ? venteData.datePaiement : undefined,
        }),
      }), { libelleConfirmerStockPromis: "Vendre quand même" })
      if (!envoi) return
      const { res, json } = envoi
      if (res.ok) {
        setShowVenteDialog(false)
        toast({ title: "Vente enregistrée" })
        fetchData()
      } else {
        // Lot corrigé entre-temps : la fenêtre reprend le lot du moment (fruit,
        // parcelle, numéro, poids, version), le total se recalcule sous les
        // yeux, et la vente se valide à nouveau.
        const corrige = json.code === CODE_LOT_CHANGE
        // Fiche client renommée pendant la saisie : la liste est relue avant de
        // rendre la main, puis le champ prend le nom du moment.
        const { clientNomActuel } = json as { clientNomActuel?: unknown }
        const renomme = json.code === "CLIENT_CHANGE" && typeof clientNomActuel === "string"
        toast({ title: corrige ? "Lot modifié" : renomme ? "Client renommé" : "Échec de la vente", description: json.error || `Erreur ${res.status}`, variant: "destructive", ...(corrige || renomme ? { duration: 15_000 } : {}) })
        if (corrige) {
          const lu = await fetch(`/api/arbres/recoltes/${selectedRecolte.id}`).then((r) => (r.ok ? r.json() : null)).catch(() => null)
          // Relecture ratée : on ne valide pas un lot qu'on sait changé.
          if (lu) setSelectedRecolte((lot) => lot && { ...lot, ...lu })
          else setShowVenteDialog(false)
        }
        if (renomme) {
          await fetchData()
          setVenteData((v) => ({ ...v, client: clientNomActuel }))
        } else if (res.status === 409) void fetchData()
      }
    } catch {
      toast({ title: "Erreur", variant: "destructive" })
    } finally { setVenteEnCours(false) }
  }

  // Revue du 2026-10-29 : une perte ou une consommation se rattrape ; la
  // quantité revient au reliquat (route idempotente, mêmes verrous que la sortie).
  // D414 — même manque que pour le bois : une vente sans facture s'annule ici.
  const handleAnnulerVente = async (lot: RecolteArbre) => {
    if (sortieEnCours) return
    setSortieEnCours(true)
    try {
      // La question peut rester ouverte : la réponse vaut pour la vente affichée ici.
      const vu = vueVente({ statut: lot.statut, version: lot.version, clientId: lot.clientId, clientNom: lot.clientNom, dateVente: lot.dateVente, montant: lot.prixTotal, factureId: lot.factureId })
      const quoi = `la vente de ${formatNombre(lot.quantite, 3)} kg de ${cibleDe(lot).nom}${lot.clientNom ? ` à ${lot.clientNom}` : ""}${lot.prixTotal ? `, ${formatNombre(lot.prixTotal, 2)} ${symboleVente(lot.devise)}` : ""}${lot.dateVente ? `, du ${jourAffiche(lot.dateVente)}` : ""}`
      if (!(await confirmDialog(`Annuler ${quoi} ? Le lot revient en stock et sa recette est retirée de la comptabilité.`, { confirmLabel: "Annuler la vente", cancelLabel: "Conserver la vente", variant: "warning" }))) return
      const res = await fetch(`/api/arbres/recoltes/${lot.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ statut: 'en_stock', vu }) })
      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        // Vente refaite ou facturée entre-temps : la liste montre l'état du moment.
        if (res.status === 409 || res.status === 404) void fetchData()
        throw new Error(data.error || `Erreur ${res.status}`)
      }
      toast({ title: 'Vente annulée', description: 'Le lot est revenu en stock.' })
      await fetchData()
    } catch (e) { toast({ title: 'Annulation refusée', description: e instanceof Error ? e.message : 'Erreur', variant: 'destructive' }) }
    finally { setSortieEnCours(false) }
  }

  const handleAnnulerSortie = async (lotId: number, sortie: { id: string; quantite: number; statut: string }) => {
    if (sortieEnCours) return
    setSortieEnCours(true)
    try {
      if (!(await confirmDialog(`Annuler ${sortie.statut === 'perte' ? 'cette perte' : 'cet usage interne'} de ${formatNombre(sortie.quantite, 3)} kg ? La quantité revient en stock.`))) return
      const res = await fetch(`/api/arbres/recoltes/${lotId}/sorties/${encodeURIComponent(sortie.id)}`, { method: 'DELETE' })
      if (!res.ok) { const data = await res.json().catch(() => ({})); throw new Error(data.error || `Erreur ${res.status}`) }
      toast({ title: 'Sortie annulée', description: 'La quantité est revenue en stock.' })
      await fetchData()
    } catch (e) { toast({ title: 'Annulation refusée', description: e instanceof Error ? e.message : 'Erreur', variant: 'destructive' }) }
    finally { setSortieEnCours(false) }
  }

  const cleDeSortie = useCleDeSortie()
  const handleSortie = async (id: number, statut: 'perte' | 'consomme') => {
    if (sortieEnCours) return
    setSortieEnCours(true)
    try {
      const lot = stockRecoltes.find(r => r.id === id)
      if (!lot || !(await confirmDialog(`Enregistrer ${formatNombre(lot.quantite, 3)} kg de ${cibleDe(lot).nom} ${statut === 'perte' ? 'en perte' : 'en usage interne'} ? Cette sortie sera conservée dans l’historique.`))) return
      const res = await fetch(`/api/arbres/recoltes/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        // La réponse vaut pour le lot que la question nommait : corrigé depuis, rien n'est sorti.
        body: JSON.stringify({ statut, quantite: lot.quantite, versionLue: lot.version, cleIdempotence: cleDeSortie.lire(id, statut, lot.quantite) }) })
      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        // Notée puis annulée ailleurs : recommencer est une nouvelle sortie, sous une clé neuve.
        if (data.code === CODE_ENVOI_ANNULE) { cleDeSortie.oublier(); await fetchData() }
        // Lot corrigé entre-temps : la liste montre celui du moment avant toute nouvelle question.
        else if (data.code === CODE_LOT_CHANGE) await fetchData()
        throw new Error(data.error || `Erreur ${res.status}`)
      }
      cleDeSortie.oublier()
      toast({ title: statut === 'perte' ? 'Perte enregistrée' : 'Usage interne enregistré' })
      await fetchData()
    } catch (e) { toast({ title: 'Sortie refusée', description: e instanceof Error ? e.message : 'Erreur', variant: 'destructive' }) }
    finally { setSortieEnCours(false) }
  }

  // Les tuiles afficheraient « 0 kg » : rien n'est chiffré sans la liste.
  if (echec && !loading) return <EchecChargement message="Les récoltes n’ont pas pu être chargées." onReessayer={fetchData} />

  return (
    <div className="space-y-4">
      <ListesNonLues listes={{ nonLues, enCours: loading, reessayer: () => void fetchData() }} suite="" />
      {/* Stats */}
      <div className="grid gap-3 grid-cols-2 lg:grid-cols-5">
        <Card>
          <CardHeader className="pb-1 pt-3 px-4">
            <CardTitle className="text-sm text-muted-foreground flex items-center gap-2">
              <Package className="h-4 w-4 text-green-600" />
              En stock
            </CardTitle>
          </CardHeader>
          <CardContent className="pb-3 px-4">
            <p className="text-2xl font-bold">{formatNombre(stock.present, 2)} kg</p>
            {stock.perime > 0 && <p className="text-xs text-red-700">dont {formatNombre(stock.perime, 2)} kg périmés</p>}
            {stock.sousDelai > 0 && <p className="text-xs text-red-700">dont {formatNombre(stock.sousDelai, 2)} kg récoltés avant la fin d’un délai</p>}
            {stock.bloque > 0 && <p className="text-xs text-red-700">dont {formatNombre(stock.bloque, 2)} kg de lots bloqués</p>}
            {stock.marche > 0 && <p className="text-xs text-muted-foreground">dont {formatNombre(stock.marche, 2)} kg emportés au marché</p>}
            {stock.reserve > 0 && <p className="text-xs text-muted-foreground">dont {formatNombre(stock.reserve, 2)} kg promis à la boutique</p>}
          </CardContent>
        </Card>
        <Card data-testid="stock-a-vendre">
          <CardHeader className="pb-1 pt-3 px-4">
            <CardTitle className="text-sm text-muted-foreground flex items-center gap-2">
              <Euro className="h-4 w-4 text-green-600" />
              À vendre aujourd’hui
            </CardTitle>
          </CardHeader>
          <CardContent className="pb-3 px-4">
            <p className="text-2xl font-bold">{formatNombre(stock.vendable, 2)} kg</p>
            <p className="text-xs text-muted-foreground">
              {stock.valeur > 0 || stock.lotsSansPrix === 0
                ? `${formatNombre(stock.valeur, 2)} ${symbole} estimés${stock.lotsSansPrix > 0 ? `, hors ${stock.lotsSansPrix} lot${stock.lotsSansPrix > 1 ? "s" : ""} sans prix` : ""}`
                : `Prix à renseigner sur ${stock.lotsSansPrix} lot${stock.lotsSansPrix > 1 ? "s" : ""}`}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-1 pt-3 px-4">
            <CardTitle className="text-sm text-muted-foreground flex items-center gap-2">
              <ShoppingCart className="h-4 w-4 text-blue-600" />
              Vendu / livré
            </CardTitle>
          </CardHeader>
          <CardContent className="pb-3 px-4">
            <p className="text-2xl font-bold">{formatNombre(venduKg, 2)} kg</p>
            <RevenusProductions direct={ventesDirectes} commercial={livraisonsFruits.map(r => r.vente)} className="text-xs text-muted-foreground" />
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-1 pt-3 px-4">
            <CardTitle className="text-sm text-muted-foreground flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-red-600" />
              Pertes / usages
            </CardTitle>
          </CardHeader>
          <CardContent className="pb-3 px-4">
            <p className="text-2xl font-bold">{formatNombre(perteKg, 2)} kg</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-1 pt-3 px-4">
            <CardTitle className="text-sm text-muted-foreground flex items-center gap-2">
              <Apple className="h-4 w-4 text-orange-600" />
              Total récoltes
            </CardTitle>
          </CardHeader>
          <CardContent className="pb-3 px-4">
            <p className="text-2xl font-bold">{recoltes.length}</p>
          </CardContent>
        </Card>
      </div>

      {/* Alertes péremption */}
      {(perimesCount > 0 || bientotPerimesCount > 0) && (
        <Card className="border-orange-200 bg-orange-50">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm text-orange-700 flex items-center gap-2">
              <AlertTriangle className="h-4 w-4" />
              Alertes péremption
            </CardTitle>
          </CardHeader>
          <CardContent>
            {perimesCount > 0 && (
              <p className="text-red-700">{perimesCount} récolte(s) périmée(s)</p>
            )}
            {bientotPerimesCount > 0 && (
              <p className="text-orange-700">{bientotPerimesCount} récolte(s) proche(s) de la péremption</p>
            )}
          </CardContent>
        </Card>
      )}

      {/* Bouton ajouter + Tabs stock/vendu/pertes */}
      {/* Responsive 360px — le bouton passe sous les tabs si trop étroit */}
      <div className="flex flex-wrap items-center justify-between gap-y-2">
        <Tabs value={activeTab} onValueChange={setActiveTab} className="flex-1">
          <TabsList className="flex-wrap h-auto gap-y-1">
            <TabsTrigger value="stock" className="flex items-center gap-2">
              <Package className="h-4 w-4" />
              Stock ({stockRecoltes.length})
            </TabsTrigger>
            <TabsTrigger value="vendu" className="flex items-center gap-2">
              <ShoppingCart className="h-4 w-4" />
              Vendu / livré ({nombreVentesFruits})
            </TabsTrigger>
            <TabsTrigger value="pertes" className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4" />
              Pertes & usages ({perteRecoltes.length})
            </TabsTrigger>
          </TabsList>
        </Tabs>
        <Button onClick={ouvrirCreation} size="sm" className="bg-orange-600 hover:bg-orange-700 ml-2">
          <Plus className="h-4 w-4 mr-1" />
          Nouvelle récolte
        </Button>
      </div>

      {/* Onglet Stock */}
      {activeTab === "stock" && (
        <Card>
          <CardContent className="p-0">
            {!loading && nbAVenir > 0 && (
              <p className="flex items-start gap-2 border-b border-amber-300 bg-amber-50 p-3 text-sm text-amber-800">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                {nbAVenir > 1 ? `${nbAVenir} récoltes sont datées` : "Une récolte est datée"} après aujourd&apos;hui et ne compte{nbAVenir > 1 ? "nt" : ""} pas dans le stock. Corrigez {nbAVenir > 1 ? "leur" : "sa"} date avec le bouton Modifier de la ligne.
              </p>
            )}
            {loading ? (
              <p className="p-8 text-muted-foreground">Chargement...</p>
            ) : stockRecoltes.length === 0 ? (
              <p className="p-8 text-muted-foreground text-center">Aucune récolte en stock</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Date</TableHead>
                    <TableHead>Arbre ou lot</TableHead>
                    <TableHead className="text-right">Quantité</TableHead>
                    <TableHead>Qualité</TableHead>
                    <TableHead className="text-right">Prix/kg</TableHead>
                    <TableHead>Péremption</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {stockRecoltes.map((r) => (
                    <TableRow key={r.id} className={r.datePeremption && joursAvantPeremptionLot(r.datePeremption, now) < 0 ? "bg-red-50" : ""}>
                      <TableCell>{celluleDate(r)}{recolteArbreAVenir(r) && <Badge variant="outline" className="ml-1 border-amber-300 bg-amber-50 text-xs text-amber-800">Date à venir</Badge>}</TableCell>
                      <TableCell className="font-medium"><NomCible ligne={r} /><NumeroLot lot={r.numLot} id={r.id} />{r.warnings?.map(message => <p key={message} className="mt-1 max-w-sm text-xs text-amber-800">{message}</p>)}</TableCell>
                      <TableCell className="text-right">
                        {formatNombre(r.quantite, 3)} kg
                        {dispo(r) && dispo(r)!.vendable < dispo(r)!.present && (
                          <span className="block text-xs text-muted-foreground">
                            {formatNombre(dispo(r)!.vendable, 3)} kg à vendre{dispo(r)!.marche > 0 ? `, ${formatNombre(dispo(r)!.marche, 3)} kg emportés au marché` : ""}{dispo(r)!.reserve > 0 ? `, ${formatNombre(dispo(r)!.reserve, 3)} kg promis à la boutique` : ""}
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="capitalize">{r.qualite || "-"}</TableCell>
                      <TableCell className="text-right">{r.prixKg ? `${formatNombre(r.prixKg, 2)} ${symbole}` : "-"}</TableCell>
                      <TableCell>
                        {r.datePeremption ? (
                        <div className="flex items-center gap-2">
                            <span className="text-sm">{jourAffiche(r.datePeremption)}</span>
                            {getPeremptionBadge(r.datePeremption)}
                          </div>
                        ) : "-"}
                      </TableCell>
                      <TableCell className="text-right">
                        {dispo(r) && (dispo(r)!.motif
                          ? <span className="block text-xs text-muted-foreground">{dispo(r)!.motif === "perime" ? "Périmé : plus de livraison" : dispo(r)!.motif === "bloque" ? (r.blocage ? repereBlocage(r.blocage) : "Lot bloqué") : "Vente bloquée par un délai"}</span>
                          : <Link className="block text-sm text-primary underline" href={`/comptabilite/factures?tab=livraisons&stock=fruit:${r.id}`}>Préparer un BL</Link>)}
                        {!recolteArbreAVenir(r) && (
                          <EtiquettesCaisses
                            api={`/api/arbres/recoltes/${r.id}`}
                            quantite={r.quantite}
                            nom={`${cibleDe(r).nom}, ${jourAffiche(r.date)}`}
                            className="my-1"
                          />
                        )}
                        <div className="flex items-center gap-1 justify-end">
                          <Button disabled={r.stockDisponibleCommercial != null || recolteArbreAVenir(r) || dispo(r)?.motif === "delai"} variant="ghost" size="sm" onClick={() => openVenteDialog(r)} title={dispo(r)?.motif === "perime" ? "Noter une vente faite avant la péremption" : r.blocage ? "Noter une vente faite avant le blocage" : "Vendre"}>
                            <Euro className="h-4 w-4 text-green-600" />
                          </Button>
                          <Button disabled={!peutEcrire || sortieEnCours || recolteArbreAVenir(r)} variant="ghost" size="sm" onClick={() => handleSortie(r.id, "consomme")} title="Usage interne (auto-consommation)">
                            <Home className="h-4 w-4 text-blue-600" />
                          </Button>
                          <Button disabled={sortieEnCours || recolteArbreAVenir(r)} variant="ghost" size="sm" onClick={() => setLotATransformer(r.id)} title="Transformer (jus, compote…) : le produit obtenu entre en stock">
                            <FlaskConical className="h-4 w-4 text-purple-600" />
                          </Button>
                          <Button disabled={!peutEcrire || sortieEnCours || recolteArbreAVenir(r)} variant="ghost" size="sm" onClick={() => handleSortie(r.id, "perte")} title="Perte">
                            <AlertTriangle className="h-4 w-4 text-orange-500" />
                          </Button>
                          {/* La ligne affiche le reliquat : on corrige la récolte d'origine. */}
                          <Button disabled={!!r.figeCommercial} variant="ghost" size="sm" onClick={() => ouvrirModification(recoltes.find((x) => x.id === r.id) ?? r)} title="Modifier (date, quantité, parcelle…)">
                            <Pencil className="h-4 w-4 text-slate-600" />
                          </Button>
                          <Button disabled={!peutEcrire || !!r.figeCommercial} variant="ghost" size="sm" onClick={() => handleDelete(r.id)} title="Supprimer">
                            <Trash2 className="h-4 w-4 text-red-500" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      )}

      {/* Onglet Vendu */}
      {activeTab === "vendu" && (
        <Card>
          <CardContent className="p-0">
            {nombreVentesFruits === 0 ? (
              <p className="p-8 text-muted-foreground text-center">Aucune vente</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Date récolte</TableHead>
                    <TableHead>Arbre ou lot</TableHead>
                    <TableHead className="text-right">Quantité nette</TableHead>
                    <TableHead className="text-right">Prix/kg</TableHead>
                    <TableHead className="text-right">Total</TableHead>
                    <TableHead>Client</TableHead>
                    <TableHead>Date vente</TableHead>
                    <TableHead>Règlements</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {venduRecoltes.map((r) => (
                    <TableRow key={r.id}>
                      <TableCell>{jourAffiche(r.date)}</TableCell>
                      <TableCell className="font-medium"><NomCible ligne={r} /><NumeroLot lot={r.numLot} id={r.id} />{r.warnings?.map(message => <p key={message} className="mt-1 max-w-sm text-xs text-amber-800">{message}</p>)}</TableCell>
                      <TableCell className="text-right">{formatNombre(r.quantite, 3)} kg</TableCell>
                      <TableCell className="text-right">{r.prixKg ? `${formatNombre(r.prixKg, 2)} ${symboleVente(r.devise)}` : "-"}</TableCell>
                      <TableCell className="text-right font-bold">
                        {r.prixTotal ? `${formatNombre(r.prixTotal, 2)} ${symboleVente(r.devise)}` : "-"}
                        {(r.avoirsTTC ?? 0) > 0 && <p className="text-xs font-normal text-muted-foreground">Après {formatNombre(r.avoirsTTC!, 2)} {symboleVente(r.devise)} d’avoirs : {formatNombre((r.prixTotal ?? 0) - r.avoirsTTC!, 2)} {symboleVente(r.devise)}</p>}
                      </TableCell>
                      <TableCell>{r.clientNom || "-"}</TableCell>
                      <TableCell>{r.dateVente ? jourAffiche(r.dateVente) : "-"}</TableCell>
                      <TableCell>
                        {r.factureId ? <><Link className="block text-sm text-primary underline" href={`/comptabilite/factures?id=${r.factureId}`}>Facture</Link><ReglementsDialog type="Facture" id={r.factureId} onChange={fetchData} /></> : r.ecriture ? <ReglementsDialog type="VenteManuelle" id={r.ecriture.id} onChange={fetchData} /> : "-"}
                        {(!r.factureId || r.factureCouverte) && <Button variant="ghost" size="sm" className="text-red-700" disabled={!peutEcrire || sortieEnCours} onClick={() => handleAnnulerVente(r)}>Annuler la vente</Button>}
                      </TableCell>
                    </TableRow>
                  ))}
                  {livraisonsFruits.map(({ lot, vente }) => (
                    <TableRow key={`commercial:${vente.cle}`}>
                      <TableCell>{jourAffiche(lot.date)}</TableCell>
                      <TableCell className="font-medium"><NomCible ligne={lot} /><NumeroLot lot={lot.numLot} id={lot.id} /><PiecesCommerciales vente={vente} /></TableCell>
                      <TableCell className="text-right"><QuantiteCommerciale vente={vente} /></TableCell>
                      <TableCell className="text-right">-</TableCell>
                      <TableCell className="text-right font-bold"><MontantCommercial vente={vente} /></TableCell>
                      <TableCell>{vente.clientNom}</TableCell>
                      <TableCell>{jourAffiche(vente.date)}</TableCell>
                      <TableCell>{vente.facture && ['emise', 'payee'].includes(vente.facture.statut) ? <ReglementsDialog type="Facture" id={vente.facture.id} onChange={fetchData} /> : '-'}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      )}

      {/* Onglet Pertes */}
      {activeTab === "pertes" && (
        <Card>
          <CardContent className="p-0">
            {perteRecoltes.length === 0 ? (
              <p className="p-8 text-muted-foreground text-center">Aucune perte ni usage interne enregistré</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Date</TableHead>
                    <TableHead>Arbre ou lot</TableHead>
                    <TableHead className="text-right">Quantité</TableHead>
                    <TableHead>Qualité</TableHead>
                    <TableHead>Statut</TableHead>
                    <TableHead>Notes</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {perteRecoltes.map((r) => (
                    <TableRow key={r.cleHistorique}>
                      <TableCell>{celluleDate(r)}</TableCell>
                      <TableCell className="font-medium"><NomCible ligne={r} /><NumeroLot lot={r.numLot} id={r.id} />{r.warnings?.map(message => <p key={message} className="mt-1 max-w-sm text-xs text-amber-800">{message}</p>)}</TableCell>
                      <TableCell className="text-right">{formatNombre(r.quantite, 3)} kg</TableCell>
                      <TableCell className="capitalize">{r.qualite || "-"}</TableCell>
                      <TableCell>
                        <Badge variant={r.statut === "perte" || r.statut === "caisse_perte" ? "destructive" : "outline"}>
                          {labelStatutRecolteArbre(r.statut)}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-muted-foreground text-sm">{retirerMarqueSaison(r.notes) || "-"}</TableCell>
                      <TableCell className="text-right">
                        {r.sortieId && r.statut === "transforme" ? (
                          <span className="text-xs text-muted-foreground">Annulable depuis Produits transformés</span>
                        ) : estSortieDeCloture(r.statut) ? (
                          <SortieDeCloture marche={r.marche} />
                        ) : r.sortieId && (
                          <Button disabled={!peutEcrire || sortieEnCours} variant="ghost" size="sm" onClick={() => handleAnnulerSortie(r.id, { id: r.sortieId!, quantite: r.quantite, statut: r.statut })} title="Annuler cette sortie : la quantité revient en stock">
                            <RotateCcw className="h-4 w-4 mr-1" />
                            Annuler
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
      )}

      <TransformationDialog open={lotATransformer != null} onOpenChange={(ouvert) => { if (!ouvert) setLotATransformer(null) }} lotInitialId={lotATransformer} onCree={fetchData} />

      {/* Dialog Nouvelle recolte */}
      <Dialog open={showDialog} onOpenChange={(ouvert) => (ouvert ? setShowDialog(true) : fermerDialogue())}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editingRecolte ? "Modifier la récolte" : "Enregistrer une récolte"}</DialogTitle>
          </DialogHeader>
          {/* noValidate : même piège que le formulaire bois (QA cmsw8t3wk) —
              revalidation explicite dans handleSubmit. */}
          <form onSubmit={handleSubmit} noValidate className="space-y-4">
            <div>
              <Label htmlFor="recolte-arbre-arbre">{lots.length > 0 ? "Arbre ou lot *" : "Arbre *"}</Label>
              {/* QA cmv2ebsdk — champ obligatoire en <select> natif : tout mode
                  de saisie passe par onChange (Select Radix : voir SelectNatif). */}
              <SelectNatif
                id="recolte-arbre-arbre"
                name="arbreId"
                value={newRecolte.cible}
                onChange={(e) => choisirCible(e.target.value)}
              >
                <option value="" disabled>
                  {lots.length > 0 ? "Sélectionner un arbre ou un lot" : "Sélectionner un arbre"}
                </option>
                <OptionsCibles arbres={arbresFruitiers} lots={lots} valeur={newRecolte.cible} jour={newRecolte.date} />
                {/* En modification, l'arbre d'origine reste affiché même s'il
                    n'est plus proposé (type changé) : un select natif sans
                    option correspondante paraîtrait vide. */}
                {editingRecolte && !origineDe(valeurRecolte(editingRecolte)) && (
                  <option value={valeurRecolte(editingRecolte)}>{cibleDe(editingRecolte).nom}</option>
                )}
              </SelectNatif>
              <ArbreChoisi arbres={arbresFruitiers} valeur={newRecolte.cible} />
              {/* L'étiquette garde le fruit pesé ce jour-là. Si la fiche de l'arbre a
                  changé depuis, la reprendre est un choix, jamais un effet de bord. */}
              {ecartEtiquette && (
                <div className="mt-2 rounded-md border border-amber-300 bg-amber-50 p-2 text-xs text-amber-800" data-testid="ecart-etiquette">
                  <p>
                    Étiquette de ce lot : {[ecartEtiquette.etiquette.espece, ecartEtiquette.etiquette.variete].filter(Boolean).join(" ")}.
                    {" "}La fiche dit aujourd’hui {[ecartEtiquette.arbre.espece, ecartEtiquette.arbre.variete].filter(Boolean).join(" ") || "ni espèce ni variété"}.
                  </p>
                  <label className="mt-1.5 flex min-h-11 items-center gap-2 text-sm">
                    <input type="checkbox" className="h-4 w-4" checked={reprendreIdentite} onChange={(e) => setReprendreIdentite(e.target.checked)} />
                    Reprendre la fiche sur l’étiquette de ce lot
                  </label>
                </div>
              )}
            </div>
            {lotSelectionne && (
              <PrecisionLot
                lot={lotSelectionne}
                effectif={effectifLotAu(lotSelectionne, newRecolte.date)}
                valeur={newRecolte.effectifConcerne}
                dejaNote={editingRecolte && valeurRecolte(editingRecolte) === newRecolte.cible ? editingRecolte.effectifConcerne : null}
                onChange={(effectifConcerne) => setNewRecolte((courant) => ({ ...courant, effectifConcerne }))}
                aide="La quantité ci-dessous est le poids total cueilli sur ces arbres : une seule récolte, une seule entrée en stock."
              />
            )}
            {/* QA cmsqn6n46 — même contrôle de fenêtre que la taille : une
                récolte de Golden fin mai était acceptée sans un mot et rendait
                le graphique mensuel inexploitable (pic en mai). Non bloquant :
                les micro-climats existent, mais l'écart est DIT.
                QA cmvkoxe5o (2026-10-23) — période de la VARIÉTÉ d'abord,
                espèce à défaut : même règle que la route. */}
            {(() => {
              const arbre = arbreSelectionne
              const w = arbre
                ? alerteSaisonRecolteArbre({
                    espece: arbre.espece,
                    variete: arbre.periodeRecolteVariete,
                    date: newRecolte.date,
                  })
                : null
              if (!w) return null
              return (
                <div className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 p-2 text-xs text-amber-700">
                  <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
                  <span>{w.message}</span>
                </div>
              )
            })()}
            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label htmlFor="recolte-arbre-date">Date</Label>
                {/* QA cmv2ejjvp — name + resynchronisation au blur : la date
                    affichée est celle enregistrée (filet relu à l'envoi). */}
                <Input
                  id="recolte-arbre-date"
                  type="date"
                  required
                  max={todayLocalISO()}
                  name="date"
                  value={newRecolte.date}
                  onChange={(e) => {
                    const date = e.target.value
                    setNewRecolte((courant) => ({ ...courant, date }))
                  }}
                  onBlur={(e) => {
                    const date = e.currentTarget.value
                    if (date) setNewRecolte((courant) => (courant.date === date ? courant : { ...courant, date }))
                  }}
                />
              </div>
              <div>
                <Label htmlFor="production-quantite">Quantité (kg) *</Label>
                <ChampNombre id="production-quantite"
                  step="any"
                  min="0"
                  value={newRecolte.quantite}
                  onChange={(e) => setNewRecolte({ ...newRecolte, quantite: e.target.value })}
                  required
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label htmlFor="production-qualite">Qualité</Label>
                <Select
                  value={newRecolte.qualite}
                  onValueChange={(v) => setNewRecolte({ ...newRecolte, qualite: v })}
                >
                  <SelectTrigger id="production-qualite">
                    <SelectValue placeholder="Sélectionner" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="excellent">Excellent</SelectItem>
                    <SelectItem value="bon">Bon</SelectItem>
                    <SelectItem value="moyen">Moyen</SelectItem>
                    <SelectItem value="mauvais">Mauvais</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label htmlFor="production-prix-kg">Prix/kg</Label>
                <ChampNombre id="production-prix-kg"
                  step="0.01"
                  min="0"
                  value={newRecolte.prixKg}
                  onChange={(e) => setNewRecolte({ ...newRecolte, prixKg: e.target.value })}
                />
              </div>
            </div>
            <div>
              <Label htmlFor="recolte-arbre-peremption">Date de péremption</Label>
              <Input
                id="recolte-arbre-peremption"
                type="date"
                name="datePeremption"
                min={newRecolte.date || undefined}
                value={newRecolte.datePeremption}
                onChange={(e) => {
                  const datePeremption = e.target.value
                  setNewRecolte((courant) => ({ ...courant, datePeremption }))
                }}
                onBlur={(e) => {
                  const datePeremption = e.currentTarget.value
                  if (datePeremption) {
                    setNewRecolte((courant) =>
                      courant.datePeremption === datePeremption ? courant : { ...courant, datePeremption }
                    )
                  }
                }}
              />
            </div>

            {/* DEV3 #4 — Bloc traçabilité Bio/HVE */}
            <fieldset className="rounded-md border bg-emerald-50/40 p-3 space-y-3">
              <legend className="px-2 text-xs font-semibold text-emerald-800">
                Traçabilité Bio / HVE
              </legend>
              <div>
                <Label htmlFor="production-parcelle-d-origine" className="text-xs">Parcelle d&apos;origine</Label>
                <Select
                  value={newRecolte.parcelleId}
                  onValueChange={(v) => setNewRecolte({ ...newRecolte, parcelleId: v === "__aucune__" ? "" : v })}
                >
                  <SelectTrigger id="production-parcelle-d-origine"><SelectValue placeholder={arbreSelectionne?.parcelleGeo ? `Auto : ${arbreSelectionne.parcelleGeo.nom}` : "Choisir la parcelle"} /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__aucune__">— Aucune —</SelectItem>
                    {parcelles.map((p) => (
                      <SelectItem key={p.id} value={p.id}>{p.nom}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {arbreSansParcelle && (
                  <div className="mt-2 flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 p-2 text-xs text-amber-700">
                    <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
                    <span>
                      Cet arbre n&apos;est rattaché à aucune parcelle : sans parcelle d&apos;origine, le numéro de lot
                      portera « NA » et le statut bio ne sera pas déduit. Choisissez la parcelle ci-dessus, ou
                      rattachez l&apos;arbre depuis sa fiche pour les prochaines récoltes.
                    </span>
                  </div>
                )}
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <Label htmlFor="production-statut-bio" className="text-xs">Statut Bio</Label>
                  <Select
                    value={newRecolte.statutBioSnapshot}
                    onValueChange={(v) => setNewRecolte({ ...newRecolte, statutBioSnapshot: v })}
                  >
                    <SelectTrigger id="production-statut-bio"><SelectValue placeholder="Auto (depuis parcelle)" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="AB">AB</SelectItem>
                      <SelectItem value="C3">C3 (3e année conversion)</SelectItem>
                      <SelectItem value="C2">C2 (2e année conversion)</SelectItem>
                      <SelectItem value="C1">C1 (1re année conversion)</SelectItem>
                      <SelectItem value="Conventionnel">Conventionnel</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label htmlFor="production-n-de-lot" className="text-xs">N° de lot</Label>
                  <Input id="production-n-de-lot"
                    placeholder="Auto YYYYMMDD-PARCELLE-ESPECE-NN"
                    value={newRecolte.numLot}
                    onChange={(e) => setNewRecolte({ ...newRecolte, numLot: e.target.value })}
                  />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-4">
                <div>
                  <Label htmlFor="production-categorie" className="text-xs">Catégorie</Label>
                  <Select
                    value={newRecolte.categorieCommerciale}
                    onValueChange={(v) => setNewRecolte({ ...newRecolte, categorieCommerciale: v })}
                  >
                    <SelectTrigger id="production-categorie"><SelectValue placeholder="—" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Cat I Extra">Cat I Extra</SelectItem>
                      <SelectItem value="Cat I">Cat I</SelectItem>
                      <SelectItem value="Cat II">Cat II</SelectItem>
                      <SelectItem value="Industrie">Industrie</SelectItem>
                      <SelectItem value="Écart de tri">Écart de tri</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label htmlFor="production-destination" className="text-xs">Destination</Label>
                  <Select
                    value={newRecolte.destinationCommerce}
                    onValueChange={(v) => setNewRecolte({ ...newRecolte, destinationCommerce: v })}
                  >
                    <SelectTrigger id="production-destination"><SelectValue placeholder="—" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Frais marché">Frais marché</SelectItem>
                      <SelectItem value="Frais AMAP">Frais AMAP</SelectItem>
                      <SelectItem value="Transformation interne">Transformation interne</SelectItem>
                      <SelectItem value="Jus/Cidre">Jus / Cidre</SelectItem>
                      <SelectItem value="Industrie">Industrie</SelectItem>
                      <SelectItem value="Don">Don</SelectItem>
                      <SelectItem value="Compost">Compost</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label htmlFor="production-conditionnement" className="text-xs">Conditionnement</Label>
                  <Select
                    value={newRecolte.conditionnement}
                    onValueChange={(v) => setNewRecolte({ ...newRecolte, conditionnement: v })}
                  >
                    <SelectTrigger id="production-conditionnement"><SelectValue placeholder="—" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Vrac">Vrac</SelectItem>
                      <SelectItem value="Cagette 5kg">Cagette 5kg</SelectItem>
                      <SelectItem value="Cagette 10kg">Cagette 10kg</SelectItem>
                      <SelectItem value="Palox">Palox</SelectItem>
                      <SelectItem value="Big-bag">Big-bag</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </fieldset>

            <div>
              <Label htmlFor="production-notes">Notes</Label>
              <Textarea id="production-notes" rows={2}
                value={newRecolte.notes}
                onChange={(e) => setNewRecolte({ ...newRecolte, notes: e.target.value })}
              />
            </div>
            <Button type="submit" className="w-full" disabled={isSubmitting}>
              {isSubmitting ? "Enregistrement..." : editingRecolte ? "Enregistrer les modifications" : "Enregistrer"}
            </Button>
          </form>
        </DialogContent>
      </Dialog>

      {/* Dialog Vente */}
      <Dialog open={showVenteDialog} onOpenChange={setShowVenteDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Vendre la récolte</DialogTitle>
          </DialogHeader>
          {selectedRecolte && (
            <div className="space-y-4">
              <div className="text-sm text-muted-foreground">
                <NomCible ligne={selectedRecolte} />
                {cibleDe(selectedRecolte).genre === "arbre" && " - "}{formatNombre(selectedRecolte.quantite, 3)} kg, récolte du {jourAffiche(selectedRecolte.date)}
                <NumeroLot lot={selectedRecolte.numLot} id={selectedRecolte.id} />
              </div>
              <div>
                <Label htmlFor="production-client">Client</Label>
                <Combobox id="production-client"
                  value={venteData.client}
                  onValueChange={(v) => setVenteData({ ...venteData, client: v })}
                  options={clientOptions}
                  placeholder="Nom du client"
                />
                {!clientChoisi(clientOptions, venteData.client) && nomDePlusieursFiches(clients, venteData.client) && (
                  <p role="status" className="mt-1 text-sm text-amber-800">{CLIENT_HOMONYME_A_CHOISIR}</p>
                )}
              </div>
              <div>
                <Label htmlFor="production-date-vente">Date de vente</Label>
                <Input id="production-date-vente" type="date" required min={jourCivilStocke(selectedRecolte.date) ?? undefined} max={dernierJourDeVente(selectedRecolte)} value={venteData.dateVente}
                  onChange={(e) => setVenteData({ ...venteData, dateVente: e.target.value })} />
                {dernierJourDeVente(selectedRecolte) < todayLocalISO() && (
                  <p className="mt-1 text-sm text-amber-800">Lot périmé depuis le {jourAffiche(selectedRecolte.datePeremption)} : seule une vente faite avant peut encore être notée.</p>
                )}
                <AvisBlocage blocage={selectedRecolte.blocage} jour={venteData.dateVente} />
              </div>
              <div>
                <Label htmlFor="production-prix-kg-2">Prix/kg</Label>
                {/* D414 — « 24,60 » ne devient pas 2460 à la revente. */}
                <ChampDecimal id="production-prix-kg-2"
                  value={venteData.prixKg}
                  onValeur={(v) => setVenteData({ ...venteData, prixKg: v.replace(',', '.') })}
                />
              </div>
              {venteData.prixKg && (
                <p className="text-sm font-bold">
                  Total : {formatNombre(arrondiDevise((parseFloat(venteData.prixKg) || 0) * selectedRecolte.quantite, devise), 2)} {symbole}
                </p>
              )}
              {selectedRecolte.warnings?.map(message => <p key={message} role="alert" className="text-sm text-amber-800">{message}</p>)}
              <ReglementVente value={venteData} onChange={v => setVenteData({ ...venteData, ...v })} />
              <div className="flex items-center space-x-2">
                <Checkbox
                  id="creerFactureRecolte"
                  checked={venteData.creerFacture}
                  onCheckedChange={(checked) =>
                    setVenteData({ ...venteData, creerFacture: checked === true })
                  }
                />
                <Label htmlFor="creerFactureRecolte">Créer une facture (TVA selon le régime de l’exploitation)</Label>
              </div>
              <div className="flex justify-end gap-2">
                <Button variant="outline" onClick={() => setShowVenteDialog(false)}>
                  Annuler
                </Button>
                <Button onClick={handleVendre} disabled={venteEnCours || !venteData.prixKg || (venteData.paye && (!venteData.modeReglement || !venteData.datePaiement))}>
                  Valider la vente
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}

// ============================================================
// Production Bois
// ============================================================

const productionBoisVierge = () => ({
  /** Valeur de la liste : « 12 » pour un arbre, « lot-3 » pour un lot, vide sans rattachement. */
  cible: "",
  /** Arbres du lot concernés ; `null` tant que l'on n'y a pas touché : tout le lot. */
  effectifConcerne: null as string | null,
  date: todayLocalISO(),
  type: "elagage",
  volumeM3: "",
  volumeStere: "",
  poidsKg: "",
  qualiteBois: "",
  destination: "",
  notes: "",
})

function ProductionBoisSubTab() {
  const devise = useDevise()
  const symbole = devise === null ? "—" : symboleDevise(devise)
  /** Symbole de la devise d'une vente : la sienne si elle est connue, sinon celle de la ferme. */
  // `null` : devise de la vente illisible, jamais celle de la ferme. Absente : lot non vendu.
  const symboleVente = (d?: string | null) => (d ? symboleDevise(d as Devise) : d === null ? "(devise à vérifier)" : symbole)
  const peutEcrire = usePeutEcrire()
  const { toast } = useToast()
  const [productions, setProductions] = React.useState<ProductionBois[]>([])
  const [arbres, setArbres] = React.useState<Arbre[]>([])
  const [clients, setClients] = React.useState<Client[]>([])
  const [loading, setLoading] = React.useState(true)
  const [activeTab, setActiveTab] = React.useState("stock")
  const [showDialog, setShowDialog] = React.useState(false)
  const [showVenteDialog, setShowVenteDialog] = React.useState(false)
  const [showUtiliseDialog, setShowUtiliseDialog] = React.useState(false)
  const [isSubmitting, setIsSubmitting] = React.useState(false)
  const [selectedProduction, setSelectedProduction] = React.useState<ProductionBois | null>(null)

  // DEV3 #4 — Champs traçabilité bois (audit Marc)
  const [newProduction, setNewProduction] = React.useState(productionBoisVierge)
  const [lots, setLots] = React.useState<LotArbresChoix[]>([])
  const lotCoupe = lotChoisi(lots, newProduction.cible)

  const [venteData, setVenteData] = React.useState({
    clientId: "",
    clientNom: "",
    prixVente: "",
    dateVente: todayLocalISO(),
    creerFacture: false, ...paiementVenteInitial(),
  })

  const [utiliseData, setUtiliseData] = React.useState({
    destination: "chauffage",
  })

  // Workflow "Replanter après coupe"
  const [showReplanter, setShowReplanter] = React.useState(false)
  const [replanterPrefill, setReplanterPrefill] = React.useState<Record<string, string> | null>(null)

  const openReplanter = (p: ProductionBois) => {
    const origine = p.arbre || p.lotArbres ? cibleDe(p) : null
    const arbreNom = origine?.nom || ""
    setReplanterPrefill({
      nom: arbreNom ? `Replantation suite à coupe ${arbreNom}` : `Replantation suite à coupe du ${jourAffiche(p.date)}`,
      nature: "replantation_apres_coupe",
      cause: "coupe_programmee",
      // L'essence de l'arbre coupé, pas son nom : « Chêne », et non « Chêne du
      // portail » (équipe debug, D103). Vide si elle n'est pas renseignée.
      essencePrecedente: origine?.espece ?? "",
      productionBoisId: String(p.id),
    })
    setShowReplanter(true)
  }

  const [echec, setEchec] = React.useState(false)
  // QA 2026-07-30 — un sélecteur vide ne se distinguait pas d'une liste sans arbre
  // éligible, et la production partait sans rattachement.
  const [nonLues, setNonLues] = React.useState<string[]>([])

  const fetchData = React.useCallback(async () => {
    setLoading(true)
    try {
      const [boisRes, arbresRes, clientsRes, lotsRes] = await Promise.all([
        fetch("/api/arbres/bois"),
        fetch("/api/arbres"),
        fetch("/api/comptabilite/clients?actif=true"),
        fetch("/api/arbres/lots"),
      ])
      const lotsLus = await lireLotsArbres(lotsRes)
      if (lotsLus) setLots(lotsLus)
      setNonLues([...(arbresRes.ok ? [] : ["arbres"]), ...(lotsLus ? [] : ["lots d’arbres"]), ...(lectureRatee(clientsRes) ? ["clients"] : [])])
      setEchec(!boisRes.ok)
      if (boisRes.ok) setProductions(await boisRes.json())
      if (arbresRes.ok) {
        const allArbres = await arbresRes.json()
        setArbres(allArbres.filter((a: Arbre) => a.type === "forestier" || a.type === "haie"))
      }
      if (clientsRes.ok) {
        const data = await clientsRes.json()
        setClients(data.data || [])
      }
    } catch {
      setEchec(true)
    } finally {
      setLoading(false)
    }
  }, [])

  React.useEffect(() => {
    fetchData()
  }, [fetchData])

  const stockProductions = productions.filter(p => p.statut === "en_stock" && (p.stockDisponibleCommercial ?? quantiteBois(p).quantite) > 0).map(p => {
    const initial = quantiteBois(p).quantite
    const ratio = p.stockDisponibleCommercial == null || initial <= 0 ? 1 : p.stockDisponibleCommercial / initial
    return { ...p, volumeM3: p.volumeM3 == null ? null : p.volumeM3 * ratio, volumeStere: p.volumeStere == null ? null : p.volumeStere * ratio, poidsKg: p.poidsKg == null ? null : p.poidsKg * ratio }
  })
  const venduProductions = productions.filter(p => p.statut === "vendu" && !p.ventesCommerciales?.some(v => v.facture?.id === p.factureId))
  const livraisonsBois = productions.flatMap(lot => (lot.ventesCommerciales ?? []).map(vente => ({ lot, vente })))
  const nombreVentesBois = venduProductions.length + livraisonsBois.length
  const utiliseProductions = [
    ...productions.filter(p => p.statut === "utilise").map(p => ({ ...p, cleHistorique: `lot-${p.id}`, nature: null as string | null, marche: undefined as MarcheDeCloture | undefined, sortieId: null as string | null, dateUsage: null as string | null, quantiteUtilisee: quantiteBois(p) })),
    // La date de production reste celle du lot : la date de la sortie a sa
    // propre colonne (elle s'affichait sous « Date prod. », D218).
    ...productions.flatMap(p => (p.mouvementsCommerciaux ?? []).map(m => ({ ...p, cleHistorique: m.id, nature: m.nature as string | null, marche: m.marche, sortieId: m.id as string | null, dateUsage: m.date as string | null,
      destination: m.notes, quantiteUtilisee: { quantite: m.quantite, unite: m.unite } }))),
  ].sort((a, b) => (b.dateUsage ?? b.date).localeCompare(a.dateUsage ?? a.date))

  const stockVolume = stockProductions.reduce((sum, p) => sum + (p.volumeM3 || 0), 0)
  // Un lot pesé, sans volume, ne se lit pas « 0 m³ ».
  const stockPoids = stockProductions.reduce((sum, p) => sum + (p.volumeM3 ? 0 : p.poidsKg || 0), 0)
  const venduVolume = venduProductions.reduce((sum, p) => sum + (p.volumeM3 || 0), 0) + livraisonsBois.reduce((sum, { lot, vente }) => {
    const initial = quantiteBois(lot).quantite
    return sum + (initial > 0 ? (lot.volumeM3 ?? 0) * vente.quantiteNette / initial : 0)
  }, 0)
  const venduPoids = venduProductions.reduce((sum, p) => sum + (quantiteBois(p).unite === 'kg' ? p.poidsKg ?? 0 : 0), 0) + livraisonsBois.filter(r => r.vente.unite === 'kg').reduce((sum, r) => sum + r.vente.quantiteNette, 0)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (isSubmitting) return

    // QA cmsw8t3wk (2026-08-16) — le formulaire est passé en noValidate : la
    // validation native (step="0.1") annulait la soumission de « 1,01 m³ »
    // sans message perceptible (bulle hors écran dans le dialog scrollable),
    // aucune requête ne partait. Revalidation explicite ici, virgule décimale
    // acceptée, refus toujours accompagné d'un toast.
    const lireDecimal = (brut: string): number | null => {
      if (!brut.trim()) return null
      const v = parseFloat(brut.replace(",", "."))
      return Number.isFinite(v) ? v : NaN as unknown as number
    }
    const volumeM3 = lireDecimal(newProduction.volumeM3)
    const volumeStere = lireDecimal(newProduction.volumeStere)
    const poidsKg = lireDecimal(newProduction.poidsKg)
    for (const [label, v] of [["Volume (m³)", volumeM3], ["Volume (stères)", volumeStere], ["Poids (kg)", poidsKg]] as const) {
      if (v !== null && (!Number.isFinite(v) || v < 0)) {
        toast({
          title: "Valeur invalide",
          description: `${label} : saisissez un nombre positif (ex. 1,01).`,
          variant: "destructive",
        })
        return
      }
    }
    // Un lot sans quantité entrait en stock puis restait introuvable (D82).
    if (![volumeM3, volumeStere, poidsKg].some((v) => v !== null && v > 0)) {
      toast({
        title: "Quantité manquante",
        description: "Indiquez un volume ou un poids supérieur à zéro.",
        variant: "destructive",
      })
      return
    }

    const refusEffectif = lotCoupe ? motifRefusEffectifSaisi(newProduction.effectifConcerne, lotCoupe.effectif) : null
    if (refusEffectif) {
      toast({ title: "Arbres concernés à corriger", description: refusEffectif, variant: "destructive" })
      return
    }

    // Même contrôle qu'au serveur : ni dans le futur, ni avant la plantation connue.
    const arbreCoupe = lotCoupe ? null : arbres.find((a) => a.id === lireValeurCible(newProduction.cible)?.arbreId)
    const refusDate = (newProduction.date > todayLocalISO() ? refusProductionBoisFuture(newProduction.date) ?? "Datez la production au plus tard aujourd’hui." : null)
      ?? (newProduction.date ? refusBoisAvantPlantation(newProduction.date, (lotCoupe ?? arbreCoupe)?.datePlantation, lotCoupe ? "lot" : "arbre") : null)
    if (refusDate) {
      toast({ title: "Date de production à corriger", description: refusDate, variant: "destructive" })
      return
    }

    setIsSubmitting(true)
    try {
      const res = await fetch("/api/arbres/bois", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...lireValeurCible(newProduction.cible),
          effectifConcerne: lotCoupe ? newProduction.effectifConcerne : null,
          date: newProduction.date,
          type: newProduction.type,
          volumeM3,
          volumeStere,
          poidsKg,
          qualiteBois: newProduction.qualiteBois || null,
          destination: newProduction.destination || null,
          statut: "en_stock",
          notes: newProduction.notes || null,
        }),
      })
      if (res.ok) {
        setShowDialog(false)
        setNewProduction(productionBoisVierge())
        toast({
          title: "Production enregistrée en stock",
          // L'abattage n'enlève aucun arbre de lui-même : le bois d'une même coupe se note souvent en plusieurs fois.
          description: lotCoupe && !lotCoupe.closLe && newProduction.type === "abattage"
            ? `Le lot « ${lotCoupe.nom} » compte toujours ${nombreArbres(lotCoupe.effectif)} : corrigez son effectif ou clôturez-le dans l’onglet Arbres.` : undefined,
        })
        fetchData()
      } else {
        const data = await res.json().catch(() => ({}))
        toast({ title: "Échec de l'enregistrement", description: data.error || `Erreur ${res.status}`, variant: "destructive" })
      }
    } catch {
      toast({ title: "Erreur", variant: "destructive" })
    } finally {
      setIsSubmitting(false)
    }
  }

  const [venteEnCours, setVenteEnCours] = React.useState(false)

  const handleVendre = async () => {
    if (!selectedProduction || venteEnCours || saisieInvalide()) return
    if (!Number.isFinite(Number(venteData.prixVente)) || Number(venteData.prixVente) <= 0) { toast({ title: "Saisissez un prix supérieur à zéro", variant: "destructive" }); return }
    setVenteEnCours(true)
    try {
      const res = await fetch(`/api/arbres/bois/${selectedProduction.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          statut: "vendu",
          quantiteLue: quantiteBois(selectedProduction).quantite,
          dateVente: venteData.dateVente,
          prixVente: venteData.prixVente ? parseFloat(venteData.prixVente) : null,
          clientId: venteData.clientId ? parseInt(venteData.clientId) : null,
          clientNom: venteData.clientNom || null,
          destination: "vente",
          creerFacture: venteData.creerFacture,
          paye: venteData.paye,
          modeReglement: venteData.modeReglement || null,
          datePaiement: venteData.paye ? venteData.datePaiement : undefined,
        }),
      })
      if (res.ok) {
        setShowVenteDialog(false)
        setSelectedProduction(null)
        setVenteData({ clientId: "", clientNom: "", prixVente: "", dateVente: todayLocalISO(), creerFacture: false, ...paiementVenteInitial() })
        toast({ title: "Vente enregistrée" })
        fetchData()
      } else {
        const data = await res.json().catch(() => ({}))
        const corrige = data.code === CODE_LOT_CHANGE
        const renomme = data.code === "CLIENT_CHANGE" && typeof data.clientNomActuel === "string"
        if (renomme) setVenteData((v) => ({ ...v, clientNom: data.clientNomActuel }))
        toast({ title: corrige ? "Quantité du lot modifiée" : renomme ? "Client renommé" : "Échec de la vente", description: data.error || `Erreur ${res.status}`, variant: "destructive", ...(corrige || renomme ? { duration: 15_000 } : {}) })
        if (corrige) {
          const lu = await fetch(`/api/arbres/bois/${selectedProduction.id}`).then((r) => (r.ok ? r.json() : null)).catch(() => null)
          // Relecture ratée : on ne valide pas une quantité qu'on sait fausse.
          if (lu) setSelectedProduction((lot) => lot && { ...lot, volumeM3: lu.volumeM3, volumeStere: lu.volumeStere, poidsKg: lu.poidsKg, stockDisponibleCommercial: lu.stockDisponibleCommercial })
          else setShowVenteDialog(false)
        }
        if (res.status === 409) void fetchData()
      }
    } catch {
      toast({ title: "Erreur", variant: "destructive" })
    } finally { setVenteEnCours(false) }
  }

  // Revue du 2026-10-29 : un usage interne se rattrape ; le volume revient au
  // reliquat (route idempotente, mêmes verrous que la sortie).
  const handleAnnulerUsage = async (lotId: number, sortie: { id: string; quantite: number; unite: string }) => {
    if (isSubmitting) return
    setIsSubmitting(true)
    try {
      if (!(await confirmDialog(`Annuler cette sortie de ${sortie.quantite.toLocaleString("fr-FR")} ${sortie.unite} ? La quantité revient en stock.`))) return
      const res = await fetch(`/api/arbres/bois/${lotId}/sorties/${encodeURIComponent(sortie.id)}`, { method: "DELETE" })
      if (!res.ok) { const data = await res.json().catch(() => ({})); throw new Error(data.error || `Erreur ${res.status}`) }
      toast({ title: "Usage annulé", description: "La quantité est revenue en stock." })
      fetchData()
    } catch (e) {
      toast({ title: "Annulation refusée", description: e instanceof Error ? e.message : "Erreur", variant: "destructive" })
    } finally { setIsSubmitting(false) }
  }

  // D414 — une vente de bois sans facture n'avait ni correction ni annulation
  // à l'écran, alors que Transactions y renvoie. L'annulation remet le lot en
  // stock et retire sa recette ; il se revend ensuite au bon prix.
  const handleAnnulerVente = async (lot: ProductionBois) => {
    if (isSubmitting) return
    setIsSubmitting(true)
    try {
      // La question peut rester ouverte : la réponse vaut pour la vente affichée ici.
      const vu = vueVente({ statut: lot.statut, clientId: lot.clientId, clientNom: lot.clientNom, dateVente: lot.dateVente, montant: lot.prixVente, factureId: lot.factureId })
      const quoi = `la vente de ce lot de bois${lot.clientNom ? ` à ${lot.clientNom}` : ""}${lot.prixVente ? `, ${formatNombre(lot.prixVente, 2)} ${symboleVente(lot.devise)}` : ""}${lot.dateVente ? `, du ${jourAffiche(lot.dateVente)}` : ""}`
      if (!(await confirmDialog(`Annuler ${quoi} ? Le lot revient en stock et sa recette est retirée de la comptabilité.`, { confirmLabel: "Annuler la vente", cancelLabel: "Conserver la vente", variant: "warning" }))) return
      const res = await fetch(`/api/arbres/bois/${lot.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ statut: "en_stock", vu }) })
      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        if (res.status === 409 || res.status === 404) void fetchData()
        throw new Error(data.error || `Erreur ${res.status}`)
      }
      toast({ title: "Vente annulée", description: "Le lot est revenu en stock." })
      fetchData()
    } catch (e) {
      toast({ title: "Annulation refusée", description: e instanceof Error ? e.message : "Erreur", variant: "destructive" })
    } finally { setIsSubmitting(false) }
  }

  const cleDeSortie = useCleDeSortie()
  const handleUtiliser = async () => {
    if (!selectedProduction || isSubmitting) return
    setIsSubmitting(true)
    // Le reste affiché, dans l'unité du lot : pas celui d'une correction arrivée depuis.
    const quantite = selectedProduction.stockDisponibleCommercial ?? quantiteBois(selectedProduction).quantite
    const perte = utiliseData.destination === PERTE_BOIS, statut = perte ? "perte" : "utilise"
    try {
      const res = await fetch(`/api/arbres/bois/${selectedProduction.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          statut,
          quantite,
          cleIdempotence: cleDeSortie.lire(selectedProduction.id, statut, quantite, utiliseData.destination),
          destination: perte ? undefined : utiliseData.destination,
        }),
      })
      if (res.ok) {
        setShowUtiliseDialog(false)
        setSelectedProduction(null)
        setUtiliseData({ destination: "chauffage" })
        cleDeSortie.oublier()
        toast({ title: perte ? "Perte enregistrée" : "Marqué comme utilisé" })
        fetchData()
      } else {
        const data = await res.json().catch(() => ({}))
        if (data.code === CODE_ENVOI_ANNULE) { cleDeSortie.oublier(); fetchData() }
        toast({ title: "Échec de la mise à jour", description: data.error || `Erreur ${res.status}`, variant: "destructive" })
      }
    } catch {
      toast({ title: "Erreur", variant: "destructive" })
    } finally { setIsSubmitting(false) }
  }

  const handleDelete = async (id: number) => {
    const lot = productions.find((p) => p.id === id)
    if (!lot) return
    // Revue du 2026-10-29 : un lot sans BL ni facture se supprime avec ses sorties.
    const sorties = lot.mouvementsCommerciaux?.length ?? 0
    const { quantite, unite } = quantiteBois(lot)
    const vu = vueLot({ statut: lot.statut, reste: lot.stockDisponibleCommercial ?? quantite, sorties })
    if (!(await confirmDialog(`Supprimer cette production du ${jourAffiche(lot.date)}, ${libelleTypeBois(lot.type).toLowerCase()}, ${formatNombre(quantite, 4)} ${unite} ?${sorties ? " Ses usages internes enregistrés seront supprimés aussi." : ""}`))) return
    try {
      const res = await fetch(avecEtatVu(`/api/arbres/bois/${id}`, vu), { method: "DELETE" })
      if (res.ok) {
        setProductions((courant) => courant.filter((p) => p.id !== id))
        toast({ title: "Production supprimée" })
      } else {
        const data = await res.json().catch(() => ({}))
        toast({ title: "Échec de la suppression", description: data.error || `Erreur ${res.status}`, variant: "destructive" })
        if (res.status === 409 || res.status === 404) void fetchData()
      }
    } catch {
      toast({ title: "Erreur", variant: "destructive" })
    }
  }

  const openVenteDialog = (p: ProductionBois) => {
    setSelectedProduction(p)
    setVenteData({ clientId: "", clientNom: "", prixVente: "", dateVente: p.blocage ? "" : todayLocalISO(), creerFacture: false, ...paiementVenteInitial() })
    setShowVenteDialog(true)
  }

  const openUtiliseDialog = (p: ProductionBois) => {
    setSelectedProduction(p)
    setUtiliseData({ destination: "chauffage" })
    setShowUtiliseDialog(true)
  }

  if (echec && !loading) return <EchecChargement message="Les lots de bois n’ont pas pu être chargés." onReessayer={fetchData} />

  return (
    <div className="space-y-4">
      <ListesNonLues listes={{ nonLues, enCours: loading, reessayer: () => void fetchData() }} suite="Une production notée sans arbre ni lot ne s’y rattache pas ensuite toute seule." />
      {/* Stats */}
      <div className="grid gap-3 grid-cols-2 sm:grid-cols-3">
        <Card className="border-amber-200 bg-amber-50">
          <CardContent className="pt-4">
            <div className="flex items-center gap-2 mb-1">
              <Package className="h-4 w-4 text-amber-600" />
              <p className="text-sm text-amber-700">En stock</p>
            </div>
            {(stockVolume > 0 || stockPoids === 0) && <p className="text-2xl font-bold text-amber-800">{libelleVolumeBois(stockVolume)}</p>}
            {stockPoids > 0 && <p className={stockVolume > 0 ? "text-sm text-amber-700" : "text-2xl font-bold text-amber-800"}>{libellePoidsBois(stockPoids)}</p>}
            <p className="text-xs text-amber-600">{stockProductions.length} lot(s)</p>
          </CardContent>
        </Card>
        <Card className="border-green-200 bg-green-50">
          <CardContent className="pt-4">
            <div className="flex items-center gap-2 mb-1">
              <ShoppingCart className="h-4 w-4 text-green-600" />
              <p className="text-sm text-green-700">Vendu / livré</p>
            </div>
            {(venduVolume > 0 || venduPoids === 0) && <p className="text-2xl font-bold text-green-800">{libelleVolumeBois(venduVolume)}</p>}
            {venduPoids > 0 && <p className={venduVolume > 0 ? "text-sm text-green-700" : "text-2xl font-bold text-green-800"}>{libellePoidsBois(venduPoids)}</p>}
            <p className="text-xs text-green-600">{nombreVentesBois} vente(s) / livraison(s)</p>
          </CardContent>
        </Card>
        <Card className="col-span-2 border-blue-200 bg-blue-50 sm:col-span-1" data-testid="bois-revenus">
          <CardContent className="pt-4">
            <div className="flex items-center gap-2 mb-1">
              <Euro className="h-4 w-4 text-blue-600" />
              <p className="text-sm text-blue-700">CA Ventes</p>
            </div>
            <RevenusProductions direct={venduProductions.map((p) => ({ montant: (p.prixVente || 0) - (p.avoirsTTC || 0), devise: p.devise }))} commercial={livraisonsBois.map(r => r.vente)} className="break-words text-2xl font-bold text-blue-800" />
          </CardContent>
        </Card>
      </div>

      {/* Tabs + bouton ajouter */}
      {/* Responsive 360px — le bouton passe sous les tabs si trop étroit */}
      <div className="flex flex-wrap items-center justify-between gap-y-2">
        <Tabs value={activeTab} onValueChange={setActiveTab} className="flex-1">
          <TabsList className="flex-wrap h-auto gap-y-1">
            <TabsTrigger value="stock" className="flex items-center gap-2">
              <Package className="h-4 w-4" />
              Stock ({stockProductions.length})
            </TabsTrigger>
            <TabsTrigger value="vendu" className="flex items-center gap-2">
              <ShoppingCart className="h-4 w-4" />
              Vendu / livré ({nombreVentesBois})
            </TabsTrigger>
            <TabsTrigger value="utilise" className="flex items-center gap-2">
              <Axe className="h-4 w-4" />
              Utilisé ou perdu ({utiliseProductions.length})
            </TabsTrigger>
          </TabsList>
        </Tabs>
        <Button onClick={() => setShowDialog(true)} size="sm" className="bg-amber-600 hover:bg-amber-700 ml-2">
          <Plus className="h-4 w-4 mr-1" />
          Nouvelle production
        </Button>
      </div>

      {/* Stock */}
      {activeTab === "stock" && (
        <Card>
          <CardContent className="p-0">
            {loading ? (
              <p className="p-8 text-muted-foreground">Chargement...</p>
            ) : stockProductions.length === 0 ? (
              <p className="p-8 text-muted-foreground text-center">Aucun bois en stock</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Date</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead>Arbre ou lot</TableHead>
                    <TableHead className="text-right">Volume</TableHead>
                    <TableHead className="text-right">Poids</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {stockProductions.map((p) => (
                    <TableRow key={p.id}>
                      <TableCell>{jourAffiche(p.date)}</TableCell>
                      <TableCell>{libelleTypeBois(p.type)}</TableCell>
                      <TableCell>{p.arbre || p.lotArbres ? <NomCible ligne={p} /> : "-"}<NumeroLot id={p.id} type="bois" /></TableCell>
                      <TableCell className="text-right">{p.volumeM3 ? libelleVolumeBois(p.volumeM3) : "-"}</TableCell>
                      <TableCell className="text-right">{p.poidsKg ? libellePoidsBois(p.poidsKg) : "-"}</TableCell>
                      <TableCell className="text-right">
                        {p.blocage
                          ? <span className="block text-xs text-red-700">{repereBlocage(p.blocage)}</span>
                          : <Link className="block text-sm text-primary underline" href={`/comptabilite/factures?tab=livraisons&stock=bois:${p.id}`}>Préparer un BL</Link>}
                        <div className="flex justify-end gap-1">
                          {p.type === "abattage" && (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => openReplanter(p)}
                              className="text-green-700 border-green-300 hover:bg-green-50"
                              title="Créer une campagne de replantation à partir de cette coupe"
                            >
                              <Sprout className="h-4 w-4 mr-1" />
                              Replanter
                            </Button>
                          )}
                          <Button variant="outline" size="sm" disabled={p.stockDisponibleCommercial != null} onClick={() => openVenteDialog(p)}>
                            <Euro className="h-4 w-4 mr-1" />
                            Vendre
                          </Button>
                          <Button variant="ghost" size="sm" disabled={isSubmitting} onClick={() => openUtiliseDialog(p)}>
                            Utiliser
                          </Button>
                          <Button variant="ghost" size="sm" disabled={!peutEcrire || !!p.figeCommercial} onClick={() => handleDelete(p.id)} aria-label={`Supprimer : ${libelleTypeBois(p.type)} du ${jourAffiche(p.date)}`}>
                            <Trash2 className="h-4 w-4 text-red-500" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      )}

      {/* Vendu */}
      {activeTab === "vendu" && (
        <Card>
          <CardContent className="p-0">
            {nombreVentesBois === 0 ? (
              <p className="p-8 text-muted-foreground text-center">Aucune vente enregistrée</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Date vente</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead className="text-right">Quantité</TableHead>
                    <TableHead>Client</TableHead>
                    <TableHead className="text-right">Prix</TableHead>
                    <TableHead>Facture</TableHead>
                    <TableHead>Règlements</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {venduProductions.map((p) => (
                    <TableRow key={p.id}>
                      <TableCell>{p.dateVente ? jourAffiche(p.dateVente) : "-"}</TableCell>
                      <TableCell>{libelleTypeBois(p.type)}</TableCell>
                      <TableCell className="text-right">{formatNombre(quantiteBois(p).quantite, 4)} {quantiteBois(p).unite}</TableCell>
                      <TableCell>{p.clientNom || "-"}</TableCell>
                      <TableCell className="text-right font-medium text-green-600">
                        {p.prixVente ? `${formatNombre(p.prixVente, 2)} ${symboleVente(p.devise)}` : "-"}
                      </TableCell>
                      <TableCell>
                        {p.factureId ? (
                          <Link href={`/comptabilite/factures?id=${p.factureId}`}>
                            <Button variant="ghost" size="sm" aria-label={`Voir la facture de la vente : ${libelleTypeBois(p.type)}`}>
                              <FileText className="h-4 w-4" />
                            </Button>
                          </Link>
                        ) : "-"}
                      </TableCell>
                      <TableCell>
                        {p.factureId ? <ReglementsDialog type="Facture" id={p.factureId} onChange={fetchData} /> : p.ecriture ? <ReglementsDialog type="VenteManuelle" id={p.ecriture.id} onChange={fetchData} /> : "-"}
                        {(!p.factureId || p.factureCouverte) && <Button variant="ghost" size="sm" className="text-red-700" disabled={!peutEcrire || isSubmitting} onClick={() => handleAnnulerVente(p)}>Annuler la vente</Button>}
                      </TableCell>
                    </TableRow>
                  ))}
                  {livraisonsBois.map(({ lot, vente }) => (
                    <TableRow key={`commercial:${vente.cle}`}>
                      <TableCell>{jourAffiche(vente.date)}</TableCell>
                      <TableCell>{libelleTypeBois(lot.type)}</TableCell>
                      <TableCell className="text-right"><QuantiteCommerciale vente={vente} /></TableCell>
                      <TableCell>{vente.clientNom}</TableCell>
                      <TableCell className="text-right font-medium text-green-600"><MontantCommercial vente={vente} /></TableCell>
                      <TableCell><PiecesCommerciales vente={vente} /></TableCell>
                      <TableCell>{vente.facture && ['emise', 'payee'].includes(vente.facture.statut) ? <ReglementsDialog type="Facture" id={vente.facture.id} onChange={fetchData} /> : '-'}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      )}

      {/* Utilise */}
      {activeTab === "utilise" && (
        <Card>
          <CardContent className="p-0">
            {utiliseProductions.length === 0 ? (
              <p className="p-8 text-muted-foreground text-center">Aucune sortie enregistrée</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Date prod.</TableHead>
                    <TableHead>Date de sortie</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead className="text-right">Volume</TableHead>
                    <TableHead>Destination</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {utiliseProductions.map((p) => (
                    <TableRow key={p.cleHistorique}>
                      <TableCell>{jourAffiche(p.date)}</TableCell>
                      <TableCell>{p.dateUsage ? jourAffiche(p.dateUsage) : "—"}</TableCell>
                      <TableCell>{libelleTypeBois(p.type)}</TableCell>
                      <TableCell className="text-right">{p.quantiteUtilisee.quantite.toLocaleString("fr-FR")} {p.quantiteUtilisee.unite}</TableCell>
                      <TableCell>{estSortieDeCloture(p.nature) || p.nature === "perte" ? labelStatutRecolteArbre(p.nature) : labelDestinationBois(p.destination)}</TableCell>
                      <TableCell className="text-right">
                        {estSortieDeCloture(p.nature) ? <SortieDeCloture marche={p.marche} /> : p.sortieId && (
                          <Button disabled={!peutEcrire || isSubmitting} variant="ghost" size="sm" onClick={() => handleAnnulerUsage(p.id, { id: p.sortieId!, ...p.quantiteUtilisee })} title="Annuler cette sortie : la quantité revient en stock">
                            <RotateCcw className="h-4 w-4 mr-1" />
                            Annuler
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
      )}

      {/* Dialog Nouvelle production */}
      <Dialog open={showDialog} onOpenChange={setShowDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Enregistrer une production</DialogTitle>
          </DialogHeader>
          {/* noValidate : la validation native bloquait le submit sans message
              visible (bulle hors écran dans le dialog scrollable) — QA cmsw8t3wk.
              La revalidation est faite dans handleSubmit avec un toast. */}
          <form onSubmit={handleSubmit} noValidate className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label htmlFor="production-type">Type *</Label>
                <Select
                  value={newProduction.type}
                  onValueChange={(v) => setNewProduction({ ...newProduction, type: v })}
                >
                  <SelectTrigger id="production-type">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {TYPES_PRODUCTION_BOIS.map((t) => (
                      <SelectItem key={t.value} value={t.value}>
                        {t.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label htmlFor="production-bois-date">Date</Label>
                <Input
                  id="production-bois-date"
                  type="date"
                  required
                  max={todayLocalISO()}
                  value={newProduction.date}
                  onChange={(e) => setNewProduction({ ...newProduction, date: e.target.value })}
                />
              </div>
            </div>
            <div>
              {/* QA 2026-07-30 — L'arbre est la clé de traçabilité d'un élagage
                  ou d'un abattage : le libellé « optionnel » et une liste vide
                  silencieuse laissaient créer des lignes orphelines. */}
              <Label htmlFor="production-bois-arbre">
                {lots.length > 0 ? "Arbre ou lot" : "Arbre"}{newProduction.type === "elagage" || newProduction.type === "abattage"
                  ? <span className="text-red-600"> *</span>
                  : " (optionnel)"}
              </Label>
              {/* QA cmv2r1kjv (même motif) — <select> natif : l'arbre, exigé pour
                  un élagage ou un abattage, ne retombe plus sur le placeholder ;
                  l'option vide permet aussi de revenir à « aucun arbre ». */}
              <SelectNatif
                id="production-bois-arbre"
                name="arbreId"
                value={newProduction.cible}
                onChange={(e) => {
                  const cible = e.target.value
                  setNewProduction((courant) => ({ ...courant, cible, effectifConcerne: null }))
                }}
              >
                <option value="">
                  {lots.length > 0 ? "Aucun arbre ni lot précis" : arbres.length === 0 ? "Aucun arbre forestier ou de haie" : "Aucun arbre spécifique"}
                </option>
                <OptionsCibles arbres={arbres} lots={lots} valeur={newProduction.cible} avecClos />
              </SelectNatif>
              <ArbreChoisi arbres={arbres} valeur={newProduction.cible} />
              {arbres.length === 0 && lots.length === 0 && (
                <p className="mt-1 text-xs text-muted-foreground">
                  Aucun arbre de type forestier ou haie n&apos;est disponible : créez-en un pour tracer la production.
                </p>
              )}
            </div>
            {lotCoupe && (
              <PrecisionLot
                lot={lotCoupe}
                valeur={newProduction.effectifConcerne}
                onChange={(effectifConcerne) => setNewProduction((courant) => ({ ...courant, effectifConcerne }))}
                aide="Le volume ou le poids ci-dessous est celui de tous ces arbres réunis : une seule entrée en stock."
              />
            )}
            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label htmlFor="production-volume">Volume (m³)</Label>
                <ChampNombre id="production-volume"
                  step="any"
                  min="0"
                  value={newProduction.volumeM3}
                  onChange={(e) => setNewProduction({ ...newProduction, volumeM3: e.target.value })}
                />
              </div>
              <div>
                <Label htmlFor="production-poids">Poids (kg)</Label>
                <ChampNombre id="production-poids"
                  step="any"
                  min="0"
                  value={newProduction.poidsKg}
                  onChange={(e) => setNewProduction({ ...newProduction, poidsKg: e.target.value })}
                />
              </div>
            </div>
            <div>
              <Label htmlFor="production-notes-2">Notes</Label>
              <Textarea id="production-notes-2" rows={2}
                value={newProduction.notes}
                onChange={(e) => setNewProduction({ ...newProduction, notes: e.target.value })}
              />
            </div>
            <Button type="submit" className="w-full" disabled={isSubmitting}>
              {isSubmitting ? "Enregistrement..." : "Ajouter au stock"}
            </Button>
          </form>
        </DialogContent>
      </Dialog>

      {/* Dialog Vente Bois */}
      <Dialog open={showVenteDialog} onOpenChange={setShowVenteDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Vendre ce lot de bois</DialogTitle>
          </DialogHeader>
          {selectedProduction && (
            <div className="space-y-4">
              <div className="p-3 bg-amber-50 rounded-lg">
                <p className="text-sm text-amber-700">
                  {resumeLotBois(selectedProduction)}
                  {(selectedProduction.arbre || selectedProduction.lotArbres) && `, ${cibleDe(selectedProduction).libelle}`}
                </p>
              </div>
              <div>
                <Label htmlFor="production-client-2">Client</Label>
                <Select
                  value={venteData.clientId}
                  onValueChange={(v) => {
                    const client = clients.find(c => c.id.toString() === v)
                    setVenteData({
                      ...venteData,
                      clientId: v,
                      clientNom: client?.nom || ""
                    })
                  }}
                >
                  <SelectTrigger id="production-client-2">
                    <SelectValue placeholder="Sélectionner un client" />
                  </SelectTrigger>
                  <SelectContent className="max-w-[--radix-select-content-available-width]">
                    {optionsClients(clients).map(({ client: c, label }) => (
                      <SelectItem key={c.id} value={c.id.toString()} className="[overflow-wrap:anywhere]">
                        {label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label htmlFor="production-ou-nom-du-client">Ou nom du client (si pas dans la liste)</Label>
                <Input id="production-ou-nom-du-client"
                  value={venteData.clientNom}
                  onChange={(e) => setVenteData({ ...venteData, clientNom: e.target.value, clientId: "" })}
                  placeholder="Nom du client"
                />
              </div>
              <div>
                <Label htmlFor="production-bois-date-vente">Date de vente</Label>
                <Input id="production-bois-date-vente" type="date" required max={todayLocalISO()} value={venteData.dateVente}
                  onChange={(e) => setVenteData({ ...venteData, dateVente: e.target.value })} />
                <AvisBlocage blocage={selectedProduction.blocage} jour={venteData.dateVente} />
              </div>
              <div>
                <Label htmlFor="production-prix-de-vente">Prix de vente ({symbole}) *</Label>
                <ChampDecimal id="production-prix-de-vente"
                  value={venteData.prixVente}
                  onValeur={(v) => setVenteData({ ...venteData, prixVente: v.replace(',', '.') })}
                  placeholder="Ex: 150.00"
                />
              </div>
              <ReglementVente value={venteData} onChange={v => setVenteData({ ...venteData, ...v })} />
              <div className="flex items-center space-x-2">
                <Checkbox
                  id="creerFactureBois"
                  checked={venteData.creerFacture}
                  onCheckedChange={(checked) => setVenteData({ ...venteData, creerFacture: checked === true })}
                />
                <label htmlFor="creerFactureBois" className="text-sm">
                  Créer une facture automatiquement
                </label>
              </div>
              <Button
                onClick={handleVendre}
                className="w-full bg-green-600 hover:bg-green-700"
                disabled={venteEnCours || !venteData.prixVente || (venteData.paye && (!venteData.modeReglement || !venteData.datePaiement))}
              >
                Confirmer la vente
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Dialog Utilisation */}
      <Dialog open={showUtiliseDialog} onOpenChange={setShowUtiliseDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Sortir ce bois du stock</DialogTitle>
          </DialogHeader>
          {selectedProduction && (
            <div className="space-y-4">
              <div className="p-3 bg-amber-50 rounded-lg">
                <p className="text-sm text-amber-700">
                  {resumeLotBois(selectedProduction)}
                </p>
              </div>
              <div>
                <Label htmlFor="production-destination-2">Destination</Label>
                <Select
                  value={utiliseData.destination}
                  onValueChange={(v) => setUtiliseData({ ...utiliseData, destination: v })}
                >
                  <SelectTrigger id="production-destination-2">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {[...DESTINATIONS_UTILISATION, { value: PERTE_BOIS, label: "Perte ou destruction" }].map((d) => (
                      <SelectItem key={d.value} value={d.value}>
                        {d.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <Button disabled={isSubmitting} onClick={handleUtiliser} className="w-full">
                Confirmer
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Wizard "Replanter après coupe" */}
      <AssistantPlantationDialog
        open={showReplanter}
        onOpenChange={(open) => {
          setShowReplanter(open)
          if (!open) setReplanterPrefill(null)
        }}
        prefill={replanterPrefill || undefined}
        onSuccess={() => {
          toast({ title: "Campagne de replantation créée" })
        }}
        // « Voir mes campagnes » : l'onglet Plantations, pas le stock de bois
        // d'où la replantation a été lancée.
        onVoirCampagnes={() => {
          const params = new URLSearchParams(window.location.search)
          params.set("tab", "plantations")
          params.delete("sub")
          updateDashboardSearchParams(params, "push")
        }}
      />
    </div>
  )
}
