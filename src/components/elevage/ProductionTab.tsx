"use client"

import { LienSuiviLot } from "@/components/blocage/LienSuiviLot"
import { lireNombreSaisi, versChampNombre } from "@/lib/saisie/nombre"
import { ChampDecimal, ChampNombre } from "@/components/ui/champ-decimal"
import { arrondiEuros } from "@/lib/comptabilite/arrondi"
import { devisePieceAffichage, formatMontantPiece, totalDansDeviseCourante, type PieceAvecDevise } from "@/lib/comptabilite/devise-piece-affichage"
import { formatPrixUnitaire } from "@/lib/comptabilite/prix-unitaire"
import { useDevise } from "@/hooks/use-devise"

/**
 * Onglet Production - Oeufs + Ventes + Abattages en sous-onglets
 */

import { BesoinsBoutique } from "@/components/elevage/BesoinsBoutique"
import * as React from "react"
import { useDerniereDemande } from "@/hooks/use-derniere-demande"
import { ReglementsDialog } from "@/components/comptabilite/ReglementsDialog"
import Link from "next/link"
import { ChampsEncaissement } from "@/components/comptabilite/ChampsEncaissement"
import { encaissementVenteInitial } from "@/lib/comptabilite/encaissement-vente"
import { useSession } from "next-auth/react"
import { updateDashboardSearchParams } from "@/lib/dashboard-navigation"
import { useSearchParams } from "next/navigation"
import { ONGLETS_PRODUCTION, ongletProductionDepuisSub } from "@/lib/elevage/onglets-production"
import {
  Egg,
  ShoppingCart,
  Scissors,
  Plus,
  Pencil,
  RefreshCw,
  Package,
  Filter,
  X,
  Milk,
  Euro,
  Flower2,
  Trash2,
} from "lucide-react"
import { LaitSubTab } from "./LaitSubTab"
import { SelecteurPeriodeExercice, parametreAnnee, type PeriodeListe } from "./SelecteurPeriodeExercice"
import { EconomieLaitSubTab } from "./EconomieLaitSubTab"
import { TYPES_VENTE_LABELS } from "@/lib/elevage/types-vente"
import { ProduitsRucheSubTab } from "./ProduitsRucheSubTab"

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import { Skeleton } from "@/components/ui/skeleton"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table"
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select"
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger,
} from "@/components/ui/dialog"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Checkbox } from "@/components/ui/checkbox"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { AnimalCombobox, type AnimalOption } from "@/components/elevage/AnimalCombobox"
import { useToast } from "@/hooks/use-toast"
import { ListesNonLues } from "@/components/ui/listes-non-lues"
import { lignesDe, lireListesDeChoix, useListesDeChoix } from "@/hooks/use-listes-de-choix"
import { usePeutEcrire } from "@/components/exploitation/ZoneSaisie"
import { messageConflitDialogue, refusDansDialogue, useVersionFiche } from "@/hooks/use-version-fiche"
import { libellePondeuses, oeufsAttendusJour } from "@/lib/elevage/taux-ponte"
import { labelStatutLot, labelUnite } from "@/lib/elevage/labels"
import { envoiIncertain, garderSousPortee, STATUTS_SANS_VERDICT } from "@/lib/creation-cliente"
import { lotDeSortieParDefaut, sortieHorsDateAConfirmer } from "@/lib/elevage/stock-oeufs"
import { confirmDialog } from "@/lib/global-dialog"
import { CODE_FICHE_CHANGEE, avecEtatVu, vueVersion } from "@/lib/api/etat-vu"
import { CODE_RETOUR_A_CONFIRMER } from "@/lib/elevage/erreurs"
import { envoyerAvecConfirmationLait } from "@/lib/elevage/confirmation-lait"
import { symboleDevise, formatMontantDevise, demainLocalISO, todayLocalISO, formatNombre } from '@/lib/format-utils'
import { estAbattable, motifCarcasseTropLourde } from '@/lib/elevage/abattage-regles'
import { SuiteListe } from '@/components/ui/suite-liste'
import { PAS_LISTE } from '@/lib/api/plafond-liste'
import { tauxTvaVenteProduitParDefaut } from '@/lib/elevage/produits-ruche'
import { jourCivilStocke, jourAffiche } from '@/lib/jour-civil'
import { exigerReponse, LISTE_NON_CHARGEE, listeVide } from "@/lib/elevage/liste-non-chargee"
import { rangeeAilleurs } from "@/lib/rangement-annee"
import { nomAnimal, nomLot } from "@/lib/elevage/cible"

// ============================================================
// Composant principal
// ============================================================

// DEV2 Ticket #3 — `year` propagé depuis le selecteur d'année du module
// pour que Dashboard et Production partagent la même fenêtre temporelle.

const PROD_TAB_KEY = "gleba:elevage:production-tab"
const PROD_TABS = ONGLETS_PRODUCTION

// QA cmswug6di — un Select Radix contrôlé à "" n'émet AUCUNE <option value="">
// dans son <select> natif caché : le navigateur retombe sur la première option
// et FormData soumet le premier lot alors que l'écran affiche le placeholder.
// Valeur sentinelle : le <select> natif a toujours une option correspondante,
// et la relecture DOM du submit peut distinguer « rien de choisi ».
const LOT_NON_CHOISI = "__aucun__"

export function ProductionTab({ year }: { year?: number } = {}) {
  // Review caprin 2026-07-21 — l'onglet par défaut n'est plus « Œufs » en dur :
  //  1. on respecte le dernier onglet choisi (mémorisé, localStorage) ;
  //  2. au 1er passage, on ouvre selon le PROFIL du cheptel (un éleveur de
  //     chèvres tombe sur « Lait », pas « Œufs »), même sans production saisie.
  const [active, setActive] = React.useState<string>("oeufs")
  const { data: session, status: sessionStatus } = useSession()
  const productionTabKey = sessionStatus === "loading"
    ? null
    : `${PROD_TAB_KEY}:user:${session?.user?.id || "anonymous"}`
  const subUrl = useSearchParams().get("sub")

  React.useEffect(() => {
    if (!productionTabKey) return
    // Lien « Corriger la source » d'une déclaration d'abattage de lot : il
    // ouvre l'onglet Abattages, quel que soit le dernier onglet mémorisé.
    if (new URLSearchParams(window.location.search).get("editAbattage")) {
      setActive("abattages")
      return
    }
    // Revue du 2026-11-01 — un lien direct (`?sub=ventes`, catalogue des
    // stocks…) prime sur l'onglet mémorisé et sur le profil du cheptel.
    const cible = ongletProductionDepuisSub(subUrl)
    if (cible) {
      setActive(cible)
      return
    }
    let annule = false
    const stored = window.localStorage.getItem(productionTabKey)
    if (stored && (PROD_TABS as readonly string[]).includes(stored)) {
      setActive(stored)
      window.localStorage.setItem(productionTabKey, stored)
      return
    }
    // Pas de préférence : défaut intelligent d'après le cheptel.
    fetch("/api/elevage/stats")
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (annule || !j?.stats?.profil) return
        const p = j.stats.profil as { lait: boolean; oeufs: boolean; viande: boolean }
        if (p.lait && !p.oeufs) setActive("lait")
        else if (!p.oeufs && p.viande) setActive("ventes")
        // sinon on garde « oeufs » (ateliers ponte ou profil mixte)
      })
      .catch(() => {})
    return () => { annule = true }
  }, [productionTabKey, subUrl])

  const handleChange = (v: string) => {
    setActive(v)
    if (productionTabKey) window.localStorage.setItem(productionTabKey, v)
    // Une URL arrivée par lien direct suit l'onglet choisi : un rechargement
    // ne ramène pas sur l'ancienne cible.
    const params = new URLSearchParams(window.location.search)
    if (params.has("sub")) {
      params.set("sub", v)
      updateDashboardSearchParams(params, "replace")
    }
  }

  return (
    <Tabs value={active} onValueChange={handleChange} persist={false} className="space-y-4">
      <TabsList className="flex-wrap h-auto gap-y-1">
        <TabsTrigger value="oeufs" className="flex items-center gap-1.5">
          <Egg className="h-4 w-4" />
          Œufs
        </TabsTrigger>
        <TabsTrigger value="lait" className="flex items-center gap-1.5">
          <Milk className="h-4 w-4" />
          Lait
        </TabsTrigger>
        <TabsTrigger value="ruche" className="flex items-center gap-1.5">
          <Flower2 className="h-4 w-4" />
          Ruche
        </TabsTrigger>
        <TabsTrigger value="ventes" className="flex items-center gap-1.5">
          <ShoppingCart className="h-4 w-4" />
          Ventes
        </TabsTrigger>
        <TabsTrigger value="abattages" className="flex items-center gap-1.5">
          <Scissors className="h-4 w-4" />
          Abattages
        </TabsTrigger>
        <TabsTrigger value="economie" className="flex items-center gap-1.5">
          <Euro className="h-4 w-4" />
          Économie
        </TabsTrigger>
      </TabsList>

      <TabsContent value="oeufs">
        <OeufsSubTab year={year} />
      </TabsContent>
      <TabsContent value="lait">
        <LaitSubTab year={year} />
      </TabsContent>
      <TabsContent value="ruche">
        <ProduitsRucheSubTab year={year} />
      </TabsContent>
      <TabsContent value="ventes">
        <VentesSubTab year={year} />
      </TabsContent>
      <TabsContent value="abattages">
        <AbattagesSubTab year={year} />
      </TabsContent>
      <TabsContent value="economie">
        <EconomieLaitSubTab year={year} />
      </TabsContent>
    </Tabs>
  )
}

// ============================================================
// Production d'Oeufs
// ============================================================

interface Production {
  /** Version de fiche, renvoyée à la modification. */
  version?: number
  id: number
  date: string
  quantite: number
  casses: number | null
  sales: number | null
  calibre: string | null
  notes: string | null
  lot: { id: number; nom: string } | null
  animal: { id: number; nom: string; identifiant: string } | null
}

interface LotVolaille {
  id: number
  nom: string | null
  quantiteActuelle: number
  effectifCalcule?: number
  /** Effectif pondeur (sans les jeunes nés dans le lot ni les mâles), QA cmv5jfsol. */
  effectifPondeuses?: number | null
  statut: string | null
  especeAnimale: { nom: string; type: string }
}

interface OeufsStats {
  total: number
  casses: number
  sales: number
  nbEnregistrements: number
}

interface StockOeufs {
  stockNet: number
  detail: { produits: number; casses: number; sales?: number; vendus: number }
}

interface MouvementStockOeufs {
  id: string
  date: string
  type: string
  quantite: number
  notes: string | null
}

interface LotStockOeufs {
  id: number
  datePonte: string
  lot: { id: number; nom: string | null } | null
  calibre: string | null
  quantiteInitiale: number
  restant: number
  limiteVente: string
  dcr: string
  statut: "commercialisable" | "a_consumer" | "perime" | "bloque_attente_veto" | "bloque_lot"
  /** Blocage du lot en cours, en clair. */
  retrait?: string | null
  finAttenteVeto: string | null
  remiseEnVente: string | null
  mouvements: MouvementStockOeufs[]
}

interface StockTraceOeufs {
  bilan?: { pondus: number; casses: number; sales: number; sorties: number; ecartPlancher: number }
  bilanLotsActifs?: { casses: number }
  bilanPontes21Jours?: { casses: number }
  data: LotStockOeufs[]
  stats: {
    commercialisables: number
    aConsommer: number
    perimes: number
    stockPhysique: number
    bloquesVeto?: number
    bloquesLot?: number
    aVenir?: number
    sortiesVentesFutures?: number
  }
  pontesFutures?: { id: number; datePonte: string; lot: { id: number; nom: string } | null; oeufs: number }[]
}

// Ticket cms1vcc6f — taux de ponte remonté par /api/elevage/stats (observé
// 7 j glissants + attendu saisonnier), affiché en KPI dans l'onglet Œufs.
interface PonteStats {
  tauxPonte: number | null
  tauxPonteSaisonAttendu: number | null
  tauxPonteRatio: number | null
  nbPondeuses: number
  pondeusesMoyenne: number | null
}

