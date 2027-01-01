"use client"

/**
 * Page d'edition d'une espece - Version enrichie avec onglets
 */

import { jourAffiche } from "@/lib/jour-civil"
import * as React from "react"
import { lireNombreSaisi } from "@/lib/saisie/nombre"
import { ChampDecimal, ChampNombre } from "@/components/ui/champ-decimal"
import { ReperesFumureChamps } from "@/components/especes/ReperesFumureChamps"
import { ChampsStockVariete } from "./champsStockVariete"
import { useDevise } from "@/hooks/use-devise"
import { symboleDevise } from "@/lib/format-utils"
import { useExploitation } from "@/hooks/use-exploitation"
import Link from "next/link"
import { useRouter, useParams, useSearchParams } from "next/navigation"
import { useSession } from "next-auth/react"
import { ArrowLeft, Leaf, Save, Trash2, Plus, Pencil, MessageSquare, CheckCircle2, ArrowDownWideNarrow } from "lucide-react"
import { useForm } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Checkbox } from "@/components/ui/checkbox"
import { SelectNatif } from "@/components/ui/select-natif"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { AssociationsEspeceTab, BioagresseursEspeceTab } from "@/components/especes/EspeceTabs"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { Label } from "@/components/ui/label"
import { PeriodeSemainesField } from "@/components/referentiel/PeriodeSemainesField"
import { libellePeriodeSemainesCourt } from "@/lib/semaines-lisibles"
import { Skeleton } from "@/components/ui/skeleton"
import { useToast } from "@/hooks/use-toast"
import { CODE_STOCK_MIS_DE_COTE } from "@/lib/elevage/lait-indisponible"
import { decoderSegment } from "@/lib/segment-adresse"
import { confirmDialog } from "@/lib/global-dialog"
import { MESSAGE_FICHE_NON_ENREGISTREE, envoyerFiche, useVersionFiche } from "@/hooks/use-version-fiche"
import { AppHeader, PageToolbar } from "@/components/shell/AppHeader"
import {
  ANCRE_CHEZ_MOI,
  estOngletFicheEspece,
  PARAM_VARIETE,
  type OngletFicheEspece,
} from "@/lib/especes/fiche-url"
import {
  updateEspeceSchema,
  type UpdateEspeceInput,
  ESPECE_CATEGORIES,
  libelleCategorieEspece,
  ESPECE_NIVEAUX,
  ESPECE_IRRIGATION,
  ESPECE_IRRIGATION_LABELS,
  UNITE_RENDEMENT,
  UNITE_RENDEMENT_DESCRIPTIONS,
  UNITE_RENDEMENT_LABELS,
  formatRendement,
  libelleUniteRendement,
  uniteRendementParType,
  estTypeVerger,
} from "@/lib/validations/espece"
import {
  libelleUniteObjectif,
  libelleUniteQuantite,
  uniteQuantiteRecolte,
  type UniteQuantite,
} from "@/lib/recolte/projection"
import { formatQuantite, formatQuantiteParUnite, saisieQuantite } from "@/lib/recolte/quantites"
import { formaterStockGrainesVariete } from "@/lib/stocks/affichage-stock-variete"
import { StarRating } from "@/components/avis/StarRating"
import { AvisDialog } from "@/components/avis/AvisDialog"
import { ErreurChargementPlanification } from "@/components/maraichage/SelecteurAnneePlanification"
import type { AvisStatsListe } from "@/lib/avis/types"
import { valeurRenseignee } from "@/lib/referentiel-valeur"
import { lignesDe, lireListesDeChoix } from "@/hooks/use-listes-de-choix"
import { ListesNonLues } from "@/components/ui/listes-non-lues"
import { PROPRIETAIRE_COMMUNAUTE } from "@/lib/referentiel-communaute"
import {
  useReferentielActions,
  OrigineControls,
  FiltreOrigine,
  filtrerParOrigine,
  type FiltreOrigineValue,
} from "@/components/referentiel/catalogue-communaute"
import { AvisConsultation, usePeutEcrire } from "@/components/exploitation/ZoneSaisie"

/** Ce que somme le stock de l'espèce (modèle de stock unique : la somme des lots). */
function phraseLotsEnStock(lots: number): string {
  if (lots === 0) return "Aucun lot en stock."
  return lots === 1 ? "Somme du lot en stock (son reste)." : `Somme des ${lots} lots en stock (leur reste).`
}

/** Stock de récolte du compte pour l'espèce (`monStock` de la fiche). */
interface MonStock {
  stockNet: number
  unite: UniteQuantite
  detail: { inventaire: number; lots: number }
  autresUnites: Partial<Record<UniteQuantite, number>>
  inventaire: number | null
  dateInventaire: string | null
}

interface Variete {
  id: string
  /** Version de fiche, renvoyée à la modification. */
  version?: number
  nom: string | null
  especeId: string
  fournisseurId: string | null
  fournisseur: { id: string; nom: string } | null
  semaineRecolte: number | null
  dureeRecolte: number | null
  semaineFloraison: number | null
  dureeFloraison: number | null
  nbGrainesG: number | null
  prixGraine: number | null
  unitePrixGraine: string | null
  // Stock de l'utilisateur connecté (`UserStockVariete`), le même que
  // Planification > Stocks ; la variété n'a pas de stock propre (cmv29j6q7).
  userStockGraines: number | null
  userStockNbGraines: number | null
  userStockPlants: number | null
  bio: boolean
  description: string | null
  userId: string | null
  partageCommunaute: boolean
  _count?: { cultures: number }
  avisStats?: AvisStatsListe
}

const EMPTY_VARIETE_FORM = {
  id: "",
  fournisseurId: "",
  bio: false,
  semaineRecolte: "",
  dureeRecolte: "",
  semaineFloraison: "",
  dureeFloraison: "",
  nbGrainesG: "",
  prixGraine: "",
  unitePrixGraine: "",
  stockGraines: "",
  stockNbGraines: "",
  stockPlants: "",
  description: "",
}

