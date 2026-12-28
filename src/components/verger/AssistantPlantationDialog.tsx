"use client"

/**
 * Assistant Verger / Plantation - Wizard pas-à-pas en 5 etapes
 *
 * Flow: Type de projet -> Localisation -> Essences & densité -> Calendrier -> Récap + Aides
 *
 * Conçu pour les replantations forestières, haies, agroforesterie, vergers.
 */

import { ListeRepliable } from "@/components/ui/liste-repliable"
import { jourAffiche } from "@/lib/jour-civil"
import { budgetAutomatique, CHAMPS_NOMBRE_CAMPAGNE, motifRefusCampagne, type ChampNombreCampagne } from "@/lib/verger/saisie-campagne"
import * as React from "react"
import type { EspeceTypeVerger } from "@/lib/validations/espece"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Card, CardContent } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import {
  ChevronLeft,
  ChevronRight,
  X,
  Wand2,
  Trees,
  MapPin,
  Sprout,
  CalendarClock,
  CheckSquare,
  PartyPopper,
  Check,
  Apple,
  Fence,
  Leaf,
  TreeDeciduous,
  HelpCircle,
} from "lucide-react"
import { useToast } from "@/hooks/use-toast"
import {
  ESSENCES_FORESTIERES,
  DENSITES_DEFAUT,
  ETAPES_TYPES,
  type TypeFormation,
  datePrevueEtapeType,
} from "@/data/essences-forestieres"
import { accepteChampsFruitiers } from "@/lib/verger/champs-fruitiers"
import { cibleDe, type ArbreCible, type LotCible } from "@/lib/verger/cible"
import { getAidesByType, NIVEAU_LIBELLE } from "@/data/aides-plantation"
import { libelleForesterie } from "@/lib/verger/libelles-foresterie"
import { ChampNombre } from "@/components/ui/champ-decimal"
import { SelectNatif } from "@/components/ui/select-natif"
import { formatNombre, symboleDevise } from "@/lib/format-utils"
import { useDevise } from "@/hooks/use-devise"
import { apresChangementDeChoix } from "@/lib/saisie/changement-de-choix"
import { lireJson } from "@/hooks/use-chargement"
import { EchecChargement } from "@/components/verger/EchecChargement"
import { lignesDe, lireListesDeChoix, useListesDeChoix } from "@/hooks/use-listes-de-choix"
import { ListesNonLues } from "@/components/ui/listes-non-lues"
import { saisieInvalide } from "@/lib/saisie/saisies-invalides"

const TYPES_PROJET: Array<{ value: TypeFormation; label: string; icon: React.ComponentType<{ className?: string }>; description: string }> = [
  { value: "forestier_futaie", label: "Futaie forestière", icon: Trees, description: "Bois d'œuvre, cycle long (50-150 ans). Ex : chêne, hêtre, douglas." },
  { value: "forestier_taillis", label: "Taillis forestier", icon: TreeDeciduous, description: "Bois de chauffage, coupe rase 20-30 ans. Ex : châtaignier, charme." },
  { value: "agroforesterie", label: "Agroforesterie", icon: Leaf, description: "Arbres dans parcelle agricole, faible densité (40-100/ha)." },
  { value: "haie", label: "Haie / Bocage", icon: Fence, description: "Plantation linéaire, brise-vent, biodiversité, 3-5 plants/m." },
  { value: "bosquet", label: "Bosquet / Îlot boisé", icon: TreeDeciduous, description: "Petit massif boisé < 4 ha, biodiversité, ombre animaux." },
  { value: "verger", label: "Verger fruitier", icon: Apple, description: "Production fruits, gestion individuelle des arbres." },
]

/** Premier choix : on plante un verger, une haie ou du bois ; le détail ne concerne que le bois. */
const FAMILLES = [
  { value: "verger", label: "Un verger", description: "Arbres fruitiers, suivis un par un ou en lot.", icon: Apple },
  { value: "haie", label: "Une haie", description: "Plantation linéaire, brise-vent, biodiversité.", icon: Fence },
  { value: "bois", label: "Du bois", description: "Futaie, taillis, bosquet ou agroforesterie.", icon: Trees },
] as const
type Famille = (typeof FAMILLES)[number]["value"]
const TYPES_BOIS = TYPES_PROJET.filter(({ value }) => value !== "verger" && value !== "haie")
const familleDe = (type: TypeFormation | ""): Famille | "" => (type === "verger" || type === "haie" ? type : type ? "bois" : "")

/** Au verger et en haie, on ne replante pas « après coupe » : mêmes natures, dans les mots du terrain. */
const NATURES_VERGER: Array<{ value: string; label: string; description: string }> = [
  { value: "boisement", label: "Première plantation", description: "Nouveau rang ou nouvelle parcelle" },
  { value: "replantation_apres_mortalite", label: "Remplacement", description: "À la place d’arbres morts ou arrachés" },
  { value: "regarnissage", label: "Complément de rang", description: "Combler les manques d’une plantation" },
]

const NATURES: Array<{ value: string; label: string; description: string }> = [
  { value: "replantation_apres_coupe", label: "Replantation après coupe", description: "Replanter après une coupe rase, programmée ou non (scolytes, tempête, etc.)" },
  { value: "boisement", label: "Boisement (terrain nu)", description: "Première plantation sur terrain non boisé (prairie, friche)" },
  { value: "replantation_apres_mortalite", label: "Replantation après mortalité", description: "Remplacer des arbres morts ou improductifs (sécheresse, maladie)" },
  { value: "regarnissage", label: "Regarnissage", description: "Compléter les manquants d'une plantation existante" },
  { value: "renouvellement", label: "Renouvellement progressif", description: "Renouveler progressivement un peuplement (futaie irrégulière)" },
]

const CAUSES: Array<{ value: string; label: string; description: string }> = [
  { value: "premiere_plantation", label: "Première plantation", description: "Plantation sur terrain non boisé (prairie, friche, parcelle nue) — aucune coupe préalable" },
  { value: "coupe_programmee", label: "Coupe rase programmée", description: "Coupe d'exploitation prévue dans le plan de gestion" },
  { value: "scolytes", label: "Scolytes", description: "Attaque parasitaire (épicéa, douglas, sapin, frêne)" },
  { value: "tempete", label: "Tempête / Chablis", description: "Arbres renversés par le vent" },
  { value: "secheresse", label: "Sécheresse / Dépérissement", description: "Mortalité due au stress hydrique ou au changement climatique" },
  { value: "incendie", label: "Incendie", description: "Replantation après destruction par le feu" },
  { value: "maladie", label: "Maladie", description: "Chalarose du frêne, encre du châtaignier, etc." },
  { value: "echec_plantation", label: "Échec plantation précédente", description: "La plantation précédente n'a pas pris" },
  { value: "renouvellement_normal", label: "Renouvellement de cycle", description: "Fin de cycle naturel du peuplement" },
  { value: "autre", label: "Autre", description: "Préciser dans les notes" },
]

const TYPES_PLANT = ["Scion", "Fléché", "Baliveau", "Haute-tige", "Demi-tige", "Basse-tige"] as const
const CONDUITES = ["Gobelet", "Axe central", "Palmette", "Espalier", "Libre"] as const
const LABELS_PROVENANCE = [
  "MFR contrôlé",
  "Végétal Local",
  "Plante Bleue",
  "Pépinière certifiée Bio",
  "Aucun",
] as const

type EssenceItem = {
  source: "forestiere" | "fruitier" | "bocagere"
  sousType?: EspeceTypeVerger
  id: string
  nom: string
  nomLatin: string
  croissance?: string
  conseils?: string
  porteGreffeRequis?: boolean
}

const STEPS = [
  { label: "Type", titre: "type de projet", icon: Trees },
  { label: "Localisation", titre: "localisation", icon: MapPin },
  { label: "Essences", titre: "essences et densité", icon: Sprout },
  { label: "Calendrier", titre: "calendrier et budget", icon: CalendarClock },
  { label: "Récap", titre: "récapitulatif", icon: CheckSquare },
] as const

interface RangSaisi { cle: number; rang: string; variete: string; provenance: string; porteGreffeId: string; nombrePlants: string }
const rangVide = (cle: number): RangSaisi => ({ cle, rang: "", variete: "", provenance: "", porteGreffeId: "", nombrePlants: "" })
const plantsDesRangs = (rangs: readonly RangSaisi[]) => rangs.reduce((s, r) => s + (Number(r.nombrePlants) || 0), 0)