function OeufsSubTab({ year }: { year?: number } = {}) {
  const peutEcrire = usePeutEcrire()
  const effectiveYear = year ?? new Date().getFullYear()
  const { toast } = useToast()
  const [isLoading, setIsLoading] = React.useState(true)
  const [productions, setProductions] = React.useState<Production[]>([])
  const [limite, setLimite] = React.useState(PAS_LISTE)
  const [totalLignes, setTotalLignes] = React.useState(0)
  const [nonCharge, setNonCharge] = React.useState(false)
  const [lecturesRatees, setLecturesRatees] = React.useState<string[]>([])
  const [lots, setLots] = React.useState<LotVolaille[]>([])
  const [stats, setStats] = React.useState<OeufsStats | null>(null)
  const [stockOeufs, setStockOeufs] = React.useState<StockOeufs | null>(null)
  const [stockTrace, setStockTrace] = React.useState<StockTraceOeufs | null>(null)
  // Ticket cms1vcc6f — KPI taux de ponte (même fetch stats que le stock).
  const [ponte, setPonte] = React.useState<PonteStats | null>(null)
  const [isDialogOpen, setIsDialogOpen] = React.useState(false)
  const [isSortieOpen, setIsSortieOpen] = React.useState(false)
  const [isSubmittingSortie, setIsSubmittingSortie] = React.useState(false)
  // Bug feedback testeur 2026-05-26 (cmploo6ye) — anti double-submit pour
  // empêcher la création d'une 2e ligne fantôme par clic accidentel.
  const [isSubmittingProd, setIsSubmittingProd] = React.useState(false)
  const [productionSubmitError, setProductionSubmitError] = React.useState<string | null>(null)
  // QA Julien 2026-05-15 — Bug #6 : id en cours de suppression (null = pas de modale)
  // La collecte telle qu'affichée quand la suppression est demandée : la liste peut être relue pendant la question.
  const [aSupprimer, setASupprimer] = React.useState<Production | null>(null)
  const deletingId = aSupprimer?.id ?? null
  // QA 2026-05-15 — édition par bouton ✏️ : id de la production en
  // cours d'édition (null = mode création).
  const [editingId, setEditingId] = React.useState<number | null>(null)
  // Version de la ligne ouverte en modification (refus si elle a changé ailleurs).
  const versionLigne = useVersionFiche()
  // BUG #2 : payload en attente quand le backend a renvoyé 422
  // COLLECTE_OVER_SEUIL — l'éleveur doit confirmer pour forcer la saisie.
  const [overrideState, setOverrideState] = React.useState<{
    payload: Record<string, unknown>
    seuilMax: number
    effectif: number
    espece: string | null
    lotNom: string | null
    quantite: number
  } | null>(null)
  // Bug feedback testeur 2026-05-26 (cmpm75c6r doublon, cmpmqlnrz lot
  // terminé) — confirmation « forcer la saisie » in-app (remplace les
  // window.confirm() natifs invisibles pour les agents de test et peu
  // lisibles). On rejoue le POST avec overrideCoherence=true à la confirm.
  const [forceConfirm, setForceConfirm] = React.useState<{
    payload: Record<string, unknown>
    title: string
    description: React.ReactNode
    confirmLabel: string
    successMessage: string
  } | null>(null)

  const [formData, setFormData] = React.useState({
    lotId: "", date: todayLocalISO(),
    quantite: "", casses: "0", sales: "0", calibre: "", notes: "",
  })
  const [sortieForm, setSortieForm] = React.useState({
    productionId: "",
    type: "autoconsommation",
    quantite: "",
    date: todayLocalISO(),
    notes: "",
  })

  const derniereDemande = useDerniereDemande()
  const fetchData = React.useCallback(async () => {
    const actuelle = derniereDemande()
    setIsLoading(true)
    try {
      // DEV2 #3 — `?annee={year}` cohérent avec le Dashboard
      // Bug cmp8rvhna (Marc 2026-05-16) — on chargeait `?statut=actif` :
      // tout lot terminé (mais encore en production réelle) disparaissait
      // de la dropdown. Désormais on récupère TOUS les lots volaille de
      // l'utilisateur ; le tri remonte les actifs en premier, puis les
      // terminés/réformés avec un indicateur de statut visible.
      const [prodRes, lotsRes, statsRes, stockRes] = await Promise.all([
        fetch(`/api/elevage/production-oeufs?limit=${limite}&annee=${effectiveYear}`),
        fetch('/api/elevage/lots'),
        fetch(`/api/elevage/stats?annee=${effectiveYear}`),
        fetch('/api/elevage/stock-oeufs'),
      ])
      if (!actuelle()) return
      setLecturesRatees([...(lotsRes.ok ? [] : ["lots de ponte"]), ...(statsRes.ok ? [] : ["taux de ponte"])])

      if (prodRes.ok) {
        const result = await prodRes.json()
        if (!actuelle()) return
        setProductions(result.data)
        setTotalLignes(result.meta?.total ?? result.data.length)
        setStats(result.stats)
      }
      if (lotsRes.ok) {
        const result = await lotsRes.json()
        if (!actuelle()) return
        // Bug testeur 2026-05-31 — la dropdown proposait des lots terminés
        // (statut != 'actif') et affichait alors un effectif périmé, ce qui
        // produisait un « taux de collecte 116 % » impossible. On restreint
        // la saisie rapide aux seuls lots actifs ; l'effectif utilisé reste
        // effectifCalcule ?? quantiteActuelle (jamais quantiteInitiale).
        const volailles = (result.data as LotVolaille[]).filter(
          (l) => l.especeAnimale.type === 'volaille' && (l.statut ?? 'actif') === 'actif'
        )
        // Actifs d'abord, puis terminés/réformés. Tri secondaire par nom.
        volailles.sort((a, b) => {
          const rank = (s: string) => (s === 'actif' ? 0 : s === 'reforme' ? 1 : 2)
          const dr = rank(a.statut ?? '') - rank(b.statut ?? '')
          if (dr !== 0) return dr
          return (a.nom ?? '').localeCompare(b.nom ?? '')
        })
        setLots(volailles)
      }
      if (statsRes.ok) {
        const result = await statsRes.json()
        if (!actuelle()) return
        if (result.stats?.stockOeufs !== undefined) {
          setStockOeufs({
            stockNet: result.stats.stockOeufs,
            detail: result.stats.stockOeufsDetail || { produits: 0, casses: 0, vendus: 0 },
          })
        }
        // Ticket cms1vcc6f — extraction du taux de ponte (déjà calculé par la
        // route stats : observé 7 j, attendu saisonnier, ratio, effectif).
        setPonte({
          tauxPonte: result.stats?.tauxPonte ?? null,
          tauxPonteSaisonAttendu: result.stats?.tauxPonteSaisonAttendu ?? null,
          tauxPonteRatio: result.stats?.tauxPonteRatio ?? null,
          nbPondeuses: result.stats?.nbPondeuses ?? 0,
          pondeusesMoyenne: result.stats?.pondeusesMoyenne ?? null,
        })
      }
      if (stockRes.ok) {
        const lu = await stockRes.json()
        if (!actuelle()) return
        setStockTrace(lu)
        // Sous cette portée, la clé d'une sortie envoyée est gardée jusqu'à sa réponse, rechargement compris.
        garderSousPortee('/api/elevage/stock-oeufs', lu.porteeSortie)
      }
      exigerReponse(prodRes)
      setNonCharge(false)
    } catch {
      if (!actuelle()) return
      setProductions([])
      setStats(null)
      setNonCharge(true)
      toast({ variant: "destructive", title: "Erreur", description: "Impossible de charger les données" })
    } finally {
      if (actuelle()) setIsLoading(false)
    }
  }, [toast, effectiveYear, limite, derniereDemande])

  React.useEffect(() => { fetchData() }, [fetchData])

  React.useEffect(() => {
    if (!isSortieOpen || sortieForm.productionId || !stockTrace?.data.length) return
    // Le premier lot encore consommable, pas le plus ancien : une ponte hors date ne se propose pas d'office.
    const propose = lotDeSortieParDefaut(stockTrace.data)
    if (propose) setSortieForm((form) => ({ ...form, productionId: propose.id.toString() }))
  }, [isSortieOpen, sortieForm.productionId, stockTrace])

  // QA cmsqlacc2 — quand il n'y a qu'un seul lot de pondeuses, le sélecteur
  // l'affichait sans que la valeur entre jamais dans l'état React : la saisie
  // rapide était refusée côté client tant qu'on n'avait pas re-choisi
  // explicitement le lot déjà visible. On préremplit le cas trivial, comme le
  // fait déjà le formulaire de sortie juste au-dessus.
  React.useEffect(() => {
    if (formData.lotId || lots.length !== 1) return
    setFormData((f) => ({ ...f, lotId: lots[0].id.toString() }))
  }, [lots, formData.lotId])

  // BUG #2 — encapsule l'appel POST pour pouvoir le rejouer avec
  // `overrideCoherence: true` quand l'éleveur confirme la saisie après
  // un 422 COLLECTE_OVER_SEUIL.
  // QA 2026-05-15 — étendu pour supporter le mode édition (PATCH) :
  // si `editingId` est passé, on appelle PATCH au lieu de POST.
  // Corps d'un refus de la route tel que l'écran le lit (422 nommés, sinon
  // `error` seul : 400 « Données invalides », 404…).
  type RefusProduction =
    | {
        code: 'COLLECTE_OVER_SEUIL'
        error: string
        details: { quantite: number; seuilMax: number; effectif: number; espece: string | null; lotNom: string | null; message: string }
      }
    | {
        code: 'DOUBLON_DATE_LOT'
        error: string
        details: { idExistant: number; quantiteExistante: number; dateLue: string; message: string }
      }
    | { code: 'LOT_TERMINE'; error: string; details: { lotNom: string | null; statut: string; message: string } }
    | { code?: undefined; error?: string; details?: unknown }
  const postProduction = async (
    payload: Record<string, unknown>,
    options: { override?: boolean; editingId?: number | null } = {}
  ): Promise<{ ok: true } | { ok: false; status: number; body: RefusProduction }> => {
    const isEdit = options.editingId != null
    const finalPayload = options.override
      ? { ...payload, overrideCoherence: true }
      : payload
    const response = await fetch('/api/elevage/production-oeufs', {
      method: isEdit ? 'PATCH' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(isEdit ? versionLigne.joindre({ id: options.editingId, ...finalPayload }) : finalPayload),
    })
    if (response.ok) return { ok: true }
    // Collecte modifiée ailleurs : la saisie reste ouverte, un second envoi l'impose.
    const refusVersion = isEdit ? await refusDansDialogue(response, versionLigne) : null
    if (refusVersion) return { ok: false, status: 409, body: { error: refusVersion } }
    const body = await response.json().catch(() => ({}))
    return { ok: false, status: response.status, body }
  }

  // QA 2026-05-15 — pré-remplit la modale + ouvre en mode édition.
  const handleEdit = (prod: Production) => {
    setEditingId(prod.id)
    versionLigne.retenir(prod)
    setFormData({
      lotId: prod.lot?.id ? prod.lot.id.toString() : "",
      date: jourCivilStocke(prod.date) ?? "",
      quantite: prod.quantite.toString(),
      casses: (prod.casses ?? 0).toString(),
      sales: (prod.sales ?? 0).toString(),
      calibre: prod.calibre || "",
      notes: prod.notes || "",
    })
    setIsDialogOpen(true)
  }

  // Reset complet quand on ferme le dialog
  const resetForm = () => {
    setEditingId(null)
    setProductionSubmitError(null)
    setFormData({ lotId: formData.lotId, date: todayLocalISO(), quantite: "", casses: "0", sales: "0", calibre: "", notes: "" })
  }

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (isSubmittingProd) return
    const submitted = new FormData(e.currentTarget)
    const submittedValue = (name: string, fallback: string) => {
      const value = submitted.get(name)
      return typeof value === "string" ? value : fallback
    }
    const submittedDate = submittedValue("date", formData.date)
    const submittedQuantite = submittedValue("quantite", formData.quantite)
    const submittedCasses = submittedValue("casses", formData.casses)
    const submittedSales = submittedValue("sales", formData.sales)
    // QA cmsqlacc2 — même invariant que les champs date/quantité : on relit le
    // DOM au submit. Un remplissage programmatique du Select ne déclenche pas
    // `onValueChange`, donc l'état React peut rester vide alors que le lot est
    // bien affiché et bien soumis. QA cmswug6di : la sentinelle compte comme vide.
    const domLotId = String(submitted.get("lotId") || "").trim()
    const submittedLotId = (domLotId !== LOT_NON_CHOISI ? domLotId : "") || formData.lotId
    if (!submittedLotId) {
      // Sans aucun lot de volailles actif, « Sélectionnez un lot » est une
      // impasse : on dit quoi faire (des pondeuses suivies en fiches se rangent
      // dans un lot pour saisir leur ponte).
      const message = lots.length === 0
        ? "Aucun lot de volailles actif : créez d'abord un lot dans Animaux & Lots (vos pondeuses en fiches peuvent y être rangées), puis saisissez la ponte."
        : "Sélectionnez un lot de pondeuses."
      setProductionSubmitError(message)
      toast({ title: lots.length === 0 ? "Aucun lot de pondeuses" : "Sélectionnez un lot", description: lots.length === 0 ? message : undefined, variant: "destructive" })
      return
    }
    if (!submittedQuantite) {
      toast({ title: "Renseignez le nombre d'œufs", variant: "destructive" })
      return
    }
    setIsSubmittingProd(true)
    setProductionSubmitError(null)
    const payload = {
      lotId: submittedLotId ? parseInt(submittedLotId) : null,
      date: submittedDate,
      quantite: submittedQuantite ? parseInt(submittedQuantite) : 0,
      casses: submittedCasses ? parseInt(submittedCasses) : 0,
      sales: submittedSales ? parseInt(submittedSales) : 0,
      calibre: formData.calibre || null,
      notes: formData.notes || null,
    }
    try {
      const result = await postProduction(payload, { editingId })
      if (!result.ok) {
        // BUG #2 : saisie incohérente, on demande confirmation explicite.
        if (result.status === 422 && result.body?.code === 'COLLECTE_OVER_SEUIL' && result.body?.details) {
          setOverrideState({
            payload,
            seuilMax: result.body.details.seuilMax,
            effectif: result.body.details.effectif,
            espece: result.body.details.espece,
            lotNom: result.body.details.lotNom,
            quantite: result.body.details.quantite,
          })
          // QA 2026-07-30 — La saisie était refusée à juste titre (17 œufs pour
          // 7 poules), mais la seule trace était une modale ouverte par-dessus
          // celle de saisie : l'utilisateur croyait la collecte enregistrée puis
          // perdue. On double la confirmation d'un message inline persistant.
          setProductionSubmitError(
            result.body.details.message
              ?? `Saisie refusée : ${result.body.details.quantite} œufs pour ${result.body.details.effectif} animaux (maximum cohérent ${result.body.details.seuilMax}). Confirmez pour forcer.`
          )
          return
        }
        // Bug feedback testeur 2026-05-26 (cmpm75c6r) — doublon date+lot.
        // Modale in-app (au lieu de window.confirm invisible des agents).
        if (result.status === 422 && result.body?.code === 'DOUBLON_DATE_LOT' && result.body?.details) {
          setForceConfirm({
            payload,
            title: 'Collecte déjà saisie ce jour',
            description: <span>{result.body.details.message ?? 'Une collecte existe déjà pour ce lot à cette date.'}</span>,
            confirmLabel: 'Ajouter une 2e ligne',
            successMessage: `${formData.quantite} œufs (2e collecte du jour)`,
          })
          setProductionSubmitError(
            result.body.details.message ?? 'Une collecte existe déjà pour ce lot à cette date.'
          )
          return
        }
        // Bug feedback testeur 2026-05-26 (cmpmqlnrz) — lot clôturé
        // (terminé/réformé). Modale in-app proposant de forcer la saisie.
        if (result.status === 422 && result.body?.code === 'LOT_TERMINE' && result.body?.details) {
          setForceConfirm({
            payload,
            title: 'Lot clôturé',
            description: (
              <span>
                Le lot <strong>« {result.body.details.lotNom} »</strong> est{' '}
                <strong>{result.body.details.statut}</strong>. Réactivez-le (statut « actif »)
                avant d&apos;enregistrer une nouvelle collecte, ou forcez la saisie si le statut est
                erroné.
              </span>
            ),
            confirmLabel: 'Forcer la saisie',
            successMessage: `${formData.quantite} œufs (lot clôturé, saisie forcée)`,
          })
          setProductionSubmitError(
            `Le lot « ${result.body.details.lotNom} » est ${result.body.details.statut} : réactivez-le ou forcez la saisie.`
          )
          return
        }
        throw new Error(result.body?.error || 'Erreur')
      }
      toast({
        title: editingId ? "Collecte mise à jour" : "Production enregistrée",
        description: [`${formData.quantite} œufs.`, rangeeAilleurs(submittedDate, effectiveYear)].filter(Boolean).join(" "),
      })
      setIsDialogOpen(false)
      resetForm()
      fetchData()
    } catch (error) {
      const description = error instanceof Error ? error.message : "Impossible d'enregistrer"
      setProductionSubmitError(description)
      toast({ variant: "destructive", title: "Erreur", description })
    } finally {
      setIsSubmittingProd(false)
    }
  }

  const handleOverrideConfirm = async () => {
    if (!overrideState) return
    // Revue 2026-10-20 — en mode édition, la saisie forcée rejoue le PATCH de la
    // collecte (qui applique désormais le même plafond que le POST) ; sans
    // `editingId`, elle créait une seconde collecte au lieu de corriger.
    const result = await postProduction(overrideState.payload, { editingId, override: true })
    if (result.ok) {
      toast({
        title: "Saisie forcée enregistrée",
        description: `${overrideState.quantite} œufs — au-delà du plafond plausible (${overrideState.seuilMax}).`,
      })
      setIsDialogOpen(false)
      resetForm()
      fetchData()
    } else {
      // Le motif du second refus reste sous les yeux, dans la saisie encore ouverte.
      const description = result.body?.error || "La saisie forcée n’a pas été enregistrée."
      setProductionSubmitError(description)
      toast({ variant: "destructive", title: "Erreur", description })
    }
    setOverrideState(null)
  }

  // Confirmation générique « forcer la saisie » (doublon, lot clôturé).
  const handleForceConfirm = async () => {
    if (!forceConfirm) return
    const result = await postProduction(forceConfirm.payload, { editingId, override: true })
    if (result.ok) {
      toast({ title: 'Production enregistrée', description: forceConfirm.successMessage })
      setIsDialogOpen(false)
      resetForm()
      fetchData()
    } else {
      // Le motif du second refus remplace, dans la saisie encore ouverte, celui qu'on vient de lever.
      const description = result.body?.error || "La saisie forcée n’a pas été enregistrée."
      setProductionSubmitError(description)
      toast({ variant: 'destructive', title: 'Erreur', description })
    }
    setForceConfirm(null)
  }

  // QA Julien 2026-05-15 — Bug #6 : `confirm()` natif gelait le
  // renderer >30s (probable conflit avec un dialog Radix déjà monté).
  // Migration vers <ConfirmDialog> async-aware + optimistic UI :
  //   * suppression immédiate dans le state (UI réactive)
  //   * rollback complet sur erreur HTTP
  //   * toast de succès/erreur explicite
  const handleDeleteConfirm = async () => {
    if (aSupprimer == null) return
    const id = aSupprimer.id
    const previous = productions
    setProductions((prev) => prev.filter((p) => p.id !== id))
    try {
      // La version de la collecte affichée part avec la demande : corrigée depuis sur un autre poste, elle reste.
      const res = await fetch(avecEtatVu(`/api/elevage/production-oeufs?id=${id}`, vueVersion(aSupprimer)), { method: 'DELETE' })
      if (!res.ok) {
        const body = await res.json().catch(() => ({}))
        if (res.status === 409 && body.code === CODE_FICHE_CHANGEE) {
          // Rien n'est supprimé : la liste relue montre la collecte du moment, la décision se reprend dessus.
          toast({ variant: "destructive", title: "Collecte modifiée ailleurs", description: body.error })
          fetchData()
          return
        }
        throw new Error(body.error || `HTTP ${res.status}`)
      }
      toast({ title: "Collecte supprimée" })
      // Rafraîchit stats + stock en arrière-plan (sans bloquer l'UI)
      fetchData()
    } catch (error) {
      setProductions(previous)
      toast({
        variant: "destructive",
        title: "Suppression annulée",
        description: error instanceof Error ? error.message : "Impossible de supprimer la collecte",
      })
    } finally {
      setASupprimer(null)
    }
  }

  const handleSortieSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (isSubmittingSortie) return
    const productionId = Number(sortieForm.productionId)
    const quantite = Number(sortieForm.quantite)
    if (!Number.isInteger(productionId) || !Number.isInteger(quantite) || quantite <= 0) {
      toast({ variant: "destructive", title: "Sortie incomplète", description: "Sélectionnez un lot et une quantité positive." })
      return
    }
    // Faire consommer des œufs d'une ponte hors date se confirme, avec sa date sous les yeux.
    const lotChoisi = stockTrace?.data.find((lot) => lot.id === productionId)
    if (sortieHorsDateAConfirmer(lotChoisi, sortieForm.type, sortieForm.date, todayLocalISO()) && !(await confirmDialog(
      `Au ${jourAffiche(sortieForm.date)}, la ponte du ${jourAffiche(lotChoisi!.datePonte)} avait dépassé sa date de consommation recommandée (${jourAffiche(lotChoisi!.dcr)}). Ces œufs ne devraient plus être consommés : une casse ou une destruction les sortirait du stock sans les faire consommer.`,
      { title: sortieForm.type === "don" ? "Donner des œufs hors date ?" : "Consommer des œufs hors date ?", confirmLabel: "Enregistrer quand même", cancelLabel: "Revoir la sortie", variant: "warning" },
    ))) return
    setIsSubmittingSortie(true)
    try {
      const response = await fetch('/api/elevage/stock-oeufs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          productionId,
          type: sortieForm.type,
          quantite,
          date: sortieForm.date,
          notes: sortieForm.notes || null,
        }),
      })
      // Une passerelle qui répond à la place du serveur ne dit pas si la sortie est enregistrée.
      if (STATUTS_SANS_VERDICT.includes(response.status)) throw new TypeError("Réponse de passerelle")
      const body = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(body.error || `Erreur HTTP ${response.status}`)
      toast({ title: "Sortie enregistrée", description: `${quantite} œuf${quantite > 1 ? "s" : ""} déduit${quantite > 1 ? "s" : ""} du lot.` })
      setIsSortieOpen(false)
      setSortieForm({
        productionId: "",
        type: "autoconsommation",
        quantite: "",
        date: todayLocalISO(),
        notes: "",
      })
      await fetchData()
    } catch (error) {
      // Réponse non reçue : la sortie est peut-être enregistrée. « Sortie refusée » poussait à la ressaisir, et
      // trois œufs cassés étaient déduits deux fois (fiche du 2026-12-31). Le stock est relu derrière la saisie.
      const sansReponse = envoiIncertain(error)
      toast({
        variant: "destructive",
        title: sansReponse ? "Réponse non reçue" : "Sortie refusée",
        description: sansReponse
          ? "La sortie est peut-être enregistrée : le stock se relit, vérifiez-le avant de recommencer. Un nouvel essai avec les mêmes valeurs ne sera pas compté deux fois sans vous le demander, même après avoir rechargé la page."
          : error instanceof Error ? error.message : "Impossible d'enregistrer la sortie",
        ...(sansReponse ? { duration: 30_000 } : {}),
      })
      if (sansReponse) void fetchData()
    } finally {
      setIsSubmittingSortie(false)
    }
  }

  const statutStock = {
    commercialisable: { label: "Vente autorisée", className: "bg-green-100 text-green-800" },
    a_consumer: { label: "À consommer", className: "bg-amber-100 text-amber-800" },
    perime: { label: "DCR dépassée", className: "bg-red-100 text-red-800" },
    bloque_attente_veto: { label: "Écartés (délai véto)", className: "bg-red-100 text-red-800" },
    bloque_lot: { label: "Lot bloqué", className: "bg-red-100 text-red-800" },
  } as const

  return (
    <div className="space-y-4">
      {/* Stock disponible + Stats */}
      <div className="grid gap-3 grid-cols-2 lg:grid-cols-5">
        {(stockTrace || stockOeufs) && (
          <Card className={`bg-gradient-to-br ${(stockTrace?.stats.commercialisables ?? stockOeufs?.stockNet ?? 0) < 24 ? "from-orange-500 to-orange-600" : "from-amber-500 to-amber-600"} text-white`}>
            <CardHeader className="pb-1 pt-3 px-4">
              <CardDescription className="text-white/80 text-xs">Commercialisables</CardDescription>
              <CardTitle className="text-2xl">{stockTrace?.stats.commercialisables ?? stockOeufs?.stockNet ?? 0}</CardTitle>
            </CardHeader>
            <CardContent className="pb-3 px-4">
              <p className="text-xs text-white/80">
                {stockTrace
                  ? `${stockTrace.stats.stockPhysique} en stock physique${(stockTrace.stats.bloquesVeto ?? 0) > 0 ? ` · ${stockTrace.stats.bloquesVeto} écartés (délai véto)` : ""}${(stockTrace.stats.bloquesLot ?? 0) > 0 ? ` · ${stockTrace.stats.bloquesLot} bloqués` : ""}`
                  : "œufs disponibles"}
              </p>
            </CardContent>
          </Card>
        )}
        {stats && (
          <>
            <Card>
              <CardHeader className="pb-1 pt-3 px-4">
                <CardDescription className="text-xs">Total œufs</CardDescription>
                <CardTitle className="text-2xl">{stats.total}</CardTitle>
              </CardHeader>
              <CardContent className="pb-3 px-4">
                <p className="text-xs text-muted-foreground">{stats.nbEnregistrements} collectes</p>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-1 pt-3 px-4">
                <CardDescription className="text-xs">Casses</CardDescription>
                <CardTitle className="text-2xl text-red-600">{stats.casses}</CardTitle>
              </CardHeader>
              <CardContent className="pb-3 px-4">
                <p className="text-xs text-muted-foreground">{stats.total > 0 ? formatNombre((stats.casses / stats.total) * 100, 1) : 0}%</p>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-1 pt-3 px-4">
                <CardDescription className="text-xs">Souillés</CardDescription>
                <CardTitle className="text-2xl text-orange-600">{stats.sales}</CardTitle>
              </CardHeader>
              <CardContent className="pb-3 px-4">
                <p className="text-xs text-muted-foreground">{stats.total > 0 ? formatNombre((stats.sales / stats.total) * 100, 1) : 0}%</p>
              </CardContent>
            </Card>
          </>
        )}
        {/* Ticket cms1vcc6f — KPI taux de ponte (7 j glissants) : occupait la
            5e colonne libre de la grille. Couleur sur le ratio observé/attendu
            (vert >= 0.7, ambre >= 0.5, rouge sinon — convention DashboardTab),
            repli sur le taux absolu quand l'attendu saisonnier est inconnu. */}
        {ponte && (ponte.nbPondeuses > 0 || ponte.tauxPonte != null) && (
          <Card>
            <CardHeader className="pb-1 pt-3 px-4">
              <CardDescription className="text-xs">Taux de ponte (7 j glissants)</CardDescription>
              <CardTitle
                className={`text-2xl ${(() => {
                  if (ponte.tauxPonte == null) return "text-muted-foreground"
                  const ok = ponte.tauxPonteRatio != null
                    ? ponte.tauxPonteRatio >= 0.7
                    : ponte.tauxPonte >= 70
                  const moyen = ponte.tauxPonteRatio != null
                    ? ponte.tauxPonteRatio >= 0.5
                    : ponte.tauxPonte >= 50
                  return ok ? "text-green-600" : moyen ? "text-amber-600" : "text-red-600"
                })()}`}
              >
                {ponte.tauxPonte != null ? `${formatNombre(ponte.tauxPonte, 3)} %` : '—'}
              </CardTitle>
            </CardHeader>
            <CardContent className="pb-3 px-4">
              <p className="text-xs text-muted-foreground">
                {[
                  'moyenne sur 7 jours',
                  ponte.tauxPonteSaisonAttendu != null ? `attendu ~${formatNombre(ponte.tauxPonteSaisonAttendu, 3)} %` : null,
                  ponte.nbPondeuses > 0 || ponte.pondeusesMoyenne ? libellePondeuses(ponte.nbPondeuses, ponte.pondeusesMoyenne) : null,
                ].filter(Boolean).join(' · ')}
              </p>
            </CardContent>
          </Card>
        )}
      </div>

      {/* Actions */}
      <div className="flex items-center justify-end gap-2">
        <Button variant="outline" size="sm" onClick={fetchData} aria-label="Actualiser" title="Actualiser">
          <RefreshCw className="h-4 w-4" />
        </Button>
        <Dialog open={isDialogOpen} onOpenChange={(open) => { setIsDialogOpen(open); if (!open) resetForm() }}>
          <DialogTrigger asChild>
            <Button size="sm" onClick={() => setEditingId(null)}><Plus className="h-4 w-4 mr-1" />Saisie rapide</Button>
          </DialogTrigger>
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle>{editingId ? "Modifier la collecte" : "Nouvelle production"}</DialogTitle>
              <DialogDescription>{editingId ? `Édition de la collecte #${editingId}` : "Enregistrer la collecte du jour"}</DialogDescription>
            </DialogHeader>
            <form onSubmit={handleSubmit} onChange={() => setProductionSubmitError(null)} className="space-y-4">
              <ListesNonLues listes={{ nonLues: lecturesRatees, enCours: isLoading, reessayer: () => void fetchData() }} suite="" />
              <div className="space-y-2">
                <Label>Lot de pondeuses *</Label>
                <Select
                  name="lotId"
                  value={formData.lotId || LOT_NON_CHOISI}
                  onValueChange={(v) => setFormData(f => ({ ...f, lotId: v === LOT_NON_CHOISI ? "" : v }))}
                >
                  <SelectTrigger><SelectValue placeholder="— Sélectionner un lot —" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={LOT_NON_CHOISI}>— Sélectionner un lot —</SelectItem>
                    {lots.map(lot => (
                      <SelectItem key={lot.id} value={lot.id.toString()}>
                        {lot.nom || `Lot #${lot.id}`} ({lot.effectifCalcule ?? lot.quantiteActuelle} {lot.especeAnimale.nom}
                        {lot.statut && lot.statut !== 'actif' ? ` — ${labelStatutLot(lot.statut)}` : ''})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label>Date</Label>
                  <Input name="date" type="date" required value={formData.date} onChange={(e) => setFormData(f => ({ ...f, date: e.target.value }))} />
                </div>
                <div className="space-y-2">
                  <Label>Nombre d&apos;œufs *</Label>
                  <ChampNombre entier name="quantite" min="0" value={formData.quantite} onChange={(e) => setFormData(f => ({ ...f, quantite: e.target.value }))} placeholder="0" className="text-2xl font-bold text-center" />
                </div>
              </div>
              {/* Bug feedback testeur 2026-05-26 (cmpm7bxyu) — prévision
                  d'aide à la saisie : œufs attendus/jour pour le lot
                  sélectionné (effectif × taux de ponte saisonnier de
                  l'espèce). Même source de vérité que le calendrier hebdo. */}
              {(() => {
                const lot = lots.find((l) => l.id.toString() === formData.lotId)
                const effectif = lot ? (lot.effectifCalcule ?? lot.quantiteActuelle) : 0
                if (!lot || effectif <= 0) return null
                // QA cmv5jfsol — l'attendu se base sur l'effectif pondeur (sans
                // les jeunes nés dans le lot ni les mâles), pas sur tout le lot.
                // `effectifPondeuses` est null hors espèce pondeuse (volaille de
                // chair) : on garde alors le libellé d'espèce.
                const pondeuses = lot.effectifPondeuses ?? effectif
                const exclues = lot.effectifPondeuses == null ? 0 : Math.max(0, effectif - pondeuses)
                const attendu = oeufsAttendusJour(
                  pondeuses,
                  lot.especeAnimale.nom,
                  formData.date ? new Date(formData.date) : new Date()
                )
                return (
                  <p className="text-xs text-muted-foreground -mt-2">
                    ~{attendu} œuf{attendu > 1 ? 's' : ''}/jour attendu pour {pondeuses}{' '}
                    {lot.effectifPondeuses == null ? lot.especeAnimale.nom : pondeuses > 1 ? 'pondeuses' : 'pondeuse'} à cette période
                    {exclues > 0
                      ? ` (${effectif} ${lot.especeAnimale.nom}, dont ${exclues} trop jeune${exclues > 1 ? 's' : ''} ou mâle${exclues > 1 ? 's' : ''})`
                      : ''}
                  </p>
                )
              })()}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div className="space-y-2">
                  <Label>Casses</Label>
                  <ChampNombre entier name="casses" min="0" value={formData.casses} onChange={(e) => setFormData(f => ({ ...f, casses: e.target.value }))} />
                </div>
                <div className="space-y-2">
                  <Label>Œufs souillés</Label>
                  <ChampNombre entier name="sales" min="0" value={formData.sales} onChange={(e) => setFormData(f => ({ ...f, sales: e.target.value }))} />
                </div>
                <div className="space-y-2">
                  <Label>Calibre</Label>
                  <Select value={formData.calibre} onValueChange={(v) => setFormData(f => ({ ...f, calibre: v }))}>
                    <SelectTrigger><SelectValue placeholder="..." /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="petit">Petit</SelectItem>
                      <SelectItem value="moyen">Moyen</SelectItem>
                      <SelectItem value="gros">Gros</SelectItem>
                      <SelectItem value="tres_gros">Très gros</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-end gap-2 pt-4">
                {productionSubmitError && (
                  // Pleine largeur sur téléphone : à côté des boutons, un refus
                  // long débordait à gauche du dialogue.
                  <p role="alert" className="min-w-0 basis-full break-words text-sm text-red-600 sm:mr-auto sm:basis-auto">{productionSubmitError}</p>
                )}
                <Button type="button" variant="outline" onClick={() => { setIsDialogOpen(false); resetForm() }} disabled={isSubmittingProd}>Annuler</Button>
                {/* Bug feedback testeur 2026-05-26 (cmploo6ye) — désactiver
                    le bouton pendant l'envoi pour éviter un double POST qui
                    crée une ligne fantôme. */}
                <Button type="submit" disabled={isSubmittingProd}>
                  {isSubmittingProd
                    ? "Enregistrement..."
                    : editingId
                    ? "Mettre à jour"
                    : "Enregistrer"}
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
        <Dialog open={isSortieOpen} onOpenChange={setIsSortieOpen}>
          <DialogTrigger asChild>
            <Button variant="outline" size="sm" disabled={!stockTrace?.data.length}>
              <Package className="h-4 w-4 mr-1" />
              Sortie de stock
            </Button>
          </DialogTrigger>
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle>Sortie du stock d&apos;œufs</DialogTitle>
              <DialogDescription>
                Déduire une consommation, un don ou une perte du lot de ponte exact. Une vente se saisit dans
                Élevage &gt; Ventes : elle sort les œufs du stock et enregistre la recette.
              </DialogDescription>
            </DialogHeader>
            <form onSubmit={handleSortieSubmit} className="space-y-4">
              <div className="space-y-2">
                <Label>Lot de ponte *</Label>
                <Select
                  value={sortieForm.productionId}
                  onValueChange={(value) => setSortieForm((form) => ({ ...form, productionId: value }))}
                >
                  <SelectTrigger><SelectValue placeholder="Sélectionner un lot" /></SelectTrigger>
                  <SelectContent>
                    {stockTrace?.data.map((lot) => (
                      <SelectItem key={lot.id} value={lot.id.toString()}>
                        {jourAffiche(lot.datePonte)} · {lot.lot?.nom || `Collecte #${lot.id}`} · {lot.restant} restant(s) · DCR {jourAffiche(lot.dcr)} · {statutStock[lot.statut].label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {/* Le champ fermé coupe son libellé sur téléphone : la date et l'état du lot choisi se redisent dessous. */}
                {(() => {
                  const choisi = stockTrace?.data.find((lot) => lot.id.toString() === sortieForm.productionId)
                  return choisi ? (
                    <p className="text-xs text-muted-foreground">
                      Date de consommation recommandée : {jourAffiche(choisi.dcr)} · <span className={choisi.statut === "perime" || choisi.statut.startsWith("bloque") ? "font-medium text-red-700" : undefined}>{statutStock[choisi.statut].label}</span>
                    </p>
                  ) : null
                })()}
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-2">
                  <Label>Type *</Label>
                  <Select value={sortieForm.type} onValueChange={(value) => setSortieForm((form) => ({ ...form, type: value }))}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="autoconsommation">Autoconsommation</SelectItem>
                      <SelectItem value="don">Don</SelectItem>
                      <SelectItem value="destruction">Destruction</SelectItem>
                      <SelectItem value="casse">Casse</SelectItem>
                      <SelectItem value="ajustement">Ajustement sortant</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label>Quantité *</Label>
                  <ChampNombre entier
                    min="1"
                    value={sortieForm.quantite}
                    onChange={(event) => setSortieForm((form) => ({ ...form, quantite: event.target.value }))}
                  />
                </div>
              </div>
              <div className="space-y-2">
                <Label>Date *</Label>
                <Input
                  type="date"
                  required
                  max={todayLocalISO()}
                  aria-label="Date de la sortie"
                  value={sortieForm.date}
                  onChange={(event) => setSortieForm((form) => ({ ...form, date: event.target.value }))}
                />
              </div>
              <div className="space-y-2">
                <Label>Notes</Label>
                <Input
                  value={sortieForm.notes}
                  onChange={(event) => setSortieForm((form) => ({ ...form, notes: event.target.value }))}
                  placeholder="Client, motif de destruction…"
                />
              </div>
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={() => setIsSortieOpen(false)} disabled={isSubmittingSortie}>Annuler</Button>
                <Button type="submit" disabled={isSubmittingSortie}>
                  {isSubmittingSortie ? "Enregistrement…" : "Enregistrer la sortie"}
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
      </div>

      <BesoinsBoutique type="oeufs" recharge={stockTrace} />

      {stockTrace && (
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Traçabilité du stock</CardTitle>
            <CardDescription>
              Vente jusqu&apos;à J+21 · consommation jusqu&apos;à la DCR J+28 · les plus urgents sont affichés en premier.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {/* Les écartés (délai véto) ont leur tuile : sans elle, les tuiles
                ne faisaient pas le stock physique (ticket cmv9dy2ow). */}
            <div className={`grid grid-cols-2 gap-2 text-sm ${{ 4: "sm:grid-cols-4", 5: "sm:grid-cols-5", 6: "sm:grid-cols-6" }[4 + Number((stockTrace.stats.bloquesVeto ?? 0) > 0) + Number((stockTrace.stats.bloquesLot ?? 0) > 0)]}`}>
              <div className="rounded-md border p-2"><strong>{stockTrace.stats.commercialisables}</strong><br /><span className="text-muted-foreground">commercialisables</span></div>
              <div className="rounded-md border p-2"><strong>{stockTrace.stats.aConsommer}</strong><br /><span className="text-muted-foreground">à consommer</span></div>
              <div className="rounded-md border p-2"><strong>{stockTrace.stats.perimes}</strong><br /><span className="text-muted-foreground">DCR dépassée</span></div>
              {(stockTrace.stats.bloquesVeto ?? 0) > 0 && (
                <div className="rounded-md border p-2"><strong>{stockTrace.stats.bloquesVeto}</strong><br /><span className="text-muted-foreground">écartés (délai véto)</span></div>
              )}
              {(stockTrace.stats.bloquesLot ?? 0) > 0 && (
                <div className="rounded-md border p-2"><strong>{stockTrace.stats.bloquesLot}</strong><br /><span className="text-muted-foreground">dans une ponte bloquée</span></div>
              )}
              <div className="rounded-md border p-2"><strong>{stockTrace.stats.stockPhysique}</strong><br /><span className="text-muted-foreground">stock physique</span></div>
            </div>
            {/* Le calcul reste consultable, replié : seule une anomalie (lots
                surdébités) l'ouvre d'office. */}
            {stockTrace.bilan && (
              <details className="text-sm text-muted-foreground" open={stockTrace.bilan.ecartPlancher > 0 || undefined}>
              <summary className="cursor-pointer">Détail du calcul du stock</summary>
              <p className="mt-1">
                {stockTrace.bilan.pondus} pondus − {stockTrace.bilan.casses} cassés − {stockTrace.bilan.sales} sales − {stockTrace.bilan.sorties} sorties nettes
                {stockTrace.bilan.ecartPlancher > 0 ? ` + ${stockTrace.bilan.ecartPlancher} (lots surdébités ramenés à zéro, à vérifier)` : ""}
                {" = "}{stockTrace.stats.stockPhysique} œufs.
                {stockTrace.bilanLotsActifs ? ` Les lots restants incluent ${stockTrace.bilanLotsActifs.casses} casses déjà déduites.` : ""}
                {stockTrace.bilanPontes21Jours ? ` Sur les pontes des 21 derniers jours, collectes épuisées incluses : ${stockTrace.bilanPontes21Jours.casses} casses déjà déduites.` : ""}
              </p>
              </details>
            )}
            {(stockTrace.stats.sortiesVentesFutures ?? 0) > 0 && (
              <p className="rounded-md border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900">
                {stockTrace.stats.sortiesVentesFutures} œufs sont déjà déduits pour des ventes datées après aujourd’hui.
                Ils peuvent encore être physiquement chez vous en attendant la livraison. Vérifiez les dates dans Ventes.
              </p>
            )}
            {(stockTrace.stats.aVenir ?? 0) > 0 && (
              <p className="rounded-md border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900" data-testid="pontes-futures">
                {(() => {
                  const n = stockTrace.stats.aVenir ?? 0
                  const pontes = stockTrace.pontesFutures ?? []
                  const detail = pontes.length > 0
                    ? ` (${pontes.length > 1 ? "pontes du" : "ponte du"} ${pontes.map((p) => `${jourAffiche(p.datePonte)}${p.lot ? ` · ${p.lot.nom}` : ""}`).join(", ")})`
                    : ""
                  return `${n} œuf${n > 1 ? "s" : ""} daté${n > 1 ? "s" : ""} après aujourd’hui ${n > 1 ? "ne sont" : "n’est"} pas compté${n > 1 ? "s" : ""} dans le stock${detail}. Vérifiez la date de ${pontes.length > 1 ? "ces collectes" : "cette collecte"}.`
                })()}
              </p>
            )}
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Ponte</TableHead>
                    <TableHead>Lot</TableHead>
                    <TableHead className="text-right">Restant</TableHead>
                    <TableHead>Limite vente</TableHead>
                    <TableHead>DCR</TableHead>
                    <TableHead>État</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {stockTrace.data.map((lot) => (
                    <TableRow key={lot.id}>
                      <TableCell>{jourAffiche(lot.datePonte)}</TableCell>
                      <TableCell>{lot.lot?.nom || `Collecte #${lot.id}`} <LienSuiviLot type="oeufs" id={lot.id} nom={`de la ponte du ${jourAffiche(lot.datePonte)}`} /></TableCell>
                      <TableCell className="text-right font-semibold">{lot.restant}</TableCell>
                      <TableCell>{lot.statut === "bloque_attente_veto" ? "-" : jourAffiche(lot.limiteVente)}</TableCell>
                      <TableCell>{jourAffiche(lot.dcr)}</TableCell>
                      <TableCell>
                        <Badge className={statutStock[lot.statut].className}>{statutStock[lot.statut].label}</Badge>
                        {lot.retrait && <p className="mt-0.5 max-w-xs text-xs text-red-800">{lot.retrait}</p>}
                        {/* Ticket cmv9dy2ow — « vendables dès le 14/10 » sur des
                            œufs pondus pendant le délai, donc jamais vendables :
                            la remise en vente ne vaut que pour les pontes
                            suivantes. On nomme la fin du délai qui les écarte. */}
                        {lot.statut === "bloque_attente_veto" && lot.finAttenteVeto && (
                          <p className="mt-0.5 text-xs text-muted-foreground">
                            Pondus pendant le délai d&apos;attente (fin le {new Date(lot.finAttenteVeto).toLocaleDateString("fr-FR", { timeZone: "UTC" })}) : jamais vendables.
                          </p>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                  {stockTrace.data.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={6} className="py-6 text-center text-muted-foreground">Aucun œuf restant en stock.</TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Table */}
      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Historique des collectes</CardTitle>
          {/* Le compte des lignes lues : le texte fixe annonçait 100 collectes pour 361 affichées. */}
          <CardDescription>
            {isLoading || nonCharge || !productions.length
              ? "Les plus récentes d’abord"
              : `${productions.length.toLocaleString("fr-FR")} collecte${productions.length > 1 ? "s" : ""}${totalLignes > productions.length ? ` sur ${totalLignes.toLocaleString("fr-FR")}` : ""} en ${effectiveYear}, les plus récentes d’abord`}
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          {isLoading ? (
            <div className="p-8 space-y-4">{[...Array(5)].map((_, i) => <Skeleton key={i} className="h-12 w-full" />)}</div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Lot</TableHead>
                  <TableHead className="text-right">Œufs</TableHead>
                  <TableHead className="text-right">Casses</TableHead>
                  <TableHead className="text-right">Souillés</TableHead>
                  <TableHead>Calibre</TableHead>
                  <TableHead>Notes</TableHead>
                  <TableHead></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {productions.map((prod) => (
                  <TableRow key={prod.id}>
                    <TableCell>{jourAffiche(prod.date)}</TableCell>
                    <TableCell>{prod.lot ? nomLot(prod.lot) : prod.animal ? nomAnimal(prod.animal) : '-'}</TableCell>
                    <TableCell className="text-right font-bold">{prod.quantite}</TableCell>
                    <TableCell className="text-right text-red-600">{prod.casses || 0}</TableCell>
                    <TableCell className="text-right text-orange-600">{prod.sales || 0}</TableCell>
                    <TableCell>{prod.calibre || '-'}</TableCell>
                    <TableCell className="text-muted-foreground text-sm max-w-[200px] truncate">{prod.notes || '-'}</TableCell>
                    <TableCell>
                      <div className="flex items-center gap-1 justify-end">
                        <Button variant="ghost" size="sm" onClick={() => handleEdit(prod)} title="Modifier" aria-label={`Modifier la collecte du ${jourAffiche(prod.date)}`} className="text-slate-600 hover:text-slate-900">
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        <Button variant="ghost" size="sm" disabled={!peutEcrire} onClick={() => setASupprimer(prod)} className="text-red-600 hover:text-red-700" title="Supprimer" aria-label={`Supprimer la collecte du ${jourAffiche(prod.date)}`}>&times;</Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
                {productions.length === 0 && (
                  <TableRow><TableCell colSpan={8} className="text-center py-8 text-muted-foreground">{nonCharge ? LISTE_NON_CHARGEE : listeVide('Aucune production enregistrée', { annee: effectiveYear })}</TableCell></TableRow>
                )}
              </TableBody>
            </Table>
          )}
          {!isLoading && <SuiteListe affichees={productions.length} total={totalLignes} nom="collectes" onSuite={() => setLimite((n) => n + PAS_LISTE)} />}
        </CardContent>
      </Card>

      {/* QA Julien 2026-05-15 — Bug #6 : modale de confirmation
          suppression collecte œufs (remplace confirm() natif gelé). */}
      <ConfirmDialog
        open={deletingId !== null}
        onOpenChange={(o) => !o && setASupprimer(null)}
        title="Supprimer cette collecte ?"
        description={`${aSupprimer ? `Collecte du ${jourAffiche(aSupprimer.date)}, ${aSupprimer.quantite} œuf${aSupprimer.quantite > 1 ? "s" : ""}. ` : ""}L'enregistrement et son impact sur le stock d'œufs disparaîtront. Cette action est irréversible.`}
        confirmLabel="Supprimer"
        variant="destructive"
        onConfirm={handleDeleteConfirm}
      />

      {/* BUG #2 : confirmation override quand saisie dépasse effectif × marge_espèce.
          Message pédagogique pour pousser à corriger la saisie plutôt qu'à forcer. */}
      <ConfirmDialog
        open={overrideState !== null}
        onOpenChange={(o) => !o && setOverrideState(null)}
        title="Saisie incohérente détectée"
        description={
          overrideState ? (
            <span>
              <strong>{overrideState.effectif} {overrideState.espece ?? 'pondeuse(s)'}</strong> ne
              peuvent pas pondre <strong>{overrideState.quantite} œufs</strong> en 1 jour
              (plafond plausible ≈ <strong>{overrideState.seuilMax}</strong>).
              <br />
              Si c&apos;est une saisie de rattrapage (2 jours d&apos;un coup), confirmez pour forcer.
              Sinon, corrigez la quantité.
            </span>
          ) : null
        }
        confirmLabel="Forcer la saisie"
        cancelLabel="Corriger"
        variant="warning"
        onConfirm={handleOverrideConfirm}
      />

      {/* Confirmation in-app « forcer » : doublon date+lot ou lot clôturé.
          Remplace les window.confirm() natifs (invisibles des agents de test). */}
      <ConfirmDialog
        open={forceConfirm !== null}
        onOpenChange={(o) => !o && setForceConfirm(null)}
        title={forceConfirm?.title ?? ''}
        description={forceConfirm?.description ?? null}
        confirmLabel={forceConfirm?.confirmLabel ?? 'Forcer'}
        cancelLabel="Annuler"
        variant="warning"
        onConfirm={handleForceConfirm}
      />
    </div>
  )
}

// ============================================================
// Ventes
// ============================================================

interface Vente extends PieceAvecDevise {
  /** Version de fiche, renvoyée à la modification. */
  version?: number
  /** Ce que les avoirs ont repris de cette vente ; le chiffre d'affaires de l'onglet en est net. */
  avoirsTTC?: number
  id: number
  date: string
  type: string
  description: string | null
  quantite: number
  unite: string
  prixUnitaire: number
  prixTotal: number
  client: string | null
  paye: boolean
  montantRegle?: number | null
  resteAPayer?: number | null
  modeReglement?: string | null
  factureId?: number | null
  /** Lot de cave vendu ; absent d'anciennes ventes de fromage, qui restent corrigeables. */
  lotFromageId?: string | null
  tauxTVA: number
  notes: string | null
}

// Libellés partagés avec la page Économie (src/lib/elevage/types-vente.ts).
const TYPE_LABELS = TYPES_VENTE_LABELS
/** Ligne visée par « Modifier » et « Supprimer », pour le lecteur d'écran. */
const sujetVente = (v: Vente) =>
  `la vente du ${jourAffiche(v.date)}, ${v.description || TYPE_LABELS[v.type] || v.type}`

const TYPE_VENTE_UNITE_DEFAUT: Record<string, string> = {
  oeufs: "douzaine",
  viande: "kg",
  animal_vivant: "unite",
  lait: "L",
  fromage: "kg",
  miel: "kg",
  cire: "kg",
  propolis: "g",
  pollen: "kg",
  gelee_royale: "g",
  autre_ruche: "kg",
  autre: "unite",
}

// Ticket cms1vqsqu — convention « cession gratuite » (pas de colonne dédiée en
// base) : prixTotal 0 + notes préfixées par ce marqueur (posé par l'API au POST).
const PREFIXE_CESSION_GRATUITE = '[Cession gratuite]'
const estCessionGratuite = (notes: string | null | undefined) =>
  (notes ?? '').startsWith(PREFIXE_CESSION_GRATUITE)

function VentesSubTab({ year }: { year?: number } = {}) {
  const peutEcrire = usePeutEcrire()
  const devise = useDevise()
  const symbole = devise === null ? "—" : symboleDevise(devise)
  const formatMontant = (value: number) => devise === null ? "—" : formatMontantDevise(value, devise)
  const { toast } = useToast()
  const [isLoading, setIsLoading] = React.useState(true)
  // Revue 2026-09-28 — la liste ne demandait que l'année civile courante :
  // 13 ventes 2023-2025 d'un éleveur réel étaient invisibles, donc ni
  // modifiables ni annulables. Elle suit l'exercice du module, ou toutes les années.
  const anneeExercice = year ?? new Date().getFullYear()
  const [periode, setPeriode] = React.useState<PeriodeListe>("exercice")
  const [ventes, setVentes] = React.useState<Vente[]>([])
  const [limite, setLimite] = React.useState(PAS_LISTE)
  const [totalLignes, setTotalLignes] = React.useState(0)
  const [nonCharge, setNonCharge] = React.useState(false)
  const [stats, setStats] = React.useState<{ totalVentes: number; nbVentes: number; avoirsTTC?: number; nbVentesCreditees?: number } | null>(null)
  const [isDialogOpen, setIsDialogOpen] = React.useState(false)
  // QA 2026-05-15 — édition par ligne
  const [editingId, setEditingId] = React.useState<number | null>(null)
  const [lotFromageId, setLotFromageId] = React.useState<string | null>(null)
  // Version de la ligne ouverte en modification (refus si elle a changé ailleurs).
  const versionLigne = useVersionFiche()
  const [isSubmittingVente, setIsSubmittingVente] = React.useState(false)

  const [formData, setFormData] = React.useState({
    date: todayLocalISO(),
    type: "oeufs", description: "", quantite: "", unite: "douzaine",
    prixUnitaire: "", client: "", notes: "", ...encaissementVenteInitial(),
    tauxTVA: "5.5",
    // Ticket cms1vqsqu — don / autoconsommation d'un animal vivant.
    cessionGratuite: false,
    // Ticket cmsog7lrc — animal du cheptel lié à une vente d'animal vivant
    // (l'API POST exige animalId pour ce type, le formulaire ne le proposait pas).
    animalId: "",
  })

  const resetForm = () => {
    setEditingId(null)
    setFormData({ date: todayLocalISO(), type: "oeufs", description: "", quantite: "", unite: "douzaine", prixUnitaire: "", client: "", notes: "", ...encaissementVenteInitial(), tauxTVA: "5.5", cessionGratuite: false, animalId: "" })
  }

  // Ticket cmsog7lrc — animaux actifs pour le sélecteur « Animal vendu »,
  // chargés au premier passage sur le type animal_vivant (création uniquement).
  const [animauxActifs, setAnimauxActifs] = React.useState<AnimalOption[]>([])
  const [animauxDemandes, setAnimauxDemandes] = React.useState(false)
  React.useEffect(() => { if (formData.type === 'animal_vivant' && editingId === null) setAnimauxDemandes(true) }, [formData.type, editingId])
  const animauxLus = useListesDeChoix(React.useCallback(async () => (animauxDemandes ? lireListesDeChoix({
    animaux: { url: '/api/elevage/animaux?statut=actif', recevoir: (json) => setAnimauxActifs(lignesDe<AnimalOption>(json)) },
  }) : []), [animauxDemandes]))

  // Fromage vendu depuis la cave : la sortie de stock suit la vente d'origine.
  const venteDeCave = editingId !== null && formData.type === "fromage" && lotFromageId !== null

  const handleEdit = (v: Vente) => {
    setEditingId(v.id)
    setLotFromageId(v.lotFromageId ?? null)
    versionLigne.retenir(v)
    setFormData({
      date: jourCivilStocke(v.date) ?? "",
      type: v.type,
      description: v.description ?? "",
      quantite: v.quantite.toString(),
      unite: v.unite,
      prixUnitaire: v.prixUnitaire.toString(),
      client: v.client ?? "",
      paye: v.paye,
      modeReglement: v.modeReglement ?? "",
      notes: v.notes ?? "",
      tauxTVA: String(v.tauxTVA ?? tauxTvaVenteProduitParDefaut(v.type)),
      // Ticket cms1vqsqu — la case reflète la convention notes préfixées.
      cessionGratuite: estCessionGratuite(v.notes),
      // Ticket cmsog7lrc — le lien animal n'est pas modifiable via PATCH.
      animalId: "",
    })
    setIsDialogOpen(true)
  }

  // `squelette` à faux : relecture après un règlement (D374). Le tableau reste
  // monté, et avec lui la fenêtre des règlements ouverte dans sa ligne :
  // l'utilisateur relit le versement et le reste à payer.
  // Numéro de la dernière demande : une relecture dépassée (deux règlements
  // de suite, ou période changée entre-temps) ne remplace pas la liste à jour
  // et ne retire pas le squelette d'une lecture encore en cours.
  const demandeVentes = React.useRef(0)
  const lireVentes = React.useCallback(async (squelette: boolean) => {
    const numero = ++demandeVentes.current
    if (squelette) setIsLoading(true)
    try {
      const response = await fetch(`/api/elevage/ventes?limit=${limite}&${parametreAnnee(periode, anneeExercice)}`)
      exigerReponse(response)
      const result = await response.json()
      if (numero !== demandeVentes.current) return
      // Sous cette portée, la clé d'une vente envoyée est gardée jusqu'à sa réponse, rechargement compris.
      garderSousPortee('/api/elevage/ventes', result.porteeVente)
      setVentes(result.data)
      setTotalLignes(result.meta?.total ?? result.data.length)
      setStats(result.stats)
      setNonCharge(false)
    } catch {
      if (numero !== demandeVentes.current) return
      // Après un règlement, la liste déjà lue reste affichée.
      if (squelette) {
        setVentes([])
        setStats(null)
        setNonCharge(true)
      }
      toast({ variant: "destructive", title: "Erreur", description: "Impossible de charger les ventes" })
    } finally {
      if (numero === demandeVentes.current) setIsLoading(false)
    }
  }, [toast, periode, anneeExercice, limite])
  const fetchData = React.useCallback(() => lireVentes(true), [lireVentes])
  const relireApresReglement = React.useCallback(() => { void lireVentes(false) }, [lireVentes])

  React.useEffect(() => { fetchData() }, [fetchData])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (isSubmittingVente) return
    if (!formData.quantite) {
      toast({ title: "Renseignez la quantité", variant: "destructive" })
      return
    }
    if (!formData.prixUnitaire) {
      toast({ title: "Renseignez le prix unitaire", variant: "destructive" })
      return
    }
    // D368 — « 4,80 » se lit comme « 4.80 » : le champ numérique du navigateur
    // avalait la virgule selon sa langue, et la vente partait à 480.
    const quantiteLue = lireNombreSaisi(formData.quantite)
    const prixLu = lireNombreSaisi(formData.prixUnitaire)
    if (quantiteLue === null || prixLu === null || Number.isNaN(quantiteLue) || Number.isNaN(prixLu)) {
      toast({ title: "Quantité ou prix illisible", description: "Exemple de saisie : 2,5", variant: "destructive" })
      return
    }
    // Ticket cms1vqsqu — garde-fous animal vivant : un prix à 0 € n'est admis
    // qu'en cession gratuite explicite, et l'acquéreur est requis (traçabilité).
    if (formData.type === 'animal_vivant') {
      if (!formData.cessionGratuite && prixLu <= 0) {
        toast({
          variant: "destructive",
          title: "Prix de vente manquant",
          description: "Saisissez un prix, ou cochez « Cession à titre gratuit » s'il s'agit d'un don.",
        })
        return
      }
      if (!formData.client.trim()) {
        toast({
          variant: "destructive",
          title: "Acquéreur requis",
          description: "Le nom de l'acquéreur est requis pour la cession d'un animal vivant (traçabilité).",
        })
        return
      }
      // Ticket cmsog7lrc — l'API exige animalId à la création : sans sélecteur,
      // la vente était tout simplement impossible depuis ce formulaire.
      if (editingId === null && !formData.animalId) {
        toast({
          variant: "destructive",
          title: "Animal requis",
          description: "Sélectionnez l'animal du cheptel concerné par la vente.",
        })
        return
      }
    }
    setIsSubmittingVente(true)
    try {
      const isEdit = editingId !== null
      // Ticket cms1vqsqu — en édition (PATCH), la convention notes préfixées
      // est entretenue côté client (le préfixe n'est posé par l'API qu'au POST).
      let notes = formData.notes || null
      if (isEdit) {
        const dejaPrefixe = estCessionGratuite(notes)
        if (formData.cessionGratuite && !dejaPrefixe) {
          notes = notes ? `${PREFIXE_CESSION_GRATUITE} ${notes}` : PREFIXE_CESSION_GRATUITE
        } else if (!formData.cessionGratuite && dejaPrefixe) {
          notes = (notes as string).slice(PREFIXE_CESSION_GRATUITE.length).trim() || null
        }
      }
      const body = {
        ...(isEdit ? { id: editingId } : {}),
        date: formData.date,
        type: formData.type,
        description: formData.description || null,
        quantite: quantiteLue,
        unite: formData.unite,
        prixUnitaire: prixLu,
        client: formData.client || null,
        paye: formData.paye,
        modeReglement: formData.modeReglement || null,
        tauxTVA: Number.parseFloat(formData.tauxTVA),
        notes,
        // Ticket cms1vqsqu — cessionGratuite + marqueur `validationVente` qui
        // active la validation stricte du POST (les appelants historiques sans
        // ce marqueur ne sont pas cassés).
        ...(isEdit ? {} : {
          cessionGratuite: formData.cessionGratuite,
          validationVente: true,
          // Ticket cmsog7lrc — animal du cheptel requis par l'API pour ce type.
          ...(formData.type === 'animal_vivant' && formData.animalId
            ? { animalId: parseInt(formData.animalId, 10) }
            : {}),
        }),
      }
      // Bilan matière du lait (2026-11-03) : une vente de lait cru au-delà de
      // la traite des 7 derniers jours demande confirmation.
      // Même mécanisme pour un fromage dont le lot contient du lait écarté, et
      // pour un stock promis à des commandes de la boutique.
      const envoi = await envoyerAvecConfirmationLait((confirmer, confirmations) => {
        const corps = {
          ...body,
          ...(confirmer ? { confirmerLaitIndisponible: true } : {}),
          ...(confirmations.laitEcarte ? { confirmerLaitEcarte: true } : {}),
          ...(confirmations.stockPromis ? { confirmerStockPromis: true } : {}),
        }
        return fetch('/api/elevage/ventes', {
          method: isEdit ? 'PATCH' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(isEdit ? versionLigne.joindre(corps) : corps),
        })
      }, { libelleConfirmerStockPromis: "Vendre quand même" })
      if (!envoi) return
      const { res: response, json } = envoi
      // Vente modifiée ailleurs : la saisie reste ouverte, un second envoi l'impose.
      if (isEdit && response.status === 409 && json?.code === "MODIFIE_AILLEURS") {
        const conflit = { message: String(json.error ?? "Cette fiche a été modifiée depuis son ouverture."), versionActuelle: typeof json.versionActuelle === "number" ? json.versionActuelle : null }
        versionLigne.adopter(conflit.versionActuelle)
        toast({ variant: "destructive", title: "Modifiée ailleurs", description: messageConflitDialogue(conflit) })
        return
      }
      // Une passerelle qui répond à la place du serveur ne dit pas si la vente est enregistrée.
      if (!isEdit && STATUTS_SANS_VERDICT.includes(response.status)) throw new TypeError("Réponse de passerelle")
      if (!response.ok) {
        // Ticket cms1vqsqu — afficher le message précis de l'API (garde-fous).
        toast({ variant: "destructive", title: "Erreur", description: json?.error || "Impossible d'enregistrer" })
        return
      }
      // Montant enregistré par le serveur, pas un second calcul (FB-5WCAQ8).
      const total = typeof json?.data?.prixTotal === "number" ? json.data.prixTotal : arrondiEuros(quantiteLue * prixLu)
      // Review caprin 2026-07-22 — alerte délai d'attente lait sur vente de lait cru,
      // dans le même message : un second remplacerait la confirmation.
      toast({
        title: json?.warning ? "Vente enregistrée, à vérifier" : "Vente enregistrée",
        description: [
          json?.warning,
          `${formData.cessionGratuite ? "Cession à titre gratuit" : formatMontant(total)}.`,
          (periode === "exercice" && rangeeAilleurs(formData.date, anneeExercice)) || plusBasDansLaListe(ventes, totalLignes, formData.date),
        ].filter(Boolean).join(" "),
        ...(json?.warning ? { variant: "destructive" as const, duration: 30_000 } : {}),
      })
      // Ticket cmsog7lrc — l'animal vendu n'est plus actif : la liste sera rechargée.
      if (!isEdit && formData.type === 'animal_vivant') setAnimauxDemandes(false)
      setIsDialogOpen(false)
      resetForm()
      fetchData()
    } catch (error) {
      // Réponse non reçue : la vente est peut-être enregistrée. Annoncée impossible puis ressaisie après
      // rechargement, elle sortait deux fois le stock et comptait deux recettes (fiche du 2026-12-31).
      const sansReponse = editingId === null && envoiIncertain(error)
      toast({
        variant: "destructive",
        title: sansReponse ? "Réponse non reçue" : "Erreur",
        description: sansReponse
          ? "La vente est peut-être enregistrée : la liste se relit, vérifiez-la avant de recommencer. Un nouvel essai avec les mêmes valeurs ne sera pas compté deux fois sans vous le demander, même après avoir rechargé la page."
          : "Impossible d'enregistrer",
        ...(sansReponse ? { duration: 30_000 } : {}),
      })
      if (sansReponse) fetchData()
    } finally {
      setIsSubmittingVente(false)
    }
  }

  const handleDelete = async (vente: Vente) => {
    // La question nomme ce qui part, et la demande porte la version de la vente affichée.
    const quoi = `${formatNombre(vente.quantite, 3)} ${labelUnite(vente.unite)}${vente.client ? `, ${vente.client}` : ""}, ${formatMontant(vente.prixTotal)}`
    if (!(await confirmDialog(`Vente du ${jourAffiche(vente.date)} : ${quoi}.`, { title: "Supprimer cette vente ?", confirmLabel: "Supprimer", cancelLabel: "Garder la vente", variant: "destructive" }))) return
    const animal = vente.type === "animal_vivant"
    const supprimer = async (suite = "") => {
      const res = await fetch(avecEtatVu(`/api/elevage/ventes?id=${vente.id}${suite}`, vueVersion(vente)), { method: 'DELETE' })
      return { res, p: await res.json().catch(() => null) }
    }
    try {
      let { res, p } = await supprimer()
      // Payée puis remboursée en entier : le retour se confirme, il ne se déduit pas du remboursement.
      const retour = res.status === 409 && p?.code === CODE_RETOUR_A_CONFIRMER
      if (retour) {
        const confirme = await confirmDialog(
          `Le client a été remboursé en entier. ${animal ? "L’animal redevient présent dans le cheptel" : "La marchandise revient en stock"} et la vente sort des revenus. Les paiements et le remboursement restent dans vos comptes.`,
          { title: animal ? "L’animal est-il revenu ?" : "La marchandise est-elle revenue ?", confirmLabel: "Oui, annuler la vente", cancelLabel: "Garder la vente", variant: "warning" },
        )
        if (!confirme) return
        ;({ res, p } = await supprimer("&retour=1"))
      }
      if (res.ok) {
        // `info` : le fromage rendu est encore en affinage, il reste à le marquer prêt.
        toast({ title: retour ? "Vente annulée" : "Vente supprimée", description: p?.info ?? (retour ? "Les paiements et le remboursement sont conservés." : undefined) })
        // L'animal revenu se propose de nouveau à la vente : sa liste sera rechargée.
        if (animal) setAnimauxDemandes(false)
        fetchData()
      } else if (res.status === 409 && p?.code === CODE_FICHE_CHANGEE) {
        // Corrigée sur un autre poste pendant la question : rien n'est annulé, la liste relue montre la vente du moment.
        toast({ variant: "destructive", title: "Vente modifiée ailleurs", description: p.error })
        fetchData()
      } else {
        toast({ variant: "destructive", title: "Erreur", description: p?.error || "Impossible de supprimer la vente" })
      }
    } catch {
      toast({ variant: "destructive", title: "Erreur" })
    }
  }

  return (
    <div className="space-y-4">
      {/* Stats */}
      {stats && (
        <div className="grid gap-3 grid-cols-1 sm:grid-cols-3">
          <Card className="bg-gradient-to-br from-emerald-500 to-emerald-600 text-white">
            <CardHeader className="pb-1 pt-3 px-4">
              <CardDescription className="text-emerald-100 text-xs">Chiffre d&apos;affaires</CardDescription>
              <CardTitle className="text-2xl">{totalDansDeviseCourante(ventes, devise) ? formatMontant(stats.totalVentes) : "—"}</CardTitle>
              {!!stats.avoirsTTC && totalDansDeviseCourante(ventes, devise) && (
                <p className="pb-2 text-xs text-emerald-100">Avoirs déduits : {formatMontant(stats.avoirsTTC)}</p>
              )}
            </CardHeader>
          </Card>
          <Card>
            <CardHeader className="pb-1 pt-3 px-4">
              <CardDescription className="text-xs">Nombre de ventes</CardDescription>
              <CardTitle className="text-2xl">{stats.nbVentes}</CardTitle>
            </CardHeader>
          </Card>
          <Card>
            <CardHeader className="pb-1 pt-3 px-4">
              <CardDescription className="text-xs">Panier moyen</CardDescription>
              <CardTitle className="text-2xl">{totalDansDeviseCourante(ventes, devise) ? formatMontant(stats.nbVentes - (stats.nbVentesCreditees ?? 0) > 0 ? stats.totalVentes / (stats.nbVentes - (stats.nbVentesCreditees ?? 0)) : 0) : "—"}</CardTitle>
            </CardHeader>
          </Card>
        </div>
      )}

      {/* Actions */}
      <div className="flex flex-wrap items-center justify-end gap-2">
        <SelecteurPeriodeExercice annee={anneeExercice} periode={periode} onChange={setPeriode} libelle="Période des ventes affichées" />
        <Button variant="outline" size="sm" onClick={fetchData} aria-label="Actualiser" title="Actualiser">
          <RefreshCw className="h-4 w-4" />
        </Button>
        <Dialog open={isDialogOpen} onOpenChange={(open) => { setIsDialogOpen(open); if (!open) resetForm() }}>
          <DialogTrigger asChild>
            <Button size="sm" onClick={() => setEditingId(null)}><Plus className="h-4 w-4 mr-1" />Nouvelle vente</Button>
          </DialogTrigger>
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle>{editingId ? "Modifier la vente" : "Enregistrer une vente"}</DialogTitle>
              <DialogDescription>{editingId ? `Édition de la vente #${editingId}` : "Productions animales et produits de la ruche"}</DialogDescription>
            </DialogHeader>
            <form onSubmit={handleSubmit} className="space-y-4">
              {venteDeCave && (
                <p className="rounded-md border border-sky-200 bg-sky-50 p-3 text-sm text-sky-900">
                  Ce fromage est sorti de la cave avec cette vente : sa quantité et son unité ne se corrigent pas ici. Annulez la vente, puis ressaisissez-la dans{" "}
                  <Link className="font-medium underline" href="/elevage?tab=production&sub=cave">Lait → Cave</Link>. La date, le prix, le client et le règlement se corrigent ici.
                </p>
              )}
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="vente-date">Date</Label>
                  {/* Une vente déjà datée plus loin reste modifiable : le serveur ne refuse qu'un jour changé. */}
                  <Input id="vente-date" type="date" required max={editingId === null ? demainLocalISO() : undefined} value={formData.date} onChange={(e) => setFormData(f => ({ ...f, date: e.target.value }))} />
                </div>
                <div className="space-y-2">
                  <Label>Type *</Label>
                  {/* Ticket cms1vqsqu — quitter « Animal vivant » décoche la cession gratuite. */}
                  {venteDeCave ? <Input aria-label="Type" value={TYPE_LABELS[formData.type] ?? formData.type} disabled /> : <Select value={formData.type} disabled={editingId !== null} onValueChange={(v) => setFormData(f => ({
                    ...f,
                    type: v,
                    unite: TYPE_VENTE_UNITE_DEFAUT[v] ?? f.unite,
                    tauxTVA: String(tauxTvaVenteProduitParDefaut(v)),
                    cessionGratuite: v === 'animal_vivant' ? f.cessionGratuite : false,
                    // Ticket cmsog7lrc — l'animal lié n'a de sens que pour ce type.
                    animalId: v === 'animal_vivant' ? f.animalId : "",
                  }))}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="oeufs">Œufs</SelectItem>
                      <SelectItem value="viande">Viande</SelectItem>
                      <SelectItem value="animal_vivant">Animal vivant</SelectItem>
                      <SelectItem value="lait">Lait</SelectItem>
                      <SelectItem value="miel">Miel</SelectItem>
                      <SelectItem value="cire">Cire</SelectItem>
                      <SelectItem value="propolis">Propolis</SelectItem>
                      <SelectItem value="pollen">Pollen</SelectItem>
                      <SelectItem value="gelee_royale">Gelée royale</SelectItem>
                      <SelectItem value="autre_ruche">Autre produit de la ruche</SelectItem>
                      <SelectItem value="autre">Autre</SelectItem>
                    </SelectContent>
                  </Select>}
                  {editingId !== null && !venteDeCave && <p className="text-xs text-muted-foreground">Pour changer le type de produit, annulez cette vente puis saisissez une nouvelle vente.</p>}
                </div>
              </div>
              <div className="space-y-2">
                <Label>Description</Label>
                <Input value={formData.description} onChange={(e) => setFormData(f => ({ ...f, description: e.target.value }))} placeholder="Miel de printemps, œufs plein air, poulet fermier…" />
              </div>
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                <div className="space-y-2">
                  <Label>Quantité *</Label>
                  <ChampDecimal name="quantite" value={formData.quantite} disabled={venteDeCave} onValeur={(v) => setFormData(f => ({ ...f, quantite: v }))} />
                </div>
                <div className="space-y-2">
                  <Label>Unité *</Label>
                  {venteDeCave ? <Input aria-label="Unité" value={formData.unite} disabled /> : <Select value={formData.unite} onValueChange={(v) => setFormData(f => ({ ...f, unite: v }))}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="unite">Unité</SelectItem>
                      <SelectItem value="douzaine">Douzaine</SelectItem>
                      <SelectItem value="kg">kg</SelectItem>
                      <SelectItem value="g">g</SelectItem>
                      <SelectItem value="L">Litre</SelectItem>
                    </SelectContent>
                  </Select>}
                </div>
                <div className="space-y-2">
                  <Label>Prix unit. *</Label>
                  {/* Ticket cms1vqsqu — prix verrouillé à 0 quand cession gratuite. */}
                  <ChampDecimal name="prixUnitaire" value={formData.prixUnitaire} onValeur={(v) => setFormData(f => ({ ...f, prixUnitaire: v }))} placeholder={symbole} disabled={formData.cessionGratuite} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="vente-taux-tva">TVA *</Label>
                  <ChampNombre
                    id="vente-taux-tva"
                    min="0"
                    max="100"
                    step="any"
                    required
                    value={formData.tauxTVA}
                    onChange={(e) => setFormData(f => ({ ...f, tauxTVA: e.target.value }))}
                    aria-describedby="vente-tva-aide"
                  />
                </div>
              </div>
              <p id="vente-tva-aide" className="text-xs text-muted-foreground">
                Taux proposé selon le produit, à adapter à sa destination fiscale.
              </p>
              {/* Ticket cmsog7lrc — sélecteur d'animal actif, requis par l'API pour
                  une vente d'animal vivant (création uniquement : le lien n'est pas
                  modifiable via PATCH). */}
              {formData.type === 'animal_vivant' && editingId === null && (
                <div className="space-y-2">
                  <Label>Animal vendu *</Label>
                  <ListesNonLues listes={animauxLus} suite="" />
                  <AnimalCombobox
                    animaux={animauxActifs}
                    value={formData.animalId}
                    onChange={(id) => setFormData(f => ({ ...f, animalId: id }))}
                    allowEmpty={false}
                    emptyLabel="— Sélectionner un animal —"
                  />
                  <p className="text-xs text-muted-foreground">
                    L&apos;animal passera au statut « vendu » à l&apos;enregistrement.
                  </p>
                </div>
              )}
              {/* Ticket cms1vqsqu — cession à titre gratuit (don / autoconsommation)
                  pour un animal vivant : prix forcé à 0, acquéreur obligatoire. */}
              {formData.type === 'animal_vivant' && (
                <div className="flex items-start gap-2 rounded-lg border bg-slate-50 p-2.5">
                  <Checkbox
                    id="vente-cession-gratuite"
                    checked={formData.cessionGratuite}
                    onCheckedChange={(c) => setFormData(f => ({
                      ...f,
                      cessionGratuite: c === true,
                      prixUnitaire: c === true ? "0" : "",
                    }))}
                  />
                  <Label htmlFor="vente-cession-gratuite" className="text-sm font-normal leading-snug cursor-pointer">
                    {'Cession à titre gratuit (don / autoconsommation)'}
                  </Label>
                </div>
              )}
              {formData.quantite && formData.prixUnitaire && (
                <div className="text-center py-2 bg-green-50 rounded-lg">
                  <span className="text-sm text-muted-foreground">Total: </span>
                  <span className="text-xl font-bold text-green-700">
                    {formatMontant((lireNombreSaisi(formData.quantite) || 0) * (lireNombreSaisi(formData.prixUnitaire) || 0))}
                  </span>
                </div>
              )}
              <div className="space-y-2">
                <Label>{formData.type === 'animal_vivant' ? 'Client (acquéreur) *' : 'Client'}</Label>
                <Input
                  value={formData.client}
                  onChange={(e) => setFormData(f => ({ ...f, client: e.target.value }))}
                  placeholder={formData.type === 'animal_vivant' ? "Nom de l'acquéreur (requis)" : "Nom du client (optionnel)"}
                  aria-required={formData.type === 'animal_vivant'}
                />
              </div>
              <ChampsEncaissement
                idPrefix="vente"
                value={formData}
                onChange={(changement) => setFormData(f => ({ ...f, ...changement }))}
              />
              <div className="flex justify-end gap-2 pt-4">
                <Button type="button" variant="outline" onClick={() => { setIsDialogOpen(false); resetForm() }}>Annuler</Button>
                {/* Ticket cmsog7lrc — pas de soumission sans animal pour ce type. */}
                <Button type="submit" disabled={isSubmittingVente || (editingId === null && formData.type === 'animal_vivant' && !formData.animalId)}>
                  {isSubmittingVente ? "Enregistrement..." : editingId ? "Mettre à jour" : "Enregistrer"}
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
      </div>

      {/* Table */}
      <Card>
        <CardContent className="p-0">
          {isLoading ? (
            <div className="p-8 space-y-4">{[...Array(5)].map((_, i) => <Skeleton key={i} className="h-12 w-full" />)}</div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Description</TableHead>
                  <TableHead className="text-right">Qte</TableHead>
                  <TableHead className="text-right">P.U.</TableHead>
                  <TableHead className="text-right">Total</TableHead>
                  <TableHead>Client</TableHead>
                  <TableHead>Statut</TableHead>
                  <TableHead></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {ventes.map((vente) => (
                  <TableRow key={vente.id}>
                    <TableCell>{jourAffiche(vente.date)}</TableCell>
                    <TableCell><Badge variant="outline">{TYPE_LABELS[vente.type] || vente.type}</Badge></TableCell>
                    <TableCell>{vente.description || '-'}</TableCell>
                    <TableCell className="text-right">{formatNombre(vente.quantite, 3)} {labelUnite(vente.unite)}</TableCell>
                    {/* Prix unitaire avec ses décimales utiles (jusqu'à quatre en euros) : au centime, 1 500 g de miel
                        à 0,0146 € s'affichaient « à 0,01 € » pour un total de 21,90 € (fiche du 2026-12-31). */}
                    <TableCell className="text-right">{(() => { const d = devisePieceAffichage(vente, devise); return d === null ? "—" : `${formatPrixUnitaire(vente.prixUnitaire, d)} ${symboleDevise(d)}` })()}</TableCell>
                    <TableCell className="text-right font-bold text-green-600">
                      {formatMontantPiece(vente.prixTotal, vente, devise)}
                      {!!vente.avoirsTTC && <span className="block text-xs font-normal text-muted-foreground">dont {formatMontantPiece(vente.avoirsTTC, vente, devise)} d’avoir</span>}
                    </TableCell>
                    <TableCell>{vente.client || '-'}</TableCell>
                    <TableCell>
                      <Badge className={vente.paye ? "bg-green-100 text-green-800" : "bg-orange-100 text-orange-800"}>
                        {vente.factureId ? "Facturée" : (vente.montantRegle ?? 0) > 0 && (vente.resteAPayer ?? 0) > 0 ? "Partiellement encaissé" : vente.paye ? vente.montantRegle == null ? "Déclaré encaissé" : "Encaissé" : "À encaisser"}
                      </Badge>
                      {!vente.factureId && vente.paye && vente.montantRegle == null && <p className="mt-1 text-xs text-muted-foreground">Pointage sans détail de règlement. À vérifier dans Règlements.</p>}
                      {!vente.factureId && vente.montantRegle != null && <p className="mt-1 text-xs">Reçu : {formatMontantPiece(vente.montantRegle, vente, devise)} · reste : {formatMontantPiece(vente.resteAPayer ?? 0, vente, devise)}</p>}
                      <p className="mt-1 text-xs text-muted-foreground">{vente.factureId ? 'Voir la facture' : vente.modeReglement || 'Mode non renseigné'}</p>
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-1 justify-end">
                        {vente.prixTotal > 0 && <ReglementsDialog type={vente.factureId ? "Facture" : "VenteProduit"} id={vente.factureId ?? vente.id} onChange={relireApresReglement} />}
                        {vente.factureId ? <Link href={`/comptabilite/factures?id=${vente.factureId}`} className="text-xs underline">Suivre la facture</Link> : <Button variant="ghost" size="sm" onClick={() => handleEdit(vente)} title="Modifier" aria-label={`Modifier ${sujetVente(vente)}`} className="text-slate-600 hover:text-slate-900">
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>}
                        <Button variant="ghost" size="sm" disabled={!peutEcrire} onClick={() => handleDelete(vente)} className="text-red-600 hover:text-red-700" title="Supprimer" aria-label={`Supprimer ${sujetVente(vente)}`}>&times;</Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
                {ventes.length === 0 && (
                  <TableRow><TableCell colSpan={9} className="text-center py-8 text-muted-foreground">{nonCharge ? LISTE_NON_CHARGEE : listeVide('Aucune vente enregistrée', { annee: periode === 'exercice' && anneeExercice })}</TableCell></TableRow>
                )}
              </TableBody>
            </Table>
          )}
          {!isLoading && <SuiteListe affichees={ventes.length} total={totalLignes} nom="ventes" onSuite={() => setLimite((n) => n + PAS_LISTE)} />}
        </CardContent>
      </Card>
    </div>
  )
}

// ============================================================
// Abattages
// ============================================================

interface Abattage {
  /** Version de fiche, renvoyée à la modification. */
  version?: number
  id: number
  date: string
  quantite: number
  poidsVif: number | null
  poidsCarcasse: number | null
  destination: string
  prixVente: number | null
  lieu: string | null
  nEtablissementDestination?: string | null
  factureId?: number | null
  notes: string | null
  animal: { id: number; nom: string; identifiant: string; race: string; especeAnimale: { id: string; nom: string; couleur: string | null } } | null
  lot: { id: number; nom: string; especeAnimale: { id: string; nom: string; couleur: string | null } } | null
}

// `effectifCollectif` (têtes anonymes, plafond d'un abattage de lot) est servi
// par GET /api/elevage/lots ; repli sur le compteur stocké pour un lot non enrichi.
interface LotActif { id: number; nom: string | null; quantiteActuelle: number; effectifCollectif?: number; especeAnimale: { id: string; nom: string; production?: string | null; productions?: string[] | null } }
const partCollectiveLotActif = (lot: LotActif) => lot.effectifCollectif ?? lot.quantiteActuelle

/** Ligne enregistrée plus ancienne que la dernière affichée : dire où elle est, sinon on la croit perdue et on la ressaisit. */
const plusBasDansLaListe = (lignes: { date: string }[], total: number, jour: string) =>
  total > lignes.length && lignes.length > 0 && jour < (jourCivilStocke(lignes[lignes.length - 1].date) ?? "")
    ? "Elle est plus ancienne que les lignes affichées : « Afficher plus », au bas de la liste, la montre."
    : null

const DEST_LABELS: Record<string, string> = {
  auto_consommation: "Auto-consommation",
  vente: "Vente",
  don: "Don",
}

/** Sujet d'un abattage, dans la liste, sa fiche et la question d'annulation. */
const sujetAbattage = (a: Pick<Abattage, "lot" | "animal">) =>
  a.lot ? nomLot(a.lot) : a.animal ? nomAnimal(a.animal) : "fiche supprimée"
const jourAbattage = (a: Pick<Abattage, "date">) => jourAffiche(a.date)

function getEspeceFromAbattage(a: Abattage): { id: string; nom: string; couleur: string | null } | null {
  return a.lot?.especeAnimale || a.animal?.especeAnimale || null
}

function AbattagesSubTab({ year }: { year?: number } = {}) {
  const peutEcrire = usePeutEcrire()
  const devise = useDevise()
  const formatMontant = (value: number) => devise === null ? "—" : formatMontantDevise(value, devise)
  const { toast } = useToast()
  const [isLoading, setIsLoading] = React.useState(true)
  // Revue 2026-09-28 — même défaut que les ventes : 15 abattages 2023-2025
  // d'un éleveur réel invisibles, et le lien « déclaration à compléter »
  // (editAbattage=) muet pour un abattage d'une autre année.
  const anneeExercice = year ?? new Date().getFullYear()
  const [periode, setPeriode] = React.useState<PeriodeListe>("exercice")
  const [abattages, setAbattages] = React.useState<Abattage[]>([])
  const [totaux, setTotaux] = React.useState<{ totalAnimaux: number; poidsVifTotal: number; poidsCarcasseTotal: number; revenusVente: number } | null>(null)
  const [limite, setLimite] = React.useState(PAS_LISTE)
  const [totalLignes, setTotalLignes] = React.useState(0)
  const [nonCharge, setNonCharge] = React.useState(false)
  const [lecturesRatees, setLecturesRatees] = React.useState<string[]>([])
  const [lots, setLots] = React.useState<LotActif[]>([])
  const [isDialogOpen, setIsDialogOpen] = React.useState(false)
  const [especesChoisies, setEspeceFilter] = React.useState<Set<string>>(new Set())
  // QA 2026-05-15 — édition par ligne
  const [editingId, setEditingId] = React.useState<number | null>(null)
  // Version de la ligne ouverte en modification (refus si elle a changé ailleurs).
  const versionLigne = useVersionFiche()
  const [isSubmittingAbattage, setIsSubmittingAbattage] = React.useState(false)

  const [formData, setFormData] = React.useState({
    lotId: "", date: todayLocalISO(), quantite: "1",
    poidsVif: "", poidsCarcasse: "", destination: "auto_consommation", prixVente: "", lieu: "", notes: "",
    nEtablissementDestination: "",
  })

  const [annulationEnCours, setAnnulationEnCours] = React.useState<number | null>(null)
  // Le lot d'un abattage clôturé par lui n'est plus dans la liste des lots
  // actifs : la fiche affiche le sien, en lecture.
  const abattageEdite = editingId === null ? undefined : abattages.find((a) => a.id === editingId)

  const resetForm = () => {
    setEditingId(null)
    setFormData({ lotId: "", date: todayLocalISO(), quantite: "1", poidsVif: "", poidsCarcasse: "", destination: "auto_consommation", prixVente: "", lieu: "", notes: "", nEtablissementDestination: "" })
  }

  const handleEdit = (a: Abattage) => {
    setEditingId(a.id)
    versionLigne.retenir(a)
    setFormData({
      lotId: a.lot?.id ? a.lot.id.toString() : "",
      // Jour civil, celui que le PATCH compare : `split('T')` lisait la veille
      // d'un abattage horodaté entre minuit et 2 h (heure de Paris).
      date: jourCivilStocke(a.date) ?? "",
      quantite: a.quantite.toString(),
      poidsVif: versChampNombre(a.poidsVif),
      poidsCarcasse: versChampNombre(a.poidsCarcasse),
      destination: a.destination ?? "auto_consommation",
      prixVente: versChampNombre(a.prixVente),
      lieu: a.lieu ?? "",
      notes: a.notes ?? "",
      nEtablissementDestination: a.nEtablissementDestination ?? "",
    })
    setIsDialogOpen(true)
  }

  const derniereDemande = useDerniereDemande()
  const fetchData = React.useCallback(async () => {
    const actuelle = derniereDemande()
    setIsLoading(true)
    try {
      const [abatRes, lotsRes] = await Promise.all([
        fetch(`/api/elevage/abattages?limit=${limite}&${parametreAnnee(periode, anneeExercice)}`),
        fetch('/api/elevage/lots?statut=actif'),
      ])
      if (!actuelle()) return
      setLecturesRatees(lotsRes.ok ? [] : ["lots"])
      if (abatRes.ok) {
        const r = await abatRes.json()
        if (!actuelle()) return
        setAbattages(r.data)
        setTotalLignes(r.meta?.total ?? r.data.length)
        setTotaux(r.stats ?? null)
      }
      // Une ruche ne s'abat pas : le rucher n'est pas proposé (la route le refuse aussi).
      if (lotsRes.ok) {
        const lu = await lotsRes.json()
        if (!actuelle()) return
        setLots(((lu).data as LotActif[]).filter(estAbattable))
      }
      exigerReponse(abatRes)
      setNonCharge(false)
    } catch {
      if (!actuelle()) return
      setAbattages([])
      setNonCharge(true)
      toast({ variant: "destructive", title: "Erreur", description: "Impossible de charger les données" })
    } finally {
      if (actuelle()) setIsLoading(false)
    }
  }, [toast, periode, anneeExercice, limite, derniereDemande])

  React.useEffect(() => { fetchData() }, [fetchData])

  // /elevage?tab=production&editAbattage=<id> (déclaration à compléter) : on
  // ouvre la fiche de l'abattage dès la liste chargée, une seule fois.
  const editAbattageTraiteRef = React.useRef(false)
  React.useEffect(() => {
    if (editAbattageTraiteRef.current || isLoading) return
    const cible = Number(new URLSearchParams(window.location.search).get("editAbattage"))
    if (!Number.isInteger(cible) || cible <= 0) return
    editAbattageTraiteRef.current = true
    const abattage = abattages.find((a) => a.id === cible)
    if (abattage) handleEdit(abattage)
    // API History : router.replace sur la seule query est un no-op en
    // production, F5 rouvrait la fiche (QA cmv2ec55b, même motif).
    updateDashboardSearchParams(new URLSearchParams([["tab", "production"]]), "replace")
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLoading, abattages])

  // Espèces uniques extraites des abattages
  const especesUniques = React.useMemo(() => {
    const map = new Map<string, { id: string; nom: string; couleur: string | null }>()
    abattages.forEach(a => {
      const e = getEspeceFromAbattage(a)
      if (e && !map.has(e.id)) map.set(e.id, e)
    })
    return Array.from(map.values()).sort((a, b) => a.nom.localeCompare(b.nom))
  }, [abattages])
  // Espèce sans abattage dans la période affichée : son bouton a disparu, le
  // filtre vidait la liste sans moyen de le retirer.
  const especeFilter = React.useMemo(
    () => new Set(especesUniques.filter((e) => especesChoisies.has(e.id)).map((e) => e.id)),
    [especesUniques, especesChoisies],
  )

  // Abattages filtrés
  const filteredAbattages = React.useMemo(() => {
    if (especeFilter.size === 0) return abattages
    return abattages.filter(a => {
      const e = getEspeceFromAbattage(a)
      return e ? especeFilter.has(e.id) : false
    })
  }, [abattages, especeFilter])

  const toggleEspece = (id: string) => {
    setEspeceFilter(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (isSubmittingAbattage) return
    // Même invariant que la saisie d'œufs (QA cmsqlacc2) : le Select porte
    // `name` et on relit le DOM au submit, sinon un remplissage programmatique
    // laisse l'état React vide et la garde refuse une saisie pourtant visible.
    // QA cmswug6di : la sentinelle compte comme vide.
    const domLotIdAbattage = String(new FormData(e.currentTarget).get("lotId") || "").trim()
    const submittedLotId =
      (domLotIdAbattage !== LOT_NON_CHOISI ? domLotIdAbattage : "") || formData.lotId
    // Un abattage fait depuis la fiche d'un animal n'a pas de lot, un ancien peut
    // avoir perdu les deux : il se corrige ici sans en exiger un.
    if (!submittedLotId && !(abattageEdite && !abattageEdite.lot)) {
      toast({ title: "Sélectionnez un lot", variant: "destructive" })
      return
    }
    const poidsVif = lireNombreSaisi(formData.poidsVif)
    const poidsCarcasse = lireNombreSaisi(formData.poidsCarcasse)
    // Un ancien abattage aux poids inversés garde le droit de corriger sa note : seuls des poids changés se contrôlent, comme à la route.
    const poidsChanges = !abattageEdite || poidsVif !== (abattageEdite.poidsVif ?? null) || poidsCarcasse !== (abattageEdite.poidsCarcasse ?? null)
    const refusPoids = Number.isNaN(poidsVif) || Number.isNaN(poidsCarcasse)
      ? "Un des deux poids est illisible. Exemple de saisie : 12,5"
      : poidsChanges ? motifCarcasseTropLourde(poidsVif, poidsCarcasse) : null
    if (refusPoids) {
      toast({ variant: "destructive", title: "Poids à vérifier", description: refusPoids })
      return
    }
    const prixVente = formData.destination === 'vente' ? lireNombreSaisi(formData.prixVente) : null
    if (Number.isNaN(prixVente)) {
      toast({ variant: "destructive", title: "Prix de vente à vérifier", description: "Ce prix est illisible. Exemple de saisie : 120,50. Rien n’est enregistré." })
      return
    }
    setIsSubmittingAbattage(true)
    try {
      const isEdit = editingId !== null
      const body = {
        ...(isEdit ? { id: editingId } : {}),
        lotId: submittedLotId ? parseInt(submittedLotId) : null,
        date: formData.date,
        quantite: formData.quantite ? parseInt(formData.quantite) : 1,
        poidsVif,
        poidsCarcasse,
        destination: formData.destination,
        prixVente,
        lieu: formData.lieu || null,
        nEtablissementDestination: formData.nEtablissementDestination.trim() || null,
        notes: formData.notes || null,
      }
      const response = await fetch('/api/elevage/abattages', {
        method: isEdit ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(isEdit ? versionLigne.joindre(body) : body),
      })
      // Abattage modifié ailleurs : la saisie reste ouverte, un second envoi l'impose.
      const refusVersion = isEdit ? await refusDansDialogue(response, versionLigne) : null
      if (refusVersion) {
        toast({ variant: "destructive", title: "Modifié ailleurs", description: refusVersion })
        return
      }
      if (!response.ok) {
        // Revue 2026-10-20 — le refus de la route (plafond des têtes
        // collectives, temps d'attente…) se lit tel quel, comme dans AnimauxTab.
        const p = await response.json().catch(() => null)
        const detail = p?.details?.message ?? (typeof p?.details === 'string' ? p.details : null) ?? p?.error
        toast({ variant: "destructive", title: "Abattage refusé", description: detail || "Impossible d'enregistrer" })
        return
      }
      toast({
        title: isEdit ? "Abattage mis à jour" : "Abattage enregistré",
        description: (periode === "exercice" && rangeeAilleurs(formData.date, anneeExercice)) || plusBasDansLaListe(abattages, totalLignes, formData.date) || undefined,
      })
      setIsDialogOpen(false)
      resetForm()
      fetchData()
    } catch {
      toast({ variant: "destructive", title: "Erreur", description: "Impossible d'enregistrer" })
    } finally {
      setIsSubmittingAbattage(false)
    }
  }

  // L'annulation existait sur le serveur, sans aucun bouton : un abattage saisi
  // sur le mauvais lot ne pouvait être ni déplacé ni retiré.
  const handleAnnuler = async (a: Abattage) => {
    const tetes = a.quantite > 1 ? `${a.quantite} têtes` : "1 tête"
    const suites = [
      a.animal ? "L’animal redevient présent dans le cheptel." : a.lot ? `Le lot retrouve ${tetes}.` : "Sa fiche n’existe plus : le cheptel ne change pas.",
      ...(a.factureId
        ? ["Sa facture est annulée et la vente sort des revenus."]
        : a.destination === "vente" && a.prixVente ? [`La vente de ${formatMontant(a.prixVente)} sort des revenus.`] : []),
    ]
    const ok = await confirmDialog(
      `Abattage du ${jourAbattage(a)}, ${sujetAbattage(a)}${a.animal ? "" : ` (${tetes})`}. ${suites.join(" ")}`,
      { title: "Annuler cet abattage ?", confirmLabel: "Oui, annuler l’abattage", cancelLabel: "Garder l’abattage", variant: "destructive" },
    )
    if (!ok) return
    setAnnulationEnCours(a.id)
    try {
      const res = await fetch(avecEtatVu(`/api/elevage/abattages?id=${a.id}`, vueVersion(a)), { method: "DELETE" })
      const p = await res.json().catch(() => null)
      if (p?.code === CODE_FICHE_CHANGEE) {
        // La question annonçait un effectif et un montant d'avant la correction : elle se repose sur la liste relue.
        toast({ variant: "destructive", title: "Abattage modifié ailleurs", description: p.error })
        await fetchData()
        return
      }
      if (!res.ok) {
        toast({ variant: "destructive", title: "Abattage non annulé", description: p?.error || "Réessayez dans un instant." })
        return
      }
      toast({ title: "Abattage annulé", description: suites[0] })
      await fetchData()
    } catch {
      toast({ variant: "destructive", title: "Abattage non annulé", description: "La connexion a été coupée. Actualisez la liste avant de recommencer." })
    } finally {
      setAnnulationEnCours(null)
    }
  }

  return (
    <div className="space-y-4">
      {/* Stats — recalculées selon le filtre espece */}
      {(() => {
        const src = especeFilter.size > 0 ? filteredAbattages : abattages
        // Sans filtre d'espèce, les sommes du serveur : la liste s'arrête aux lignes affichées, pas elles.
        const { totalAnimaux, poidsVifTotal, poidsCarcasseTotal, revenusVente } = especeFilter.size === 0 && totaux ? totaux : {
          totalAnimaux: src.reduce((s, a) => s + a.quantite, 0),
          poidsVifTotal: src.reduce((s, a) => s + (a.poidsVif || 0), 0),
          poidsCarcasseTotal: src.reduce((s, a) => s + (a.poidsCarcasse || 0), 0),
          revenusVente: src.reduce((s, a) => s + (a.destination === 'vente' ? a.prixVente || 0 : 0), 0),
        }
        return (
        <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
          <Card>
            <CardHeader className="pb-1 pt-3 px-4">
              <CardDescription className="text-xs">Total animaux</CardDescription>
              <CardTitle className="text-2xl">{totalAnimaux}</CardTitle>
            </CardHeader>
          </Card>
          <Card>
            <CardHeader className="pb-1 pt-3 px-4">
              <CardDescription className="text-xs">Poids vif total</CardDescription>
              <CardTitle className="text-2xl">{formatNombre(poidsVifTotal, 1)} kg</CardTitle>
            </CardHeader>
          </Card>
          <Card>
            <CardHeader className="pb-1 pt-3 px-4">
              <CardDescription className="text-xs">Poids carcasse</CardDescription>
              <CardTitle className="text-2xl">{formatNombre(poidsCarcasseTotal, 1)} kg</CardTitle>
            </CardHeader>
          </Card>
          <Card className="bg-gradient-to-br from-emerald-500 to-emerald-600 text-white">
            <CardHeader className="pb-1 pt-3 px-4">
              <CardDescription className="text-emerald-100 text-xs">Revenus vente</CardDescription>
              <CardTitle className="text-2xl">{formatMontant(revenusVente)}</CardTitle>
            </CardHeader>
          </Card>
        </div>
        )
      })()}

      {/* Actions + filtre */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 flex-wrap">
          {especesUniques.length > 1 && (
            <>
              <Filter className="h-3.5 w-3.5 text-muted-foreground" />
              {especesUniques.map(e => (
                <button
                  key={e.id}
                  onClick={() => toggleEspece(e.id)}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs border transition-colors ${
                    especeFilter.has(e.id)
                      ? 'bg-amber-100 border-amber-400 text-amber-800'
                      : especeFilter.size === 0
                        ? 'bg-white border-slate-200 text-slate-600 hover:border-slate-300'
                        : 'bg-white border-slate-200 text-slate-400 hover:border-slate-300'
                  }`}
                >
                  {e.couleur && <span className="w-2 h-2 rounded-full inline-block" style={{ backgroundColor: e.couleur }} />}
                  {e.nom}
                </button>
              ))}
              {especeFilter.size > 0 && (
                <button onClick={() => setEspeceFilter(new Set())} aria-label="Retirer le filtre par espèce" className="text-xs text-muted-foreground hover:text-foreground ml-1">
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </>
          )}
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <SelecteurPeriodeExercice annee={anneeExercice} periode={periode} onChange={setPeriode} libelle="Période des abattages affichés" />
          <Button variant="outline" size="sm" onClick={fetchData} aria-label="Actualiser" title="Actualiser">
            <RefreshCw className="h-4 w-4" />
          </Button>
          <Dialog open={isDialogOpen} onOpenChange={(open) => { setIsDialogOpen(open); if (!open) resetForm() }}>
            <DialogTrigger asChild>
              <Button size="sm" onClick={() => setEditingId(null)}><Plus className="h-4 w-4 mr-1" />Nouvel abattage</Button>
            </DialogTrigger>
          <DialogContent className="max-w-md">
            <DialogHeader><DialogTitle>{editingId ? "Modifier l'abattage" : "Enregistrer un abattage"}</DialogTitle></DialogHeader>
            <form onSubmit={handleSubmit} className="space-y-4">
              <ListesNonLues listes={{ nonLues: lecturesRatees, enCours: isLoading, reessayer: () => void fetchData() }} suite="" />
              {abattageEdite ? (
                <div className="space-y-1">
                  <p className="text-sm font-medium">{abattageEdite.lot ? "Lot" : abattageEdite.animal ? "Animal" : "Lot ou animal"} : {sujetAbattage(abattageEdite)}</p>
                  <p className="text-xs text-muted-foreground">
                    Pour en changer, annulez cet abattage dans la liste, puis saisissez-le de nouveau.
                  </p>
                </div>
              ) : (
              <div className="space-y-2">
                <Label htmlFor="abattage-lot">Lot *</Label>
                <Select
                  name="lotId"
                  value={formData.lotId || LOT_NON_CHOISI}
                  onValueChange={(v) => setFormData(f => ({ ...f, lotId: v === LOT_NON_CHOISI ? "" : v }))}
                >
                  <SelectTrigger id="abattage-lot"><SelectValue placeholder="— Sélectionner un lot —" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={LOT_NON_CHOISI}>— Sélectionner un lot —</SelectItem>
                    {lots.map(l => {
                      const collectif = partCollectiveLotActif(l)
                      return <SelectItem key={l.id} value={l.id.toString()}>{l.nom || `Lot #${l.id}`} — {l.especeAnimale.nom} ({collectif} tête{collectif > 1 ? "s" : ""} collective{collectif > 1 ? "s" : ""})</SelectItem>
                    })}
                  </SelectContent>
                </Select>
              </div>
              )}
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2"><Label htmlFor="abattage-date">Date</Label><Input id="abattage-date" type="date" required max={editingId === null ? todayLocalISO() : undefined} value={formData.date} onChange={(e) => setFormData(f => ({ ...f, date: e.target.value }))} /></div>
                <div className="space-y-2"><Label>Quantité</Label><ChampNombre entier min="1" max={(() => {
                  // Plafond de la route (POST) : part collective du lot choisi. Une
                  // modification (PATCH) n'est pas plafonnée ici, ni un abattage
                  // retrouvé : la route compte les têtes du lot à sa date.
                  const lot = editingId === null && formData.date === todayLocalISO() ? lots.find((l) => l.id.toString() === formData.lotId) : undefined
                  return lot ? partCollectiveLotActif(lot) || undefined : undefined
                })()} value={formData.quantite} onChange={(e) => setFormData(f => ({ ...f, quantite: e.target.value }))} /></div>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2"><Label>Poids vif (kg)</Label><ChampDecimal name="poidsVif" value={formData.poidsVif} onValeur={(v) => setFormData(f => ({ ...f, poidsVif: v }))} /></div>
                <div className="space-y-2"><Label>Poids carcasse (kg)</Label><ChampDecimal name="poidsCarcasse" value={formData.poidsCarcasse} onValeur={(v) => setFormData(f => ({ ...f, poidsCarcasse: v }))} /></div>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label>Destination *</Label>
                  <Select value={formData.destination} onValueChange={(v) => setFormData(f => ({ ...f, destination: v }))}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="auto_consommation">Auto-consommation</SelectItem>
                      <SelectItem value="vente">Vente</SelectItem>
                      <SelectItem value="don">Don</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2"><Label>Prix vente</Label><ChampDecimal name="prixVente" value={formData.prixVente} onValeur={(v) => setFormData(f => ({ ...f, prixVente: v }))} disabled={formData.destination !== 'vente'} /></div>
              </div>
              {formData.destination === 'vente' && <p className="text-sm text-muted-foreground">La vente est enregistrée payée. Pour une vente à crédit, décochez « Encaissement confirmé » depuis Comptabilité &gt; Transactions, bouton « Règlement et pièce ».</p>}
              {/* Ticket cmsog52qx — lieu et notes étaient persistés (formData/API) mais absents du dialog. */}
              <div className="space-y-2"><Label>Lieu</Label><Input value={formData.lieu} onChange={(e) => setFormData(f => ({ ...f, lieu: e.target.value }))} placeholder="Abattoir, à la ferme…" /></div>
              <div className="space-y-2">
                <Label>N° de l’abattoir ou de l’établissement destinataire</Label>
                <Input
                  value={formData.nEtablissementDestination}
                  onChange={(e) => setFormData(f => ({ ...f, nEtablissementDestination: e.target.value }))}
                  placeholder="(optionnel) exigé pour déclarer la sortie d’un lot"
                />
              </div>
              <div className="space-y-2"><Label>Notes</Label><Textarea rows={2} value={formData.notes} onChange={(e) => setFormData(f => ({ ...f, notes: e.target.value }))} placeholder="Remarques (découpe, congélation…)" /></div>
              <div className="flex justify-end gap-2 pt-4">
                <Button type="button" variant="outline" onClick={() => { setIsDialogOpen(false); resetForm() }}>Annuler</Button>
                <Button type="submit" disabled={isSubmittingAbattage}>
                  {isSubmittingAbattage ? "Enregistrement..." : editingId ? "Mettre à jour" : "Enregistrer"}
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
        </div>
      </div>

      {/* Table */}
      <Card>
        <CardContent className="p-0">
          {isLoading ? (
            <div className="p-8 space-y-4">{[...Array(5)].map((_, i) => <Skeleton key={i} className="h-12 w-full" />)}</div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Espèce</TableHead>
                  <TableHead>Lot/Animal</TableHead>
                  <TableHead className="text-right">Qte</TableHead>
                  <TableHead className="text-right">P. vif</TableHead>
                  <TableHead className="text-right">P. carcasse</TableHead>
                  <TableHead>Destination</TableHead>
                  <TableHead className="text-right">Prix</TableHead>
                  <TableHead><span className="sr-only">Actions</span></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredAbattages.map((a) => {
                  const espece = getEspeceFromAbattage(a)
                  return (
                  <TableRow key={a.id}>
                    <TableCell>{jourAbattage(a)}</TableCell>
                    <TableCell>
                      {espece ? (
                        <div className="flex items-center gap-1.5">
                          {espece.couleur && <span className="w-2.5 h-2.5 rounded-full inline-block" style={{ backgroundColor: espece.couleur }} />}
                          <span className="text-sm">{espece.nom}</span>
                        </div>
                      ) : '-'}
                    </TableCell>
                    <TableCell>
                      {sujetAbattage(a)}
                      {/* Ticket cmsog52qx — la note saisie était invisible dans la liste. */}
                      {a.notes && <p className="mt-0.5 max-w-[240px] text-xs text-muted-foreground break-words">{a.notes}</p>}
                    </TableCell>
                    <TableCell className="text-right font-bold">{a.quantite}</TableCell>
                    <TableCell className="text-right">{a.poidsVif ? `${formatNombre(a.poidsVif, 3)} kg` : '-'}</TableCell>
                    <TableCell className="text-right">{a.poidsCarcasse ? `${formatNombre(a.poidsCarcasse, 3)} kg` : '-'}</TableCell>
                    <TableCell><Badge variant="outline">{DEST_LABELS[a.destination] || a.destination}</Badge></TableCell>
                    <TableCell className="text-right text-green-600">{a.prixVente ? formatMontant(a.prixVente) : '-'}</TableCell>
                    <TableCell>
                      <div className="flex items-center justify-end gap-1">
                        <Button variant="ghost" size="sm" onClick={() => handleEdit(a)} title="Modifier" aria-label={`Modifier l’abattage du ${jourAbattage(a)}, ${sujetAbattage(a)}`} className="text-slate-600 hover:text-slate-900">
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        <Button variant="ghost" size="sm" disabled={!peutEcrire || annulationEnCours !== null} onClick={() => handleAnnuler(a)} title="Annuler l’abattage" aria-label={`Annuler l’abattage du ${jourAbattage(a)}, ${sujetAbattage(a)}`} className="text-red-600 hover:text-red-700">
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                  )
                })}
                {filteredAbattages.length === 0 && (
                  <TableRow><TableCell colSpan={9} className="text-center py-8 text-muted-foreground">{nonCharge ? LISTE_NON_CHARGEE : especeFilter.size > 0 ? 'Aucun abattage pour cette sélection' : listeVide('Aucun abattage enregistré', { annee: periode === 'exercice' && anneeExercice })}</TableCell></TableRow>
                )}
              </TableBody>
            </Table>
          )}
          {!isLoading && <SuiteListe affichees={abattages.length} total={totalLignes} nom="abattages" onSuite={() => setLimite((n) => n + PAS_LISTE)} />}
        </CardContent>
      </Card>
    </div>
  )
}
