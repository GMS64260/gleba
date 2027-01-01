"use client"

/**
 * Onglet Santé & Phyto du verger
 * - Observations santé (fiche santé longitudinale par arbre)
 * - Registre phytosanitaire
 * - Matrice pollinisation
 * Feature différenciante : aucun concurrent open-source ne propose ça
 */

import { lireJson, useChargement, useDernierChargeur } from "@/hooks/use-chargement"
import { useRouter } from "next/navigation"
import * as React from "react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { confirmDialog } from "@/lib/global-dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { SelectNatif } from "@/components/ui/select-natif"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Textarea } from "@/components/ui/textarea"
import {
  HeartPulse,
  Bug,
  Flower2,
  Plus,
  Trash2,
  Check,
  X,
  AlertTriangle,
  Shield,
  Leaf,
  Pencil,
} from "lucide-react"
import { useToast } from "@/hooks/use-toast"
import { usePeutEcrire } from "@/components/exploitation/ZoneSaisie"
import { EchecChargement } from "./EchecChargement"
import { TITRE_FICHE_MODIFIEE, avecVersionLigne, conflitDansDialogue } from "@/hooks/use-version-fiche"
import { ImageUploader } from "@/components/ui/image-uploader"
import { METHODES_TRAITEMENT, methodeExigeCertiphyto } from "@/lib/phyto/methodes"
import { estMethodeProduitPhytopharmaceutique } from "@/lib/tracabilite/conformite-observation-phyto"
import { WeatherFieldset, EMPTY_WEATHER, type WeatherData } from "@/components/phyto/WeatherFieldset"
import { EpiFieldset } from "@/components/phyto/EpiFieldset"
import { ZntFieldset } from "@/components/phyto/ZntFieldset"
import { ExportPhytoButton } from "@/components/phyto/ExportPhytoButton"
import { CuivreCounterCard } from "@/components/phyto/CuivreCounterCard"
import { formatNombre, todayLocalISO } from '@/lib/format-utils'
import { doitSignalerSansPollinisateur } from "@/lib/pollinisation"
import {
  AIDE_COMPATIBILITE_FLORAISON,
  compatibiliteFloraison,
  refusPollinisateurFloraison,
  type FloraisonVariete,
  LIBELLES_COMPATIBILITE,
  NIVEAUX_ASSOCIATION,
} from "@/lib/verger/compatibilite-floraison"
import { libellePeriodeSemaines, libellePeriodeSemainesCourt } from "@/lib/semaines-lisibles"
import type { LigneRegistreVerger, StatsRegistreVerger } from "@/lib/verger/registre-phyto-verger"
import { lienPlanificationTraitement, traitementPrevuSurLot } from "@/lib/verger/planifier-traitement"
import { lireNoterOuverture, requeteNoterSurLot, type TraitementRegistre } from "@/lib/verger/noter-sur-lot"
import { cibleDe, lireValeurCible, motifRefusEffectifSaisi, valeurCible, type LigneCiblee } from "@/lib/verger/cible"
import { ChampCible, lireLotsArbres, lotChoisi, NomCible, PrecisionLot, type LotArbresChoix } from "@/components/verger/ChoixCible"
import { updateDashboardSearchParams } from "@/lib/dashboard-navigation"
import { notesAvecOperateur } from "@/lib/tracabilite/projection-phyto"
import { MESSAGE_OBSERVATION_FUTURE, MESSAGE_TRAITEMENT_FUTUR } from "@/lib/interventions/date-realisee"
import { accepteTraitement, methodeAvecProduit, sansChampsSansObjet, traitementRetire } from "@/lib/tracabilite/champs-observation"
import { champObligatoireObservation } from "@/lib/tracabilite/conformite-observation-phyto"
import { observationAuRegistre } from "@/lib/tracabilite/historique-phyto"
import { DarField } from "@/components/phyto/DarField"
import { MotifRectificationField } from "@/components/phyto/MotifRectificationField"
import { ChampNombre } from "@/components/ui/champ-decimal"
import { lignesDe, lireListesDeChoix, useListesDeChoix } from "@/hooks/use-listes-de-choix"
import { ListesNonLues } from "@/components/ui/listes-non-lues"
import { jourCivilStocke, libelleJourCivil, jourAffiche } from "@/lib/jour-civil"
import { normalizeReferentielKey, normalizeVarieteName } from "@/lib/normalize"

interface Arbre {
  id: number
  nom: string
  type: string
  espece: string | null
}

interface Observation extends LigneCiblee {
  /** Version de fiche, renvoyée à la modification. */
  version?: number
  id: number
  arbreId: number | null
  lotArbresId: number | null
  date: string
  type: string
  symptome: string | null
  diagnostic: string | null
  gravite: string
  organe: string | null
  traitement: string | null
  methodeTraitement: string | null
  produit: string | null
  doseAppliquee: number | null
  uniteDose: string | null
  dar: number | null
  numAMM: string | null
  // QA cmsbu174l — la ZNT est exigée à la saisie et exportée, elle doit
  // aussi être visible dans le registre à l'écran.
  zntRespectee: boolean | null
  zntDistanceM: number | null
  // Surface traitée en ha (formulaire du registre Verger), corrigeable à l'édition.
  surfaceTraiteeHa?: number | null
  // Lus pour nommer ce qu'une correction de méthode retire.
  volumeBouillieLHa?: number | null
  volumeBouillieLTotal?: number | null
  certiphytoNum?: string | null
  resolu: boolean
  dateResolution: string | null
  notes: string | null
}

/** Traitement à noter sur un lot, demandé depuis une observation ou un autre onglet : ce qui est connu est repris. */
interface OuvertureTraitement extends TraitementRegistre { cible: string; type?: string; symptome?: string }

const traitementVierge = () => ({
  cible: "",
  effectifConcerne: null as string | null,
  // Traitement prévu dans Opérations que cet enregistrement remplace.
  operationPrevueId: "",
  // Son lot : la ligne ne la remplace que notée sur ce lot-là.
  prevueSur: "",
  date: todayLocalISO(),
  type: "maladie" as string,
  diagnostic: "",
  symptome: "",
  methodeTraitement: "chimique_conventionnel" as string,
  produit: "",
  numAMM: "",
  doseAppliquee: "",
  uniteDose: "",
  dar: "",
  traitement: "",
  gravite: "faible",
  notes: "",
  // Bloquant #1 - registre phyto réglementaire
  surfaceTraiteeHa: "",
  volumeBouillieLHa: "",
  volumeBouillieLTotal: "",
  certiphytoNum: "",
  parcelleId: "",
  operateurNom: "",
  zntDistanceM: "",
  zntRespectee: null as boolean | null,
})

/** Lots d'arbres du compte, ou `null` : illisibles, la saisie sur un arbre reste possible et l'écran le dit. */
async function chargerLots(): Promise<LotArbresChoix[] | null> {
  try { return await lireLotsArbres(await fetch("/api/arbres/lots")) } catch { return null }
}

/** Date à venir : le traitement d'un arbre se planifie dans Interventions, celui d'un lot dans Opérations. */
/** Sans Certiphyto, pas de champ Opérateur : le nom passe dans les notes, visible et corrigeable. Le registre l'y lit. */
const avecOperateurVisible = <T extends { methodeTraitement: string; notes: string; operateurNom: string }>(f: T): T =>
  methodeExigeCertiphyto(f.methodeTraitement) || !f.operateurNom.trim() ? f : { ...f, notes: notesAvecOperateur(f.notes, f.operateurNom) ?? "", operateurNom: "" }

function planifierTraitement(router: { push: (href: string) => void }, saisie: { cible: string; effectifConcerne: string | null } & Omit<Parameters<typeof lienPlanificationTraitement>[0], "arbreId">) {
  const lotId = lireValeurCible(saisie.cible)?.lotArbresId
  if (lotId == null) router.push(lienPlanificationTraitement({ ...saisie, arbreId: saisie.cible }))
  else updateDashboardSearchParams(requeteNoterSurLot(window.location.search, "operations", lotId, traitementPrevuSurLot(saisie)), "push")
}

interface PollinisationData {
  arbres: {
    id: number
    nom: string
    espece: string | null
    variete: string | null
    floraison: string | null
    groupePollinisation: string | null
    groupePollinisationEffectif?: string | null
    groupePollinisationSource?: "arbre" | "referentiel" | null
    // QA cmsoeyth0 — ploïdie du référentiel variétal : un triploïde a un
    // pollen stérile et ne peut pas servir de pollinisateur.
    ploidie?: string | null
    // QA 2026-10-19 — période de floraison saisie sur la variété (semaine ISO
    // de début + durée), résolue par le serveur ; prime sur `floraison`.
    periodeFloraison?: { debut: number; duree: number } | null
    // Id de la variété du référentiel désignée par l'arbre (résolue par le serveur).
    varieteId?: string | null
    autofertile: boolean
    pollinisateursCompat: {
      id: number
      arbrePollinisateur: { id: number; nom: string; espece: string | null; variete: string | null }
      /** Niveau et note enregistrés avec l'association. */
      compatibilite?: string | null
      notes?: string | null
      // QA cmvgee5s9 — motif quand les floraisons démentent l'association, sinon null.
      /** Ce qui dément l’association aujourd’hui (espèce, variété, ploïdie, floraison), ou null. */
      motifRevision?: string | null
    }[]
    // Associations que les floraisons ne démentent pas (calculé par le serveur).
    nombrePollinisateursValides?: number
  }[]
  alertes: { id: number; nom: string; espece: string | null; floraison: string | null; groupePollinisation: string | null }[]
  alertesAnemophiles?: { id: number; nom: string; espece: string | null; variete: string | null; raison: string }[]
  stats: { totalArbres: number; autofertiles: number; sansPollinisateur: number; anemophiles?: number; anemophilesSeuls?: number }
}

// Le mode anémophile est affiché séparément du pollinisateur compatible :
// le vent transporte le pollen, mais ne remplace pas une autre variété.
function estAnemophileEspece(espece: string | null | undefined): boolean {
  if (!espece) return false
  const esp = espece.toLowerCase()
  return (
    esp.includes("noyer") ||
    esp.includes("châtaignier") || esp.includes("chataignier") ||
    esp.includes("pistachier") ||
    esp.includes("olivier") ||
    esp.includes("noisetier")
  )
}

const TYPES_OBS = [
  { value: "maladie", label: "Maladie", color: "bg-red-100 text-red-700" },
  { value: "ravageur", label: "Ravageur", color: "bg-orange-100 text-orange-700" },
  { value: "carence", label: "Carence", color: "bg-yellow-100 text-yellow-700" },
  { value: "degat_climatique", label: "Dégât climatique", color: "bg-blue-100 text-blue-700" },
  { value: "observation_generale", label: "Observation", color: "bg-slate-100 text-slate-700" },
  { value: "vigueur", label: "Vigueur", color: "bg-green-100 text-green-700" },
]

/** Nom d'une observation, pour les boutons-icônes de sa ligne : « Maladie, Pommier du fond, 12/02/2026 ». */
const nomObservation = (obs: Observation) =>
  [
    TYPES_OBS.find((t) => t.value === obs.type)?.label ?? obs.type,
    cibleDe(obs).nom,
    jourAffiche(obs.date),
  ].join(", ")

/** Arbres portant l'une de ces observations : un lot compte pour ceux de ses arbres qui sont concernés. */
const arbresTouches = (observations: readonly Observation[]) => {
  const parCible = new Map<string, number>()
  for (const o of observations) {
    const { cle, effectif } = cibleDe(o)
    parCible.set(cle, Math.max(parCible.get(cle) ?? 0, effectif))
  }
  return [...parCible.values()].reduce((a, b) => a + b, 0)
}

const GRAVITES = [
  { value: "faible", label: "Faible", color: "bg-green-100 text-green-700" },
  { value: "moyenne", label: "Moyenne", color: "bg-yellow-100 text-yellow-700" },
  { value: "grave", label: "Grave", color: "bg-orange-100 text-orange-700" },
  { value: "critique", label: "Critique", color: "bg-red-100 text-red-700" },
]

const ORGANES = [
  { value: "feuilles", label: "Feuilles" },
  { value: "fruits", label: "Fruits" },
  { value: "branches", label: "Branches" },
  { value: "tronc", label: "Tronc" },
  { value: "racines", label: "Racines" },
  { value: "fleurs", label: "Fleurs" },
]

export function SanteTab() {
  const [onglet, setOnglet] = React.useState("observations")
  const [ouverture, setOuverture] = React.useState<OuvertureTraitement | null>(null)
  const noterTraitement = React.useCallback((o: OuvertureTraitement) => { setOuverture(o); setOnglet("phyto") }, [])
  // Venu d'Opérations, « ce formulaire pour ce lot » : lu une fois, puis retiré de l'adresse.
  React.useEffect(() => {
    const { valeur, requete, traitement } = lireNoterOuverture(window.location.search)
    if (requete === null) return
    updateDashboardSearchParams(requete, "replace")
    if (valeur) noterTraitement({ ...traitement, cible: valeur })
  }, [noterTraitement])
  return (
    <Tabs value={onglet} onValueChange={setOnglet} className="space-y-4">
      <TabsList className="flex-wrap h-auto gap-y-1">
        <TabsTrigger value="observations" className="flex items-center gap-1.5">
          <HeartPulse className="h-4 w-4" />
          Observations
        </TabsTrigger>
        <TabsTrigger value="phyto" className="flex items-center gap-1.5">
          <Shield className="h-4 w-4" />
          Registre phyto
        </TabsTrigger>
        <TabsTrigger value="pollinisation" className="flex items-center gap-1.5">
          <Flower2 className="h-4 w-4" />
          Pollinisation
        </TabsTrigger>
      </TabsList>

      <TabsContent value="observations">
        <ObservationsSubTab onTraiterLot={noterTraitement} />
      </TabsContent>
      <TabsContent value="phyto">
        <RegistrePhytoSubTab ouverture={ouverture} onOuverte={() => setOuverture(null)} />
      </TabsContent>
      <TabsContent value="pollinisation">
        <PollinisationSubTab />
      </TabsContent>
    </Tabs>
  )
}