interface WizardState {
  step: number
  nom: string
  typeFormation: TypeFormation | ""
  nature: string
  // Contexte replantation
  cause: string
  peuplementPrecedent: string
  essencePrecedente: string
  ageAvantCoupe: string
  surfacePrecedenteHa: string
  productionBoisId: string
  // Localisation
  parcelleGeoId: string
  zoneVergerId: string
  surfaceHa: string
  essenceId: string
  essenceLibre: string
  varieteOuProvenance: string
  // PROMPT 09 — Champs verger fruitier / agroforesterie fruitière
  porteGreffeId: string
  typePlant: string
  conduite: string
  labelProvenance: string
  nombrePlants: string
  densitePlantsParHa: string
  ecartementRang: string
  ecartementPlant: string
  pepiniere: string
  prixUnitaire: string
  budgetPrevu: string
  datePlantationPrevue: string
  protectionType: string
  objectifs: string
  notes: string
  /** Verger : variété, provenance et porte-greffe de chaque rang. Vide = plants non détaillés. */
  rangs: RangSaisi[]
}

const INITIAL: WizardState = {
  step: 1,
  nom: "",
  typeFormation: "",
  nature: "boisement",
  cause: "",
  peuplementPrecedent: "",
  essencePrecedente: "",
  ageAvantCoupe: "",
  surfacePrecedenteHa: "",
  productionBoisId: "",
  parcelleGeoId: "",
  zoneVergerId: "",
  surfaceHa: "",
  essenceId: "",
  essenceLibre: "",
  varieteOuProvenance: "",
  porteGreffeId: "",
  typePlant: "",
  conduite: "",
  labelProvenance: "",
  nombrePlants: "",
  densitePlantsParHa: "",
  ecartementRang: "",
  ecartementPlant: "",
  pepiniere: "",
  prixUnitaire: "",
  budgetPrevu: "",
  datePlantationPrevue: "",
  protectionType: "",
  objectifs: "",
  notes: "",
  rangs: [],
}

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  onSuccess?: () => void
  /** État initial pour pré-remplir le wizard (ex: depuis une coupe) */
  prefill?: Partial<WizardState>
  /** Ouvre la liste des campagnes quand l'assistant est lancé d'un autre onglet. */
  onVoirCampagnes?: () => void
}