export default function EditEspecePage() {
  const peutEcrire = usePeutEcrire()
  const router = useRouter()
  const params = useParams()
  const especeId = decoderSegment(params.id as string)
  const { toast } = useToast()
  const { data: session } = useSession()
  const currentUserId = (session?.user as { id?: string } | undefined)?.id
  const { contexte } = useExploitation()
  const devise = useDevise()
  const symbole = devise === null ? "—" : symboleDevise(devise)
  const proprietaireId = contexte?.tenantId
  const [familles, setFamilles] = React.useState<{ id: string }[]>([])
  const [isLoading, setIsLoading] = React.useState(true)
  const [listesNonLues, setListesNonLues] = React.useState<string[]>([])
  const listes = { nonLues: listesNonLues, enCours: false, reessayer: () => void lireListes() }
  const [isSubmitting, setIsSubmitting] = React.useState(false)
  const versionFiche = useVersionFiche()

  // L'URL porte l'onglet (`?tab=`), réécrit par history.replaceState pour ne
  // pas remonter la page par le routeur ; la saisie de récolte ouvre la carte
  // « Chez moi » (`lienChezMoiEspece`). On suit l'adresse, pas seulement celle
  // du montage : depuis la fiche Tomate, la recherche globale mène à une
  // variété de tomate sans quitter la page.
  const parametresUrl = useSearchParams()
  const [onglet, setOnglet] = React.useState<OngletFicheEspece>("general")
  const ancreTraitee = React.useRef(false)
  React.useEffect(() => {
    const demande = parametresUrl.get("tab")
    if (estOngletFicheEspece(demande)) setOnglet(demande)
  }, [parametresUrl])
  React.useEffect(() => {
    if (isLoading || ancreTraitee.current) return
    if (window.location.hash !== `#${ANCRE_CHEZ_MOI}` || onglet !== "recolte") return
    ancreTraitee.current = true
    requestAnimationFrame(() => {
      document.getElementById(ANCRE_CHEZ_MOI)?.scrollIntoView({ block: "start" })
    })
  }, [isLoading, onglet])
  // `?variete=<id>` (lien depuis Stocks ou la recherche) : défilement jusqu'à la
  // ligne de la variété, surlignée quelques secondes. L'onglet vient de `?tab=varietes`.
  const [varieteSurlignee, setVarieteSurlignee] = React.useState<string | null>(null)
  const [varieteDemandee, setVarieteDemandee] = React.useState<string | null>(null)
  React.useEffect(() => {
    const demande = parametresUrl.get(PARAM_VARIETE)
    if (demande) setVarieteDemandee(demande)
  }, [parametresUrl])
  const changerOnglet = (valeur: string) => {
    if (!estOngletFicheEspece(valeur)) return
    setOnglet(valeur)
    const url = new URL(window.location.href)
    if (valeur === "general") url.searchParams.delete("tab")
    else url.searchParams.set("tab", valeur)
    url.searchParams.delete(PARAM_VARIETE)
    url.hash = ""
    // État `null` : Next voit la nouvelle adresse (avec son propre état, il garde l'ancienne).
    window.history.replaceState(null, "", url.toString())
  }

  // Variétés
  const [varietes, setVarietes] = React.useState<Variete[]>([])
  // Un échec ne doit pas se lire comme « aucune variété ».
  const [varietesIllisibles, setVarietesIllisibles] = React.useState(false)
  const [fournisseurs, setFournisseurs] = React.useState<{ id: string; nom: string; personnel: boolean }[]>([])
  const [showVarieteDialog, setShowVarieteDialog] = React.useState(false)
  const [editingVariete, setEditingVariete] = React.useState<Variete | null>(null)
  // `isSubmitting` est déjà pris par le formulaire principal de l'espèce.
  const [isSavingVariete, setIsSavingVariete] = React.useState(false)
  const [varieteForm, setVarieteForm] = React.useState(EMPTY_VARIETE_FORM)
  // Avis communautaires
  const [avisVariete, setAvisVariete] = React.useState<Variete | null>(null)
  const [triParNote, setTriParNote] = React.useState(false)
  const [filtreOrigine, setFiltreOrigine] = React.useState<FiltreOrigineValue>("tout")
  // Nom affiché de l'espèce : = id pour l'officiel, `nom` pour le perso (id=cuid).
  const [especeNom, setEspeceNom] = React.useState<string>(especeId)
  // Auteur : null pour le catalogue Gleba, un marqueur pour l'espèce d'un autre membre.
  const [especeAuteur, setEspeceAuteur] = React.useState<string | null>(null)
  /**
   * Unité du rendement de CETTE espèce, telle qu'elle est stockée.
   *
   * Ticket FB-E33FAA — elle ne peut pas venir du formulaire : `form.reset()` ne
   * charge ni `type` ni `uniteRendement`, si bien que l'ancien ternaire
   * `form.watch("type") === "arbre_fruitier"` lisait toujours `undefined` et
   * étiquetait TOUT en kg/m², les 40 fruitiers du catalogue compris. Le repli
   * par type ne sert qu'aux lignes héritées sans unité.
   */
  const [uniteRendementEspece, setUniteRendementEspece] = React.useState<string | null>(null)
  // Type de l'espèce (chargé avec elle) : la période de floraison d'une variété
  // n'est proposée qu'au verger, où elle sert à la pollinisation.
  const [especeType, setEspeceType] = React.useState<string | null>(null)
  const especeDuVerger = estTypeVerger(especeType)

  // Charge les variétés via /api/varietes (superset enrichi des stats d'avis via avis=1).
  const reloadVarietes = React.useCallback(async () => {
    try {
      const res = await fetch(`/api/varietes?especeId=${encodeURIComponent(especeId)}&pageSize=500&avis=1`)
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const json = await res.json()
      setVarietes(json.data || [])
      setVarietesIllisibles(false)
    } catch {
      setVarietesIllisibles(true)
    }
  }, [especeId])

  const actions = useReferentielActions("/api/varietes", reloadVarietes, toast)

  React.useEffect(() => {
    const id = varieteDemandee
    if (!id || onglet !== "varietes" || !varietes.some((v) => v.id === id)) return
    setVarieteDemandee(null)
    // Un filtre « Mes variétés » resté posé cacherait la ligne demandée.
    setFiltreOrigine("tout")
    setVarieteSurlignee(id)
    // La demande est servie : la même variété, cherchée de nouveau, y ramène.
    const url = new URL(window.location.href)
    url.searchParams.delete(PARAM_VARIETE)
    window.history.replaceState(null, "", url.toString())
    requestAnimationFrame(() => {
      document.getElementById(`variete-${id}`)?.scrollIntoView({ block: "center" })
    })
    setTimeout(() => setVarieteSurlignee((encours) => (encours === id ? null : encours)), 4000)
  }, [varietes, onglet, varieteDemandee])

  const varietesAffichees = React.useMemo(() => {
    const filtrees = filtrerParOrigine(varietes, filtreOrigine, proprietaireId)
    if (!triParNote) return filtrees
    return [...filtrees].sort((a, b) => {
      const sa = a.avisStats?.nbAvis ? a.avisStats.scoreCommunautaire : -1
      const sb = b.avisStats?.nbAvis ? b.avisStats.scoreCommunautaire : -1
      return sb - sa || (a.nom ?? a.id).localeCompare(b.nom ?? b.id)
    })
  }, [varietes, triParNote, filtreOrigine, proprietaireId])

  const form = useForm<UpdateEspeceInput>({
    resolver: zodResolver(updateEspeceSchema),
    defaultValues: {
      familleId: null,
      nomLatin: null,
      rendement: null,
      uniteRendement: undefined,
      vivace: false,
      besoinN: null,
      besoinP: null,
      besoinK: null,
      besoinEau: null,
      besoinNKgHa: null,
      besoinP2o5KgHa: null,
      besoinK2oKgHa: null,
      besoinRendementRef: null,
      aPlanifier: true,
      couleur: null,
      description: null,
      categorie: null,
      niveau: null,
      densite: null,
      etalement: null,
      doseSemis: null,
      tauxGermination: null,
      temperatureGerm: null,
      joursLevee: null,
      irrigation: null,
      conservation: null,
      effet: null,
      usages: null,
      objectifAnnuel: null,
      prixKg: null,
      semaineTaille: null,
    },
  })

  // Le formulaire porte désormais l'unité : son choix prime, l'unité chargée en
  // base ne sert qu'avant le premier rendu du champ.
  const uniteChoisie = form.watch("uniteRendement")
  const uniteEffective = uniteChoisie ?? uniteRendementEspece

  /**
   * Rendement « chez moi » — surcharge propre à la ferme.
   *
   * C'est le seul endroit où un membre peut fixer le rendement et l'unité d'une
   * espèce du CATALOGUE, dont la fiche lui est refusée en écriture (403). Sans
   * lui, le choix d'unité livré le 2026-08-20 restait inaccessible à qui cultive
   * des espèces officielles — les 25 fleurs coupées du catalogue, par exemple.
   * Et c'est de toute façon plus juste : un rendement dépend du sol et de la
   * conduite, le catalogue n'en donne qu'un ordre de grandeur.
   */
  const [monRendement, setMonRendement] = React.useState<{
    rendement: number | null
    uniteRendement: string | null
    objectifAnnuel: number | null
  } | null>(null)
  const [realiseAnnee, setRealiseAnnee] = React.useState<{
    annee: number
    parUnite: Partial<Record<UniteQuantite, number>>
  } | null>(null)
  const [rendementFermeSaisi, setRendementFermeSaisi] = React.useState<string>("")
  const [uniteFermeSaisie, setUniteFermeSaisie] = React.useState<string>("")
  const [objectifFermeSaisi, setObjectifFermeSaisi] = React.useState<string>("")
  const [enregistrementFerme, setEnregistrementFerme] = React.useState(false)

  /**
   * Stock de récolte DU COMPTE pour cette espèce (`UserStockEspece`), servi par
   * la fiche avec `calculerStocksNet`, le même que Stocks > Récoltes. Le champ
   * « Stock actuel » écrivait `Espece.inventaire`, colonne du référentiel
   * partagé que rien ne lit, et ne la rechargeait jamais (revue QA du
   * 2026-10-20) : il vit désormais ici, enregistré par `PATCH /api/stocks`
   * comme un comptage daté du jour.
   */
  const [monStock, setMonStock] = React.useState<MonStock | null>(null)
  const [stockSaisi, setStockSaisi] = React.useState<string>("")
  const [enregistrementStock, setEnregistrementStock] = React.useState(false)
  const stockAffiche = monStock?.stockNet != null ? String(monStock.stockNet) : ""

  /**
   * Le stock net se relit par la fiche (même calcul que Stocks > Récoltes) : un comptage effacé rend aux récoltes
   * antérieures leur place. `undefined` : pas relu, rien ne change à l'écran. Un nombre tapé et pas encore enregistré
   * reste dans sa case (`garderLaSaisie`) tant que l'unité est la même : 7 tiges ne deviennent pas 7 bottes.
   */
  const relireMonStock = async (garderLaSaisie = false): Promise<MonStock | null | undefined> => {
    const avant = stockAffiche, unite = uniteStock
    const fiche = await fetch(`/api/especes/${encodeURIComponent(especeId)}`).catch(() => null)
    const donnees = fiche?.ok ? await fiche.json().catch(() => null) : null
    if (!donnees) return undefined
    const stock: MonStock | null = donnees.monStock ?? null
    const relu = stock?.stockNet != null ? String(stock.stockNet) : ""
    setMonStock(stock)
    setStockSaisi((saisi) => (garderLaSaisie && saisi !== avant && (!stock || stock.unite === unite) ? saisi : relu))
    return stock
  }

  const enregistrerMonStock = async (confirmerMisDeCote = false): Promise<void> => {
    setEnregistrementStock(true)
    try {
      const response = await fetch("/api/stocks", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "recolte",
          id: especeId,
          stock: stockSaisi.trim() === "" ? null : parseFloat(stockSaisi),
          // L'unité affichée : le serveur refuse si l'espèce se compte autrement depuis.
          unite: uniteStock,
          ...(confirmerMisDeCote ? { confirmerMisDeCote: true } : {}),
        }),
      })
      if (!response.ok) {
        const erreur = await response.json().catch(() => ({}))
        if (response.status === 422 && erreur.code === CODE_STOCK_MIS_DE_COTE && !confirmerMisDeCote) {
          if (await confirmDialog(String(erreur.error), { title: "Mis de côté pour une commande", confirmLabel: "Enregistrer ce comptage", cancelLabel: "Ne rien enregistrer", variant: "warning" })) return await enregistrerMonStock(true)
          return
        }
        // L'espèce se compte autrement depuis : sans relecture, la case gardait l'ancienne unité et le refus revenait.
        if (response.status === 409) await relireMonStock(true)
        throw new Error(erreur.error || "Enregistrement du stock impossible")
      }
      const enregistrement = await response.json().catch(() => null)
      const alignement: string | null = typeof enregistrement?.data?.message === "string" ? enregistrement.data.message : null
      const stock = await relireMonStock()
      toast({
        title: "Stock enregistré",
        description:
          stock != null
            ? `Stocks > Récoltes affiche désormais ${formatQuantite(stock.stockNet, stock.unite)}.${alignement ? ` ${alignement}` : ""}`
            : stock === null ? "Plus de comptage manuel pour cette espèce." : "Rechargez la page pour relire le stock.",
      })
    } catch (error) {
      toast({
        variant: "destructive",
        title: "Erreur",
        description: error instanceof Error ? error.message : "Réessayez.",
      })
    } finally {
      setEnregistrementStock(false)
    }
  }

  const uniteFermeEffective =
    uniteFermeSaisie || monRendement?.uniteRendement || uniteEffective || "kg_m2"
  // Unité du stock : celle que le serveur a retenue pour le stock net (même
  // dérivation que les sorties), sinon celle qui découle du rendement choisi.
  const uniteStock: UniteQuantite = monStock?.unite ?? uniteQuantiteRecolte(uniteFermeEffective)

  const enregistrerMonRendement = async (remiseAZero = false) => {
    setEnregistrementFerme(true)
    try {
      const response = await fetch(
        `/api/especes/${encodeURIComponent(especeId)}/mon-rendement`,
        remiseAZero
          ? { method: "DELETE" }
          : {
              method: "PUT",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                rendement: lireNombreSaisi(rendementFermeSaisi),
                uniteRendement: uniteFermeSaisie === "" ? null : uniteFermeSaisie,
                objectifAnnuel: lireNombreSaisi(objectifFermeSaisi),
              }),
            }
      )
      if (!response.ok) {
        const erreur = await response.json()
        throw new Error(erreur.error || "Erreur lors de l'enregistrement")
      }
      const { monRendement: enregistre } = await response.json()
      setMonRendement(enregistre)
      setRendementFermeSaisi(enregistre?.rendement != null ? String(enregistre.rendement) : "")
      setUniteFermeSaisie(enregistre?.uniteRendement ?? "")
      setObjectifFermeSaisi(
        enregistre?.objectifAnnuel != null ? String(enregistre.objectifAnnuel) : ""
      )
      // L'unité de comptage suit le rendement ; un nombre déjà tapé reste dans sa case.
      await relireMonStock(true)
      toast({
        title: remiseAZero ? "Retour au catalogue" : "Rendement enregistré",
        description: remiseAZero
          ? "Le rendement du catalogue s'applique de nouveau."
          : "Vos projections utilisent désormais cette valeur.",
      })
    } catch (error) {
      toast({
        variant: "destructive",
        title: "Erreur",
        description: error instanceof Error ? error.message : "Réessayez.",
      })
    } finally {
      setEnregistrementFerme(false)
    }
  }

  // Listes de choix : non lues, elles se disent et se relancent, sans fermer la fiche.
  const lireListes = React.useCallback(() => lireListesDeChoix({
    "familles botaniques": { url: "/api/familles", recevoir: (json) => setFamilles(lignesDe<{ id: string }>(json)) },
    "fournisseurs": { url: "/api/comptabilite/fournisseurs?actif=true", recevoir: (json) => setFournisseurs(lignesDe<{ id: string; nom: string; personnel: boolean }>(json)) },
  }).then(setListesNonLues), [])

  // Charger les données
  React.useEffect(() => {
    Promise.all([
      fetch(`/api/especes/${encodeURIComponent(especeId)}`).then((res) => {
        if (!res.ok) throw new Error("Espèce non trouvée")
        return res.json()
      }),
      lireListes(),
    ])
      .then(([especeData]) => {
        versionFiche.retenir(especeData)
        setEspeceNom(especeData.nom ?? especeId)
        setEspeceAuteur(especeData.userId ?? null)
        setEspeceType(especeData.type ?? null)
        setUniteRendementEspece(
          especeData.uniteRendement ?? uniteRendementParType(especeData.type)
        )
        setMonRendement(especeData.monRendement ?? null)
        setRealiseAnnee(especeData.realiseAnnee ?? null)
        setMonStock(especeData.monStock ?? null)
        setStockSaisi(
          especeData.monStock?.stockNet != null ? String(especeData.monStock.stockNet) : ""
        )
        setRendementFermeSaisi(
          especeData.monRendement?.rendement != null
            ? String(especeData.monRendement.rendement)
            : ""
        )
        setUniteFermeSaisie(especeData.monRendement?.uniteRendement ?? "")
        setObjectifFermeSaisi(
          especeData.monRendement?.objectifAnnuel != null
            ? String(especeData.monRendement.objectifAnnuel)
            : ""
        )
        void reloadVarietes()
        form.reset({
          // Seule une espèce personnelle se renomme (règle du serveur).
          ...(especeData.userId ? { nom: especeData.nom ?? especeId } : {}),
          familleId: especeData.familleId || null,
          nomLatin: especeData.nomLatin || null,
          // `??` et non `||` sur les nombres : 0 est une valeur (rendement à 0 kg,
          // besoin en azote nul). Relu « vide », il était effacé à l'enregistrement
          // suivant, quel que soit le champ modifié (équipe debug, D294).
          rendement: especeData.rendement ?? null,
          uniteRendement:
            especeData.uniteRendement ?? uniteRendementParType(especeData.type),
          vivace: especeData.vivace || false,
          besoinN: especeData.besoinN ?? null,
          besoinP: especeData.besoinP ?? null,
          besoinK: especeData.besoinK ?? null,
          besoinEau: especeData.besoinEau ?? null,
          besoinNKgHa: especeData.besoinNKgHa ?? null,
          besoinP2o5KgHa: especeData.besoinP2o5KgHa ?? null,
          besoinK2oKgHa: especeData.besoinK2oKgHa ?? null,
          besoinRendementRef: especeData.besoinRendementRef ?? null,
          aPlanifier: especeData.aPlanifier ?? true,
          couleur: especeData.couleur || null,
          // Ticket QA cmvnu7ad8 — une sentinelle d'import (« NON_TROUVE ») ne
          // pré-remplit pas un champ texte : elle se lit comme absente.
          description: valeurRenseignee(especeData.description),
          categorie: especeData.categorie || null,
          niveau: especeData.niveau || null,
          densite: especeData.densite ?? null,
          etalement: especeData.etalement ?? null,
          doseSemis: especeData.doseSemis ?? null,
          tauxGermination: especeData.tauxGermination ?? null,
          temperatureGerm: valeurRenseignee(especeData.temperatureGerm),
          joursLevee: especeData.joursLevee ?? null,
          irrigation: valeurRenseignee(especeData.irrigation),
          conservation: especeData.conservation || null,
          effet: valeurRenseignee(especeData.effet),
          usages: valeurRenseignee(especeData.usages),
          objectifAnnuel: especeData.objectifAnnuel ?? null,
          prixKg: especeData.prixKg ?? null,
          semaineTaille: especeData.semaineTaille ?? null,
        })
        setIsLoading(false)
      })
      .catch((error) => {
        toast({
          variant: "destructive",
          title: "Erreur",
          description: error.message,
        })
        router.push("/maraichage/especes")
      })
  }, [especeId, form, router, toast, reloadVarietes, versionFiche, lireListes])

  const onSubmit = async (data: UpdateEspeceInput) => {
    setIsSubmitting(true)
    try {
      const response = await envoyerFiche(versionFiche, data, (corps) => fetch(`/api/especes/${encodeURIComponent(especeId)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(corps),
      }), confirmDialog)
      if (!response) throw new Error(MESSAGE_FICHE_NON_ENREGISTREE)

      if (!response.ok) {
        const error = await response.json()
        throw new Error(error.error || "Erreur lors de la mise à jour")
      }

      toast({
        title: "Espèce modifiée",
        description: `L'espèce « ${data.nom ?? especeNom} » a été mise à jour`,
      })
      router.push("/maraichage/especes")
    } catch (error) {
      toast({
        variant: "destructive",
        title: "Erreur",
        description: error instanceof Error ? error.message : "Erreur inconnue",
      })
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleDelete = async () => {
    if (!(await confirmDialog(`Supprimer l'espèce "${especeNom}" ?`))) return

    try {
      const response = await fetch(`/api/especes/${encodeURIComponent(especeId)}`, {
        method: "DELETE",
      })

      if (!response.ok) {
        const error = await response.json()
        throw new Error(error.error || "Erreur lors de la suppression")
      }

      toast({
        title: "Espèce supprimée",
        description: `L'espèce "${especeNom}" a été supprimée`,
      })
      router.push("/maraichage/especes")
    } catch (error) {
      toast({
        variant: "destructive",
        title: "Erreur",
        description: error instanceof Error ? error.message : "Erreur inconnue",
      })
    }
  }

  // --- Variétés handlers ---
  // Au catalogue, créée par l'administration ou venue d'un autre membre : elle ne cite que le catalogue.
  const fournisseursPropresExclus = editingVariete ? editingVariete.userId !== session?.user?.id : session?.user?.role === "ADMIN"
  const resetVarieteForm = () => {
    setVarieteForm(EMPTY_VARIETE_FORM)
    setEditingVariete(null)
  }

  const openEditVariete = (v: Variete) => {
    setEditingVariete(v)
    setVarieteForm({
      id: v.nom ?? v.id,
      fournisseurId: v.fournisseurId || "",
      bio: v.bio,
      semaineRecolte: v.semaineRecolte?.toString() || "",
      dureeRecolte: v.dureeRecolte?.toString() || "",
      semaineFloraison: v.semaineFloraison?.toString() || "",
      dureeFloraison: v.dureeFloraison?.toString() || "",
      nbGrainesG: v.nbGrainesG?.toString() || "",
      prixGraine: v.prixGraine?.toString() || "",
      unitePrixGraine: v.unitePrixGraine ?? "",
      stockGraines: v.userStockGraines?.toString() || "",
      stockNbGraines: v.userStockNbGraines?.toString() || "",
      stockPlants: v.userStockPlants?.toString() || "",
      description: valeurRenseignee(v.description) ?? "",
    })
    setShowVarieteDialog(true)
  }

  // Les caractéristiques d'une variété du catalogue (ou d'un autre membre) ne
  // sont modifiables que par son auteur ou un admin ; son STOCK, lui, est
  // propre à chaque compte et toujours modifiable ici.
  const estAdmin = (session?.user as { role?: string } | undefined)?.role === "ADMIN"
  // Même règle que le serveur. Une fiche partagée se consulte : la proposer en
  // modification faisait remplir l'écran pour un refus à l'enregistrement.
  const especeAMoi = especeAuteur !== null && especeAuteur !== PROPRIETAIRE_COMMUNAUTE
  const peutModifierEspece = peutEcrire && (estAdmin || especeAMoi)
  const peutModifierCatalogue = (v: Variete) => estAdmin || (!!v.userId && v.userId === currentUserId)

  /**
   * Les quantités de stock que la personne a changées dans le formulaire : seules celles-là partent.
   * Renvoyées intactes avec une simple correction de texte, elles écrasaient un comptage plus récent
   * fait au téléphone et redataient l'inventaire, dont l'alerte de stock ancien disparaissait sans
   * recomptage (fiches du 2026-12-31).
   */
  const stockModifie = (): { stockGraines?: number | null; stockNbGraines?: number | null; stockPlants?: number | null } => {
    const saisi = {
      stockGraines: varieteForm.stockGraines ? parseFloat(varieteForm.stockGraines) : null,
      stockNbGraines: varieteForm.stockNbGraines ? parseInt(varieteForm.stockNbGraines) : null,
      stockPlants: varieteForm.stockPlants ? parseInt(varieteForm.stockPlants) : null,
    }
    const ouvert = { stockGraines: editingVariete?.userStockGraines ?? null, stockNbGraines: editingVariete?.userStockNbGraines ?? null, stockPlants: editingVariete?.userStockPlants ?? null }
    return Object.fromEntries((Object.keys(saisi) as (keyof typeof saisi)[]).filter((champ) => saisi[champ] !== ouvert[champ]).map((champ) => [champ, saisi[champ]]))
  }

  /** Rend faux quand rien n'était à envoyer. */
  const enregistrerStockVariete = async (varieteId: string): Promise<boolean> => {
    const stock = stockModifie()
    // Rien de changé : aucun envoi, le comptage en base et sa date restent ce qu'ils sont.
    if (Object.keys(stock).length === 0) return false
    // Un seul appel pour les quantités changées (écriture atomique côté serveur).
    const res = await fetch("/api/stocks", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type: "variete", id: varieteId, ...stock }),
    })
    if (!res.ok) {
      const err = await res.json().catch(() => ({}))
      throw new Error(err.error || "Enregistrement du stock impossible")
    }
    return true
  }
  const catalogueVerrouille = !!editingVariete && !peutModifierCatalogue(editingVariete)

  const handleVarieteSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (isSavingVariete) return
    setIsSavingVariete(true)
    try {
      if (editingVariete && !peutModifierCatalogue(editingVariete)) {
        // Variété du catalogue : seul MON stock est enregistré (PATCH /api/stocks,
        // la route des stocks par utilisateur), le catalogue reste intact.
        const envoye = await enregistrerStockVariete(editingVariete.id)
        await reloadVarietes()
        // Rien de changé ici : ne pas annoncer un enregistrement, la liste relue montre le stock du moment.
        toast(envoye
          ? { title: "Stock enregistré", description: "Le même que Planification > Stocks." }
          : { title: "Aucun changement", description: "Le stock affiché est celui de Planification > Stocks." })
      } else if (editingVariete) {
        // PUT
        const res = await fetch(`/api/varietes/${encodeURIComponent(editingVariete.id)}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            // Seule une variété personnelle se renomme (règle du serveur).
            ...(editingVariete.userId ? { nom: varieteForm.id.trim() } : {}),
            especeId,
            fournisseurId: varieteForm.fournisseurId || null,
            bio: varieteForm.bio,
            semaineRecolte: varieteForm.semaineRecolte ? parseInt(varieteForm.semaineRecolte) : null,
            dureeRecolte: varieteForm.dureeRecolte ? parseInt(varieteForm.dureeRecolte) : null,
            semaineFloraison: varieteForm.semaineFloraison ? parseInt(varieteForm.semaineFloraison) : null,
            dureeFloraison: varieteForm.dureeFloraison ? parseInt(varieteForm.dureeFloraison) : null,
            nbGrainesG: varieteForm.nbGrainesG ? parseFloat(varieteForm.nbGrainesG) : null,
            prixGraine: varieteForm.prixGraine ? parseFloat(varieteForm.prixGraine) : null,
            unitePrixGraine: varieteForm.unitePrixGraine || null,
            // Le stock ne part que s'il a été changé ici : il se compte aussi ailleurs, et sa version n'est pas celle de la variété.
            ...stockModifie(),
            description: varieteForm.description || null,
            // Version de la variété ouverte : le serveur refuse si elle a été modifiée ailleurs.
            ...(typeof editingVariete.version === "number" ? { versionLue: editingVariete.version } : {}),
          }),
        })
        if (!res.ok) {
          const err = await res.json().catch(() => ({}))
          if (res.status === 409 && err.code === "MODIFIE_AILLEURS" && typeof err.versionActuelle === "number") {
            // La saisie reste ouverte ; un second « Enregistrer » l'impose en connaissance de cause.
            setEditingVariete({ ...editingVariete, version: err.versionActuelle })
            // La liste est relue : fermer ce dialogue montre bien la variété à jour.
            void reloadVarietes()
            throw new Error(`${err.error} Enregistrez de nouveau pour imposer votre saisie, ou fermez pour voir la variété à jour.`)
          }
          throw new Error(err.error || "Erreur")
        }
        await reloadVarietes() // recharge avec avisStats à jour
        toast({ title: "Variété modifiée" })
      } else {
        // POST
        if (!varieteForm.id.trim()) return
        const res = await fetch("/api/varietes", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            id: varieteForm.id.trim(),
            especeId,
            fournisseurId: varieteForm.fournisseurId || null,
            bio: varieteForm.bio,
            semaineRecolte: varieteForm.semaineRecolte ? parseInt(varieteForm.semaineRecolte) : null,
            dureeRecolte: varieteForm.dureeRecolte ? parseInt(varieteForm.dureeRecolte) : null,
            semaineFloraison: varieteForm.semaineFloraison ? parseInt(varieteForm.semaineFloraison) : null,
            dureeFloraison: varieteForm.dureeFloraison ? parseInt(varieteForm.dureeFloraison) : null,
            nbGrainesG: varieteForm.nbGrainesG ? parseFloat(varieteForm.nbGrainesG) : null,
            prixGraine: varieteForm.prixGraine ? parseFloat(varieteForm.prixGraine) : null,
            unitePrixGraine: varieteForm.unitePrixGraine || null,
            stockGraines: varieteForm.stockGraines ? parseFloat(varieteForm.stockGraines) : null,
            stockNbGraines: varieteForm.stockNbGraines ? parseInt(varieteForm.stockNbGraines) : null,
            stockPlants: varieteForm.stockPlants ? parseInt(varieteForm.stockPlants) : null,
            description: varieteForm.description || null,
          }),
        })
        if (!res.ok) {
          const err = await res.json()
          throw new Error(err.error || "Erreur")
        }
        await reloadVarietes() // recharge avec avisStats à jour
        toast({ title: "Variété ajoutée" })
      }
      setShowVarieteDialog(false)
      resetVarieteForm()
    } catch (error) {
      toast({
        variant: "destructive",
        title: "Erreur",
        description: error instanceof Error ? error.message : "Erreur inconnue",
      })
    } finally {
      setIsSavingVariete(false)
    }
  }

  const handleVarieteDelete = async (v: Variete) => {
    if (!(await confirmDialog(`Supprimer la variété "${v.nom ?? v.id}" ?`))) return
    try {
      const res = await fetch(`/api/varietes/${encodeURIComponent(v.id)}`, {
        method: "DELETE",
      })
      if (!res.ok) {
        const err = await res.json()
        throw new Error(err.error || "Erreur")
      }
      await reloadVarietes()
      toast({ title: "Variété supprimée" })
    } catch (error) {
      toast({
        variant: "destructive",
        title: "Erreur",
        description: error instanceof Error ? error.message : "Erreur inconnue",
      })
    }
  }

  if (isLoading) {
    return (
      <div className="min-h-screen bg-slate-50">
        <AppHeader current="maraichage" showLune />
        <PageToolbar>
          <Skeleton className="h-8 w-64" />
        </PageToolbar>
        <main className="container mx-auto px-4 py-6 max-w-4xl space-y-6">
          <Skeleton className="h-64 w-full" />
        </main>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-slate-50 aurora-bg-subtle">
      <div className="fixed inset-0 dot-grid opacity-40 pointer-events-none" aria-hidden="true" />
      {/* Header */}
      <AppHeader current="maraichage" showLune />
      <PageToolbar>
        <div className="flex items-center gap-4">
          <Link href="/maraichage/especes">
            <Button variant="ghost" size="sm">
              <ArrowLeft className="h-4 w-4 mr-2" />
              Retour
            </Button>
          </Link>
          <div className="flex items-center gap-2">
            <Leaf className="h-6 w-6 text-emerald-600" />
            <h1 className="text-xl font-bold">{peutModifierEspece ? `Modifier : ${especeNom}` : especeNom}</h1>
          </div>
        </div>
        {peutModifierEspece && (
          <Button variant="destructive" size="sm" onClick={handleDelete}>
            <Trash2 className="h-4 w-4 mr-2" />
            Supprimer
          </Button>
        )}
      </PageToolbar>

      {/* Form */}
      <main className="container mx-auto px-4 py-6 max-w-4xl">
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
            {!peutEcrire ? <AvisConsultation /> : !peutModifierEspece && (
              <p className="rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">
                Cette fiche est partagée entre toutes les fermes : elle se consulte seulement. Vos propres
                rendement, objectif et stock se règlent dans l&apos;onglet Récolte, carte « Chez moi ».
              </p>
            )}
            <Tabs value={onglet} onValueChange={changerOnglet} className="w-full">
              <TabsList className="flex h-auto w-full flex-wrap justify-start gap-1 sm:grid sm:grid-cols-7">
                <TabsTrigger value="general">Général</TabsTrigger>
                <TabsTrigger value="culture">Culture</TabsTrigger>
                <TabsTrigger value="recolte">Récolte</TabsTrigger>
                <TabsTrigger value="varietes">Variétés ({varietes.length})</TabsTrigger>
                <TabsTrigger value="associations">Associations</TabsTrigger>
                <TabsTrigger value="bioagresseurs">Bioagresseurs</TabsTrigger>
                <TabsTrigger value="notes">Notes</TabsTrigger>
              </TabsList>

              {/* Onglet General */}
              <TabsContent value="general">
                <fieldset disabled={!peutModifierEspece} className="contents">
                <Card>
                  <CardHeader>
                    <CardTitle>Informations générales</CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    {peutModifierEspece && especeAuteur !== null ? (
                      <FormField
                        control={form.control}
                        name="nom"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Nom de l&apos;espèce *</FormLabel>
                            <FormControl>
                              <Input {...field} value={field.value ?? ""} />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    ) : (
                      <div className="p-3 bg-muted rounded-md">
                        <p className="text-sm text-muted-foreground">Nom de l&apos;espèce</p>
                        <p className="font-medium">{especeNom}</p>
                      </div>
                    )}

                    <ListesNonLues listes={listes} />
                    <div className="grid grid-cols-2 gap-4">
                      <FormField
                        control={form.control}
                        name="familleId"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Famille botanique</FormLabel>
                            <Select
                              onValueChange={field.onChange}
                              value={field.value || undefined}
                            >
                              <FormControl>
                                <SelectTrigger>
                                  <SelectValue placeholder="Sélectionner..." />
                                </SelectTrigger>
                              </FormControl>
                              <SelectContent>
                                {familles.map((f) => (
                                  <SelectItem key={f.id} value={f.id}>
                                    {f.id}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                            <FormMessage />
                          </FormItem>
                        )}
                      />

                      <FormField
                        control={form.control}
                        name="categorie"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Catégorie</FormLabel>
                            <Select
                              onValueChange={field.onChange}
                              value={field.value || undefined}
                            >
                              <FormControl>
                                <SelectTrigger>
                                  <SelectValue placeholder="Sélectionner..." />
                                </SelectTrigger>
                              </FormControl>
                              <SelectContent>
                                {/* Ticket cmsx5wjsb — le slug stocké
                                    (« fruit_legume ») n'est pas un libellé :
                                    on affiche le français, la valeur reste
                                    l'identifiant. */}
                                {ESPECE_CATEGORIES.map((c) => (
                                  <SelectItem key={c} value={c}>
                                    {libelleCategorieEspece(c)}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-4">
                      <FormField
                        control={form.control}
                        name="nomLatin"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Nom latin</FormLabel>
                            <FormControl>
                              <Input
                                placeholder="Ex: Solanum lycopersicum"
                                {...field}
                                value={field.value || ""}
                              />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />

                      <FormField
                        control={form.control}
                        name="niveau"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Niveau de difficulté</FormLabel>
                            <Select
                              onValueChange={field.onChange}
                              value={field.value || undefined}
                            >
                              <FormControl>
                                <SelectTrigger>
                                  <SelectValue placeholder="Sélectionner..." />
                                </SelectTrigger>
                              </FormControl>
                              <SelectContent>
                                {ESPECE_NIVEAUX.map((n) => (
                                  <SelectItem key={n} value={n}>
                                    {n}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    </div>

                    <div className="flex gap-6">
                      <FormField
                        control={form.control}
                        name="vivace"
                        render={({ field }) => (
                          <FormItem className="flex items-center gap-2">
                            <FormControl>
                              <Checkbox
                                checked={field.value}
                                onCheckedChange={field.onChange}
                              />
                            </FormControl>
                            <FormLabel className="!mt-0">Vivace</FormLabel>
                          </FormItem>
                        )}
                      />

                      <FormField
                        control={form.control}
                        name="aPlanifier"
                        render={({ field }) => (
                          <FormItem className="flex items-center gap-2">
                            <FormControl>
                              <Checkbox
                                checked={field.value}
                                onCheckedChange={field.onChange}
                              />
                            </FormControl>
                            <FormLabel className="!mt-0">À planifier</FormLabel>
                          </FormItem>
                        )}
                      />

                      <FormField
                        control={form.control}
                        name="conservation"
                        render={({ field }) => (
                          <FormItem className="flex items-center gap-2">
                            <FormControl>
                              <Checkbox
                                checked={field.value || false}
                                onCheckedChange={field.onChange}
                              />
                            </FormControl>
                            <FormLabel className="!mt-0">Se conserve</FormLabel>
                          </FormItem>
                        )}
                      />
                    </div>

                    <FormField
                      control={form.control}
                      name="couleur"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Couleur d&apos;affichage</FormLabel>
                          <FormControl>
                            <div className="flex gap-2">
                              <Input
                                type="color"
                                className="w-12 h-10 p-1"
                                value={field.value || "#22c55e"}
                                onChange={(e) => field.onChange(e.target.value)}
                              />
                              <Input
                                placeholder="#22c55e"
                                {...field}
                                value={field.value || ""}
                              />
                            </div>
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </CardContent>
                </Card>
                </fieldset>
              </TabsContent>

              {/* Onglet Culture */}
              <TabsContent value="culture">
                <fieldset disabled={!peutModifierEspece} className="contents">
                <Card>
                  <CardHeader>
                    <CardTitle>Paramètres de culture</CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div className="grid grid-cols-3 gap-4">
                      <FormField
                        control={form.control}
                        name="densite"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Densité (plants/m²)</FormLabel>
                            <FormControl>
                              <ChampNombre
                                step="0.1"
                                placeholder="Ex: 4"
                                {...field}
                                value={field.value ?? ""}
                                onChange={(e) =>
                                  field.onChange(e.target.value ? parseFloat(e.target.value) : null)
                                }
                              />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />

                      <FormField
                        control={form.control}
                        name="etalement"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Étalement à maturité (m)</FormLabel>
                            <FormControl>
                              <ChampNombre
                                step="0.05"
                                placeholder="Ex: 0.6"
                                {...field}
                                value={field.value ?? ""}
                                onChange={(e) =>
                                  field.onChange(e.target.value ? parseFloat(e.target.value) : null)
                                }
                              />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />

                      <FormField
                        control={form.control}
                        name="doseSemis"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Dose semis (g/m²)</FormLabel>
                            <FormControl>
                              <ChampNombre
                                step="0.1"
                                placeholder="Ex: 2.5"
                                {...field}
                                value={field.value ?? ""}
                                onChange={(e) =>
                                  field.onChange(e.target.value ? parseFloat(e.target.value) : null)
                                }
                              />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />

                      <FormField
                        control={form.control}
                        name="irrigation"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Besoin irrigation</FormLabel>
                            <Select
                              onValueChange={field.onChange}
                              value={field.value || undefined}
                            >
                              <FormControl>
                                <SelectTrigger>
                                  <SelectValue placeholder="Sélectionner..." />
                                </SelectTrigger>
                              </FormControl>
                              <SelectContent>
                                {ESPECE_IRRIGATION.map((i) => (
                                  <SelectItem key={i} value={i}>
                                    {ESPECE_IRRIGATION_LABELS[i]}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    </div>

                    <div className="grid grid-cols-3 gap-4">
                      <FormField
                        control={form.control}
                        name="tauxGermination"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Taux germination (%)</FormLabel>
                            <FormControl>
                              <ChampNombre
                                min="0"
                                max="100"
                                placeholder="Ex: 85"
                                {...field}
                                value={field.value ?? ""}
                                onChange={(e) =>
                                  field.onChange(e.target.value ? parseFloat(e.target.value) : null)
                                }
                              />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />

                      <FormField
                        control={form.control}
                        name="temperatureGerm"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Température germination</FormLabel>
                            <FormControl>
                              <Input
                                placeholder="Ex: 15-25°C"
                                {...field}
                                value={field.value || ""}
                              />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />

                      <FormField
                        control={form.control}
                        name="joursLevee"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Jours de levée</FormLabel>
                            <FormControl>
                              <ChampNombre entier
                                min="0"
                                placeholder="Ex: 7"
                                {...field}
                                value={field.value ?? ""}
                                onChange={(e) =>
                                  field.onChange(e.target.value ? parseInt(e.target.value) : null)
                                }
                              />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    </div>

                    <div className="grid grid-cols-4 gap-4">
                      <FormField
                        control={form.control}
                        name="besoinN"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Besoin N (1-5)</FormLabel>
                            <FormControl>
                              <ChampNombre entier
                                min="1"
                                max="5"
                                {...field}
                                value={field.value ?? ""}
                                onChange={(e) =>
                                  field.onChange(e.target.value ? parseInt(e.target.value) : null)
                                }
                              />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />

                      <FormField
                        control={form.control}
                        name="besoinP"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Besoin P (1-5)</FormLabel>
                            <FormControl>
                              <ChampNombre entier
                                min="1"
                                max="5"
                                {...field}
                                value={field.value ?? ""}
                                onChange={(e) =>
                                  field.onChange(e.target.value ? parseInt(e.target.value) : null)
                                }
                              />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />

                      <FormField
                        control={form.control}
                        name="besoinK"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Besoin K (1-5)</FormLabel>
                            <FormControl>
                              <ChampNombre entier
                                min="1"
                                max="5"
                                {...field}
                                value={field.value ?? ""}
                                onChange={(e) =>
                                  field.onChange(e.target.value ? parseInt(e.target.value) : null)
                                }
                              />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />

                      <FormField
                        control={form.control}
                        name="besoinEau"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Besoin eau (1-5)</FormLabel>
                            <FormControl>
                              <ChampNombre entier
                                min="1"
                                max="5"
                                {...field}
                                value={field.value ?? ""}
                                onChange={(e) =>
                                  field.onChange(e.target.value ? parseInt(e.target.value) : null)
                                }
                              />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    </div>

                    <ReperesFumureChamps control={form.control} />

                    <FormField
                      control={form.control}
                      name="semaineTaille"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Semaine de taille (1-52)</FormLabel>
                          <FormControl>
                            <ChampNombre entier
                              min="1"
                              max="52"
                              placeholder="Ex: 10"
                              {...field}
                              value={field.value ?? ""}
                              onChange={(e) =>
                                field.onChange(e.target.value ? parseInt(e.target.value) : null)
                              }
                            />
                          </FormControl>
                          <FormDescription>Pour les arbres et arbustes</FormDescription>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </CardContent>
                </Card>
                </fieldset>
              </TabsContent>

              {/* Onglet Recolte */}
              <TabsContent value="recolte">
                <fieldset disabled={!peutModifierEspece} className="contents">
                <Card>
                  <CardHeader>
                    <CardTitle>Récolte et valorisation</CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div className="grid grid-cols-2 gap-4">
                      <FormField
                        control={form.control}
                        name="rendement"
                        render={({ field }) => (
                          <FormItem>
                            {/*
                              Ticket FB-E33FAA — l'unité RÉELLEMENT stockée fait
                              foi. L'ancien ternaire ne connaissait que l'arbre
                              fruitier, et lisait de surcroît un champ absent du
                              formulaire. Depuis le 2026-08-20 elle se CHOISIT :
                              le champ voisin la porte, le type ne donne plus que
                              le défaut.
                            */}
                            <FormLabel>
                              Rendement ({libelleUniteRendement(uniteEffective)})
                            </FormLabel>
                            <FormControl>
                              <ChampNombre
                                step="0.1"
                                placeholder="Ex: 5"
                                {...field}
                                value={field.value ?? ""}
                                onChange={(e) =>
                                  field.onChange(e.target.value ? parseFloat(e.target.value) : null)
                                }
                              />
                            </FormControl>
                            <FormDescription>
                              {UNITE_RENDEMENT_DESCRIPTIONS[
                                uniteEffective as typeof UNITE_RENDEMENT[number]
                              ] ?? UNITE_RENDEMENT_DESCRIPTIONS.kg_m2}
                            </FormDescription>
                            <FormMessage />
                          </FormItem>
                        )}
                      />

                      <FormField
                        control={form.control}
                        name="uniteRendement"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Unité de rendement</FormLabel>
                            <Select
                              onValueChange={field.onChange}
                              value={field.value ?? uniteEffective ?? "kg_m2"}
                            >
                              <FormControl>
                                <SelectTrigger>
                                  <SelectValue />
                                </SelectTrigger>
                              </FormControl>
                              <SelectContent>
                                {UNITE_RENDEMENT.map((unite) => (
                                  <SelectItem key={unite} value={unite}>
                                    {UNITE_RENDEMENT_LABELS[unite]}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                            <FormDescription>
                              {uniteQuantiteRecolte(uniteEffective) === "kg"
                            ? "Commande aussi l'unité de l'objectif annuel."
                            : "Commande aussi l'unité de l'objectif annuel. Les totaux en kilos (récoltes attendues, graphique mensuel) n'additionnent pas cette unité."}
                            </FormDescription>
                            <FormMessage />
                          </FormItem>
                        )}
                      />

                      <FormField
                        control={form.control}
                        name="objectifAnnuel"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>
                              Objectif annuel ({libelleUniteObjectif(uniteEffective)})
                            </FormLabel>
                            <FormControl>
                              <ChampNombre
                                step="0.1"
                                placeholder="Ex: 50"
                                {...field}
                                value={field.value ?? ""}
                                onChange={(e) =>
                                  field.onChange(e.target.value ? parseFloat(e.target.value) : null)
                                }
                              />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-4">
                      <FormField
                        control={form.control}
                        name="prixKg"
                        render={({ field }) => (
                          <FormItem>
                            {/* `prixKg` est un prix PAR UNITÉ de l'espèce
                                (stocks-unifies.ts) : « €/kg » en dur était faux
                                pour une espèce comptée en tiges (2026-10-20). */}
                            <FormLabel>
                              Prix de vente ({symbole}/{libelleUniteQuantite(uniteQuantiteRecolte(uniteEffective), 1)})
                            </FormLabel>
                            <FormControl>
                              <ChampNombre
                                step="0.1"
                                placeholder="Ex: 3.50"
                                {...field}
                                value={field.value ?? ""}
                                onChange={(e) =>
                                  field.onChange(e.target.value ? parseFloat(e.target.value) : null)
                                }
                              />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />

                      {/* Le stock n'est pas une donnée du catalogue : il vit dans
                          la carte « Chez moi » ci-dessous (stock du compte). */}
                    </div>
                  </CardContent>
                </Card>
                </fieldset>

                {/*
                  Rendement propre à la ferme. Séparé du référentiel à dessein :
                  le catalogue est partagé par tous les comptes et n'est pas
                  modifiable par un membre, alors qu'un rendement dépend du sol
                  et de la conduite. C'est aussi le seul chemin d'accès aux
                  unités en tiges, pièces ou bottes pour une espèce officielle.
                */}
                <fieldset disabled={!peutEcrire} className="contents">
                <Card id={ANCRE_CHEZ_MOI} className="mt-6 border-emerald-200 scroll-mt-24">
                  <CardHeader>
                    <CardTitle className="text-base">Chez moi</CardTitle>
                    <p className="text-sm text-slate-500">
                      Vos propres valeurs, utilisées par vos projections de récolte à la place de
                      celles du catalogue. Modifiables même sur une espèce du catalogue Gleba.
                    </p>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div className="grid gap-4 sm:grid-cols-3">
                      <div className="space-y-2">
                        <Label htmlFor="rendement-ferme">
                          Mon rendement ({libelleUniteRendement(uniteFermeEffective)})
                        </Label>
                        <ChampDecimal
                          id="rendement-ferme"
                          placeholder="Ex: 40"
                          value={rendementFermeSaisi}
                          onValeur={setRendementFermeSaisi}
                        />
                      </div>

                      <div className="space-y-2">
                        <Label htmlFor="unite-ferme">Mon unité</Label>
                        <Select
                          value={uniteFermeEffective}
                          onValueChange={(valeur) => setUniteFermeSaisie(valeur)}
                        >
                          <SelectTrigger id="unite-ferme">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {UNITE_RENDEMENT.map((unite) => (
                              <SelectItem key={unite} value={unite}>
                                {UNITE_RENDEMENT_LABELS[unite]}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>

                      <div className="space-y-2">
                        <Label htmlFor="objectif-ferme">
                          Mon objectif annuel ({libelleUniteObjectif(uniteFermeEffective)})
                        </Label>
                        <ChampDecimal
                          id="objectif-ferme"
                          placeholder="Ex: 1300"
                          value={objectifFermeSaisi}
                          onValeur={setObjectifFermeSaisi}
                        />
                      </div>
                    </div>

                    {/*
                      Un objectif qu'aucun écran ne confronte au réalisé est une
                      note, pas un objectif : on affiche l'avancement de l'année
                      dans l'unité de l'espèce (demande FB-JISNQI, 2026-08-20).
                    */}
                    {realiseAnnee && (
                      <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-sm">
                        <span className="font-medium text-emerald-800">
                          Réalisé en {realiseAnnee.annee} :{" "}
                          {formatQuantiteParUnite(realiseAnnee.parUnite)}
                        </span>
                        {(() => {
                          const objectif = monRendement?.objectifAnnuel ?? null
                          if (!objectif || objectif <= 0) {
                            return (
                              <span className="text-emerald-700">
                                {" "}— renseignez un objectif pour suivre votre avancement.
                              </span>
                            )
                          }
                          const uniteObjectif = uniteQuantiteRecolte(uniteFermeEffective)
                          const fait = realiseAnnee.parUnite[uniteObjectif] ?? 0
                          const pourcent = Math.round((fait / objectif) * 100)
                          return (
                            <span className="text-emerald-700">
                              {" "}soit {pourcent} % de votre objectif de{" "}
                              {formatQuantite(objectif, uniteObjectif)}.
                            </span>
                          )
                        })()}
                      </div>
                    )}

                    <p className="text-xs text-slate-500">
                      Catalogue :{" "}
                      {form.getValues("rendement") != null
                        ? formatRendement(form.getValues("rendement"), uniteRendementEspece)
                        : "aucun rendement de référence"}
                      .{" "}
                      {monRendement?.rendement != null || monRendement?.uniteRendement
                        ? "Vos valeurs s'appliquent."
                        : "Le catalogue s'applique tant que vous ne saisissez rien."}
                    </p>

                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        onClick={() => enregistrerMonRendement(false)}
                        disabled={enregistrementFerme}
                      >
                        <Save className="h-4 w-4 mr-2" />
                        Enregistrer mes valeurs
                      </Button>
                      {(monRendement?.rendement != null || monRendement?.uniteRendement) && (
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() => enregistrerMonRendement(true)}
                          disabled={enregistrementFerme}
                        >
                          Revenir au catalogue
                        </Button>
                      )}
                    </div>

                    {/*
                      Stock de récolte du compte : un comptage daté, auquel
                      Stocks > Récoltes ajoute les récoltes en stock et retranche
                      les sorties postérieures. Enregistrer la valeur affichée
                      pose un nouveau comptage daté du jour.
                    */}
                    <div className="border-t pt-4 space-y-3">
                      <div className="grid gap-4 sm:grid-cols-[1fr_auto] sm:items-end">
                        <div className="space-y-2">
                          <Label htmlFor="stock-ferme">
                            Mon stock actuel ({libelleUniteQuantite(uniteStock, 2)})
                          </Label>
                          <ChampNombre
                            id="stock-ferme"
                            {...saisieQuantite(uniteStock)}
                            placeholder="Ex: 10"
                            value={stockSaisi}
                            onChange={(e) => setStockSaisi(e.target.value)}
                          />
                        </div>
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() => void enregistrerMonStock()}
                          disabled={enregistrementStock || stockSaisi.trim() === stockAffiche}
                        >
                          <Save className="h-4 w-4 mr-2" />
                          Enregistrer mon stock
                        </Button>
                      </div>
                      <p className="text-xs text-slate-500">
                        {monStock == null
                          ? "Aucun stock suivi pour cette espèce chez vous : saisissez un comptage, ou enregistrez une récolte."
                          : monStock.dateInventaire
                            ? `${phraseLotsEnStock(monStock.detail.lots)} Dernier comptage : ${formatQuantite(monStock.detail.inventaire, monStock.unite)} le ${jourAffiche(monStock.dateInventaire)}.`
                            : phraseLotsEnStock(monStock.detail.lots)}{" "}
                        Comptez les produits restés à la ferme, hors boutique, après avoir saisi les récoltes et sorties déjà faites : un comptage aligne les lots sur ce que vous trouvez.{" "}
                        Même stock que{" "}
                        <Link href="/maraichage/stocks" className="underline">
                          Stocks &gt; Récoltes
                        </Link>
                        .
                      </p>
                    </div>
                  </CardContent>
                </Card>
                </fieldset>
              </TabsContent>

              {/* Onglet Notes */}
              <TabsContent value="notes">
                <fieldset disabled={!peutModifierEspece} className="contents">
                <Card>
                  <CardHeader>
                    <CardTitle>Notes et informations</CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <FormField
                      control={form.control}
                      name="effet"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Effet sur le sol / autres plantes</FormLabel>
                          <FormControl>
                            <Textarea
                              placeholder="Ex: Fixe l'azote, eloigne les pucerons..."
                              rows={3}
                              {...field}
                              value={field.value || ""}
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />

                    <FormField
                      control={form.control}
                      name="usages"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Usages culinaires</FormLabel>
                          <FormControl>
                            <Textarea
                              placeholder="Ex: Salades, soupes, conserves..."
                              rows={3}
                              {...field}
                              value={field.value || ""}
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />

                    <FormField
                      control={form.control}
                      name="description"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Notes générales</FormLabel>
                          <FormControl>
                            <Textarea
                              placeholder="Conseils de culture, particularites..."
                              rows={4}
                              {...field}
                              value={field.value || ""}
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </CardContent>
                </Card>
                </fieldset>
              </TabsContent>

              {/* Onglet Varietes */}
              <TabsContent value="varietes">
                <Card>
                  <CardHeader className="flex flex-row items-center justify-between">
                    <CardTitle>Variétés de {especeNom}</CardTitle>
                    <div className="flex items-center gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant={triParNote ? "default" : "outline"}
                        onClick={() => setTriParNote((t) => !t)}
                        title="Trier par note communautaire"
                      >
                        <ArrowDownWideNarrow className="h-4 w-4 mr-1" />
                        Mieux notées
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => {
                          resetVarieteForm()
                          setShowVarieteDialog(true)
                        }}
                      >
                        <Plus className="h-4 w-4 mr-1" />
                        Ajouter
                      </Button>
                    </div>
                  </CardHeader>
                  <CardContent>
                    {varietesIllisibles && (
                      <ErreurChargementPlanification
                        message="Les variétés n’ont pas pu être chargées."
                        onReessayer={() => void reloadVarietes()}
                      />
                    )}
                    {varietes.length === 0 ? (
                      !varietesIllisibles && <p className="text-muted-foreground text-sm">Aucune variété pour cette espèce</p>
                    ) : (
                      <>
                      <FiltreOrigine
                        value={filtreOrigine}
                        onChange={setFiltreOrigine}
                        labelPerso="Mes variétés"
                        className="mb-4"
                      />
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Nom</TableHead>
                            <TableHead>Fournisseur</TableHead>
                            <TableHead>Bio</TableHead>
                            <TableHead>Périodes</TableHead>
                            <TableHead>Avis</TableHead>
                            <TableHead>Origine</TableHead>
                            <TableHead className="text-right" title="Votre stock, le même que Planification > Stocks">Mon stock graines</TableHead>
                            <TableHead className="text-right" title="Votre stock, le même que Planification > Stocks">Mes plants</TableHead>
                            <TableHead className="text-right">Actions</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {varietesAffichees.length === 0 && (
                            <TableRow>
                              <TableCell colSpan={9} className="text-center text-muted-foreground py-6">
                                Aucune variété pour ce filtre.
                              </TableCell>
                            </TableRow>
                          )}
                          {varietesAffichees.map((v) => (
                            <TableRow
                              key={v.id}
                              id={`variete-${v.id}`}
                              className={v.id === varieteSurlignee ? "bg-amber-100 transition-colors" : undefined}
                            >
                              <TableCell className="font-medium">{v.nom ?? v.id}</TableCell>
                              <TableCell>{v.fournisseur?.nom || "-"}</TableCell>
                              <TableCell>{v.bio ? "Oui" : "-"}</TableCell>
                              <TableCell className="text-xs text-muted-foreground whitespace-nowrap">
                                {[
                                  libellePeriodeSemainesCourt(v.semaineRecolte, v.dureeRecolte) &&
                                    `Récolte ${libellePeriodeSemainesCourt(v.semaineRecolte, v.dureeRecolte)}`,
                                  libellePeriodeSemainesCourt(v.semaineFloraison, v.dureeFloraison) &&
                                    `Floraison ${libellePeriodeSemainesCourt(v.semaineFloraison, v.dureeFloraison)}`,
                                ]
                                  .filter(Boolean)
                                  .join(" · ") || "-"}
                              </TableCell>
                              <TableCell>
                                <button
                                  type="button"
                                  className="flex items-center gap-1.5 rounded px-1 py-0.5 hover:bg-slate-100"
                                  onClick={() => setAvisVariete(v)}
                                  title="Voir et donner un avis"
                                >
                                  {v.avisStats && v.avisStats.nbAvis > 0 ? (
                                    <>
                                      <StarRating value={v.avisStats.noteMoyenne ?? 0} size={14} />
                                      <span className="text-xs text-muted-foreground">
                                        ({v.avisStats.nbAvis})
                                      </span>
                                      {v.avisStats.badgeTerrain && (
                                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                                      )}
                                    </>
                                  ) : (
                                    <span className="flex items-center gap-1 text-xs text-muted-foreground">
                                      <MessageSquare className="h-3.5 w-3.5" /> Donner un avis
                                    </span>
                                  )}
                                </button>
                              </TableCell>
                              <TableCell>
                                <OrigineControls
                                  entree={v}
                                  nom={v.nom ?? v.id}
                                  currentUserId={currentUserId}
                                  proprietaireId={proprietaireId}
                                  actions={actions}
                                  showRemove={false}
                                  signalerRefType="VARIETE"
                                />
                              </TableCell>
                              <TableCell className="text-right">{formaterStockGrainesVariete(v.userStockGraines, v.userStockNbGraines)}</TableCell>
                              <TableCell className="text-right">{v.userStockPlants ?? "-"}</TableCell>
                              <TableCell className="text-right">
                                <div className="flex justify-end gap-1">
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    className="h-8 w-8 p-0 hover:bg-blue-100 hover:text-blue-600"
                                    onClick={() => openEditVariete(v)}
                                    title="Modifier"
                                  >
                                    <Pencil className="h-4 w-4" />
                                  </Button>
                                  {peutModifierCatalogue(v) && (
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      size="sm"
                                      className="h-8 w-8 p-0 hover:bg-red-100 hover:text-red-600"
                                      onClick={() => handleVarieteDelete(v)}
                                      title="Supprimer"
                                    >
                                      <Trash2 className="h-4 w-4" />
                                    </Button>
                                  )}
                                </div>
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                      </>
                    )}
                  </CardContent>
                </Card>
              </TabsContent>

              {/* PROMPT 23 — Onglet Associations */}
              <TabsContent value="associations">
                <AssociationsEspeceTab especeId={especeId} />
              </TabsContent>

              {/* PROMPT 23 — Onglet Bioagresseurs */}
              <TabsContent value="bioagresseurs">
                <BioagresseursEspeceTab especeId={especeId} />
              </TabsContent>
            </Tabs>

            {peutModifierEspece && (
              <div className="flex justify-end gap-4">
                <Link href="/maraichage/especes">
                  {/* Sans type, ce bouton serait celui de la touche Entrée : la saisie serait perdue. */}
                  <Button type="button" variant="outline">Annuler</Button>
                </Link>
                <Button type="submit" disabled={isSubmitting}>
                  <Save className="h-4 w-4 mr-2" />
                  {isSubmitting ? "Enregistrement..." : "Enregistrer"}
                </Button>
              </div>
            )}
          </form>
        </Form>

        {/* Dialog Variete */}
        <Dialog open={showVarieteDialog} onOpenChange={(open) => {
          setShowVarieteDialog(open)
          if (!open) resetVarieteForm()
        }}>
          <DialogContent className="max-w-lg">
            <DialogHeader>
              <DialogTitle>{editingVariete ? `Modifier : ${editingVariete.nom ?? editingVariete.id}` : "Nouvelle variété"}</DialogTitle>
            </DialogHeader>
            <form onSubmit={handleVarieteSubmit} className="space-y-4">
              <ListesNonLues listes={listes} />
              {/* Caractéristiques du catalogue : verrouillées (fieldset désactivé)
                  quand la variété n'est pas la mienne ; seuls mes stocks restent
                  saisissables plus bas. */}
              <fieldset disabled={catalogueVerrouille} className="contents">
              {(!editingVariete || (editingVariete.userId && !catalogueVerrouille)) && (
                <div>
                  <Label htmlFor="variete-nom">Nom de la variété *</Label>
                  <Input
                    id="variete-nom"
                    value={varieteForm.id}
                    onChange={(e) => setVarieteForm({ ...varieteForm, id: e.target.value })}
                    placeholder="Ex: Cœur de Bœuf"
                    required
                  />
                </div>
              )}

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <Label htmlFor="variete-fournisseur">Fournisseur</Label>
                  <SelectNatif
                    id="variete-fournisseur"
                    value={varieteForm.fournisseurId}
                    onChange={(e) => setVarieteForm({ ...varieteForm, fournisseurId: e.target.value })}
                  >
                    <option value="">Aucun</option>
                    {/* Fournisseur en place mais désactivé depuis : il reste lisible et se garde. */}
                    {editingVariete?.fournisseur && !fournisseurs.some((f) => f.id === editingVariete.fournisseur?.id) && (
                      <option value={editingVariete.fournisseur.id}>{editingVariete.fournisseur.nom}</option>
                    )}
                    {([["Mes fournisseurs", true], ["Catalogue Gleba", false]] as const).map(([titre, personnel]) => {
                      const groupe = fournisseurs.filter((f) => f.personnel === personnel)
                      if (groupe.length === 0 || (personnel && fournisseursPropresExclus)) return null
                      return <optgroup key={titre} label={titre}>{groupe.map((f) => <option key={f.id} value={f.id}>{f.nom}</option>)}</optgroup>
                    })}
                  </SelectNatif>
                </div>
                <div className="flex items-end pb-2">
                  <div className="flex items-center gap-2">
                    <Checkbox
                      id="variete-bio"
                      checked={varieteForm.bio}
                      onCheckedChange={(checked) => setVarieteForm({ ...varieteForm, bio: checked === true })}
                    />
                    <label htmlFor="variete-bio" className="text-sm">Bio</label>
                  </div>
                </div>
              </div>

              {/* Demande du 2026-10-07 : « semaine 27 + durée » n'était pas
                  reconnu comme une période de récolte. Début et fin en dates
                  lisibles ; stockage inchangé (semaine ISO + durée). */}
              <PeriodeSemainesField
                idPrefix="variete-recolte"
                label="Période de récolte"
                debut={varieteForm.semaineRecolte ? parseInt(varieteForm.semaineRecolte) : null}
                duree={varieteForm.dureeRecolte ? parseInt(varieteForm.dureeRecolte) : null}
                onChange={({ debut, duree }) =>
                  setVarieteForm({
                    ...varieteForm,
                    semaineRecolte: debut ? String(debut) : "",
                    dureeRecolte: duree ? String(duree) : "",
                  })
                }
                aide="Semaine de début puis semaine de fin ; la période peut passer par janvier."
              />
              {especeDuVerger && (
                <PeriodeSemainesField
                  idPrefix="variete-floraison"
                  label="Période de floraison"
                  debut={varieteForm.semaineFloraison ? parseInt(varieteForm.semaineFloraison) : null}
                  duree={varieteForm.dureeFloraison ? parseInt(varieteForm.dureeFloraison) : null}
                  onChange={({ debut, duree }) =>
                    setVarieteForm({
                      ...varieteForm,
                      semaineFloraison: debut ? String(debut) : "",
                      dureeFloraison: duree ? String(duree) : "",
                    })
                  }
                  aide="Sert à la pollinisation : deux variétés aux floraisons simultanées peuvent se polliniser."
                />
              )}

              </fieldset>

              <ChampsStockVariete
                valeurs={varieteForm}
                onChange={(champ, valeur) => setVarieteForm({ ...varieteForm, [champ]: valeur })}
                catalogueVerrouille={catalogueVerrouille}
                especeNom={especeNom}
                devise={devise}
              />

              <div>
                <Label>Description</Label>
                <Textarea
                  value={varieteForm.description}
                  onChange={(e) => setVarieteForm({ ...varieteForm, description: e.target.value })}
                  rows={2}
                  placeholder="Notes sur cette variété..."
                  disabled={catalogueVerrouille}
                />
              </div>

              <Button type="submit" className="w-full" disabled={isSavingVariete}>
                {isSavingVariete ? "Enregistrement..." : (editingVariete ? "Enregistrer" : "Ajouter")}
              </Button>
            </form>
          </DialogContent>
        </Dialog>

        {/* Avis communautaires sur une variété */}
        <AvisDialog
          refType="VARIETE"
          refId={avisVariete?.id ?? null}
          nom={avisVariete?.nom ?? avisVariete?.id}
          open={avisVariete !== null}
          onOpenChange={(open) => {
            if (!open) setAvisVariete(null)
          }}
          onSaved={() => {
            void reloadVarietes()
          }}
        />
      </main>
    </div>
  )
}