// ============================================================
// Observations de santé
// ============================================================

function ObservationsSubTab({ onTraiterLot }: { onTraiterLot: (o: OuvertureTraitement) => void }) {
  const peutEcrire = usePeutEcrire()
  const router = useRouter()
  const { toast } = useToast()
  const [observations, setObservations] = React.useState<Observation[]>([])
  const [arbres, setArbres] = React.useState<Arbre[]>([])
  const [lots, setLots] = React.useState<LotArbresChoix[]>([])
  const [loading, setLoading] = React.useState(true)
  const [echec, setEchec] = React.useState(false)
  const [filterType, setFilterType] = React.useState("all")
  const [filterGravite, setFilterGravite] = React.useState("all")
  // QA Hélène 2026-05-15 — Bug #6 : le défaut "false" cachait les
  // observations résolues, créant l'incohérence "modale dit 1
  // observation liée / onglet affiche Aucune observation" (le _count
  // sur l'arbre prend tout, le filtre par défaut excluait les
  // résolues). On affiche "all" par défaut, l'utilisateur peut
  // toujours filtrer manuellement.
  const [filterResolu, setFilterResolu] = React.useState("all")
  const [showDialog, setShowDialog] = React.useState(false)
  const [editingObs, setEditingObs] = React.useState<Observation | null>(null)
  const [isSubmitting, setIsSubmitting] = React.useState(false)
  const defaultFormData = {
    /** Valeur de la liste : « 12 » pour un arbre, « lot-3 » pour un lot. */
    cible: "",
    /** Arbres du lot concernés ; `null` tant que l'on n'y a pas touché. */
    effectifConcerne: null as string | null,
    date: todayLocalISO(),
    // PROMPT 11 LOT D — Pas de défaut sur le type : forcer l'utilisateur à choisir
    // (audit A5 : "Observation" par défaut induisait en erreur).
    type: "",
    symptome: "",
    diagnostic: "",
    gravite: "faible",
    organe: "",
    traitement: "",
    methodeTraitement: "",
    produit: "",
    doseAppliquee: "",
    uniteDose: "",
    dar: "",
    motif: "",
    numAMM: "",
    notes: "",
    // PROMPT 11 LOT D — Enrichissement PBI
    stadeBBCH: "",
    pctOrganesTouches: "",
    photoUrl: "",
  }
  const [formData, setFormData] = React.useState(defaultFormData)
  const [ciblesNonLues, setCiblesNonLues] = React.useState<string[]>([])
  const rectificationPhyto = editingObs !== null && observationAuRegistre(editingObs)
  // Changer le type ou la méthode d'un traitement enregistré lui retire des données : on les nomme avant.
  const retire = editingObs && rectificationPhyto ? traitementRetire(editingObs, formData) : null
  const lot = lotChoisi(lots, formData.cible)
  const dejaNote = editingObs && valeurCible(editingObs) === formData.cible ? editingObs.effectifConcerne : null
  const dateEnregistree = editingObs ? jourCivilStocke(editingObs.date) : null
  const dateAVenir = formData.date > todayLocalISO() && formData.date !== dateEnregistree
  // Une ancienne date à venir reste corrigeable sur le reste : le navigateur ne doit pas la refuser.
  const dateMax = dateEnregistree && dateEnregistree > todayLocalISO() ? dateEnregistree : todayLocalISO()

  // Seule la dernière demande range sa réponse : la réponse en retard d'un
  // filtre précédent (« Critique ») remplaçait la liste du filtre affiché.
  const charger = React.useCallback(async (estActuelle: () => boolean) => {
    setLoading(true)
    try {
      const params = new URLSearchParams()
      if (filterType !== "all") params.set("type", filterType)
      if (filterGravite !== "all") params.set("gravite", filterGravite)
      if (filterResolu !== "all") params.set("resolu", filterResolu)

      const [obsRes, arbresRes, lotsLus] = await Promise.all([
        fetch(`/api/arbres/observations?${params}`),
        fetch("/api/arbres"),
        chargerLots(),
      ])
      const observationsLues = obsRes.ok ? await obsRes.json() : null
      const arbresLus = arbresRes.ok ? await arbresRes.json() : null
      if (!estActuelle()) return
      setEchec(!observationsLues)
      if (observationsLues) setObservations(observationsLues)
      if (arbresLus) setArbres(arbresLus)
      if (lotsLus) setLots(lotsLus)
      setCiblesNonLues([...(arbresLus ? [] : ["arbres"]), ...(lotsLus ? [] : ["lots d’arbres"])])
    } catch {
      if (estActuelle()) setEchec(true)
    } finally {
      if (estActuelle()) setLoading(false)
    }
  }, [filterType, filterGravite, filterResolu])
  const fetchData = useDernierChargeur(charger)

  React.useEffect(() => {
    void fetchData()
  }, [fetchData, charger])

  const openEdit = (obs: Observation) => {
    setEditingObs(obs)
    setFormData({
      cible: valeurCible(obs),
      effectifConcerne: obs.effectifConcerne?.toString() ?? null,
      date: jourCivilStocke(obs.date) ?? "",
      type: obs.type,
      symptome: obs.symptome || "",
      diagnostic: obs.diagnostic || "",
      gravite: obs.gravite,
      organe: obs.organe || "",
      traitement: obs.traitement || "",
      methodeTraitement: obs.methodeTraitement || "",
      produit: obs.produit || "",
      doseAppliquee: obs.doseAppliquee?.toString() || "",
      uniteDose: obs.uniteDose || "",
      dar: obs.dar?.toString() || "",
      motif: "",
      numAMM: obs.numAMM || "",
      notes: obs.notes || "",
      stadeBBCH: (obs as Observation & { stadeBBCH?: string | null }).stadeBBCH || "",
      pctOrganesTouches:
        (obs as Observation & { pctOrganesTouches?: number | null }).pctOrganesTouches?.toString() || "",
      photoUrl: (obs as Observation & { photoUrl?: string | null }).photoUrl || "",
    })
    setShowDialog(true)
  }

  // PROMPT 11 LOT D — Bouton "Déclencher un traitement" : ouvre la page
  // Interventions pré-remplie depuis cette observation.
  // Un lot n'y a pas de place : son traitement se note au registre du verger.
  const triggerTraitement = (obs: Observation) => {
    if (obs.lotArbresId != null) {
      onTraiterLot({
        cible: valeurCible(obs), effectifConcerne: obs.effectifConcerne?.toString(), type: obs.type, diagnostic: obs.diagnostic ?? "", symptome: obs.symptome ?? "",
        notes: `Suite à l’observation du ${libelleJour(jourCivilStocke(obs.date) ?? obs.date)}`,
      })
      return
    }
    const params = new URLSearchParams({
      type: "traitement_phyto",
      arbreId: String(obs.arbreId),
      cible: obs.diagnostic || obs.symptome || "",
      justification: `Observation #${obs.id} — ${obs.diagnostic || obs.symptome || obs.type}`,
      observationLieeId: String(obs.id),
    })
    // Navigation dans l'application, pas un chargement complet : après un
    // rechargement, la vérification d'accès remonte la page, qui a déjà retiré
    // `prefill` de l'adresse, et le formulaire ne s'ouvrait pas (équipe debug, D296).
    router.push(`/interventions?prefill=${encodeURIComponent(params.toString())}`)
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (isSubmitting) return
    if (rectificationPhyto && !formData.motif.trim()) {
      toast({ title: "Renseignez le motif de la rectification", variant: "destructive" })
      return
    }
    // Famille C — au lieu d'un bouton grisé muet (perçu comme « ça bloque »),
    // on valide explicitement les champs requis avec un message clair.
    const cible = lireValeurCible(formData.cible)
    if (!cible) {
      toast({ title: lots.length > 0 ? "Sélectionnez un arbre ou un lot" : "Sélectionnez un arbre", variant: "destructive" })
      return
    }
    const refusEffectif = lot ? motifRefusEffectifSaisi(formData.effectifConcerne, lot.effectif, dejaNote) : null
    if (refusEffectif) {
      toast({ title: "Arbres concernés à corriger", description: refusEffectif, variant: "destructive" })
      return
    }
    // PROMPT 11 LOT D — Le type est désormais obligatoire (plus de défaut).
    if (!formData.type) {
      toast({ title: "Choisissez un type d'observation", variant: "destructive" })
      return
    }
    if (dateAVenir) {
      document.getElementById("sante-date")?.focus()
      return
    }
    setIsSubmitting(true)
    try {
      const url = editingObs
        ? `/api/arbres/observations/${editingObs.id}`
        : "/api/arbres/observations"
      const res = await fetch(url, {
        method: editingObs ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(avecVersionLigne({
          ...sansChampsSansObjet({
            ...formData,
            cible: undefined,
            ...cible,
            effectifConcerne: cible.lotArbresId != null ? formData.effectifConcerne : null,
            doseAppliquee: formData.doseAppliquee || null,
            dar: formData.dar.trim() === "" ? null : Number(formData.dar),
          }, formData, editingObs),
          // Champ masqué pour ce type : il ne part pas, sauf s'il était déjà enregistré ainsi.
          traitement: accepteTraitement(formData.type) || editingObs?.type === formData.type ? formData.traitement : null,
          motif: rectificationPhyto ? formData.motif.trim() : undefined,
          stadeBBCH: formData.stadeBBCH || null,
          pctOrganesTouches: formData.pctOrganesTouches ? parseInt(formData.pctOrganesTouches) : null,
          photoUrl: formData.photoUrl || null,
        }, editingObs)),
      })
      if (res.ok) {
        setShowDialog(false)
        setEditingObs(null)
        setFormData(defaultFormData)
        toast({ title: editingObs ? "Observation modifiée" : "Observation enregistrée" })
        fetchData()
      } else {
        const conflit = await conflitDansDialogue(res, editingObs)
        if (conflit) {
          setEditingObs(conflit.ligne)
          toast({ title: TITRE_FICHE_MODIFIEE, description: conflit.message, variant: "destructive" })
          return
        }
        const data = await res.json().catch(() => ({}))
        toast({ title: "Échec de l'enregistrement", description: data.error || `Erreur ${res.status}`, variant: "destructive" })
      }
    } catch {
      toast({ title: "Erreur", variant: "destructive" })
    } finally {
      setIsSubmitting(false)
    }
  }

  const toggleResolu = async (obs: Observation) => {
    try {
      const res = await fetch(`/api/arbres/observations/${obs.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ resolu: !obs.resolu }),
      })
      if (res.ok) {
        toast({ title: obs.resolu ? "Marqué non résolu" : "Marqué résolu" })
        fetchData()
      } else {
        const data = await res.json().catch(() => ({}))
        toast({ title: "Échec de la mise à jour", description: data.error || `Erreur ${res.status}`, variant: "destructive" })
      }
    } catch {
      toast({ title: "Erreur", variant: "destructive" })
    }
  }

  const handleDelete = async (id: number) => {
    const obs = observations.find((o) => o.id === id)
    const tacheRemplacee = obs?.lotArbresId != null && obs.produit
      ? " Si ce traitement était prévu dans Opérations, il n’y revient pas : planifiez-le de nouveau s’il reste à faire." : ""
    if (!(await confirmDialog(`Supprimer cette observation ?${tacheRemplacee}`))) return
    try {
      const res = await fetch(`/api/arbres/observations/${id}`, { method: "DELETE" })
      if (res.ok) {
        toast({ title: "Observation supprimée" })
        fetchData()
      } else {
        const data = await res.json().catch(() => ({}))
        toast({ title: "Échec de la suppression", description: data.error || `Erreur ${res.status}`, variant: "destructive" })
      }
    } catch {
      toast({ title: "Erreur", variant: "destructive" })
    }
  }

  // Un lot clos garde ses observations dans la liste, mais n'appelle plus aucun suivi.
  const suivies = observations.filter((o) => !o.resolu && !o.lotArbres?.closLe)
  const nonResolues = suivies.length
  const critiques = suivies.filter((o) => o.gravite === "critique").length

  return (
    <div className="space-y-4">
      {/* Stats */}
      <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardContent className="pt-4">
            <p className="text-sm text-muted-foreground">Total observations</p>
            <p className="text-2xl font-bold">{observations.length}</p>
          </CardContent>
        </Card>
        <Card className={nonResolues > 0 ? "border-orange-200" : ""}>
          <CardContent className="pt-4">
            <p className="text-sm text-muted-foreground flex items-center gap-1">
              <AlertTriangle className="h-3 w-3 text-orange-500" />
              Non résolues
            </p>
            <p className="text-2xl font-bold text-orange-600">{nonResolues}</p>
          </CardContent>
        </Card>
        <Card className={critiques > 0 ? "border-red-200" : ""}>
          <CardContent className="pt-4">
            <p className="text-sm text-muted-foreground flex items-center gap-1">
              <Bug className="h-3 w-3 text-red-500" />
              Critiques
            </p>
            <p className="text-2xl font-bold text-red-600">{critiques}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-4">
            <p className="text-sm text-muted-foreground">Arbres touchés</p>
            <p className="text-2xl font-bold">
              {formatNombre(arbresTouches(suivies), 0)}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Filtres + bouton */}
      <div className="flex flex-wrap items-center gap-2">
        <Select value={filterType} onValueChange={setFilterType}>
          <SelectTrigger className="w-[160px]"><SelectValue placeholder="Type" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Tous types</SelectItem>
            {TYPES_OBS.map((t) => (
              <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={filterGravite} onValueChange={setFilterGravite}>
          <SelectTrigger className="w-[140px]"><SelectValue placeholder="Gravité" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Toutes</SelectItem>
            {GRAVITES.map((g) => (
              <SelectItem key={g.value} value={g.value}>{g.label}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={filterResolu} onValueChange={setFilterResolu}>
          <SelectTrigger className="w-[140px]"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Tout</SelectItem>
            <SelectItem value="false">Non résolu</SelectItem>
            <SelectItem value="true">Résolu</SelectItem>
          </SelectContent>
        </Select>
        <div className="flex-1" />
        <Button onClick={() => { setEditingObs(null); setFormData(defaultFormData); setShowDialog(true) }} size="sm" className="bg-lime-600 hover:bg-lime-700">
          <Plus className="h-4 w-4 mr-1" />
          Observation
        </Button>
      </div>

      {/* Table */}
      <Card>
        <CardContent className="p-0">
          {loading ? (
            <p className="p-8 text-muted-foreground">Chargement...</p>
          ) : echec ? (
            <EchecChargement message="Les observations n’ont pas pu être chargées." onReessayer={() => void fetchData()} />
          ) : observations.length === 0 ? (
            <div className="p-8 text-center text-muted-foreground">
              <HeartPulse className="h-8 w-8 mx-auto mb-2 opacity-50" />
              <p>{[filterType, filterGravite, filterResolu].some((f) => f !== "all") ? "Aucune observation pour ces filtres" : "Aucune observation"}</p>
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>{lots.length > 0 ? "Arbre ou lot" : "Arbre"}</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Diagnostic</TableHead>
                  <TableHead>Gravité</TableHead>
                  <TableHead>Organe</TableHead>
                  <TableHead>Résolu</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {observations.map((obs) => {
                  const typeConfig = TYPES_OBS.find((t) => t.value === obs.type)
                  const graviteConfig = GRAVITES.find((g) => g.value === obs.gravite)
                  return (
                    <TableRow key={obs.id} className={obs.gravite === "critique" && !obs.resolu ? "bg-red-50" : ""}>
                      <TableCell className="text-sm">{jourAffiche(obs.date)}</TableCell>
                      <TableCell className="font-medium"><NomCible ligne={obs} /></TableCell>
                      <TableCell>
                        <Badge className={typeConfig?.color || ""}>{typeConfig?.label || obs.type}</Badge>
                      </TableCell>
                      <TableCell className="text-sm">{obs.diagnostic || obs.symptome || "-"}</TableCell>
                      <TableCell>
                        <Badge className={graviteConfig?.color || ""}>{graviteConfig?.label || obs.gravite}</Badge>
                      </TableCell>
                      <TableCell className="capitalize text-sm">{obs.organe || "-"}</TableCell>
                      <TableCell>
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={!peutEcrire}
                          onClick={() => toggleResolu(obs)}
                          aria-pressed={obs.resolu}
                          aria-label={`Résolu : ${nomObservation(obs)}`}
                          title={obs.resolu ? "Rouvrir cette observation" : "Marquer comme résolu"}
                          className={obs.resolu ? "text-green-600" : "text-slate-400"}
                        >
                          {obs.resolu ? <Check className="h-4 w-4" /> : <X className="h-4 w-4" />}
                        </Button>
                      </TableCell>
                      <TableCell className="text-right space-x-1">
                        {/* PROMPT 11 LOT D — Déclencher un traitement depuis cette observation */}
                        {(obs.type === "maladie" || obs.type === "ravageur") && !obs.resolu && (
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={!peutEcrire}
                            onClick={() => triggerTraitement(obs)}
                            title="Déclencher un traitement phyto pré-rempli"
                            aria-label={`Traiter : ${nomObservation(obs)}`}
                          >
                            <Shield className="h-4 w-4 text-orange-600" />
                          </Button>
                        )}
                        <Button variant="ghost" size="sm" onClick={() => openEdit(obs)} aria-label={`Modifier : ${nomObservation(obs)}`}>
                          <Pencil className="h-4 w-4 text-lime-600" />
                        </Button>
                        <Button variant="ghost" size="sm" disabled={!peutEcrire} onClick={() => handleDelete(obs.id)} aria-label={`Supprimer : ${nomObservation(obs)}`}>
                          <Trash2 className="h-4 w-4 text-red-500" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* Dialog */}
      <Dialog open={showDialog} onOpenChange={(open) => { setShowDialog(open); if (!open) setEditingObs(null) }}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{editingObs ? "Modifier l'observation" : "Nouvelle observation de santé"}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div className="col-span-2 empty:hidden"><ListesNonLues listes={{ nonLues: ciblesNonLues, enCours: loading, reessayer: () => void fetchData() }} suite="" /></div>
              <ChampCible id="observation-arbre" arbres={arbres} lots={lots} valeur={formData.cible}
                onChange={(cible) => setFormData((courant) => ({ ...courant, cible, effectifConcerne: null }))}
                enregistree={editingObs && { valeur: valeurCible(editingObs), ligne: editingObs }} />
              <div>
                <Label htmlFor="sante-date">Date</Label>
                <Input id="sante-date" type="date"
                  required max={dateMax} value={formData.date} onChange={(e) => setFormData({ ...formData, date: e.target.value })}
                  aria-invalid={dateAVenir || undefined} aria-describedby={dateAVenir ? "sante-date-erreur" : undefined} />
                {dateAVenir && (
                  <DateAVenir id="sante-date-erreur" surLot={lot !== undefined} traitement={accepteTraitement(formData.type) && Boolean(formData.methodeTraitement || formData.traitement.trim())}
                    onPlanifier={formData.cible ? () => planifierTraitement(router, formData) : null} />
                )}
              </div>
            </div>
            {lot && (
              <PrecisionLot lot={lot} valeur={formData.effectifConcerne} dejaNote={dejaNote} onChange={(effectifConcerne) => setFormData((courant) => ({ ...courant, effectifConcerne }))}
                aide="Arbres du lot où vous l’avez constaté." />
            )}
            <div className="grid grid-cols-3 gap-4">
              <div>
                <Label htmlFor="observation-type">Type <span className="text-red-500">*</span></Label>
                {/* Même motif que l'arbre (cmv2r1kjv) : le type, obligatoire,
                    passe en <select> natif pour ne plus retomber sur le
                    placeholder quand le choix n'atteint pas onValueChange. */}
                <SelectNatif
                  id="observation-type"
                  name="type"
                  value={formData.type}
                  onChange={(e) => {
                    const type = e.target.value
                    setFormData((courant) => ({ ...courant, type }))
                  }}
                  className={!formData.type ? "border-amber-400" : ""}
                >
                  <option value="" disabled>— Choisir un type —</option>
                  {/* Un type hors liste (observation ancienne) reste affiché tel quel. */}
                  {formData.type && !TYPES_OBS.some((t) => t.value === formData.type) && (
                    <option value={formData.type}>{formData.type}</option>
                  )}
                  {TYPES_OBS.map((t) => (
                    <option key={t.value} value={t.value}>{t.label}</option>
                  ))}
                </SelectNatif>
              </div>
              <div>
                <Label htmlFor="sante-gravite">Gravité</Label>
                <Select value={formData.gravite} onValueChange={(v) => setFormData({ ...formData, gravite: v })}>
                  <SelectTrigger id="sante-gravite"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {GRAVITES.map((g) => (
                      <SelectItem key={g.value} value={g.value}>{g.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label htmlFor="sante-organe">Organe</Label>
                <Select value={formData.organe} onValueChange={(v) => setFormData({ ...formData, organe: v })}>
                  <SelectTrigger id="sante-organe"><SelectValue placeholder="— Choisir un organe (optionnel) —" /></SelectTrigger>
                  <SelectContent>
                    {ORGANES.map((o) => (
                      <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            {/* PROMPT 11 LOT D — Champs PBI (Production Bio Intégrée) */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <Label htmlFor="sante-stade-phenologique">Stade phénologique (BBCH)</Label>
                <Select value={formData.stadeBBCH} onValueChange={(v) => setFormData({ ...formData, stadeBBCH: v })}>
                  <SelectTrigger id="sante-stade-phenologique"><SelectValue placeholder="—" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="BBCH 00 - Dormance">BBCH 00 — Dormance</SelectItem>
                    <SelectItem value="BBCH 03 - Gonflement bourgeons">BBCH 03 — Gonflement bourgeons</SelectItem>
                    <SelectItem value="BBCH 10 - Débourrement">BBCH 10 — Débourrement</SelectItem>
                    <SelectItem value="BBCH 51 - Boutons floraux visibles">BBCH 51 — Boutons floraux visibles</SelectItem>
                    <SelectItem value="BBCH 65 - Pleine floraison">BBCH 65 — Pleine floraison</SelectItem>
                    <SelectItem value="BBCH 69 - Nouaison">BBCH 69 — Nouaison</SelectItem>
                    <SelectItem value="BBCH 75 - Grossissement fruit">BBCH 75 — Grossissement fruit</SelectItem>
                    {/* QA cmswu8thr — « Véraison » est un terme viticole :
                        libellé générique fruitiers (pommier, poirier…). */}
                    <SelectItem value="BBCH 81 - Début de maturation">BBCH 81 — Début de maturation</SelectItem>
                    <SelectItem value="BBCH 89 - Maturité">BBCH 89 — Maturité</SelectItem>
                    <SelectItem value="BBCH 93 - Sénescence">BBCH 93 — Sénescence</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label htmlFor="sante-organes-touches">% organes touchés ({formData.pctOrganesTouches || 0}%)</Label>
                <input
                  id="sante-organes-touches"
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={formData.pctOrganesTouches || 0}
                  onChange={(e) => setFormData({ ...formData, pctOrganesTouches: e.target.value })}
                  className="w-full mt-2 accent-orange-500"
                />
              </div>
              <div>
                <p className="text-sm font-medium">Photo</p>
                <ImageUploader
                  value={formData.photoUrl}
                  onChange={(url) => setFormData({ ...formData, photoUrl: url || "" })}
                  placeholder="Glisser une photo de l'organe touché"
                  heightClass="h-32"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label htmlFor="sante-symptomes">Symptômes</Label>
                <Input id="sante-symptomes" value={formData.symptome} onChange={(e) => setFormData({ ...formData, symptome: e.target.value })} placeholder="Ex: Taches brunes sur feuilles" />
              </div>
              <div>
                <Label htmlFor="sante-diagnostic">Diagnostic</Label>
                <Input id="sante-diagnostic" value={formData.diagnostic} onChange={(e) => setFormData({ ...formData, diagnostic: e.target.value })} placeholder="Ex: Tavelure" />
              </div>
            </div>

            {/* Section traitement (affichée si type maladie/ravageur) */}
            {(formData.type === "maladie" || formData.type === "ravageur") && (
              <Card className="border-dashed">
                <CardHeader className="pb-2 pt-3">
                  <CardTitle className="text-sm flex items-center gap-2">
                    <Shield className="h-4 w-4" />
                    Traitement appliqué
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <Label htmlFor="sante-methode">Méthode</Label>
                      {/* Les méthodes chimiques exigent les champs réglementaires
                          (arrêté du 4 mai 2017 modifié) absents de ce dialog : elles se
                          saisissent dans le Registre phyto, sinon l'API renvoie
                          systématiquement un 400. */}
                      <Select value={formData.methodeTraitement} onValueChange={(v) => setFormData({ ...formData, methodeTraitement: v })}>
                        <SelectTrigger id="sante-methode"><SelectValue placeholder="Choisir la méthode" /></SelectTrigger>
                        <SelectContent>
                          {METHODES_TRAITEMENT.filter(
                            (m) => !methodeExigeCertiphyto(m.slug) || m.slug === formData.methodeTraitement
                          ).map((m) => (
                            <SelectItem key={m.slug} value={m.slug}>{m.label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <p className="text-xs text-muted-foreground mt-1">
                        Traitement chimique ? Saisissez-le dans l&apos;onglet Registre phyto
                        (champs réglementaires obligatoires).
                      </p>
                    </div>
                    <div>
                      <Label htmlFor="sante-action-realisee">Action réalisée</Label>
                      <Input id="sante-action-realisee" value={formData.traitement} onChange={(e) => setFormData({ ...formData, traitement: e.target.value })} placeholder="Ex: Pulvérisation, taille sanitaire, piège..." />
                    </div>
                  </div>
                  {/* Champs produit/dose visibles pour toute méthode impliquant un
                      produit (chimique conventionnel/cuivré, biocontrôle, purin).
                      Pas pour mécanique/manuel ni prophylaxie. */}
                  {methodeAvecProduit(formData.methodeTraitement) && (
                    <>
                      <div className="grid grid-cols-2 gap-4">
                        <div>
                          <Label htmlFor="sante-produit">Produit</Label>
                          <Input id="sante-produit" value={formData.produit} onChange={(e) => setFormData({ ...formData, produit: e.target.value })} placeholder="Nom commercial" />
                        </div>
                        {/* Biocontrôle sous AMM : l'AMM figure au registre (arrêté du
                            24 décembre 2025, annexe I) sans bloquer la saisie. */}
                        {estMethodeProduitPhytopharmaceutique(formData.methodeTraitement) && (
                          <div>
                            <Label htmlFor="sante-n-amm">
                              N° AMM{" "}
                              {methodeExigeCertiphyto(formData.methodeTraitement) && <span className="text-red-600">*</span>}
                            </Label>
                            <Input id="sante-n-amm"
                              value={formData.numAMM}
                              onChange={(e) => setFormData({ ...formData, numAMM: e.target.value })}
                              placeholder="Ex: 2210548"
                              required={methodeExigeCertiphyto(formData.methodeTraitement)}
                            />
                          </div>
                        )}
                      </div>
                      <div className="grid grid-cols-3 gap-4">
                        <div>
                          <Label htmlFor="sante-dose">Dose</Label>
                          <ChampNombre id="sante-dose" step="0.01" value={formData.doseAppliquee} onChange={(e) => setFormData({ ...formData, doseAppliquee: e.target.value })} />
                        </div>
                        <div>
                          <Label htmlFor="sante-unite">Unité</Label>
                          <Select value={formData.uniteDose} onValueChange={(v) => setFormData({ ...formData, uniteDose: v })}>
                            <SelectTrigger id="sante-unite"><SelectValue placeholder="Choisir" /></SelectTrigger>
                            <SelectContent>
                              <SelectItem value="L/ha">L/ha</SelectItem>
                              <SelectItem value="kg/ha">kg/ha</SelectItem>
                              <SelectItem value="g/L">g/L</SelectItem>
                              <SelectItem value="mL/L">mL/L</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                        <DarField value={formData.dar} onChange={(dar) => setFormData({ ...formData, dar })} />
                      </div>
                    </>
                  )}
                </CardContent>
              </Card>
            )}

            <div>
              <Label htmlFor="sante-notes">Notes</Label>
              <Textarea id="sante-notes" value={formData.notes} onChange={(e) => setFormData({ ...formData, notes: e.target.value })} rows={2} />
            </div>
            {retire && <TraitementRetire detail={retire} quitteRegistre={!observationAuRegistre({ ...sansChampsSansObjet({ methodeTraitement: formData.methodeTraitement || null, produit: formData.produit || null, numAMM: formData.numAMM || null }, formData, editingObs) })} />}
            {rectificationPhyto && (
              <MotifRectificationField value={formData.motif} onChange={(motif) => setFormData({ ...formData, motif })} />
            )}
            <Button type="submit" className="w-full" disabled={isSubmitting}>
              {isSubmitting ? "Enregistrement..." : (editingObs ? "Enregistrer les modifications" : "Enregistrer l'observation")}
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}

// ============================================================
// Registre phytosanitaire
// ============================================================

const FAMILLES_REGISTRE = [
  { cle: "chimique", libelle: "Chimiques", Icone: Shield, icone: "text-amber-500", nombre: "", bordure: "border-amber-200" },
  { cle: "biologique", libelle: "Biologiques", Icone: Leaf, icone: "text-emerald-500", nombre: "text-emerald-600", bordure: "border-emerald-200" },
  { cle: "mecanique", libelle: "Mécaniques", Icone: Leaf, icone: "text-blue-500", nombre: "text-blue-600", bordure: "border-blue-200" },
  { cle: "autre", libelle: "Autres, méthode non précisée", Icone: Shield, icone: "text-slate-500", nombre: "text-slate-700", bordure: "border-slate-200" },
] as const
const ORIGINES_REGISTRE = { observation_sante: "Observation", operation_arbre: "Opérations", intervention: "Interventions" } as const
const libelleJour = (jour: string) => libelleJourCivil(jour, { day: "2-digit", month: "2-digit", year: "numeric" }) ?? "-"

/** Case vide du registre : « Manquant » si la règle l'exige, tiret sinon. */
function Absent({ manque, libelle = "Manquant" }: { manque: boolean; libelle?: string }) {
  return manque ? <Badge variant="destructive" className="text-xs">{libelle}</Badge> : <span className="text-xs text-muted-foreground">—</span>
}

/** Date à venir refusée : un fait se date d'aujourd'hui au plus tard, un traitement prévu se planifie. */
function DateAVenir({ id, traitement, surLot, dejaPrevu = false, onPlanifier }: { id: string; traitement: boolean; surLot: boolean; dejaPrevu?: boolean; onPlanifier: (() => void) | null }) {
  if (dejaPrevu) return (
    <p id={id} role="alert" className="mt-1.5 text-sm text-red-700">
      Un traitement fait se date au plus tard aujourd’hui. Celui-ci est déjà prévu dans Opérations : fermez ce formulaire, il y reste.
    </p>
  )
  return (
    <div id={id} role="alert" className="mt-1.5 space-y-2 text-sm text-red-700">
      <p>{!traitement ? MESSAGE_OBSERVATION_FUTURE : surLot ? MESSAGE_TRAITEMENT_FUTUR.replace("Interventions", "Opérations") : MESSAGE_TRAITEMENT_FUTUR}</p>
      {traitement && (onPlanifier
        ? <Button type="button" variant="outline" size="sm" className="h-auto min-h-11 whitespace-normal" onClick={onPlanifier}>Planifier dans {surLot ? "Opérations" : "Interventions"} avec cette saisie</Button>
        : <p>Choisissez d’abord l’arbre ou le lot pour le planifier avec cette saisie.</p>)}
    </div>
  )
}

/** Correction qui retire des données d'un traitement déjà enregistré. */
function TraitementRetire({ detail, quitteRegistre }: { detail: string; quitteRegistre: boolean }) {
  return (
    <p role="status" className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
      {quitteRegistre ? "Cette correction retire le traitement du registre phyto général" : "Cette correction retire du traitement enregistré"} : {detail}.
      L’état actuel reste dans l’historique des rectifications, avec votre motif.
    </p>
  )
}

interface PageRegistre {
  lignes: (LigneRegistreVerger & { observation: Observation | null })[]
  page: number
  pages: number
  nombre: number
  stats: StatsRegistreVerger
}

const estObservation = (ligne: PageRegistre["lignes"][number]): ligne is PageRegistre["lignes"][number] & { observation: Observation } => ligne.observation !== null

function RegistrePhytoSubTab({ ouverture, onOuverte }: { ouverture: OuvertureTraitement | null; onOuverte: () => void }) {
  const { toast } = useToast()
  const router = useRouter()
  const peutEcrire = usePeutEcrire()
  const [page, setPage] = React.useState(1)
  const url = `/api/verger/registre-phyto?page=${page}`
  const { donnees, erreur, enChargement, recharger } = useChargement(url, (signal) => lireJson<PageRegistre>(url, signal))
  const [arbres, setArbres] = React.useState<Arbre[]>([])
  const [lots, setLots] = React.useState<LotArbresChoix[]>([])
  const [editingObs, setEditingObs] = React.useState<Observation | null>(null)
  const [showEditDialog, setShowEditDialog] = React.useState(false)
  const [showAddDialog, setShowAddDialog] = React.useState(false)
  // Anti double-submit : un seul dialog (ajout OU édition) est ouvert à la fois,
  // un flag commun au sous-composant suffit.
  const [isSubmitting, setIsSubmitting] = React.useState(false)
  const [editForm, setEditForm] = React.useState({
    produit: "",
    numAMM: "",
    doseAppliquee: "",
    uniteDose: "",
    dar: "",
    motif: "",
    // Revue cmvgeltj1 — une ligne « Non conforme » faute de surface doit
    // pouvoir être corrigée ici (le PUT l'accepte).
    surfaceTraiteeHa: "",
    traitement: "",
    methodeTraitement: "",
  })
  const retire = editingObs ? traitementRetire(editingObs, { type: editingObs.type, methodeTraitement: editForm.methodeTraitement }) : null
  // DEV3 #1 — Champs réglementaires (arrêté du 4 mai 2017 modifié)
  const [addForm, setAddForm] = React.useState(traitementVierge)

  // QA cmsqn4u8n — « Volume bouillie (L total) » promettait un calcul
  // automatique (« auto si surface × L/ha ») qui n'existait pas : le champ
  // restait vide et le total n'atteignait jamais le registre. On le dérive à
  // chaque saisie de la surface ou du L/ha, sauf si l'utilisateur a saisi son
  // propre total (sa valeur prime alors, on ne l'écrase pas).
  const bouillieSaisieManuellement = React.useRef(false)
  const totalBouillie = (f: { surfaceTraiteeHa?: string; volumeBouillieLHa?: string }): string | null => {
    const surface = parseFloat(f.surfaceTraiteeHa ?? ""), lha = parseFloat(f.volumeBouillieLHa ?? "")
    return surface > 0 && lha > 0 && Number.isFinite(surface * lha) ? String(Math.round(surface * lha * 10) / 10) : null
  }
  const majBouillie = <T extends { surfaceTraiteeHa: string; volumeBouillieLHa: string; volumeBouillieLTotal: string }>(f: T): T => {
    if (bouillieSaisieManuellement.current) return f
    const total = totalBouillie(f)
    return total === null ? f : { ...f, volumeBouillieLTotal: total }
  }
  const dateAVenir = addForm.date > todayLocalISO()
  const [addWeather, setAddWeather] = React.useState<WeatherData>(EMPTY_WEATHER)
  const [addEpi, setAddEpi] = React.useState<string[]>([])
  const [parcelles, setParcelles] = React.useState<{ id: string; nom: string }[]>([])
  // Un traitement ajouté ou rectifié change le cumul : le compteur cuivre se relit.
  const [versionCuivre, setVersionCuivre] = React.useState(0)

  // Cibles et parcelles du formulaire : non lues, l'écran le dit et les relit.
  const listes = useListesDeChoix(React.useCallback(() => lireListesDeChoix({
    "parcelles": { url: "/api/parcelles", recevoir: (json) => setParcelles(lignesDe<{ id: string; nom: string }>(json).map((p) => ({ id: p.id, nom: p.nom }))) },
    "arbres": { url: "/api/arbres", recevoir: (json) => setArbres(lignesDe<Arbre>(json)) },
    "lots d’arbres": { url: "/api/arbres/lots", recevoir: (json) => setLots(lignesDe<LotArbresChoix>(json)) },
  }), []))
  const lot = lotChoisi(lots, addForm.cible)
  // Un autre lot choisi par erreur la détache, y revenir la rattache.
  const prevueId = addForm.cible === addForm.prevueSur ? addForm.operationPrevueId : ""
  const viderTraitement = React.useCallback(() => {
    bouillieSaisieManuellement.current = false
    setAddForm(traitementVierge())
    setAddWeather(EMPTY_WEATHER)
    setAddEpi([])
  }, [])

  // Traitement demandé pour un lot : le formulaire s'ouvre, ce lot déjà choisi.
  React.useEffect(() => {
    if (!ouverture) return
    const { effectifConcerne, type, methodeTraitement, ...connus } = ouverture
    const vierge = traitementVierge()
    viderTraitement()
    // Un total égal au calcul suit encore la surface ; un autre a été saisi à la main.
    bouillieSaisieManuellement.current = Boolean(connus.volumeBouillieLTotal) && Number(connus.volumeBouillieLTotal) !== Number(totalBouillie(connus))
    setAddForm(avecOperateurVisible({
      ...vierge, ...connus, prevueSur: connus.cible, effectifConcerne: effectifConcerne || null, type: type === "ravageur" ? "ravageur" : "maladie",
      methodeTraitement: methodeTraitement || vierge.methodeTraitement,
    }))
    setShowAddDialog(true)
    onOuverte()
  }, [ouverture, onOuverte, viderTraitement])

  const openEdit = (obs: Observation) => {
    setEditingObs(obs)
    setEditForm({
      produit: obs.produit || "",
      numAMM: obs.numAMM || "",
      doseAppliquee: obs.doseAppliquee?.toString() || "",
      uniteDose: obs.uniteDose || "",
      dar: obs.dar?.toString() || "",
      surfaceTraiteeHa: obs.surfaceTraiteeHa?.toString() || "",
      motif: "",
      traitement: obs.traitement || "",
      // Méthode inconnue : elle reste à choisir, elle ne se devine pas du nom du produit.
      methodeTraitement: obs.methodeTraitement || "",
    })
    setShowEditDialog(true)
  }

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (isSubmitting) return
    if (!editingObs) return
    if (!editForm.motif.trim()) {
      toast({ title: "Renseignez le motif de la rectification", variant: "destructive" })
      return
    }
    setIsSubmitting(true)
    try {
      const res = await fetch(`/api/arbres/observations/${editingObs.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(avecVersionLigne({
          ...sansChampsSansObjet({
            produit: editForm.produit || null,
            numAMM: editForm.numAMM || null,
            doseAppliquee: editForm.doseAppliquee || null,
            uniteDose: editForm.uniteDose || null,
            dar: editForm.dar.trim() === "" ? null : Number(editForm.dar),
            surfaceTraiteeHa: editForm.surfaceTraiteeHa || null,
          }, { type: editingObs.type, methodeTraitement: editForm.methodeTraitement }, editingObs),
          motif: editForm.motif.trim(),
          traitement: editForm.traitement || null,
          methodeTraitement: editForm.methodeTraitement || null,
        }, editingObs)),
      })
      if (res.ok) {
        setShowEditDialog(false)
        setEditingObs(null)
        toast({ title: "Traitement mis à jour" })
        void recharger()
        setVersionCuivre((v) => v + 1)
      } else {
        const conflit = await conflitDansDialogue(res, editingObs)
        if (conflit) {
          setEditingObs(conflit.ligne)
          toast({ title: TITRE_FICHE_MODIFIEE, description: conflit.message, variant: "destructive" })
          return
        }
        const data = await res.json().catch(() => ({}))
        toast({
          title: "Échec de la mise à jour",
          description: Array.isArray(data.manquants) && data.manquants.length
            ? `Champs requis manquants : ${data.manquants.join(", ")}`
            : (data.error || `Erreur ${res.status}`),
          variant: "destructive",
        })
      }
    } catch {
      toast({ title: "Erreur", variant: "destructive" })
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleAddSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (isSubmitting) return
    // Famille C — au lieu d'un bouton grisé muet, on valide explicitement
    // l'arbre requis avec un message clair.
    const cible = lireValeurCible(addForm.cible)
    if (!cible) {
      toast({ title: lots.length > 0 ? "Sélectionnez un arbre ou un lot" : "Sélectionnez un arbre", variant: "destructive" })
      return
    }
    const refusEffectif = lot ? motifRefusEffectifSaisi(addForm.effectifConcerne, lot.effectif) : null
    if (refusEffectif) {
      toast({ title: "Arbres concernés à corriger", description: refusEffectif, variant: "destructive" })
      return
    }
    if (dateAVenir) {
      document.getElementById("sante-date-2")?.focus()
      return
    }
    // Le bloc Conformité n'existe que pour une méthode à Certiphyto : masqué, il ne part pas.
    const certiphyto = methodeExigeCertiphyto(addForm.methodeTraitement)
    setIsSubmitting(true)
    try {
      const res = await fetch("/api/arbres/observations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(sansChampsSansObjet({
          ...addForm,
          cible: undefined,
          prevueSur: undefined,
          operationPrevueId: prevueId,
          ...cible,
          effectifConcerne: cible.lotArbresId != null ? addForm.effectifConcerne : null,
          doseAppliquee: addForm.doseAppliquee || null,
          dar: addForm.dar.trim() === "" ? null : Number(addForm.dar),
          // DEV3 #1 — champs réglementaires
          surfaceTraiteeHa: (estMethodeProduitPhytopharmaceutique(addForm.methodeTraitement) && addForm.surfaceTraiteeHa) || null,
          volumeBouillieLHa: addForm.volumeBouillieLHa || null,
          volumeBouillieLTotal: addForm.volumeBouillieLTotal || null,
          certiphytoNum: addForm.certiphytoNum || null,
          parcelleId: (certiphyto && addForm.parcelleId) || null,
          // `operateurId` est une FK vers User : le nom saisi en texte libre
          // part dans `operateurNom`, que la route conserve au format relu par
          // le registre général (QA cmvgeltj1, src/lib/tracabilite/projection-phyto.ts).
          operateurId: null,
          operateurNom: (certiphyto && addForm.operateurNom.trim()) || null,
          notes: addForm.notes.trim() || null,
          zntDistanceM: addForm.zntDistanceM || null,
          zntRespectee: addForm.zntRespectee,
          ...(certiphyto ? { ...addWeather, epiPortes: addEpi } : {}),
        }, addForm)),
      })
      if (res.ok) {
        setShowAddDialog(false)
        viderTraitement()
        toast({ title: "Traitement enregistré" })
        void recharger()
        setVersionCuivre((v) => v + 1)
      } else {
        // Bug R22 : échec rendu VISIBLE et actionnable (le dialog reste ouvert) —
        // avant, la liste des champs manquants passait en titre tronqué peu lisible.
        const err = await res.json().catch(() => ({}))
        toast({
          title: "Enregistrement impossible",
          description: Array.isArray(err.manquants) && err.manquants.length
            ? `Champs requis manquants : ${err.manquants.join(", ")}`
            : (err.error || "Vérifiez les champs obligatoires du traitement."),
          variant: "destructive",
        })
      }
    } catch {
      toast({ title: "Erreur réseau", description: "Impossible de contacter le serveur.", variant: "destructive" })
    } finally {
      setIsSubmitting(false)
    }
  }

  const lignes = donnees?.lignes ?? []
  const stats = donnees?.stats
  const aCompleter = (n: number) => `${formatNombre(n, 0)} à compléter`

  return (
    <div className="space-y-4">
      <Card className="border-amber-200 bg-amber-50">
        <CardHeader className="pb-2">
          <div className="flex items-start justify-between gap-2">
            <div>
              <CardTitle className="text-sm flex items-center gap-2 text-amber-700">
                <Shield className="h-4 w-4" />
                Registre phytosanitaire
              </CardTitle>
              <CardDescription className="text-amber-600">
                Traitements réalisés sur vos arbres, toutes années. Les traitements planifiés restent dans Interventions et Opérations.
              </CardDescription>
            </div>
            {/* DEV3 #2 — Boutons export */}
            <div className="flex items-center gap-1">
              <ExportPhytoButton format="pdf" />
              <ExportPhytoButton format="csv" />
            </div>
          </div>
        </CardHeader>
      </Card>

      {/* DEV3 #7 — Widget compteur cuivre Bio (plafonds 4 kg/ha/an et 28 kg/ha/7 ans) */}
      <CuivreCounterCard version={versionCuivre} />

      {/* Stats : traitements réalisés, sur toutes les pages */}
      {stats && (
        <div className={`grid gap-3 grid-cols-2 ${stats.familles.autre.total > 0 ? "md:grid-cols-5" : "md:grid-cols-4"}`}>
          <Card className={stats.aCompleter > 0 ? "border-red-200" : ""}>
            <CardContent className="pt-4">
              <p className="text-sm text-muted-foreground">Total traitements</p>
              <p className="text-2xl font-bold">{formatNombre(stats.total, 0)}</p>
              {stats.aCompleter > 0 && <p className="text-xs mt-1 text-red-700">{aCompleter(stats.aCompleter)}</p>}
            </CardContent>
          </Card>
          {FAMILLES_REGISTRE.filter((f) => f.cle !== "autre" || stats.familles.autre.total > 0).map((f) => {
            const { total, aCompleter: manquants } = stats.familles[f.cle]
            return (
              <Card key={f.cle} className={total > 0 ? f.bordure : ""}>
                <CardContent className="pt-4">
                  <p className="text-sm text-muted-foreground flex items-center gap-1">
                    <f.Icone className={`h-3 w-3 ${f.icone}`} />
                    {f.libelle}
                  </p>
                  <p className={`text-2xl font-bold ${f.nombre}`}>{formatNombre(total, 0)}</p>
                  {manquants > 0 && <p className="text-xs mt-1 text-red-700">{aCompleter(manquants)}</p>}
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}
      {stats && stats.futurs > 0 && (
        <p role="status" className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          {stats.futurs === 1 ? "1 ligne porte une date à venir : elle n’est pas comptée" : `${stats.futurs} lignes portent une date à venir : elles ne sont pas comptées`} dans les traitements réalisés. À corriger.
        </p>
      )}

      {/* Bouton ajouter */}
      {peutEcrire && (
        <div className="flex justify-end">
          <Button size="sm" className="bg-amber-600 hover:bg-amber-700"
            onClick={() => {
              // Une saisie interrompue se retrouve ; pas celle d'une tâche prévue, qu'un autre traitement remplacerait.
              if (addForm.operationPrevueId) viderTraitement()
              setShowAddDialog(true)
            }}>
            <Plus className="h-4 w-4 mr-1" />
            Ajouter un traitement
          </Button>
        </div>
      )}

      <Card>
        <CardContent className="p-0">
          {enChargement ? (
            <p className="p-8 text-muted-foreground">Chargement...</p>
          ) : erreur || !donnees ? (
            <EchecChargement message="Les traitements n’ont pas pu être chargés." onReessayer={() => void recharger()} />
          ) : lignes.length === 0 ? (
            <div className="p-8 text-center text-muted-foreground">
              <Shield className="h-8 w-8 mx-auto mb-2 opacity-50" />
              <p>Aucun traitement enregistré</p>
              {peutEcrire && <p className="text-sm">Ajoutez des traitements avec le bouton ci-dessus</p>}
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>{lots.length > 0 ? "Arbre ou lot" : "Arbre"}</TableHead>
                  <TableHead>Cible</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Produit / Action</TableHead>
                  <TableHead>N° AMM</TableHead>
                  <TableHead>Dose</TableHead>
                  <TableHead>DAR</TableHead>
                  <TableHead>ZNT</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {lignes.map((ligne) => {
                  const manque = (...cles: string[]) => ligne.manques.some((m) => cles.includes(m.cle))
                  const badge = METHODES_TRAITEMENT.find((m) => m.slug === ligne.methode)?.badge
                  const nom = [ligne.produit ?? ligne.action ?? "traitement", ligne.arbre, libelleJour(ligne.date)].join(", ")
                  return (
                    <TableRow key={`${ligne.source}-${ligne.sourceId}`} className={ligne.manques.length > 0 ? "bg-red-50/50" : ""}>
                      <TableCell className="text-sm whitespace-nowrap">{libelleJour(ligne.date)}</TableCell>
                      <TableCell className="font-medium">{ligne.arbre}</TableCell>
                      <TableCell className="text-sm">{ligne.cible || "-"}</TableCell>
                      <TableCell>
                        <Badge variant="outline" className={`text-xs ${badge ? `${badge.bg} ${badge.text} ${badge.border}` : ""}`}>{ligne.libelleMethode}</Badge>
                      </TableCell>
                      <TableCell>
                        <span className="font-medium">{ligne.produit || ligne.action || "-"}</span>
                        {ligne.manques.length > 0 && (
                          <span className="mt-0.5 block text-xs text-red-700">À compléter : {ligne.manques.map((m) => m.libelle).join(", ")}</span>
                        )}
                      </TableCell>
                      <TableCell>
                        {ligne.numAMM ? <Badge variant="outline" className="text-xs">{ligne.numAMM}</Badge> : <Absent manque={manque("numAMM")} />}
                      </TableCell>
                      <TableCell className="text-sm">
                        {ligne.dose ? <>{formatNombre(ligne.dose, 6)} {ligne.uniteDose ?? (manque("uniteDose") && <Absent manque libelle="Unité ?" />)}</> : <Absent manque={manque("doseAppliquee")} />}
                      </TableCell>
                      <TableCell>
                        {ligne.dar != null ? <Badge variant="outline">{ligne.dar}j</Badge> : <Absent manque={manque("dar")} />}
                      </TableCell>
                      <TableCell>
                        {/* QA cmsbu174l — ZNT saisie et exportée mais absente
                            du registre à l'écran. */}
                        {ligne.zntDistanceM != null || ligne.zntRespectee != null ? (
                          <span className="text-sm whitespace-nowrap">
                            {ligne.zntDistanceM != null ? `${formatNombre(ligne.zntDistanceM, 2)} m` : ""}
                            {ligne.zntRespectee != null && (
                              <Badge
                                variant="outline"
                                className={`ml-1 text-xs ${ligne.zntRespectee ? "text-green-700 border-green-300" : "text-red-700 border-red-300"}`}
                              >
                                {ligne.zntRespectee ? "Respectée" : "Non respectée"}
                              </Badge>
                            )}
                          </span>
                        ) : (
                          <Absent manque={manque("zntRespectee")} />
                        )}
                      </TableCell>
                      <TableCell className="text-right">
                        {/* Une ligne venue d'Opérations ou d'Interventions se corrige sur son écran. */}
                        {peutEcrire && estObservation(ligne) ? (
                          <Button variant="ghost" size="sm" onClick={() => openEdit(ligne.observation)} aria-label={`Modifier le traitement : ${nom}`}>
                            <Pencil className="h-4 w-4 text-lime-600" />
                          </Button>
                        ) : (
                          <span className="text-xs text-muted-foreground">{ORIGINES_REGISTRE[ligne.source]}</span>
                        )}
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          )}
          {donnees && donnees.pages > 1 && (
            <nav aria-label="Pages du registre" className="flex flex-wrap items-center justify-between gap-2 border-t p-3">
              <p className="text-sm text-muted-foreground" aria-live="polite">
                Page {donnees.page} sur {donnees.pages}, {formatNombre(donnees.nombre, 0)} lignes
              </p>
              <div className="flex gap-2">
                <Button type="button" variant="outline" className="h-11" disabled={donnees.page <= 1} onClick={() => setPage(donnees.page - 1)}>Précédente</Button>
                <Button type="button" variant="outline" className="h-11" disabled={donnees.page >= donnees.pages} onClick={() => setPage(donnees.page + 1)}>Suivante</Button>
              </div>
            </nav>
          )}
        </CardContent>
      </Card>

      {/* Dialog édition phyto */}
      <Dialog open={showEditDialog} onOpenChange={(open) => { setShowEditDialog(open); if (!open) setEditingObs(null) }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Modifier les données phyto</DialogTitle>
          </DialogHeader>
          {editingObs && (
            <div className="mb-2 text-sm text-muted-foreground">
              <span className="font-medium">{cibleDe(editingObs).libelle}</span> — {editingObs.diagnostic || editingObs.symptome || "Traitement"} — {jourAffiche(editingObs.date)}
            </div>
          )}
          <form onSubmit={handleEditSubmit} className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label htmlFor="sante-methode-2">Méthode</Label>
                <Select value={editForm.methodeTraitement} onValueChange={(v) => setEditForm({ ...editForm, methodeTraitement: v })}>
                  <SelectTrigger id="sante-methode-2"><SelectValue placeholder="Choisir la méthode" /></SelectTrigger>
                  <SelectContent>
                    {METHODES_TRAITEMENT.map((m) => (
                      <SelectItem key={m.slug} value={m.slug}>{m.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label htmlFor="sante-action-realisee-2">Action réalisée</Label>
                <Input id="sante-action-realisee-2" value={editForm.traitement} onChange={(e) => setEditForm({ ...editForm, traitement: e.target.value })} placeholder="Ex: Pulvérisation, taille sanitaire, piège..." />
              </div>
            </div>
            {/* Méthode inconnue : le produit déjà saisi reste visible et corrigeable. */}
            {(methodeAvecProduit(editForm.methodeTraitement) || (!editForm.methodeTraitement && editForm.produit)) && (
              <>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <Label htmlFor="sante-produit-2">Produit{champObligatoireObservation(editForm.methodeTraitement, "produitPhyto") && <span className="text-red-600"> *</span>}</Label>
                    <Input id="sante-produit-2" value={editForm.produit} onChange={(e) => setEditForm({ ...editForm, produit: e.target.value })} placeholder="Nom commercial" />
                  </div>
                  {estMethodeProduitPhytopharmaceutique(editForm.methodeTraitement) && (
                    <div>
                      <Label htmlFor="sante-n-amm-2">N° AMM{" "}
                        {methodeExigeCertiphyto(editForm.methodeTraitement) && <span className="text-red-600">*</span>}</Label>
                      <Input id="sante-n-amm-2" value={editForm.numAMM} onChange={(e) => setEditForm({ ...editForm, numAMM: e.target.value })} placeholder="Ex: 2210548" />
                    </div>
                  )}
                </div>
                <div className="grid grid-cols-3 gap-4">
                  <div>
                    <Label htmlFor="sante-dose-2">Dose{champObligatoireObservation(editForm.methodeTraitement, "doseAppliquee") && <span className="text-red-600"> *</span>}</Label>
                    <ChampNombre id="sante-dose-2" step="0.01" value={editForm.doseAppliquee} onChange={(e) => setEditForm({ ...editForm, doseAppliquee: e.target.value })} />
                  </div>
                  <div>
                    <Label htmlFor="sante-unite-2">Unité</Label>
                    <Select value={editForm.uniteDose} onValueChange={(v) => setEditForm({ ...editForm, uniteDose: v })}>
                      <SelectTrigger id="sante-unite-2"><SelectValue placeholder="Choisir" /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="L/ha">L/ha</SelectItem>
                        <SelectItem value="kg/ha">kg/ha</SelectItem>
                        <SelectItem value="g/L">g/L</SelectItem>
                        <SelectItem value="mL/L">mL/L</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <DarField value={editForm.dar} onChange={(dar) => setEditForm({ ...editForm, dar })}
                    required={champObligatoireObservation(editForm.methodeTraitement, "dar")} />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <Label htmlFor="edition-surface-ha">
                      Surface traitée (ha)
                      {champObligatoireObservation(editForm.methodeTraitement, "surfaceTraitee") && <span className="text-red-600"> *</span>}
                    </Label>
                    <ChampNombre
                      id="edition-surface-ha"
                      step="any"
                      min="0"
                      value={editForm.surfaceTraiteeHa}
                      onChange={(e) => setEditForm({ ...editForm, surfaceTraiteeHa: e.target.value })}
                      placeholder="0.5"
                    />
                  </div>
                </div>
              </>
            )}
            {retire && <TraitementRetire detail={retire} quitteRegistre={!methodeAvecProduit(editForm.methodeTraitement)} />}
            <MotifRectificationField value={editForm.motif} onChange={(motif) => setEditForm({ ...editForm, motif })} />
            <Button type="submit" className="w-full" disabled={isSubmitting}>
              {isSubmitting ? "Enregistrement..." : "Enregistrer les modifications"}
            </Button>
          </form>
        </DialogContent>
      </Dialog>

      {/* Dialog ajout traitement */}
      <Dialog open={showAddDialog} onOpenChange={setShowAddDialog}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Ajouter un traitement phytosanitaire</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleAddSubmit} className="space-y-4">
            <ListesNonLues listes={listes} suite="" />
            <div className="grid grid-cols-3 gap-4">
              <ChampCible id="traitement-arbre" arbres={arbres} lots={lots} valeur={addForm.cible}
                onChange={(cible) => setAddForm((courant) => ({ ...courant, cible, effectifConcerne: null }))} />
              <div>
                <Label htmlFor="sante-date-2">Date</Label>
                <Input id="sante-date-2" type="date"
                  required max={todayLocalISO()} value={addForm.date} onChange={(e) => setAddForm({ ...addForm, date: e.target.value })}
                  aria-invalid={dateAVenir || undefined} aria-describedby={dateAVenir ? "sante-date-2-erreur" : undefined} />
              </div>
              <div>
                <Label htmlFor="sante-type">Type</Label>
                <Select value={addForm.type} onValueChange={(v) => setAddForm({ ...addForm, type: v })}>
                  <SelectTrigger id="sante-type"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="maladie">Maladie</SelectItem>
                    <SelectItem value="ravageur">Ravageur</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            {dateAVenir && (
              <DateAVenir id="sante-date-2-erreur" traitement surLot={lot !== undefined} dejaPrevu={prevueId !== ""}
                onPlanifier={addForm.cible ? () => planifierTraitement(router, addForm) : null} />
            )}
            {lot && (
              <PrecisionLot lot={lot} valeur={addForm.effectifConcerne} onChange={(effectifConcerne) => setAddForm((courant) => ({ ...courant, effectifConcerne }))}
                aide="La dose et la surface ci-dessous valent pour tous ces arbres réunis : une seule ligne au registre." />
            )}
            {prevueId && (
              <p className="rounded-md border border-sauge/30 bg-sauge/5 p-3 text-sm">
                Repris du traitement prévu dans Opérations : une fois enregistré ici, il sort des travaux à faire.
              </p>
            )}
            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label htmlFor="sante-cible-diagnostic">Cible / Diagnostic</Label>
                <Input id="sante-cible-diagnostic" value={addForm.diagnostic} onChange={(e) => setAddForm({ ...addForm, diagnostic: e.target.value })} placeholder="Ex: Tavelure, Carpocapse, Bactériose..." />
              </div>
              <div>
                <Label htmlFor="sante-symptomes-2">Symptômes</Label>
                <Input id="sante-symptomes-2" value={addForm.symptome} onChange={(e) => setAddForm({ ...addForm, symptome: e.target.value })} placeholder="Ex: Taches brunes..." />
              </div>
            </div>
            <Card className="border-dashed">
              <CardHeader className="pb-2 pt-3">
                <CardTitle className="text-sm flex items-center gap-2">
                  <Shield className="h-4 w-4" />
                  Traitement
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <Label htmlFor="sante-methode-3">Méthode</Label>
                    <Select value={addForm.methodeTraitement} onValueChange={(v) => setAddForm(avecOperateurVisible({ ...addForm, methodeTraitement: v }))}>
                      <SelectTrigger id="sante-methode-3"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {METHODES_TRAITEMENT.map((m) => (
                          <SelectItem key={m.slug} value={m.slug}>{m.label}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Label htmlFor="sante-action-realisee-3">Action réalisée</Label>
                    <Input id="sante-action-realisee-3" value={addForm.traitement} onChange={(e) => setAddForm({ ...addForm, traitement: e.target.value })} placeholder="Ex: Pulvérisation, taille sanitaire, piège..." />
                  </div>
                </div>
                {methodeAvecProduit(addForm.methodeTraitement) && (
                  <>
                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <Label htmlFor="sante-produit-3">Produit{champObligatoireObservation(addForm.methodeTraitement, "produitPhyto") && <span className="text-red-600"> *</span>}</Label>
                        <Input id="sante-produit-3" value={addForm.produit} onChange={(e) => setAddForm({ ...addForm, produit: e.target.value })} placeholder="Nom commercial" />
                      </div>
                      {estMethodeProduitPhytopharmaceutique(addForm.methodeTraitement) && (
                        <div>
                          <Label htmlFor="sante-n-amm-3">N° AMM{" "}
                        {methodeExigeCertiphyto(addForm.methodeTraitement) && <span className="text-red-600">*</span>}</Label>
                          <Input id="sante-n-amm-3" value={addForm.numAMM} onChange={(e) => setAddForm({ ...addForm, numAMM: e.target.value })} placeholder="Ex: 2210548" />
                        </div>
                      )}
                    </div>
                    <div className="grid grid-cols-3 gap-4">
                      <div>
                        <Label htmlFor="sante-dose-3">Dose{champObligatoireObservation(addForm.methodeTraitement, "doseAppliquee") && <span className="text-red-600"> *</span>}</Label>
                        <ChampNombre id="sante-dose-3" step="0.01" value={addForm.doseAppliquee} onChange={(e) => setAddForm({ ...addForm, doseAppliquee: e.target.value })} />
                      </div>
                      <div>
                        <Label htmlFor="sante-unite-3">Unité</Label>
                        <Select value={addForm.uniteDose} onValueChange={(v) => setAddForm({ ...addForm, uniteDose: v })}>
                          <SelectTrigger id="sante-unite-3"><SelectValue placeholder="Choisir" /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="L/ha">L/ha</SelectItem>
                            <SelectItem value="kg/ha">kg/ha</SelectItem>
                            <SelectItem value="g/L">g/L</SelectItem>
                            <SelectItem value="mL/L">mL/L</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      <DarField value={addForm.dar} onChange={(dar) => setAddForm({ ...addForm, dar })}
                        required={champObligatoireObservation(addForm.methodeTraitement, "dar")} />
                    </div>
                  </>
                )}
              </CardContent>
            </Card>

            {/* Surface traitée d'un produit de biocontrôle : mention obligatoire
                du registre pour tout produit phytopharmaceutique, que le bloc
                Conformité (réservé aux méthodes à Certiphyto) ne proposait pas
                (équipe debug, D297). */}
            {estMethodeProduitPhytopharmaceutique(addForm.methodeTraitement) && !methodeExigeCertiphyto(addForm.methodeTraitement) && (
              <Card>
                <CardContent className="pt-4">
                  <Label htmlFor="ajout-surface-traitee">Surface traitée (ha) <span className="text-red-600">*</span></Label>
                  <ChampNombre id="ajout-surface-traitee" step="any" min="0" value={addForm.surfaceTraiteeHa}
                    onChange={(e) => setAddForm((f) => majBouillie({ ...f, surfaceTraiteeHa: e.target.value }))} placeholder="0.5" />
                </CardContent>
              </Card>
            )}

            {/* DEV3 audit Marc — Bloc Conformité réglementaire (Bloquant #1)
                Visible uniquement pour les méthodes chimiques (Certiphyto obligatoire). */}
            {methodeExigeCertiphyto(addForm.methodeTraitement) && (
              <Card className="border-amber-300 bg-amber-50/40">
                <CardHeader className="pb-2 pt-3">
                  <CardTitle className="text-sm flex items-center gap-2 text-amber-800">
                    <Shield className="h-4 w-4" />
                    Conformité réglementaire (arrêté du 4 mai 2017 modifié)
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <Label htmlFor="sante-surface-traitee">Surface traitée (ha) <span className="text-red-600">*</span></Label>
                      <ChampNombre id="sante-surface-traitee" step="0.01" value={addForm.surfaceTraiteeHa}
                        onChange={(e) => setAddForm((f) => majBouillie({ ...f, surfaceTraiteeHa: e.target.value }))} placeholder="0.5" />
                    </div>
                    <div>
                      <Label htmlFor="sante-parcelle-d-application">Parcelle d&apos;application</Label>
                      <Select value={addForm.parcelleId} onValueChange={(v) => setAddForm({ ...addForm, parcelleId: v })}>
                        <SelectTrigger id="sante-parcelle-d-application"><SelectValue placeholder="—" /></SelectTrigger>
                        <SelectContent>
                          {parcelles.map((p) => (
                            <SelectItem key={p.id} value={p.id}>{p.nom}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <Label htmlFor="sante-volume-bouillie">Volume bouillie (L/ha) <span className="text-red-600">*</span></Label>
                      <ChampNombre id="sante-volume-bouillie" step="0.5" value={addForm.volumeBouillieLHa}
                        onChange={(e) => setAddForm((f) => majBouillie({ ...f, volumeBouillieLHa: e.target.value }))} placeholder="500" />
                    </div>
                    <div>
                      <Label htmlFor="sante-volume-bouillie-2">Volume bouillie (L total)</Label>
                      <ChampNombre id="sante-volume-bouillie-2" step="0.5" value={addForm.volumeBouillieLTotal}
                        onChange={(e) => { bouillieSaisieManuellement.current = e.target.value !== ""; setAddForm({ ...addForm, volumeBouillieLTotal: e.target.value }) }} placeholder="(auto si surface × L/ha)" />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <Label htmlFor="sante-n-certiphyto-operateur">N° Certiphyto opérateur <span className="text-red-600">*</span></Label>
                      <Input id="sante-n-certiphyto-operateur" value={addForm.certiphytoNum}
                        onChange={(e) => setAddForm({ ...addForm, certiphytoNum: e.target.value })} placeholder="01-AB-12345" />
                    </div>
                    <div>
                      <Label htmlFor="sante-operateur">Opérateur</Label>
                      <Input id="sante-operateur" value={addForm.operateurNom}
                        onChange={(e) => setAddForm({ ...addForm, operateurNom: e.target.value })} placeholder="Nom de l'opérateur" />
                    </div>
                  </div>

                  <WeatherFieldset value={addWeather} onChange={setAddWeather} required showLegalHint />
                  <EpiFieldset value={addEpi} onChange={setAddEpi} required warnIfEmpty />
                  <ZntFieldset
                    distanceM={addForm.zntDistanceM === "" ? null : parseFloat(addForm.zntDistanceM)}
                    respectee={addForm.zntRespectee}
                    onChange={({ distanceM, respectee }) =>
                      setAddForm({
                        ...addForm,
                        zntDistanceM: distanceM == null ? "" : String(distanceM),
                        zntRespectee: respectee,
                      })
                    }
                    required
                  />
                </CardContent>
              </Card>
            )}

            <div>
              <Label htmlFor="sante-notes-2">Notes</Label>
              <Textarea id="sante-notes-2" value={addForm.notes} onChange={(e) => setAddForm({ ...addForm, notes: e.target.value })} rows={2} />
            </div>
            <Button type="submit" className="w-full" disabled={isSubmitting}>
              {isSubmitting ? "Enregistrement..." : "Enregistrer le traitement"}
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}

// ============================================================
// Pollinisation
// ============================================================

function PollinisationSubTab() {
  const peutEcrire = usePeutEcrire()
  const { toast } = useToast()
  const [data, setData] = React.useState<PollinisationData | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [showDialog, setShowDialog] = React.useState(false)
  const [isSubmitting, setIsSubmitting] = React.useState(false)
  const [formData, setFormData] = React.useState({
    arbrePolliniseId: "",
    arbrePollinisateurId: "",
    compatibilite: "bonne",
    notes: "",
  })

  const fetchData = React.useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch("/api/arbres/pollinisation")
      if (res.ok) setData(await res.json())
    } catch {
      toast({ variant: "destructive", title: "Erreur" })
    } finally {
      setLoading(false)
    }
  }, [toast])

  React.useEffect(() => {
    fetchData()
  }, [fetchData])

  // QA cmsjhe5nt — le sélecteur proposait n'importe quel arbre du verger
  // (cerisier ou noyer pour un pommier). La pollinisation croisée n'opère
  // qu'au sein d'une même espèce : on filtre les candidats sur l'espèce de
  // l'arbre à polliniser et on pré-calcule la compatibilité depuis les
  // groupes de floraison (A/B/C/D, adjacents compatibles).
  // Mêmes règles de comparaison que le serveur (`pollinisation-verger.ts`).
  const normaliseEspece = (e: string | null) => normalizeReferentielKey(e || "")
  const arbrePollinise = data?.arbres.find((a) => a.id.toString() === formData.arbrePolliniseId) ?? null
  const groupeDe = (a: { groupePollinisation: string | null; groupePollinisationEffectif?: string | null }) =>
    a.groupePollinisationEffectif ?? a.groupePollinisation
  // QA 2026-10-19 — même entrée que la dérivation serveur
  // (computePollinisationVerger) : période saisie sur la variété, puis groupe.
  const floraisonDe = (a: {
    groupePollinisation: string | null
    groupePollinisationEffectif?: string | null
    periodeFloraison?: { debut: number; duree: number } | null
  }): FloraisonVariete => ({ periode: a.periodeFloraison ?? null, groupe: groupeDe(a) })
  // QA cmsoeyth0 — un triploïde a un pollen stérile : jamais pollinisateur.
  const estTriploidePollinisateur = (a: { ploidie?: string | null }) =>
    (a.ploidie ?? "").toLowerCase().startsWith("tripl")
  // QA cmswu5y82 — un arbre sans espèce ni groupe n'est pas vérifiable : la
  // dérivation serveur (computePollinisationVerger) l'exclut déjà, le
  // sélecteur manuel était plus permissif que le moteur qui l'alimente.
  const donneesIncompletes = (a: {
    espece: string | null
    groupePollinisation: string | null
    groupePollinisationEffectif?: string | null
    periodeFloraison?: { debut: number; duree: number } | null
  }) => !a.espece || (!groupeDe(a) && !a.periodeFloraison)
  const candidatsPollinisateurs = (data?.arbres ?? [])
    .filter((a) => {
      if (a.id.toString() === formData.arbrePolliniseId) return false
      // QA cmsoeyth0 — même variété = clone : pollen auto-incompatible, on
      // l'exclut des candidats (le serveur le refuse aussi en 422).
      // QA 2026-10-19 — variété résolue par le serveur (id, à défaut libellé),
      // comme la garde de POST /api/arbres/pollinisation.
      const varieteCible = arbrePollinise ? arbrePollinise.varieteId ?? arbrePollinise.variete : null
      const varieteCandidat = a.varieteId ?? a.variete
      if (varieteCible && varieteCandidat && normalizeVarieteName(varieteCandidat) === normalizeVarieteName(varieteCible)) return false
      // QA cmswu5y82 — cible d'espèce connue : un candidat SANS espèce n'est
      // plus assimilé à un compatible, il est exclu comme sur le serveur.
      if (arbrePollinise?.espece && !a.espece) return false
      if (!arbrePollinise?.espece || !a.espece) return true // cible inconnue : on ne bloque pas
      return normaliseEspece(a.espece) === normaliseEspece(arbrePollinise.espece)
    })
    // QA cmswu5y82 — candidats vérifiables d'abord, données incomplètes en
    // dernier (l'option nue « Pommier » arrivait en tête par tri alphabétique).
    .sort((a, b) => Number(donneesIncompletes(a)) - Number(donneesIncompletes(b)))
  const suggererCompatibilite = (pollinisateur: {
    groupePollinisation: string | null
    groupePollinisationEffectif?: string | null
    periodeFloraison?: { debut: number; duree: number } | null
    ploidie?: string | null
  }) => {
    // QA cmsoeyth0 — la suggestion ne comparait que les groupes de floraison :
    // un Jonagold (triploïde, pollen stérile) ressortait « excellente ».
    if (estTriploidePollinisateur(pollinisateur)) return "incompatible"
    // QA cmswu5y82 — sans floraison connue, ne rien affirmer : « partielle »,
    // cohérent avec la requalification vérifiée/présumée du 16/08.
    if (!arbrePollinise) return "partielle"
    // QA 2026-10-19 — même règle que la matrice (compatibiliteFloraison) :
    // périodes saisies sur les variétés d'abord, groupes ensuite.
    return compatibiliteFloraison(floraisonDe(arbrePollinise), floraisonDe(pollinisateur)).niveau
  }
  const pollinisateurChoisi = data?.arbres.find((a) => a.id.toString() === formData.arbrePollinisateurId) ?? null
  const pollinisateurTriploide = pollinisateurChoisi ? estTriploidePollinisateur(pollinisateurChoisi) : false
  // QA cmvgee5s9 — floraisons sans semaine commune (ou groupes trop écartés) :
  // pré-remplie « incompatible », annoncée et refusée, comme le 422 serveur.
  const floraisonIncompatible = (pollinisateur: Parameters<typeof floraisonDe>[0]) =>
    arbrePollinise ? !compatibiliteFloraison(floraisonDe(arbrePollinise), floraisonDe(pollinisateur)).compatible : false
  const refusFloraison =
    arbrePollinise && pollinisateurChoisi && !pollinisateurTriploide
      ? refusPollinisateurFloraison(compatibiliteFloraison(floraisonDe(arbrePollinise), floraisonDe(pollinisateurChoisi)))
      : null

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (isSubmitting) return
    // Famille C — au lieu d'un bouton grisé muet, on valide explicitement
    // les deux arbres requis avec des messages clairs.
    if (!formData.arbrePolliniseId) {
      toast({ title: "Sélectionnez l'arbre à polliniser", variant: "destructive" })
      return
    }
    if (!formData.arbrePollinisateurId) {
      toast({ title: "Sélectionnez le pollinisateur", variant: "destructive" })
      return
    }
    // QA cmsoeyth0 — garde client alignée sur le 422 serveur.
    if (pollinisateurTriploide) {
      toast({
        title: "Pollinisateur incompatible",
        description: "Un pollinisateur triploïde a un pollen stérile : choisissez un pollinisateur diploïde.",
        variant: "destructive",
      })
      return
    }
    if (refusFloraison) {
      toast({ title: "Pollinisateur incompatible", description: refusFloraison, variant: "destructive" })
      return
    }
    setIsSubmitting(true)
    try {
      const res = await fetch("/api/arbres/pollinisation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(formData),
      })
      if (res.ok) {
        setShowDialog(false)
        setFormData({ arbrePolliniseId: "", arbrePollinisateurId: "", compatibilite: "bonne", notes: "" })
        toast({ title: "Association créée" })
        fetchData()
      } else {
        const err = await res.json()
        toast({ title: err.error || "Erreur", variant: "destructive" })
      }
    } catch {
      toast({ title: "Erreur", variant: "destructive" })
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleDelete = async (id: number) => {
    try {
      const res = await fetch(`/api/arbres/pollinisation?id=${id}`, { method: "DELETE" })
      if (res.ok) {
        toast({ title: "Association supprimée" })
        fetchData()
      } else {
        const data = await res.json().catch(() => ({}))
        toast({ title: "Échec de la suppression", description: data.error || `Erreur ${res.status}`, variant: "destructive" })
      }
    } catch {
      toast({ title: "Erreur", variant: "destructive" })
    }
  }

  return (
    <div className="space-y-4">
      {/* Stats */}
      <div className="grid gap-3 grid-cols-3">
        <Card>
          <CardContent className="pt-4">
            <p className="text-sm text-muted-foreground flex items-center gap-1">
              <Flower2 className="h-3 w-3 text-lime-500" />
              Arbres fruitiers
            </p>
            <p className="text-2xl font-bold">{data?.stats.totalArbres || 0}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-4">
            <p className="text-sm text-muted-foreground">Autofertiles</p>
            <p className="text-2xl font-bold text-lime-600">{data?.stats.autofertiles || 0}</p>
          </CardContent>
        </Card>
        <Card className={data?.stats.sansPollinisateur ? "border-red-200" : ""}>
          <CardContent className="pt-4">
            <p className="text-sm text-muted-foreground flex items-center gap-1">
              <AlertTriangle className="h-3 w-3 text-red-500" />
              Sans pollinisateur
            </p>
            <p className="text-2xl font-bold text-red-600">{data?.stats.sansPollinisateur || 0}</p>
          </CardContent>
        </Card>
      </div>

      {/* Alertes */}
      {data?.alertes && data.alertes.length > 0 && (
        <Card className="border-red-200 bg-red-50">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm text-red-700 flex items-center gap-2">
              <AlertTriangle className="h-4 w-4" />
              Arbres sans pollinisateur compatible
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex flex-wrap gap-2">
              {data.alertes.map((a) => (
                <Badge key={a.id} variant="destructive" className="text-xs">
                  {a.nom} {a.floraison ? `(${a.floraison})` : ""} {a.groupePollinisation ? `Gr.${a.groupePollinisation}` : ""}
                </Badge>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Header + bouton */}
      <div className="flex items-center justify-between">
        <h3 className="text-lg font-semibold">Associations de pollinisation</h3>
        <Button onClick={() => setShowDialog(true)} size="sm" className="bg-lime-600 hover:bg-lime-700">
          <Plus className="h-4 w-4 mr-1" />
          Association
        </Button>
      </div>

      {/* Table des arbres avec leurs pollinisateurs */}
      <Card>
        <CardContent className="p-0">
          {loading ? (
            <p className="p-8 text-muted-foreground">Chargement...</p>
          ) : !data?.arbres.length ? (
            <div className="p-8 text-center text-muted-foreground">
              <Flower2 className="h-8 w-8 mx-auto mb-2 opacity-50" />
              <p>Aucun arbre fruitier</p>
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Arbre</TableHead>
                  <TableHead>Espèce</TableHead>
                  <TableHead>Floraison</TableHead>
                  <TableHead>Groupe</TableHead>
                  {/* QA cmsnnw18k — la ploïdie (référentiel variétal) était
                      utilisée en interne mais invisible : un triploïde exige
                      deux pollinisateurs diploïdes et pollinise mal. */}
                  <TableHead>Ploïdie</TableHead>
                  <TableHead>Autofertile</TableHead>
                  <TableHead>Mode</TableHead>
                  <TableHead>Pollinisateurs</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.arbres.map((arbre) => {
                  // Bug #15 — utiliser les flags effectifs renvoyés par
                  // l'API (autofertile incluant le fallback variétal, et
                  // détection des pollinisateurs dérivés) pour aligner
                  // le tableau avec les compteurs en haut.
                  const a = arbre as typeof arbre & {
                    autofertileEffectif?: boolean
                    hasPollinisateurDerive?: boolean
                    pollinisateurDeriveCertitude?: 'verifiee' | 'presumee' | null
                    ploidie?: string | null
                  }
                  const isAutofertile = a.autofertileEffectif ?? arbre.autofertile
                  const hasDerive = a.hasPollinisateurDerive ?? false
                  // QA cmsw9e88e — dérivation « présumée » quand aucun groupe
                  // de floraison n'est connu : ne plus l'afficher comme une
                  // compatibilité prouvée.
                  const deriveVerifie = (a.pollinisateurDeriveCertitude ?? 'verifiee') === 'verifiee'
                  const estTriploide = (a.ploidie ?? "").toLowerCase().startsWith("tripl")
                  const isAnemophile = estAnemophileEspece(arbre.espece)
                  const sansPolli = doitSignalerSansPollinisateur({
                    autofertile: isAutofertile,
                    nombrePollinisateursExplicites: arbre.nombrePollinisateursValides ?? arbre.pollinisateursCompat.length,
                    hasPollinisateurDerive: hasDerive,
                    modePollinisation: isAnemophile ? "anémophile" : null,
                  })
                  return (
                  <TableRow key={arbre.id} className={sansPolli ? "bg-red-50" : ""}>
                    <TableCell className="font-medium">{arbre.nom}</TableCell>
                    <TableCell className="text-sm">{arbre.espece || "-"}</TableCell>
                    <TableCell>
                      {/* QA 2026-10-19 — la période saisie sur la variété
                          (fiche espèce > Variétés) prime sur le champ libre
                          de l'arbre, qui reste le repli. */}
                      {arbre.periodeFloraison ? (
                        <Badge
                          variant="outline"
                          className="text-xs"
                          title={`Floraison saisie sur la variété : ${libellePeriodeSemaines(arbre.periodeFloraison.debut, arbre.periodeFloraison.duree) ?? ""}`}
                        >
                          {libellePeriodeSemainesCourt(arbre.periodeFloraison.debut, arbre.periodeFloraison.duree)}
                        </Badge>
                      ) : arbre.floraison ? (
                        <Badge variant="outline" className="capitalize text-xs">{arbre.floraison.replace(/_/g, " ")}</Badge>
                      ) : "-"}
                    </TableCell>
                    <TableCell>
                      {(arbre.groupePollinisationEffectif ?? arbre.groupePollinisation) ? (
                        <Badge
                          className="bg-lime-100 text-lime-700"
                          title={arbre.groupePollinisationSource === "referentiel"
                            ? "Groupe déduit de la variété au référentiel"
                            : undefined}
                        >
                          {arbre.groupePollinisationEffectif ?? arbre.groupePollinisation}
                          {arbre.groupePollinisationSource === "referentiel" ? " *" : ""}
                        </Badge>
                      ) : "-"}
                    </TableCell>
                    <TableCell>
                      {a.ploidie ? (
                        estTriploide ? (
                          <Badge
                            className="bg-amber-100 text-amber-800"
                            title="Variété triploïde : son pollen est stérile — prévoir deux pollinisateurs diploïdes à proximité"
                          >
                            Triploïde ⚠
                          </Badge>
                        ) : (
                          <Badge variant="outline" className="text-xs">{a.ploidie}</Badge>
                        )
                      ) : "-"}
                    </TableCell>
                    <TableCell>
                      {isAutofertile ? (
                        <Badge className="bg-lime-100 text-lime-700" title={arbre.autofertile ? undefined : "Variété connue autofertile (référentiel)"}>
                          Oui{!arbre.autofertile && " *"}
                        </Badge>
                      ) : (
                        <Badge variant="outline">Non</Badge>
                      )}
                    </TableCell>
                    <TableCell>
                      {isAnemophile ? (
                        <Badge variant="outline" className="border-sky-200 text-sky-700">
                          Anémophile
                        </Badge>
                      ) : (
                        <span className="text-muted-foreground">-</span>
                      )}
                    </TableCell>
                    <TableCell>
                      {arbre.pollinisateursCompat.length > 0 ? (
                        <div className="flex flex-wrap gap-1">
                          {arbre.pollinisateursCompat.map((p) => (
                            <Badge
                              key={p.arbrePollinisateur.id}
                              variant="outline"
                              className={`text-xs ${p.motifRevision ? "border-red-300 text-red-700" : ""}`}
                            >
                              {p.motifRevision && <AlertTriangle className="mr-1 h-3 w-3 shrink-0" aria-hidden />}
                              {p.arbrePollinisateur.nom}
                              {p.compatibilite && LIBELLES_COMPATIBILITE[p.compatibilite] ? ` · ${LIBELLES_COMPATIBILITE[p.compatibilite]}` : ""}
                              {p.motifRevision ? " (à revoir, non comptée)" : ""}
                              <button
                                type="button"
                                className="ml-1 text-muted-foreground hover:text-red-600"
                                title="Supprimer cette association"
                                disabled={!peutEcrire}
                                onClick={async () => {
                                  if (await confirmDialog("Supprimer cette association de pollinisation ?")) {
                                    handleDelete(p.id)
                                  }
                                }}
                              >
                                ×
                              </button>
                            </Badge>
                          ))}
                          {/* Le motif et la note se lisent sous les associations :
                              une infobulle ne s'ouvre pas au toucher. */}
                          {arbre.pollinisateursCompat.filter((p) => p.motifRevision).map((p) => (
                            <p key={`motif-${p.id}`} className="w-full text-xs text-red-700 [overflow-wrap:anywhere]">
                              {p.arbrePollinisateur.nom} : {p.motifRevision}
                            </p>
                          ))}
                          {arbre.pollinisateursCompat.filter((p) => p.notes?.trim()).map((p) => (
                            <p key={`note-${p.id}`} className="w-full text-xs text-muted-foreground [overflow-wrap:anywhere]">
                              {p.arbrePollinisateur.nom} : {p.notes}
                            </p>
                          ))}
                        </div>
                      ) : isAutofertile ? (
                        <span className="text-sm text-muted-foreground">-</span>
                      ) : hasDerive && deriveVerifie ? (
                        <span className="text-xs text-amber-600" title="Pollinisateur dérivé automatiquement (même espèce, floraisons compatibles : périodes saisies sur les variétés, à défaut groupes de floraison)">À associer (auto)</span>
                      ) : hasDerive ? (
                        <span
                          className="text-xs text-amber-600"
                          title="Même espèce et variété différente présentes au verger, mais la floraison n'est connue que d'un côté, ou d'aucun (ni période saisie sur la variété, ni groupe de floraison) : compatibilité non vérifiée."
                        >
                          À vérifier (floraison inconnue)
                        </span>
                      ) : (
                        <span className="text-sm text-red-500">Aucun !</span>
                      )}
                    </TableCell>
                  </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          )}
          {/* QA cmsqn5lh4 (c) — l'astérisque des badges (« B * », « Oui * »)
              n'était expliqué nulle part sur la page. */}
          <p className="mt-2 text-xs text-muted-foreground">
            * : information déduite de la variété au référentiel (groupe de
            floraison ou autofertilité non saisis sur l&apos;arbre). La floraison
            affichée en dates est la période saisie sur la variété.
          </p>
        </CardContent>
      </Card>

      {/* Dialog */}
      <Dialog open={showDialog} onOpenChange={setShowDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Nouvelle association de pollinisation</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <Label htmlFor="pollinisation-arbre">Arbre à polliniser *</Label>
              {/* QA cmv2r1kjv — les deux arbres de l'association, obligatoires,
                  passent en <select> natif (voir SelectNatif). */}
              <SelectNatif
                id="pollinisation-arbre"
                name="arbrePolliniseId"
                value={formData.arbrePolliniseId}
                onChange={(e) => {
                  const arbrePolliniseId = e.target.value
                  // Changer d'arbre cible invalide le pollinisateur déjà choisi
                  // (l'espèce filtrée n'est plus la même).
                  setFormData((courant) => ({ ...courant, arbrePolliniseId, arbrePollinisateurId: "" }))
                }}
              >
                <option value="" disabled>— Sélectionner l&apos;arbre à polliniser —</option>
                {data?.arbres.filter((a) => !a.autofertile).map((a) => (
                  <option key={a.id} value={a.id.toString()}>
                    {`${a.nom}${a.espece ? ` (${a.espece})` : ""}`}
                  </option>
                ))}
              </SelectNatif>
            </div>
            <div>
              <Label htmlFor="pollinisation-pollinisateur">Pollinisateur *</Label>
              <SelectNatif
                id="pollinisation-pollinisateur"
                name="arbrePollinisateurId"
                value={formData.arbrePollinisateurId}
                onChange={(e) => {
                  const arbrePollinisateurId = e.target.value
                  const pollinisateur = data?.arbres.find((a) => a.id.toString() === arbrePollinisateurId)
                  setFormData((courant) => ({
                    ...courant,
                    arbrePollinisateurId,
                    compatibilite: pollinisateur ? suggererCompatibilite(pollinisateur) : courant.compatibilite,
                  }))
                }}
              >
                <option value="" disabled>— Sélectionner le pollinisateur —</option>
                {candidatsPollinisateurs.map((a) => {
                  const g = groupeDe(a)
                  const periode = a.periodeFloraison
                    ? libellePeriodeSemainesCourt(a.periodeFloraison.debut, a.periodeFloraison.duree)
                    : null
                  return (
                    <option key={a.id} value={a.id.toString()}>
                      {[
                        `${a.nom}${a.espece ? ` (${a.espece})` : ""}${periode ? ` · floraison ${periode}` : g ? ` · Gr.${g}` : ""}`,
                        estTriploidePollinisateur(a) ? " · ⚠ triploïde (pollen stérile)" : "",
                        floraisonIncompatible(a) ? " · ⚠ floraison incompatible" : "",
                        donneesIncompletes(a) ? " · données incomplètes, à vérifier" : "",
                      ].join("")}
                    </option>
                  )
                })}
              </SelectNatif>
              {/* QA cmsoeyth0 — alerte visuelle : le pollen d'un triploïde est stérile. */}
              {pollinisateurTriploide && (
                <p className="text-xs text-red-600 mt-1 flex items-center gap-1">
                  <AlertTriangle className="h-3 w-3 shrink-0" />
                  Un pollinisateur triploïde a un pollen stérile : cette association est incompatible.
                </p>
              )}
              {refusFloraison && (
                <p className="text-xs text-red-600 mt-1 flex items-center gap-1">
                  <AlertTriangle className="h-3 w-3 shrink-0" />
                  {refusFloraison}
                </p>
              )}
              {formData.arbrePolliniseId && candidatsPollinisateurs.length === 0 && (
                <p className="text-xs text-amber-600 mt-1">
                  {/* QA cmsqn5lh4 (d) — « Aucun autre cerisier au verger » était
                      faux quand un congénère existait mais qu'aucune VARIÉTÉ
                      compatible ne restait (même variété = inter-incompatible) :
                      l'utilisateur doutait que son second arbre soit enregistré. */}
                  Aucune autre variété de {arbrePollinise?.espece?.toLowerCase() || "cette espèce"} compatible au verger :
                  la pollinisation croisée demande une variété différente, de floraison compatible.
                </p>
              )}
            </div>
            <div>
              <Label htmlFor="sante-compatibilite">Compatibilité</Label>
              <Select value={formData.compatibilite} onValueChange={(v) => setFormData({ ...formData, compatibilite: v })}>
                <SelectTrigger id="sante-compatibilite"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {NIVEAUX_ASSOCIATION.map((niveau) => (
                    <SelectItem key={niveau} value={niveau}>{LIBELLES_COMPATIBILITE[niveau]}</SelectItem>
                  ))}
                  {/* QA cmsoeyth0, cmvgee5s9 — valeur suggérée pour un pollinisateur
                      exclu (pollen stérile, floraisons disjointes) : visible mais
                      non sélectionnable à la main, l'association est refusée. */}
                  <SelectItem value="incompatible" disabled>Incompatible (association refusée)</SelectItem>
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground mt-1">{AIDE_COMPATIBILITE_FLORAISON}</p>
            </div>
            <div>
              <Label htmlFor="sante-notes-3">Notes</Label>
              <Textarea id="sante-notes-3" rows={2} value={formData.notes} onChange={(e) => setFormData({ ...formData, notes: e.target.value })} />
            </div>
            <Button type="submit" className="w-full" disabled={isSubmitting}>
              {isSubmitting ? "Enregistrement..." : "Créer l'association"}
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