export function AssistantPlantationDialog({ open, onOpenChange, onSuccess, prefill, onVoirCampagnes }: Props) {
  const devise = useDevise()
  const symbole = devise === null ? "—" : symboleDevise(devise)
  const { toast } = useToast()
  const [state, setState] = React.useState<WizardState>(() => ({ ...INITIAL, ...(prefill || {}) }))
  // Ticket cmsog29er — tant que l'utilisateur n'a pas édité lui-même le
  // nombre de plants, il reste dérivé de surface × densité et se recalcule à
  // CHAQUE changement (clic essence inclus). L'ancien garde `!nombrePlants`
  // figeait la première valeur : 0,03 ha × 2750 = 83 plants persistés avec
  // une densité de 2250/ha après le clic « Châtaignier ».
  const [plantsEditesManuellement, setPlantsEditesManuellement] = React.useState<boolean>(
    () => Boolean(prefill?.nombrePlants)
  )
  const [budgetEditeManuellement, setBudgetEditeManuellement] = React.useState<boolean>(
    () => Boolean(prefill?.budgetPrevu)
  )
  // Densité saisie par l'utilisateur : tant qu'elle ne l'est pas, elle suit
  // le type de plantation. Remplie une fois puis figée, elle gardait la
  // densité du verger après un passage à « Haie », et le nombre de plants
  // enregistré en découlait (équipe debug, D84).
  const [densiteEditeeManuellement, setDensiteEditeeManuellement] = React.useState<boolean>(
    () => Boolean(prefill?.densitePlantsParHa)
  )
  const [parcelles, setParcelles] = React.useState<Array<{ id: string; nom: string; surface: number | null }>>([])
  const [zonesVerger, setZonesVerger] = React.useState<Array<{ id: number; nom: string }>>([])
  const [coupes, setCoupes] = React.useState<Array<{ id: number; date: string; volumeM3: number | null; arbre: ArbreCible | null; lotArbres?: LotCible | null; effectifConcerne?: number | null }>>([])
  const [submitting, setSubmitting] = React.useState(false)
  // PROMPT 09 — essences contextuelles (forestières + fruitiers + bocagères)
  const [essencesDispo, setEssencesDispo] = React.useState<EssenceItem[]>([])
  // « Chargement des essences… » restait affiché pour toujours quand la lecture échouait.
  const [lectureEssences, setLectureEssences] = React.useState<"en cours" | "lue" | "ratée">("en cours")
  const [essaiEssences, setEssaiEssences] = React.useState(0)
  const [portesGreffeNonLus, setPortesGreffeNonLus] = React.useState(false)
  const [essaiPortesGreffe, setEssaiPortesGreffe] = React.useState(0)
  const [portesGreffe, setPortesGreffe] = React.useState<
    Array<{ id: string; nom: string; vigueur: number; precocite: number; notes: string | null }>
  >([])

  const listes = useListesDeChoix(React.useCallback(async (encoreUtile) => open
    ? lireListesDeChoix({
        "parcelles": { url: "/api/parcelles", recevoir: (json) => setParcelles(lignesDe<(typeof parcelles)[number]>(json)) },
        "zones de verger": { url: "/api/arbres/zones", recevoir: (json) => setZonesVerger(lignesDe<(typeof zonesVerger)[number]>(json)) },
        // Coupes (abattages) pour le workflow "replanter après coupe"
        "coupes enregistrées": { url: "/api/arbres/bois?type=abattage", recevoir: (json) => setCoupes(lignesDe<(typeof coupes)[number]>(json)) },
      }, encoreUtile)
    : [], [open]))

  // À chaque OUVERTURE, repartir d'un brouillon neuf : la remise à zéro
  // différée de la fermeture (animation) a pu être annulée par une réouverture
  // immédiate, qui reprenait la surface du brouillon abandonné (D186).
  const etaitOuvert = React.useRef(false)
  React.useEffect(() => {
    const ouverture = open && !etaitOuvert.current
    etaitOuvert.current = open
    if (!open) return
    if (ouverture) {
      setState({ ...INITIAL, ...(prefill || {}) })
      setPlantsEditesManuellement(Boolean(prefill?.nombrePlants))
      setBudgetEditeManuellement(Boolean(prefill?.budgetPrevu))
      setDensiteEditeeManuellement(Boolean(prefill?.densitePlantsParHa))
      return
    }
    if (prefill) {
      setState((s) => ({ ...s, ...prefill }))
      if (prefill.nombrePlants) setPlantsEditesManuellement(true)
      if (prefill.budgetPrevu) setBudgetEditeManuellement(true)
      if (prefill.densitePlantsParHa) setDensiteEditeeManuellement(true)
    }
  }, [open, prefill])

  React.useEffect(() => {
    if (!open) {
      const timer = setTimeout(() => {
        setState({ ...INITIAL, ...(prefill || {}) })
        setPlantsEditesManuellement(Boolean(prefill?.nombrePlants))
        setBudgetEditeManuellement(Boolean(prefill?.budgetPrevu))
        setDensiteEditeeManuellement(Boolean(prefill?.densitePlantsParHa))
      }, 300)
      return () => clearTimeout(timer)
    }
  }, [open, prefill])

  const [porteGreffeRetire, setPorteGreffeRetire] = React.useState<{ nom: string; essenceId: string } | null>(null)
  const update = (patch: Partial<WizardState>) => setState((s) => ({ ...s, ...patch }))
  const auVerger = state.typeFormation === "verger"
  const natures = auVerger || state.typeFormation === "haie" ? NATURES_VERGER : NATURES
  // Une nature propre au bois ne reste pas choisie sur un verger, ni l'inverse.
  const choisirType = (typeFormation: TypeFormation) => {
    const proposees = typeFormation === "verger" || typeFormation === "haie" ? NATURES_VERGER : NATURES
    update({ typeFormation, ...(proposees.some((n) => n.value === state.nature) ? {} : { nature: "boisement", cause: "", productionBoisId: "" }), ...(typeFormation === "verger" ? {} : { rangs: [] }) })
  }
  const [boisOuvert, setBoisOuvert] = React.useState(false)
  const famille = familleDe(state.typeFormation) || (boisOuvert ? "bois" : "")
  // Le nombre de plants d'un verger détaillé est la somme de ses rangs.
  const changerRangs = (rangs: RangSaisi[]) => {
    setPlantsEditesManuellement(true)
    update({ rangs, ...(rangs.length > 0 ? { nombrePlants: String(plantsDesRangs(rangs)) } : {}) })
  }
  const changerRang = (cle: number, champs: Partial<RangSaisi>) => changerRangs(state.rangs.map((r) => (r.cle === cle ? { ...r, ...champs } : r)))

  const canContinue = (): boolean => {
    switch (state.step) {
      case 1:
        return !!state.typeFormation && !!state.nom.trim()
      case 2:
        return true // localisation optionnelle
      case 3:
        return !!state.essenceId || !!state.essenceLibre.trim()
      case 4:
        return !!state.datePlantationPrevue
      default:
        return true
    }
  }

  // FB-3MFE88 — chaque champ porte son refus (négatif, décimales, illisible) :
  // l'étape ne se passe pas tant qu'il en reste un.
  const etapeRef = React.useRef<HTMLDivElement>(null)
  // Chaque étape s'ouvre à son début, titre annoncé, y compris au retour. Pas à
  // l'ouverture : la fenêtre place elle-même le focus.
  const titreRef = React.useRef<HTMLHeadingElement>(null)
  const etapeAffichee = React.useRef<number | null>(null)
  React.useEffect(() => {
    const precedente = etapeAffichee.current
    etapeAffichee.current = open ? state.step : null
    if (!open || precedente === null || precedente === state.step) return
    if (etapeRef.current) etapeRef.current.scrollTop = 0
    titreRef.current?.focus({ preventScroll: true })
  }, [open, state.step])
  const next = () => {
    const refuse = etapeRef.current?.querySelector<HTMLInputElement>("input:invalid")
    if (refuse) {
      refuse.reportValidity()
      refuse.focus()
      return
    }
    setState((s) => ({ ...s, step: Math.min(s.step + 1, 6) }))
  }
  const prev = () => setState((s) => ({ ...s, step: Math.max(s.step - 1, 1) }))

  const estReplantation = state.nature === "replantation_apres_coupe" || state.nature === "replantation_apres_mortalite"

  const handleSubmit = async () => {
    if (saisieInvalide()) return
    setSubmitting(true)
    try {
      // Résolution du nom d'essence à persister selon la source sélectionnée.
      const selectedItem = essencesDispo.find((e) => e.id === state.essenceId)
      const essenceLibre = selectedItem ? selectedItem.nom : state.essenceLibre || null
      // Si essence fruitière → on persiste aussi son especeId (champ Espece.id).
      const especeIdFruitier =
        selectedItem?.source === "fruitier"
          ? selectedItem.id.replace(/^fruitier::/, "")
          : null

      // Verger : une essence fruitière saisie en libre (ex. Maracuja, absente du
      // catalogue) devient une espèce perso réutilisable, retrouvable ensuite.
      let especeId = especeIdFruitier
      if (!especeId && accepteChampsFruitiers(state.typeFormation) && state.essenceLibre.trim()) {
        try {
          const r = await fetch("/api/especes", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              id: state.essenceLibre.trim(),
              type: "arbre_fruitier",
              uniteRendement: "kg_arbre",
              vivace: true,
              aPlanifier: false,
            }),
          })
          if (r.ok) {
            const created = await r.json().catch(() => null)
            if (created?.id) especeId = created.id
          }
        } catch {
          // non bloquant : l'arbre gardera l'essence en texte libre.
        }
      }

      const varietes = [...new Set(state.rangs.map((r) => r.variete.trim()).filter(Boolean))].join(", ")
      const payload = {
        nom: state.nom.trim(),
        ...(state.rangs.length > 0 ? { lignes: state.rangs.map(({ rang, variete, provenance, porteGreffeId, nombrePlants }) => ({ rang, variete, provenance, porteGreffeId: (essenceDuCatalogue && porteGreffeId) || null, nombrePlants: Number(nombrePlants) })) } : {}),
        typeFormation: state.typeFormation,
        nature: state.nature,
        // Champs masqués hors replantation : une saisie abandonnée ne part pas.
        cause: (estReplantation && state.cause) || null,
        peuplementPrecedent: (estReplantation && state.peuplementPrecedent) || null,
        essencePrecedente: (estReplantation && state.essencePrecedente) || null,
        ageAvantCoupe: (estReplantation && state.ageAvantCoupe) || null,
        surfacePrecedenteHa: (estReplantation && state.surfacePrecedenteHa) || null,
        productionBoisId: (estReplantation && state.productionBoisId) || null,
        parcelleGeoId: state.parcelleGeoId || null,
        zoneVergerId: state.zoneVergerId || null,
        surfaceHa: state.surfaceHa || null,
        especeId,
        essenceLibre,
        varieteOuProvenance: (state.rangs.length > 0 ? varietes.slice(0, 200) : state.varieteOuProvenance) || null,
        // Seulement ce que le récapitulatif affiche : une valeur masquée ne part pas.
        // Rangs détaillés : chacun porte le sien.
        porteGreffeId: (state.rangs.length === 0 && essenceDuCatalogue && state.porteGreffeId) || null,
        typePlant: (essenceFruitiere && state.typePlant) || null,
        conduite: (essenceFruitiere && state.conduite) || null,
        labelProvenance: state.labelProvenance || null,
        nombrePlants: state.nombrePlants || null,
        densitePlantsParHa: state.densitePlantsParHa || null,
        ecartementRang: state.ecartementRang || null,
        ecartementPlant: state.ecartementPlant || null,
        pepiniere: state.pepiniere || null,
        prixUnitaire: state.prixUnitaire || null,
        budgetPrevu: state.budgetPrevu || null,
        datePlantationPrevue: state.datePlantationPrevue || null,
        protectionType: state.protectionType || null,
        objectifs: state.objectifs || null,
        notes: state.notes || null,
        genererEtapes: true,
      }
      const res = await fetch("/api/arbres/campagnes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      })
      if (res.ok) {
        await res.json()
        setState((s) => ({ ...s, step: 6 }))
        onSuccess?.()
      } else {
        const err = await res.json().catch(() => null)
        toast({ title: "Erreur", description: err?.error || "Création impossible", variant: "destructive" })
      }
    } catch {
      toast({ title: "Erreur", description: "Erreur réseau lors de la création de la campagne", variant: "destructive" })
    } finally {
      setSubmitting(false)
    }
  }

  // PROMPT 09 — Charger les essences contextuelles selon typeFormation.
  React.useEffect(() => {
    if (!state.typeFormation) {
      setEssencesDispo([])
      return
    }
    // Le dernier type choisi gagne : les essences d'un type précédent ne s'affichent plus.
    let actif = true
    // Les essences du type précédent ne restent pas proposées pendant la lecture.
    setEssencesDispo([])
    setLectureEssences("en cours")
    lireJson<{ data?: EssenceItem[] }>(`/api/verger/essences-disponibles?type=${state.typeFormation}`)
      .then((d) => {
        if (!actif) return
        setEssencesDispo(d.data || [])
        setLectureEssences("lue")
      })
      .catch(() => { if (actif) setLectureEssences("ratée") })
    // reset des sélections dépendantes du type
    setPortesGreffe([])
    if (state.essenceId) update({ essenceId: "", porteGreffeId: "" })
    return () => { actif = false }
  }, [state.typeFormation, essaiEssences]) // eslint-disable-line react-hooks/exhaustive-deps

  // PROMPT 09 — Quand essence fruitière sélectionnée, charger ses porte-greffes.
  const essenceItemSelectionnee = essencesDispo.find((e) => e.id === state.essenceId)
  React.useEffect(() => {
    setPortesGreffeNonLus(false)
    if (!essenceItemSelectionnee || essenceItemSelectionnee.source !== "fruitier") {
      setPortesGreffe([])
      if (state.porteGreffeId) update({ porteGreffeId: "" })
      return
    }
    const especeId = essenceItemSelectionnee.id.replace(/^fruitier::/, "")
    // La dernière essence choisie gagne.
    let actif = true
    setPortesGreffe([])
    lireJson<{ data?: typeof portesGreffe }>(`/api/verger/porte-greffes?especeId=${encodeURIComponent(especeId)}`)
      .then((d) => { if (actif) setPortesGreffe(d.data || []) })
      .catch(() => { if (actif) setPortesGreffeNonLus(true) })
    return () => { actif = false }
  }, [state.essenceId, essaiPortesGreffe]) // eslint-disable-line react-hooks/exhaustive-deps

  // Auto-calcul densité par défaut quand on choisit le type
  // Bug densité haie : le référentiel exprime les haies en plants/100m
  // linéaires (100 m ≈ 0,01 ha) alors que le champ est en plants/ha →
  // conversion ×100 à l'injection, sans toucher au fichier data partagé.
  const facteurDensite = state.typeFormation === "haie" ? 100 : 1
  React.useEffect(() => {
    if (!state.typeFormation || densiteEditeeManuellement) return
    const def = DENSITES_DEFAUT[state.typeFormation as TypeFormation]
    if (def) {
      const facteur = state.typeFormation === "haie" ? 100 : 1
      const moyen = Math.round(((def.min + def.max) / 2) * facteur)
      update({ densitePlantsParHa: moyen.toString() })
    }
  }, [state.typeFormation]) // eslint-disable-line react-hooks/exhaustive-deps

  // Auto-calcul nombre de plants = surface × densité, recalculé à CHAQUE
  // changement de surface ou de densité tant que l'utilisateur n'a pas saisi
  // lui-même le nombre de plants (ticket cmsog29er).
  React.useEffect(() => {
    if (plantsEditesManuellement) return
    // Une valeur dérivée qui n'est plus calculable est vidée, pas conservée :
    // surface remise à zéro, les 20 plants d'avant partaient encore (D184).
    const s = parseFloat(state.surfaceHa)
    const d = parseFloat(state.densitePlantsParHa)
    const suivant = Number.isFinite(s) && Number.isFinite(d) && s >= 0 && d >= 0 ? Math.round(s * d).toString() : ""
    if (suivant !== state.nombrePlants) update({ nombrePlants: suivant })
  }, [state.surfaceHa, state.densitePlantsParHa, plantsEditesManuellement]) // eslint-disable-line react-hooks/exhaustive-deps

  // D381 — le budget prérempli (plants × prix unitaire) suit AUSSI le nombre
  // de plants : corrigé de 12 à 16 plants, il restait à 12 × 3,35 €. Il n'est
  // figé que s'il a été saisi à la main.
  React.useEffect(() => {
    if (budgetEditeManuellement) return
    const suivant = budgetAutomatique(state.nombrePlants, state.prixUnitaire)
    if (suivant !== state.budgetPrevu) update({ budgetPrevu: suivant })
  }, [state.nombrePlants, state.prixUnitaire, budgetEditeManuellement]) // eslint-disable-line react-hooks/exhaustive-deps

  // Symétrique : le nombre de plants saisi à la main refait la densité tant
  // qu'elle n'a pas été saisie elle aussi. Sinon le dossier gardait la densité
  // par défaut du type (500 plants/ha) pour 10 plants sur 0,1 ha (équipe debug, D288).
  React.useEffect(() => {
    if (!plantsEditesManuellement || densiteEditeeManuellement) return
    const s = parseFloat(state.surfaceHa)
    const n = parseFloat(state.nombrePlants)
    if (!Number.isFinite(s) || !Number.isFinite(n) || s <= 0 || n < 0) return
    const suivante = Math.round(n / s).toString()
    if (suivante !== state.densitePlantsParHa) update({ densitePlantsParHa: suivante })
  }, [state.surfaceHa, state.nombrePlants, plantsEditesManuellement, densiteEditeeManuellement]) // eslint-disable-line react-hooks/exhaustive-deps

  const progress = ((state.step - 1) / STEPS.length) * 100

  const aides = state.typeFormation ? getAidesByType(state.typeFormation) : []
  // essencesDispo + porteGreffe désormais dans le state (chargés via API).
  const etapesTypes = state.typeFormation ? ETAPES_TYPES[state.typeFormation as TypeFormation] || [] : []
  // Une essence saisie librement dans un verger est un fruitier hors catalogue :
  // type de plant et conduite la concernent, le porte-greffe demande une essence du catalogue.
  const essenceDuCatalogue = essenceItemSelectionnee?.source === "fruitier"
  const essenceFruitiere = essenceDuCatalogue
    || (!essenceItemSelectionnee && accepteChampsFruitiers(state.typeFormation) && Boolean(state.essenceLibre.trim()))

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* FB-H46NTT — la bulle de l'assistant recouvrait les actions sur téléphone (globals.css). */}
      <DialogContent data-masque-bulle className="sm:max-w-[700px] max-h-[90dvh] flex flex-col overflow-hidden">
        <DialogHeader className="flex-shrink-0">
          <div className="flex items-center gap-2">
            <Wand2 className="h-5 w-5 text-green-600" />
            <DialogTitle>
              {state.step === 6 ? "Campagne créée !" : "Assistant Plantation"}
            </DialogTitle>
          </div>
          <DialogDescription className="sr-only">
            Assistant pas-à-pas pour préparer une campagne de plantation
          </DialogDescription>

          {state.step < 6 && (
            <div className="space-y-2">
              <div className="w-full bg-slate-200 rounded-full h-2 overflow-hidden">
                <div className="bg-green-500 h-full transition-all duration-300" style={{ width: `${progress}%` }} />
              </div>
              <div className="flex justify-between">
                {STEPS.map((stepDef, index) => {
                  const stepNum = index + 1
                  const isCurrent = stepNum === state.step
                  const isDone = stepNum < state.step
                  const Icon = stepDef.icon
                  return (
                    <div
                      key={stepDef.label}
                      className={`flex flex-col items-center gap-1 text-xs ${isCurrent ? "text-green-600 font-medium" : isDone ? "text-green-500" : "text-muted-foreground"}`}
                    >
                      <div className={`w-6 h-6 rounded-full flex items-center justify-center border-2 ${isCurrent ? "border-green-500 bg-green-500 text-white" : isDone ? "border-green-500 bg-green-50 text-green-600" : "border-slate-300 bg-white text-slate-400"}`}>
                        {isDone ? <Check className="h-3 w-3" /> : <Icon className="h-3 w-3" />}
                      </div>
                      <span className="hidden sm:inline">{stepDef.label}</span>
                    </div>
                  )
                })}
              </div>
            </div>
          )}
        </DialogHeader>

        <div ref={etapeRef} className="flex-1 min-h-0 overflow-y-auto py-4">
          {state.step < 6 && (
            <h3 ref={titreRef} tabIndex={-1} className="mb-3 text-sm font-semibold text-green-800 focus:outline-none">
              Étape {state.step} sur {STEPS.length} : {STEPS[state.step - 1].titre}
            </h3>
          )}
          {/* Step 1: Type de projet + Nature (replantation ou non) */}
          {state.step === 1 && (
            <div className="space-y-4">
              <div>
                <p id="campagne-type-plantation" className="text-sm font-medium">Que plantez-vous ? <span className="text-red-500">*</span></p>
                <div role="group" aria-labelledby="campagne-type-plantation" className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-3">
                  {FAMILLES.map(({ value, ...f }) => (
                    <ChoixType key={value} {...f} selected={famille === value} onClick={() => {
                      setBoisOuvert(value === "bois")
                      if (value === "bois") { if (famille !== "bois") update({ typeFormation: "" }) } else choisirType(value)
                    }} />
                  ))}
                </div>
                {famille === "bois" && (
                  <div role="group" aria-label="Type de plantation de bois" className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {TYPES_BOIS.map(({ value, ...t }) => <ChoixType key={value} {...t} selected={state.typeFormation === value} onClick={() => choisirType(value)} />)}
                  </div>
                )}
              </div>
              <div>
                <Label htmlFor="campagne-nature-de-l-operation">{auVerger ? "Ce que vous faites" : "Nature de l’opération"} <span className="text-red-500">*</span></Label>
                <Select value={state.nature} onValueChange={(v) => update({ nature: v })}>
                  <SelectTrigger id="campagne-nature-de-l-operation"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {natures.map((n) => (
                      <SelectItem key={n.value} value={n.value}>
                        <div className="flex flex-col">
                          <span>{n.label}</span>
                          <span className="text-xs text-muted-foreground">{n.description}</span>
                        </div>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label htmlFor="campagne-nom-de-la-campagne">Nom de la campagne <span className="text-red-500">*</span></Label>
                <Input id="campagne-nom-de-la-campagne"
                  value={state.nom}
                  onChange={(e) => update({ nom: e.target.value })}
                  placeholder={auVerger ? "ex : Poiriers du rang B, hiver 2027" : "ex : Parcelle Nord 2027"}
                />
              </div>
            </div>
          )}

          {/* Step 2: Localisation + Contexte replantation (si applicable) */}
          {state.step === 2 && (
            <div className="space-y-4">
              {/* Bloc Contexte de replantation - affiché uniquement pour les natures de replantation */}
              {estReplantation && (
                <Card className="border-amber-300 bg-amber-50/50">
                  <CardContent className="p-4 space-y-3">
                    <p className="text-sm font-medium flex items-center gap-2 text-amber-900">
                      <HelpCircle className="h-4 w-4" />
                      Contexte de la replantation
                    </p>

                    <div>
                      <Label htmlFor="campagne-cause-de-la-replantation">Cause de la replantation</Label>
                      <Select value={state.cause || "_none"} onValueChange={(v) => update({ cause: v === "_none" ? "" : v })}>
                        <SelectTrigger id="campagne-cause-de-la-replantation"><SelectValue placeholder="Non précisée" /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="_none">Non précisée</SelectItem>
                          {CAUSES.filter((c) => famille === "bois" || !["coupe_programmee", "scolytes", "renouvellement_normal"].includes(c.value)).map((c) => (
                            <SelectItem key={c.value} value={c.value}>
                              <div className="flex flex-col">
                                <span>{c.label}</span>
                                <span className="text-xs text-muted-foreground">{c.description}</span>
                              </div>
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    {famille === "bois" && coupes.length > 0 && (
                      <div>
                        <Label htmlFor="campagne-lier-a-une-coupe-abattage">Lier à une coupe / abattage déjà enregistré (optionnel)</Label>
                        <Select value={state.productionBoisId || "_none"} onValueChange={(v) => {
                          // Lier une coupe renseigne l'essence précédente, sauf si elle a été saisie à la main.
                          const essenceDe = (id: string) => { const coupe = coupes.find((c) => String(c.id) === id); return (coupe && cibleDe(coupe).espece) ?? "" }
                          update({
                            productionBoisId: v === "_none" ? "" : v,
                            essencePrecedente: apresChangementDeChoix(state.essencePrecedente.trim(), essenceDe(state.productionBoisId), essenceDe(v)),
                          })
                        }}>
                          <SelectTrigger id="campagne-lier-a-une-coupe-abattage"><SelectValue placeholder="Aucune coupe liée" /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="_none">Aucune coupe</SelectItem>
                            {coupes.map((c) => (
                              <SelectItem key={c.id} value={String(c.id)}>
                                {jourAffiche(c.date)}
                                {c.arbre || c.lotArbres ? ` — ${cibleDe(c).libelle}` : ""}
                                {c.volumeM3 ? ` (${formatNombre(c.volumeM3, 3)} m³)` : ""}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    )}

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <Label htmlFor="campagne-essence-precedente">{famille === "bois" ? "Essence précédente" : "Espèce remplacée"}</Label>
                        <Input id="campagne-essence-precedente"
                          value={state.essencePrecedente}
                          onChange={(e) => update({ essencePrecedente: e.target.value })}
                          placeholder={famille === "bois" ? "ex: Épicéa commun" : "ex : Poirier"}
                        />
                      </div>
                      {famille === "bois" && <div>
                        <ChampCampagne
                          champ="ageAvantCoupe"
                          label="Âge au moment de la coupe (années)"
                          value={state.ageAvantCoupe}
                          onValeur={(v) => update({ ageAvantCoupe: v })}
                          placeholder="ex: 50"
                        />
                      </div>}
                    </div>

                    {famille === "bois" && <><div>
                      <ChampCampagne
                        champ="surfacePrecedenteHa"
                        label="Surface initiale (ha) avant la coupe"
                        value={state.surfacePrecedenteHa}
                        onValeur={(v) => update({ surfacePrecedenteHa: v })}
                        placeholder="ex: 2.5"
                      />
                    </div>

                    <div>
                      <Label htmlFor="campagne-description-du-peuplement-precedent">Description du peuplement précédent</Label>
                      <Textarea id="campagne-description-du-peuplement-precedent"
                        value={state.peuplementPrecedent}
                        onChange={(e) => update({ peuplementPrecedent: e.target.value })}
                        rows={2}
                        placeholder="ex: Pessière pure de 50 ans, détruite par scolytes. Sol acide, exposition Nord."
                      />
                    </div></>}
                  </CardContent>
                </Card>
              )}

              <p className="text-sm text-muted-foreground">
                Rattacher la campagne à une parcelle géoréférencée ou une zone de verger (optionnel).
              </p>
              <ListesNonLues listes={listes} suite="La campagne peut se rattacher plus tard." />

              {parcelles.length > 0 && (
                <div>
                  <Label htmlFor="campagne-parcelle-georeferencee">Parcelle géoréférencée</Label>
                  <Select value={state.parcelleGeoId || "_none"} onValueChange={(v) => update({ parcelleGeoId: v === "_none" ? "" : v })}>
                    <SelectTrigger id="campagne-parcelle-georeferencee"><SelectValue placeholder="Aucune" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="_none">Aucune parcelle</SelectItem>
                      {parcelles.map((p) => (
                        <SelectItem key={p.id} value={p.id}>
                          {p.nom}{p.surface ? ` — ${formatNombre(p.surface, 2)} ha` : ""}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}

              {zonesVerger.length > 0 && (
                <div>
                  <Label htmlFor="campagne-zone-de-verger">Zone de verger</Label>
                  <Select value={state.zoneVergerId || "_none"} onValueChange={(v) => update({ zoneVergerId: v === "_none" ? "" : v })}>
                    <SelectTrigger id="campagne-zone-de-verger"><SelectValue placeholder="Aucune" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="_none">Aucune zone</SelectItem>
                      {zonesVerger.map((z) => (
                        <SelectItem key={z.id} value={String(z.id)}>{z.nom}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}

              <div>
                <ChampCampagne
                  champ="surfaceHa"
                  label={estReplantation ? "Surface à replanter (hectares)" : "Surface à planter (hectares)"}
                  value={state.surfaceHa}
                  onValeur={(v) => update({ surfaceHa: v })}
                  placeholder="ex: 1.5"
                />
                <p className="text-xs text-muted-foreground mt-1">
                  Pour une haie, 100 mètres linéaires ≈ 0,01 ha de référence. La surface sert au calcul de densité.
                </p>
              </div>
            </div>
          )}

          {/* Step 3: Essences & densité */}
          {state.step === 3 && (
            <div className="space-y-4">
              <div>
                <p id="campagne-essence" className="text-sm font-medium">Essence principale <span className="text-red-500">*</span></p>
                {lectureEssences === "ratée" && <EchecChargement message="Les essences n’ont pas pu être chargées." onReessayer={() => setEssaiEssences((n) => n + 1)} />}
                <ListesNonLues listes={{ nonLues: portesGreffeNonLus ? ["porte-greffes de cette espèce"] : [], enCours: false, reessayer: () => setEssaiPortesGreffe((n) => n + 1) }} suite="" />
                {essencesDispo.length === 0 && lectureEssences !== "ratée" && state.typeFormation && (
                  <p className="text-xs text-muted-foreground mt-2">
                    {lectureEssences === "lue" ? "Aucune essence au référentiel pour ce type de plantation." : "Chargement des essences disponibles…"}
                  </p>
                )}
                <div role="group" aria-labelledby="campagne-essence" className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-2 max-h-64 overflow-y-auto">
                  {essencesDispo.map((e) => {
                    const selected = state.essenceId === e.id
                    return (
                      <button
                        key={e.id}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => {
                          if (selected) return // retoucher la même essence ne remet rien à zéro
                          // Le porte-greffe d'une autre essence ne suit pas : on le dit.
                          const retire = portesGreffe.find((pg) => pg.id === state.porteGreffeId)
                          setPorteGreffeRetire(retire ? { nom: retire.nom, essenceId: e.id } : null)
                          update({ essenceId: e.id, essenceLibre: "", porteGreffeId: "" })
                          // Auto-remplir densité depuis le référentiel forestier
                          // (seules les essences forestières exposent densitesParHa).
                          if (e.source === "forestiere") {
                            const fid = e.id.replace(/^forestiere::/, "")
                            const forest = ESSENCES_FORESTIERES.find((x) => x.id === fid)
                            if (forest) {
                              const d = forest.densitesParHa
                              if (state.typeFormation === "forestier_futaie" && d.futaie) {
                                update({ densitePlantsParHa: String(Math.round((d.futaie[0] + d.futaie[1]) / 2)) })
                              } else if (state.typeFormation === "forestier_taillis" && d.taillis) {
                                update({ densitePlantsParHa: String(Math.round((d.taillis[0] + d.taillis[1]) / 2)) })
                              } else if (state.typeFormation === "agroforesterie" && d.agroforesterie) {
                                update({ densitePlantsParHa: String(Math.round((d.agroforesterie[0] + d.agroforesterie[1]) / 2)) })
                              }
                            }
                          }
                        }}
                        className={`text-left p-2 rounded-lg border-2 text-sm transition-all ${selected ? "border-green-500 bg-green-50" : "border-slate-200 hover:border-slate-300"}`}
                      >
                        <div className="flex items-center gap-1">
                          <span className="font-medium">{e.nom}</span>
                          {/* QA cmsnnu2q2 — Fraise/Framboise sont des petits
                              fruits : les badger « Fruitier » les faisait
                              passer pour des arbres fruitiers. */}
                          {e.source === "fruitier" && e.sousType === "petit_fruit" && (
                            <Badge variant="outline" className="text-[10px] bg-purple-50 border-purple-200 text-purple-700">Petit fruit</Badge>
                          )}
                          {e.source === "fruitier" && e.sousType === "liane" && (
                            <Badge variant="outline" className="text-[10px] bg-violet-50 border-violet-200 text-violet-700">Liane</Badge>
                          )}
                          {e.source === "fruitier" && e.sousType !== "petit_fruit" && e.sousType !== "liane" && (
                            <Badge variant="outline" className="text-[10px] bg-rose-50 border-rose-200 text-rose-700">Fruitier</Badge>
                          )}
                          {e.source === "bocagere" && (
                            <Badge variant="outline" className="text-[10px] bg-emerald-50 border-emerald-200 text-emerald-700">Bocagère</Badge>
                          )}
                        </div>
                        {e.nomLatin && <div className="text-xs text-muted-foreground italic">{e.nomLatin}</div>}
                        {e.croissance && (
                          <Badge variant="outline" className="text-xs mt-1">
                            {libelleForesterie(e.croissance)}
                          </Badge>
                        )}
                      </button>
                    )
                  })}
                </div>
                <div className="mt-3">
                  <Label htmlFor="campagne-ou-saisir-une-essence-libre" className="text-xs">Ou saisir une essence libre</Label>
                  <Input id="campagne-ou-saisir-une-essence-libre"
                    value={state.essenceLibre}
                    onChange={(e) => update({ essenceLibre: e.target.value, essenceId: "" })}
                    placeholder="ex: Mélange feuillus, ou nom d'essence non listée"
                  />
                </div>
              </div>

              {essenceItemSelectionnee?.conseils && (
                <Card className="bg-blue-50 border-blue-200">
                  <CardContent className="p-3 text-sm flex gap-2">
                    <HelpCircle className="h-4 w-4 text-blue-600 flex-shrink-0 mt-0.5" />
                    <p className="text-blue-900">{essenceItemSelectionnee.conseils}</p>
                  </CardContent>
                </Card>
              )}

              {/* Bloc fruitier : porte-greffe + type de plant + conduite */}
              {essenceFruitiere && (
                <Card className="bg-rose-50/40 border-rose-200">
                  <CardContent className="p-4 space-y-3">
                    <p className="text-sm font-medium flex items-center gap-2 text-rose-900">
                      <Apple className="h-4 w-4" />
                      Spécificités fruitier
                    </p>
                    {essenceDuCatalogue && state.rangs.length === 0 && <div>
                      <Label htmlFor="campagne-porte-greffe" className="text-xs">Porte-greffe</Label>
                      <Select value={state.porteGreffeId} onValueChange={(v) => update({ porteGreffeId: v })}>
                        <SelectTrigger id="campagne-porte-greffe">
                          <SelectValue placeholder={portesGreffe.length === 0 ? "Aucun porte-greffe au référentiel pour cette espèce" : "Choisir un porte-greffe"} />
                        </SelectTrigger>
                        <SelectContent>
                          {portesGreffe.map((pg) => (
                            <SelectItem key={pg.id} value={pg.id}>
                              <div className="flex flex-col">
                                <span>{pg.nom}</span>
                                <span className="text-xs text-muted-foreground">Vigueur {pg.vigueur}/5 — Précocité {pg.precocite}/5</span>
                              </div>
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      {porteGreffeRetire?.essenceId === state.essenceId && !state.porteGreffeId && (
                        <p role="status" className="mt-1 text-xs text-amber-800">
                          « {porteGreffeRetire?.nom} » a été retiré : il était choisi pour une autre essence.
                        </p>
                      )}
                    </div>}
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <Label htmlFor="campagne-type-de-plant" className="text-xs">Type de plant</Label>
                        <Select value={state.typePlant} onValueChange={(v) => update({ typePlant: v })}>
                          <SelectTrigger id="campagne-type-de-plant"><SelectValue placeholder="—" /></SelectTrigger>
                          <SelectContent>
                            {TYPES_PLANT.map((t) => <SelectItem key={t} value={t}>{t}</SelectItem>)}
                          </SelectContent>
                        </Select>
                      </div>
                      <div>
                        <Label htmlFor="campagne-conduite" className="text-xs">Conduite</Label>
                        <Select value={state.conduite} onValueChange={(v) => update({ conduite: v })}>
                          <SelectTrigger id="campagne-conduite"><SelectValue placeholder="—" /></SelectTrigger>
                          <SelectContent>
                            {CONDUITES.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
                          </SelectContent>
                        </Select>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              )}

              {auVerger && (
                <RangsDuVerger rangs={state.rangs} portesGreffe={essenceDuCatalogue ? portesGreffe : []} onAjouter={() => changerRangs([...state.rangs, rangVide(Math.max(0, ...state.rangs.map((r) => r.cle)) + 1)])}
                  onChanger={changerRang} onRetirer={(cle) => changerRangs(state.rangs.filter((r) => r.cle !== cle))} />
              )}
              {state.rangs.length === 0 && <div>
                <Label htmlFor="campagne-variete-provenance">{auVerger ? "Variété" : "Variété / Provenance"}</Label>
                <Input id="campagne-variete-provenance"
                  value={state.varieteOuProvenance}
                  onChange={(e) => update({ varieteOuProvenance: e.target.value })}
                  placeholder={auVerger ? "ex : Williams" : "ex: Chêne sessile RPV Nord, Douglas Washington"}
                />
              </div>}

              <div>
                <Label htmlFor="campagne-label-de-provenance">Label de provenance</Label>
                <Select value={state.labelProvenance} onValueChange={(v) => update({ labelProvenance: v })}>
                  <SelectTrigger id="campagne-label-de-provenance"><SelectValue placeholder="—" /></SelectTrigger>
                  <SelectContent>
                    {LABELS_PROVENANCE.map((l) => <SelectItem key={l} value={l}>{l}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <ChampCampagne
                    champ="densitePlantsParHa"
                    label="Densité (plants/ha)"
                    value={state.densitePlantsParHa}
                    onValeur={(v) => {
                      // Champ vidé : la densité redevient celle du type choisi.
                      setDensiteEditeeManuellement(v.trim() !== "")
                      update({ densitePlantsParHa: v })
                    }}
                  />
                  {state.typeFormation && DENSITES_DEFAUT[state.typeFormation as TypeFormation] && (
                    <p className="text-xs text-muted-foreground mt-1">
                      Recommandé : {formatNombre(DENSITES_DEFAUT[state.typeFormation as TypeFormation].min * facteurDensite)} à {formatNombre(DENSITES_DEFAUT[state.typeFormation as TypeFormation].max * facteurDensite)} plants/ha
                      {state.typeFormation === "haie" && (
                        <> (soit {formatNombre(DENSITES_DEFAUT.haie.min, 1)} à {formatNombre(DENSITES_DEFAUT.haie.max, 1)} {DENSITES_DEFAUT.haie.unite})</>
                      )}
                    </p>
                  )}
                </div>
                {state.rangs.length === 0 && <div>
                  <ChampCampagne
                    champ="nombrePlants"
                    label="Nombre total de plants"
                    value={state.nombrePlants}
                    onValeur={(v) => {
                      // cmsog29er — une saisie manuelle fige la valeur : plus
                      // de recalcul automatique surface × densité.
                      setPlantsEditesManuellement(true)
                      update({ nombrePlants: v })
                    }}
                  />
                </div>}
                <div>
                  <ChampCampagne
                    champ="ecartementRang"
                    label="Espacement rang (m)"
                    value={state.ecartementRang}
                    onValeur={(v) => update({ ecartementRang: v })}
                    placeholder="ex: 3"
                  />
                </div>
                <div>
                  <ChampCampagne
                    champ="ecartementPlant"
                    label="Espacement plant (m)"
                    value={state.ecartementPlant}
                    onValeur={(v) => update({ ecartementPlant: v })}
                    placeholder="ex: 2"
                  />
                </div>
              </div>

              <div>
                <Label htmlFor="campagne-pepiniere-fournisseur">Pépinière / Fournisseur</Label>
                <Input id="campagne-pepiniere-fournisseur"
                  value={state.pepiniere}
                  onChange={(e) => update({ pepiniere: e.target.value })}
                  placeholder="ex: Pépinières de Normandie"
                />
              </div>
            </div>
          )}

          {/* Step 4: Calendrier */}
          {state.step === 4 && (
            <div className="space-y-4">
              <div>
                <Label htmlFor="campagne-date-prevue-de-plantation">Date prévue de plantation <span className="text-red-500">*</span></Label>
                <Input id="campagne-date-prevue-de-plantation"
                  type="date"
                  required
                  value={state.datePlantationPrevue}
                  onChange={(e) => update({ datePlantationPrevue: e.target.value })}
                  onInput={(e) => update({ datePlantationPrevue: e.currentTarget.value })}
                  onBlur={(e) => update({ datePlantationPrevue: e.currentTarget.value })}
                />
                <p className="text-xs text-muted-foreground mt-1">
                  Le calendrier des étapes (préparation sol, plantation, regarnissage, dégagements) sera généré automatiquement à partir de cette date.
                </p>
              </div>

              {etapesTypes.length > 0 && state.datePlantationPrevue && (
                <Card>
                  <CardContent className="p-3">
                    <p className="text-sm font-medium mb-2 flex items-center gap-2">
                      <CalendarClock className="h-4 w-4" />
                      Étapes auto-générées pour {state.typeFormation.replace(/_/g, " ")}
                    </p>
                    <div className="space-y-1.5">
                      {etapesTypes.map((etape, idx) => {
                        const etapeDate = datePrevueEtapeType(new Date(state.datePlantationPrevue), etape)
                        return (
                          <div key={idx} className="flex items-center gap-2 text-xs">
                            <Check className="h-3 w-3 text-green-600 flex-shrink-0" />
                            <span className="text-muted-foreground w-24 flex-shrink-0">
                              {jourAffiche(etapeDate)}
                            </span>
                            <span>{etape.libelle}</span>
                          </div>
                        )
                      })}
                    </div>
                  </CardContent>
                </Card>
              )}

              <div>
                <Label htmlFor="campagne-protection-prevue">Protection prévue</Label>
                <Select value={state.protectionType || "_none"} onValueChange={(v) => update({ protectionType: v === "_none" ? "" : v })}>
                  <SelectTrigger id="campagne-protection-prevue"><SelectValue placeholder="Aucune" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="_none">Aucune</SelectItem>
                    <SelectItem value="manchon">Manchon individuel</SelectItem>
                    <SelectItem value="filet">Filet anti-gibier</SelectItem>
                    <SelectItem value="cloture">Clôture périphérique</SelectItem>
                    <SelectItem value="paillage">Paillage uniquement</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div>
                <ChampCampagne
                  champ="prixUnitaire"
                  label={`Prix unitaire (${symbole}/plant)`}
                  value={state.prixUnitaire}
                  onValeur={(v) => update({ prixUnitaire: v })}
                  placeholder="ex: 1.20"
                />
              </div>

              <div>
                <ChampCampagne
                  champ="budgetPrevu"
                  label={`Budget total prévu (${symbole})`}
                  value={state.budgetPrevu}
                  onValeur={(v) => {
                    // Saisi à la main, le budget ne suit plus plants × prix, même
                    // vidé : sinon l'effacer pour retaper le remplissait aussitôt.
                    setBudgetEditeManuellement(true)
                    update({ budgetPrevu: v })
                  }}
                />
              </div>
            </div>
          )}

          {/* Step 5: Récap */}
          {state.step === 5 && (
            <div className="space-y-4">
              <p className="text-sm text-muted-foreground">
                Vérifiez les informations et créez la campagne.
              </p>

              <Card>
                <CardContent className="p-4 grid grid-cols-2 gap-3 text-sm">
                  <Recap label="Nom" value={state.nom} />
                  <Recap label="Type" value={TYPES_PROJET.find((t) => t.value === state.typeFormation)?.label || "—"} />
                  <Recap label="Nature" value={natures.find((n) => n.value === state.nature)?.label || "—"} />
                  {estReplantation && (
                    <>
                      <Recap label="Cause" value={CAUSES.find((c) => c.value === state.cause)?.label || "—"} />
                      <Recap label="Essence précédente" value={state.essencePrecedente || "—"} />
                    </>
                  )}
                  <Recap label="Surface" value={state.surfaceHa ? `${formatNombre(Number(state.surfaceHa), 4)} ha` : "—"} />
                  <Recap label="Essence" value={essenceItemSelectionnee?.nom || state.essenceLibre || "—"} />
                  {state.rangs.length === 0
                    ? <Recap label={auVerger ? "Variété" : "Variété/Provenance"} value={state.varieteOuProvenance || "—"} />
                    : <div className="col-span-2">
                        <p className="text-xs text-muted-foreground">Rangs</p>
                        <ul>{state.rangs.map((r) => <li key={r.cle} className="break-words font-medium">{[r.rang && `Rang ${r.rang}`, r.variete, `${r.nombrePlants || 0} plants`, r.provenance, portesGreffe.find((p) => p.id === r.porteGreffeId)?.nom].filter(Boolean).join(", ")}</li>)}</ul>
                      </div>}
                  {essenceFruitiere && (
                    <>
                      {essenceDuCatalogue && state.rangs.length === 0 && <Recap label="Porte-greffe" value={portesGreffe.find((p) => p.id === state.porteGreffeId)?.nom || "—"} />}
                      <Recap label="Type de plant" value={state.typePlant || "—"} />
                      <Recap label="Conduite" value={state.conduite || "—"} />
                    </>
                  )}
                  <Recap label="Label de provenance" value={state.labelProvenance || "—"} />
                  <Recap label="Nombre de plants" value={state.nombrePlants ? Number(state.nombrePlants).toLocaleString("fr-FR") : "—"} />
                  <Recap label="Densité" value={state.densitePlantsParHa ? `${formatNombre(Number(state.densitePlantsParHa))}/ha` : "—"} />
                  <Recap label="Date plantation" value={state.datePlantationPrevue ? jourAffiche(state.datePlantationPrevue) : "—"} />
                  <Recap label="Budget" value={state.budgetPrevu ? `${formatNombre(Number(state.budgetPrevu), 2)} ${symbole}` : "—"} />
                </CardContent>
              </Card>

              <div>
                <Label htmlFor="campagne-objectifs">Objectifs</Label>
                <Input id="campagne-objectifs"
                  value={state.objectifs}
                  onChange={(e) => update({ objectifs: e.target.value })}
                  placeholder="ex: bois d'oeuvre, biodiversité, brise-vent"
                />
              </div>

              <div>
                <Label htmlFor="campagne-notes">Notes</Label>
                <Textarea id="campagne-notes"
                  value={state.notes}
                  onChange={(e) => update({ notes: e.target.value })}
                  rows={2}
                />
              </div>

              {aides.length > 0 && (
                <Card className="bg-amber-50 border-amber-200">
                  <CardContent className="p-3">
                    <p className="text-sm font-medium mb-2 flex items-center gap-2 text-amber-900">
                      <HelpCircle className="h-4 w-4" />
                      {aides.length} aide{aides.length > 1 ? "s" : ""} financière{aides.length > 1 ? "s" : ""} compatible{aides.length > 1 ? "s" : ""} avec votre projet
                    </p>
                    <ul className="space-y-1 text-xs">
                      <ListeRepliable elements={aides} limite={4} nom="aides" enveloppe={(bouton) => <li>{bouton}</li>}>
                        {(a) => (
                        <li key={a.id} className="flex items-start gap-2">
                          <Badge variant="outline" className="text-xs flex-shrink-0">{NIVEAU_LIBELLE[a.niveau]}</Badge>
                          <span><strong>{a.nom}</strong> — {a.tauxAide || "Voir conditions"}</span>
                        </li>
                        )}
                      </ListeRepliable>
                    </ul>
                    <p className="text-xs mt-2 text-amber-800">
                      → Consulter le catalogue complet depuis la page &quot;Aides à la plantation&quot;.
                    </p>
                  </CardContent>
                </Card>
              )}
            </div>
          )}

          {/* Step 6: Succès */}
          {state.step === 6 && (
            <div className="text-center py-8 space-y-4">
              <PartyPopper className="h-16 w-16 text-green-500 mx-auto" />
              <h3 ref={titreRef} tabIndex={-1} className="text-xl font-semibold focus:outline-none">Campagne créée !</h3>
              <p className="text-muted-foreground text-sm max-w-md mx-auto">
                Votre campagne de plantation est enregistrée. Le calendrier des étapes a été généré automatiquement.
                Une fois la plantation faite, l’onglet « Inventaire » de la campagne crée les arbres ou le lot.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
                <Button
                  variant="outline"
                  onClick={() => {
                    setState({ ...INITIAL, ...(prefill || {}) })
                    setPlantsEditesManuellement(Boolean(prefill?.nombrePlants))
                    setBudgetEditeManuellement(Boolean(prefill?.budgetPrevu))
                    setDensiteEditeeManuellement(Boolean(prefill?.densitePlantsParHa))
                  }}
                >
                  Nouvelle campagne
                </Button>
                <Button onClick={() => { onVoirCampagnes?.(); onOpenChange(false) }} className="bg-gradient-to-r from-green-500 to-emerald-600 text-white">
                  Voir mes campagnes
                </Button>
              </div>
            </div>
          )}
        </div>

        {/* Footer navigation */}
        {state.step < 6 && (
          <div className="flex-shrink-0 flex flex-wrap items-center gap-2 border-t pt-4">
            {state.step > 1 && (
              <Button variant="ghost" className="h-11" onClick={prev}>
                <ChevronLeft className="h-4 w-4 mr-1" />Retour
              </Button>
            )}
            <Button variant="outline" className="ml-auto h-11" onClick={() => onOpenChange(false)}>
              <X className="h-4 w-4 mr-1" />Annuler
            </Button>
            {/* Sur téléphone, l'action principale occupe sa propre ligne. */}
            {state.step < 5 ? (
              <Button className="h-11 w-full sm:w-auto" onClick={next} disabled={!canContinue()}>
                Suivant<ChevronRight className="h-4 w-4 ml-1" />
              </Button>
            ) : (
              <Button onClick={handleSubmit} disabled={submitting} className="h-11 w-full bg-gradient-to-r from-green-700 to-emerald-700 text-white sm:w-auto">
                {submitting ? "Création..." : "Créer la campagne"}
              </Button>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}

function ChoixType({ label, description, icon: Icon, selected, onClick }: { label: string; description: string; icon: React.ComponentType<{ className?: string }>; selected: boolean; onClick: () => void }) {
  return (
    <button type="button" aria-pressed={selected} onClick={onClick} className={`rounded-lg border-2 p-3 text-left transition-colors ${selected ? "border-green-500 bg-green-50" : "border-slate-200 hover:border-slate-300"}`}>
      <span className="mb-1 flex items-center gap-2 text-sm font-medium"><Icon className="h-4 w-4 text-green-600" />{label}</span>
      <span className="block text-xs text-muted-foreground">{description}</span>
    </button>
  )
}

/** Un rang, une variété, sa provenance et son porte-greffe : chaque arbre créé plus tard les reprend. */
function RangsDuVerger({ rangs, portesGreffe, onAjouter, onChanger, onRetirer }: {
  rangs: readonly RangSaisi[]
  portesGreffe: readonly { id: string; nom: string }[]
  onAjouter: () => void
  onChanger: (cle: number, champs: Partial<RangSaisi>) => void
  onRetirer: (cle: number) => void
}) {
  return (
    <fieldset className="space-y-3">
      <legend className="text-sm font-medium">Rangs et variétés</legend>
      {rangs.map((r, i) => (
        <div key={r.cle} role="group" aria-label={`Rang ${r.rang || i + 1}`} className="grid grid-cols-2 gap-3 rounded-lg border p-3">
          <div>
            <Label htmlFor={`rang-${r.cle}-nom`} className="text-xs">Rang</Label>
            <Input id={`rang-${r.cle}-nom`} maxLength={20} className="h-11" value={r.rang} onChange={(e) => onChanger(r.cle, { rang: e.target.value })} placeholder="B" />
          </div>
          <div>
            <Label htmlFor={`rang-${r.cle}-nombre`} className="text-xs">Plants *</Label>
            <ChampNombre id={`rang-${r.cle}-nombre`} entier required min="1" className="h-11" value={r.nombrePlants} onChange={(e) => onChanger(r.cle, { nombrePlants: e.target.value })} />
          </div>
          <div className="col-span-2 sm:col-span-1">
            <Label htmlFor={`rang-${r.cle}-variete`} className="text-xs">Variété</Label>
            <Input id={`rang-${r.cle}-variete`} maxLength={80} className="h-11" value={r.variete} onChange={(e) => onChanger(r.cle, { variete: e.target.value })} placeholder="Williams" />
          </div>
          <div className="col-span-2 sm:col-span-1">
            <Label htmlFor={`rang-${r.cle}-provenance`} className="text-xs">Provenance</Label>
            <Input id={`rang-${r.cle}-provenance`} className="h-11" value={r.provenance} onChange={(e) => onChanger(r.cle, { provenance: e.target.value })} placeholder="Pépinière" />
          </div>
          {portesGreffe.length > 0 && (
            <div className="col-span-2 sm:col-span-1">
              <Label htmlFor={`rang-${r.cle}-pg`} className="text-xs">Porte-greffe</Label>
              <SelectNatif id={`rang-${r.cle}-pg`} className="h-11" value={r.porteGreffeId} onChange={(e) => onChanger(r.cle, { porteGreffeId: e.target.value })}>
                <option value="">Non précisé</option>
                {portesGreffe.map((pg) => <option key={pg.id} value={pg.id}>{pg.nom}</option>)}
              </SelectNatif>
            </div>
          )}
          <div className="col-span-2 flex items-end justify-end sm:col-span-1">
            <Button type="button" variant="ghost" className="h-11" onClick={() => onRetirer(r.cle)}>Retirer ce rang</Button>
          </div>
        </div>
      ))}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button type="button" variant="outline" className="h-11" onClick={onAjouter}>{rangs.length > 0 ? "Ajouter un rang" : "Détailler par rang"}</Button>
        {rangs.length > 0 && <p className="text-sm" aria-live="polite">{plantsDesRangs(rangs)} {plantsDesRangs(rangs) > 1 ? "plants" : "plant"} en tout</p>}
      </div>
    </fieldset>
  )
}

/** Nombre de la campagne, avec la règle du serveur et le motif du refus sous le champ. */
function ChampCampagne({ champ, label, value, onValeur, placeholder }: {
  champ: ChampNombreCampagne
  label: string
  value: string
  onValeur: (valeur: string) => void
  placeholder?: string
}) {
  const id = `campagne-${champ}`
  // Une saisie illisible arrive vide dans l'état : son motif vient du champ lui-même.
  const [illisible, setIllisible] = React.useState("")
  const motif = motifRefusCampagne(champ, value) || illisible
  return (
    <>
      <Label htmlFor={id}>{label}</Label>
      <ChampNombre
        id={id}
        entier={CHAMPS_NOMBRE_CAMPAGNE[champ].entier}
        min={0}
        value={value}
        onChange={(e) => {
          setIllisible("")
          onValeur(e.target.value)
        }}
        onInvalid={(e) => {
          e.preventDefault()
          setIllisible(e.currentTarget.validationMessage)
        }}
        placeholder={placeholder}
        aria-describedby={motif ? `${id}-erreur` : undefined}
      />
      {motif && <p id={`${id}-erreur`} role="alert" className="mt-1 text-xs text-red-700">{motif}</p>}
    </>
  )
}

function Recap({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="font-medium">{value}</p>
    </div>
  )
}
