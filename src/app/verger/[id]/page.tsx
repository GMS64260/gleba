"use client"

import * as React from "react"
import Link from "next/link"
import { useParams, useRouter } from "next/navigation"
import { useSession } from "next-auth/react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { ArrowLeft, TreeDeciduous, Save, Trash2, AlertTriangle, Map as MapIcon } from "lucide-react"
import { checkProductifCoherence } from "@/lib/tree-care-calendar"
import { comparerTexte } from "@/lib/recherche/texte"
import { Combobox } from "@/components/ui/combobox"
import { DeleteConfirmDialog } from "@/components/ui/delete-confirm-dialog"
import { useToast } from "@/hooks/use-toast"
import { GpsPositionButton } from "@/components/gps/GpsPositionButton"
import { GpsMapPickerDialog } from "@/components/gps/GpsMapPickerDialog"
import { roundCoord } from "@/lib/geolocation"
import { parcelleCompatibleVerger } from "@/lib/verger/lot-arbres"
import { confirmDialog } from "@/lib/global-dialog"
import { demanderRecalculCalendrier } from "@/lib/verger/demande-recalcul"
import { avertissementSuppressionArbre, CONDUITES_ARBRE, ETATS_ARBRE as ETATS } from "@/lib/verger/arbre-constants"
import { etatLotRecolteArbre, recolteArbreAVenir, resteLotRecolteArbre, type LotRecolteArbre } from "@/lib/verger/statut-recolte-arbre"
import { formatNombre, symboleDevise } from "@/lib/format-utils"
import { useDevise } from "@/hooks/use-devise"
import { lignesDe, lireListesDeChoix, useListesDeChoix } from "@/hooks/use-listes-de-choix"
import { ListesNonLues } from "@/components/ui/listes-non-lues"
import { TYPES_ARBRE, categoriesEspecePourTypeArbre, estTypeArbre, libelleTypeArbre } from "@/lib/verger/types-arbre"
import { nomEspeceArbre } from "@/lib/verger/espece-arbre"
import { EchecChargement } from "@/components/verger/EchecChargement"
import { varieteAConfirmer, varietesAProposer } from "@/lib/verger/variete-arbre"
import { VarieteAConfirmer } from "@/components/verger/VarieteAConfirmer"
import { ChampPorteGreffe } from "@/components/verger/ChampPorteGreffe"
import { ChampsObtention } from "@/components/verger/ChampsObtention"
import { GreffesDeLArbre } from "@/components/verger/GreffesDeLArbre"
import { OperationsDeLArbre } from "@/components/verger/OperationsDeLArbre"
import { RepereArbre, type ArbreALaPlace } from "@/components/verger/RepereArbre"
import { libellePorteGreffe } from "@/lib/verger/porte-greffe-situation"
import { RANG_MAX } from "@/lib/verger/repere"
import { saisieInvalide } from "@/lib/saisie/saisies-invalides"
import { ChampNombre } from "@/components/ui/champ-decimal"
import { usePeutEcrire, ZoneSaisie } from "@/components/exploitation/ZoneSaisie"
import { jourCivilStocke, jourAffiche } from "@/lib/jour-civil"

interface Arbre {
  id: number
  nom: string
  type: string
  espece: string | null
  especeId?: string | null
  variete: string | null
  portGreffe: string | null
  // Bug #1 — Champs saisis à la création mais non restitués sur la fiche détail.
  porteGreffeId: string | null
  porteGreffeRef?: { id: string; nom: string } | null
  circonferenceCm: number | null
  gpsLat: number | null
  gpsLng: number | null
  formeTaille: string | null
  fournisseur: string | null
  dateAchat: string | null
  prixAchat: number | null
  datePlantation: string | null
  age: number | null
  posX: number
  posY: number
  envergure: number | null
  hauteur: number | null
  etat: string | null
  pollinisateur: string | null
  couleur: string | null
  parcelleGeoId: string | null
  parcelleGeo?: { id: string; nom: string } | null
  modeObtention?: string | null
  situationPorteGreffe?: string | null
  rang?: string | null
  place?: number | null
  dateSuppression?: string | null
  /** Autres arbres passés par la même place, et ce dont celui-ci est issu. */
  memePlace?: ArbreALaPlace[]
  lotOrigine?: { id: number; nom: string } | null
  materielOrigine?: { id: number; nom: string } | null
  ligneCampagne?: { campagne: { id: string; nom: string } } | null
  notes: string | null
  productif: boolean
  anneeProduction: number | null
  rendementMoyen: number | null
  // Feedback Marc 2026-05-16 — V4 Bug 1 : on récupère le détail
  // des dépendances pour afficher le warning « X récoltes seront
  // supprimées en cascade » dans la confirmation de suppression.
  _count?: {
    recoltesArbres?: number
    operationsArbres?: number
    observationsSante?: number
  }
}

interface ParcelleVerger {
  id: string
  nom: string
  usage: string | null
  couches: string[]
}

interface EspeceRef {
  id: string
  nom: string | null
  userId: string | null
  type: string
}

interface VarieteRef {
  id: string
  nom?: string | null
  especeId: string
}

interface FournisseurRef {
  nom?: string | null
}

// Types d'arbre et catégories d'espèce proposées par type : liste unique
// (src/lib/verger/types-arbre.ts), partagée avec l'onglet Arbres et le plan.
// Une valeur héritée hors liste reste affichée, pour ne pas vider le champ.
function optionsTypesArbre(typeCourant: string | null | undefined) {
  const options: Array<{ value: string; label: string }> = TYPES_ARBRE.map((t) => ({ value: t.value, label: t.label }))
  if (typeCourant && !estTypeArbre(typeCourant)) {
    options.push({ value: typeCourant, label: libelleTypeArbre(typeCourant) })
  }
  return options
}


/** Champs rendus par le serveur que la fiche ne modifie pas. */
const CHAMPS_LECTURE_ARBRE = new Set(["id", "userId", "createdAt", "updatedAt", "_count", "porteGreffeRef", "zone", "parcelleGeo", "memePlace", "lotOrigine", "materielOrigine", "ligneCampagne", "avertissementPlace"])

const ONGLETS = ["fiche", "recoltes", "operations", "greffes"]
/** Nom de la liste des parcelles dans « Listes non chargées ». */
const PARCELLES = "parcelles"

export default function DetailArbrePage() {
  const devise = useDevise()
  const symbole = devise === null ? "—" : symboleDevise(devise)
  const peutEcrire = usePeutEcrire()
  const { id } = useParams()
  const router = useRouter()
  const { data: session } = useSession()
  // La session est relue à chaque retour sur la page : dépendre de l'objet
  // rechargeait la fiche et effaçait la saisie en cours.
  const connecte = Boolean(session?.user)
  const { toast } = useToast()
  const [arbre, setArbre] = React.useState<Arbre | null>(null)
  // Un rappel ou un QR peut mener droit à un onglet : `/verger/12#greffes`.
  const [onglet, setOnglet] = React.useState("fiche")
  const [greffer, setGreffer] = React.useState(false)
  const saisieGreffeOuverte = React.useCallback(() => setGreffer(false), [])
  React.useEffect(() => {
    // Le fragment commande l'onglet tant que la fiche reste ouverte : un lien
    // vers `#recoltes` suivi depuis la fiche, ou les boutons Précédent et
    // Suivant, laissaient l'ancien onglet affiché (revue du 2026-12-31).
    const suivre = (retour: boolean) => {
      const demande = window.location.hash.slice(1)
      if (ONGLETS.includes(demande)) setOnglet(demande)
      // Revenu sur l'adresse sans fragment : la fiche. Un fragment inconnu ne change rien.
      else if (retour && !demande) setOnglet("fiche")
    }
    suivre(false)
    const surChangement = () => suivre(true)
    window.addEventListener("hashchange", surChangement)
    window.addEventListener("popstate", surChangement)
    return () => {
      window.removeEventListener("hashchange", surChangement)
      window.removeEventListener("popstate", surChangement)
    }
  }, [id])
  /** Onglet choisi à l'écran : l'adresse le porte, pour qu'un même lien redemandé soit bien un changement. */
  const choisirOnglet = React.useCallback((valeur: string) => {
    setOnglet(valeur)
    if (window.location.hash.slice(1) !== valeur) window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}#${valeur}`)
  }, [])
  const [loading, setLoading] = React.useState(true)
  const [saving, setSaving] = React.useState(false)
  const [suggestions, setSuggestions] = React.useState<{especes: string[], fournisseurs: string[], portGreffes: string[]}>({especes: [], fournisseurs: [], portGreffes: []})
  const [autresArbres, setAutresArbres] = React.useState<Pick<Arbre, "espece" | "especeId" | "variete">[]>([])
  // Espèce affichée quand la variété a été choisie : la changer demande de confirmer la variété.
  const [varieteChoisiePour, setVarieteChoisiePour] = React.useState("")
  const [especesRef, setEspecesRef] = React.useState<EspeceRef[]>([])
  const [varietesLues, setVarietesLues] = React.useState<VarieteRef[]>([])
  const [fournisseursRef, setFournisseursRef] = React.useState<string[]>([])
  const [parcelles, setParcelles] = React.useState<ParcelleVerger[]>([])
  // Feedback LVBB40430 — saisie GPS assistée (géoloc directe + carte)
  const [gpsPickerOpen, setGpsPickerOpen] = React.useState(false)
  const [gpsAccuracy, setGpsAccuracy] = React.useState<number | null>(null)
  const [autresArbresGps, setAutresArbresGps] = React.useState<Array<{ lat: number; lng: number; label: string }>>([])

  // Référentiel des arbres, parcelles, et ce que disent les arbres déjà saisis.
  // Non lus, ils se disent : « Aucune parcelle » faisait retirer l'arbre de la sienne.
  const lectures = useListesDeChoix(React.useCallback(() => lireListesDeChoix({
    "arbres déjà saisis": {
      url: "/api/arbres",
      recevoir: (json) => {
        const arbres = lignesDe<
          Pick<
            Arbre,
            "id" | "nom" | "espece" | "especeId" | "variete" | "fournisseur" | "portGreffe" | "gpsLat" | "gpsLng"
          >
        >(json)
        setSuggestions({
          especes: ([...new Set(arbres.map((a) => a.espece).filter(Boolean))] as string[]).sort(comparerTexte),
          fournisseurs: ([...new Set(arbres.map((a) => a.fournisseur).filter(Boolean))] as string[]).sort(comparerTexte),
          portGreffes: ([...new Set(arbres.map((a) => a.portGreffe).filter(Boolean))] as string[]).sort(comparerTexte),
        })
        setAutresArbres(arbres.map((a) => ({ espece: a.espece, especeId: a.especeId, variete: a.variete })))
        // Feedback LVBB40430 — les autres arbres géolocalisés servent de
        // repères sur le sélecteur carte.
        setAutresArbresGps(
          arbres
            .filter((a) => a.gpsLat != null && a.gpsLng != null && a.id !== Number(id))
            .map((a) => ({ lat: a.gpsLat!, lng: a.gpsLng!, label: a.nom }))
        )
      },
    },
    "espèces": {
      url: "/api/especes?type=all_arbres&pageSize=500",
      recevoir: (json) => setEspecesRef(lignesDe<EspeceRef>(json).map((e) => ({ id: e.id, nom: e.nom ?? null, userId: e.userId ?? null, type: e.type }))),
    },
    "variétés": {
      url: "/api/varietes?pageSize=1000",
      recevoir: (json) => setVarietesLues(lignesDe<VarieteRef>(json).map((v) => ({ id: v.id, nom: v.nom ?? null, especeId: v.especeId }))),
    },
    "fournisseurs": {
      url: "/api/comptabilite/fournisseurs?actif=true",
      recevoir: (json) => setFournisseursRef(lignesDe<FournisseurRef>(json).map((f) => f.nom).filter((f): f is string => Boolean(f))),
    },
    [PARCELLES]: {
      url: "/api/carte",
      recevoir: (json) => setParcelles(lignesDe<ParcelleVerger>(json).map((p) => ({ id: p.id, nom: p.nom, usage: p.usage, couches: p.couches ?? [] }))),
    },
  }), [id]))
  const parcellesNonLues = lectures.nonLues.includes(PARCELLES)
  // Chargement, ou lecture en échec : le sélecteur ne propose pas « Aucune parcelle ».
  const parcellesLoading = parcelles.length === 0 && (lectures.enCours || parcellesNonLues)
  const varietesRef = React.useMemo(() => {
    const arbresDuReferentiel = new Set(especesRef.map((e) => e.id))
    return varietesLues.filter((v) => arbresDuReferentiel.has(v.especeId))
  }, [varietesLues, especesRef])

  const especeOptions = React.useMemo(() => {
    const refTypes = arbre ? categoriesEspecePourTypeArbre(arbre.type) : null
    const refEspeces = refTypes
      ? especesRef.filter(e => refTypes.includes(e.type)).map(nomEspeceArbre)
      : especesRef.map(nomEspeceArbre)
    return [...new Set([...refEspeces, ...suggestions.especes])]
      .sort(comparerTexte)
      .map(v => ({ value: v, label: v }))
  }, [especesRef, suggestions.especes, arbre])

  // Une variété personnelle se propose sous son nom, et celles des autres
  // arbres se limitent à l'espèce de cette fiche (src/lib/verger/variete-arbre.ts).
  const moi = session?.user?.id ?? ""
  const varietesProposees = React.useMemo(
    () => varietesAProposer({ espece: arbre?.espece, referentiel: varietesRef, arbres: autresArbres, especes: especesRef, userId: moi }),
    [arbre?.espece, varietesRef, autresArbres, especesRef, moi])
  const varieteOptions = React.useMemo(
    () => [...varietesProposees].sort(comparerTexte).map(v => ({ value: v, label: v })), [varietesProposees])
  const varieteIncertaine = varieteAConfirmer({
    variete: arbre?.variete, choisiePour: varieteChoisiePour, espece: arbre?.espece,
    proposees: varietesProposees, especes: especesRef, userId: moi,
  })

  const fournisseurOptions = React.useMemo(() => {
    return [...new Set([...fournisseursRef, ...suggestions.fournisseurs])]
      .sort(comparerTexte)
      .map(v => ({ value: v, label: v }))
  }, [fournisseursRef, suggestions.fournisseurs])

  const parcellesVerger = React.useMemo(
    () =>
      parcelles
        .filter(
          (parcelle) =>
            parcelleCompatibleVerger(parcelle) || parcelle.id === arbre?.parcelleGeoId
        )
        .sort((a, b) => a.nom.localeCompare(b.nom, "fr")),
    [parcelles, arbre?.parcelleGeoId]
  )

  const [echecArbre, setEchecArbre] = React.useState(false)
  const [tentative, setTentative] = React.useState(0)
  React.useEffect(() => {
    const fetchArbre = async () => {
      setEchecArbre(false)
      try {
        const res = await fetch(`/api/arbres/${id}`)
        if (res.ok) {
          const lu = await res.json()
          arbreLu.current = lu
          setArbre(lu)
          setVarieteChoisiePour(lu.espece ?? "")
        } else if (res.status >= 500) {
          setEchecArbre(true)
        } else {
          router.push("/verger?tab=arbres")
        }
      } catch (err) {
        console.error("Erreur chargement:", err)
        setEchecArbre(true)
      } finally {
        setLoading(false)
      }
    }

    if (connecte && id) fetchArbre()
  }, [connecte, id, router, tentative])

  // Bug feedback testeur 2026-05-26 (cmpm7260v) — l'onglet « Récoltes »
  // renvoyait vers la liste globale non filtrée. On charge ici les
  // récoltes de CET arbre (route déjà filtrable par arbreId).
  const [recoltesArbre, setRecoltesArbre] = React.useState<
    Array<LotRecolteArbre & { id: number; date: string; qualite: string | null }>
  >([])
  const [recoltesLoading, setRecoltesLoading] = React.useState(true)
  const [echecRecoltes, setEchecRecoltes] = React.useState(false)
  // Séparé de la fiche : la relire effacerait une saisie en cours.
  const [tentativeRecoltes, setTentativeRecoltes] = React.useState(0)
  React.useEffect(() => {
    if (!connecte || !id) return
    setRecoltesLoading(true)
    setEchecRecoltes(false)
    fetch(`/api/arbres/recoltes?arbreId=${id}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`Erreur ${r.status}`))))
      .then((d) => setRecoltesArbre(Array.isArray(d) ? d : []))
      .catch(() => { setRecoltesArbre([]); setEchecRecoltes(true) })
      .finally(() => setRecoltesLoading(false))
  }, [connecte, id, tentativeRecoltes])

  // Fiche telle que le serveur l'a rendue en dernier, pour n'envoyer que les champs changés.
  const arbreLu = React.useRef<unknown>(null)

  const [porteGreffeIncertain, setPorteGreffeIncertain] = React.useState(false)

  const handleSave = async () => {
    if (!arbre) return
    // Hors d'un formulaire, rien n'arrêtait une valeur signalée en rouge.
    if (saisieInvalide()) return
    // Seuls les champs changés depuis le chargement partent (la route garde un
    // champ absent). Envoyée entière, la fiche d'un onglet resté ouvert
    // réécrivait la date de plantation enregistrée ailleurs (équipe debug, D241).
    const lu = arbreLu.current as Record<string, unknown> | null
    const modifies = Object.fromEntries(
      Object.entries(arbre).filter(([cle, valeur]) =>
        !CHAMPS_LECTURE_ARBRE.has(cle) && JSON.stringify(valeur) !== JSON.stringify(lu?.[cle])),
    )
    if (Object.keys(modifies).length === 0) {
      toast({ title: "Aucune modification à enregistrer" })
      return
    }
    if (varieteIncertaine) {
      toast({ title: "Variété à confirmer", description: `Gardez ou retirez « ${arbre.variete} » : elle a été choisie pour ${varieteChoisiePour}.`, variant: "destructive" })
      return
    }
    if (porteGreffeIncertain) {
      toast({ title: "Porte-greffe à confirmer", description: `L’espèce a changé : gardez ou retirez le porte-greffe avant de sauvegarder.`, variant: "destructive" })
      return
    }
    setSaving(true)
    let proposerRecalcul = false

    try {
      const res = await fetch(`/api/arbres/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(modifies),
      })

      if (res.ok) {
        const updated = await res.json()
        arbreLu.current = { ...arbre, ...updated }
        setArbre((current) => current ? { ...current, ...updated } : current)
        setVarieteChoisiePour(updated.espece ?? "")
        toast({ title: "Arbre mis à jour", description: updated.avertissementPlace ?? undefined })
        // Repère, parcelle ou état changés : ses voisins de place aussi.
        if (["rang", "place", "parcelleGeoId", "etat"].some((champ) => champ in modifies)) {
          void fetch(`/api/arbres/${id}`).then((r) => (r.ok ? r.json() : null)).then((relu) => {
            if (relu) setArbre((courant) => courant && { ...courant, memePlace: relu.memePlace, parcelleGeo: relu.parcelleGeo })
          }).catch(() => {})
        }
        if (lu?.etat === "mort" && updated.etat !== "mort" && updated.espece) proposerRecalcul = true
      } else {
        const data = await res.json().catch(() => null)
        toast({
          title: "Erreur lors de la sauvegarde",
          description: data?.error || "La modification n’a pas pu être enregistrée.",
          variant: "destructive",
        })
      }
    } catch (err) {
      console.error("Erreur sauvegarde:", err)
      toast({ title: "Erreur", variant: "destructive" })
    } finally {
      setSaving(false)
    }

    // Pendant qu'il était classé mort, ses travaux n'ont pas suivi : on propose, la personne décide.
    if (!proposerRecalcul) return
    const accepte = await confirmDialog(
      `${arbre.nom} compte de nouveau parmi vos arbres vivants. Recalculer son calendrier d’entretien à partir d’aujourd’hui ?`,
      { title: "Arbre de nouveau vivant", confirmLabel: "Recalculer", cancelLabel: "Plus tard", variant: "default" },
    )
    if (!accepte) return
    try {
      const resultat = await demanderRecalculCalendrier(arbre.id)
      if (resultat) toast({ title: resultat.titre, description: resultat.description, variant: resultat.refus ? "destructive" : "default" })
    } catch {
      toast({ title: "Calendrier non recalculé", description: "Vérifiez votre connexion, puis relancez le recalcul depuis la liste des arbres.", variant: "destructive" })
    }
  }

  // Le serveur décide si l'historique permet la suppression ; son refus
  // reste visible pour que l'utilisateur sache pourquoi conserver la fiche.
  const [confirmDeleteOpen, setConfirmDeleteOpen] = React.useState(false)
  const handleDelete = () => {
    setConfirmDeleteOpen(true)
  }
  const performDelete = async () => {
    try {
      const res = await fetch(`/api/arbres/${id}`, { method: "DELETE" })
      if (res.ok) {
        toast({ title: "Arbre supprimé" })
        router.push("/verger?tab=arbres")
      } else {
        const payload = await res.json().catch(() => null)
        toast({ variant: "destructive", title: "Suppression refusée",
          description: typeof payload?.error === "string" ? payload.error : "La suppression n’a pas pu être effectuée." })
      }
    } catch (err) {
      console.error("Erreur suppression:", err)
      toast({ variant: "destructive", title: "Erreur" })
    }
  }

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <p className="text-muted-foreground">Chargement...</p>
      </div>
    )
  }

  if (!arbre) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        {echecArbre
          ? <EchecChargement message="La fiche de cet arbre n’a pas pu être chargée." onReessayer={() => { setLoading(true); setTentative((n) => n + 1) }} />
          : <p className="text-muted-foreground">Arbre non trouvé</p>}
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-gradient-to-b from-lime-50 to-white">
      <div className="container mx-auto px-4 py-8 max-w-[1000px]">
        {/* Header */}
        {/* Responsive 360px — Supprimer/Sauvegarder passent à la ligne */}
        <div className="flex flex-wrap items-center justify-between gap-y-2 mb-6">
          <div className="flex items-center gap-4">
            <Link href="/verger?tab=arbres">
              <Button variant="ghost" size="sm">
                <ArrowLeft className="h-4 w-4 mr-1" />
                Retour
              </Button>
            </Link>
            <div className="flex items-center gap-2">
              <TreeDeciduous className="h-5 w-5 text-lime-600" />
              <h1 className="text-xl font-semibold">{arbre.nom}</h1>
            </div>
          </div>
          {peutEcrire && <div className="flex flex-wrap gap-2">
            {arbre.etat !== "mort" && (
              <Button variant="outline" onClick={() => { choisirOnglet("greffes"); setGreffer(true) }}>Greffer</Button>
            )}
            <Button
              variant="outline"
              onClick={handleDelete}
              className="text-red-600 border-red-200 hover:bg-red-50"
            >
              <Trash2 className="h-4 w-4 mr-1" />
              Supprimer
            </Button>
            <Button onClick={handleSave} disabled={saving}>
              <Save className="h-4 w-4 mr-1" />
              {saving ? "Sauvegarde..." : "Sauvegarder"}
            </Button>
          </div>}
        </div>

        <RepereArbre arbre={arbre} peutEcrire={peutEcrire} />
        {(arbre.lotOrigine || arbre.materielOrigine || arbre.ligneCampagne) && (
          <p className="mb-4 flex flex-wrap gap-x-3 text-sm text-muted-foreground">
            {arbre.lotOrigine && <span>Issu du lot <Link className="underline" href={`/verger?tab=arbres#lot-${arbre.lotOrigine.id}`}>{arbre.lotOrigine.nom}</Link></span>}
            {arbre.materielOrigine && <span>Multiplié à partir de <Link className="underline" href={`/verger?tab=plantations#materiel-${arbre.materielOrigine.id}`}>{arbre.materielOrigine.nom}</Link></span>}
            {arbre.ligneCampagne && <span>Planté dans la campagne « {arbre.ligneCampagne.campagne.nom} »</span>}
          </p>
        )}

        {/* Contenu */}
        <Tabs value={onglet} onValueChange={choisirOnglet}>
          <TabsList className="mb-4 h-auto flex-wrap">
            <TabsTrigger value="fiche">Fiche</TabsTrigger>
            <TabsTrigger value="recoltes">Récoltes</TabsTrigger>
            <TabsTrigger value="operations">Opérations</TabsTrigger>
            <TabsTrigger value="greffes">Greffes</TabsTrigger>
          </TabsList>

          <TabsContent value="fiche" className="space-y-4">
            <ZoneSaisie espace="space-y-4">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Informations générales</CardTitle>
              </CardHeader>
              <CardContent className="space-y-6">
                <ListesNonLues listes={lectures} />
                {/* Identité */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <Label htmlFor="arbre-nom">Nom *</Label>
                    <Input id="arbre-nom"
                      value={arbre.nom}
                      onChange={(e) => setArbre({ ...arbre, nom: e.target.value })}
                    />
                  </div>
                  <div>
                    <Label htmlFor="arbre-type">Type *</Label>
                    <Select
                      value={arbre.type}
                      onValueChange={(v) => setArbre({ ...arbre, type: v })}
                    >
                      <SelectTrigger id="arbre-type">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {optionsTypesArbre(arbre.type).map((t) => (
                          <SelectItem key={t.value} value={t.value}>
                            {t.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <Label htmlFor="arbre-espece">Espèce</Label>
                    <Combobox
                      id="arbre-espece"
                      value={arbre.espece || ""}
                      onValueChange={(v) => setArbre({ ...arbre, espece: v })}
                      options={especeOptions}
                      placeholder="Ex: Pommier"
                    />
                  </div>
                  <div>
                    <Label htmlFor="arbre-variete">Variété</Label>
                    <Combobox
                      id="arbre-variete"
                      value={arbre.variete || ""}
                      onValueChange={(v) => {
                        setArbre({ ...arbre, variete: v })
                        setVarieteChoisiePour(arbre.espece ?? "")
                      }}
                      options={varieteOptions}
                      placeholder="Ex: Golden"
                    />
                    {varieteIncertaine && (
                      <VarieteAConfirmer
                        variete={arbre.variete ?? ""}
                        choisiePour={varieteChoisiePour}
                        espece={arbre.espece ?? ""}
                        onGarder={() => setVarieteChoisiePour(arbre.espece ?? "")}
                        onRetirer={() => setArbre({ ...arbre, variete: "" })}
                      />
                    )}
                  </div>
                  <div>
                    <Label htmlFor="arbre-porte-greffe">Porte-greffe</Label>
                    {/* Référentiel compatible avec l'espèce, texte libre à défaut :
                        même champ que l'inspecteur du plan (QA cmvkp3kqc). */}
                    <ChampPorteGreffe
                      id="arbre-porte-greffe"
                      espece={arbre.espece}
                      porteGreffeId={arbre.porteGreffeId}
                      portGreffe={arbre.portGreffe}
                      porteGreffeNom={arbre.porteGreffeRef?.nom ?? null}
                      suggestions={suggestions.portGreffes}
                      onAConfirmer={setPorteGreffeIncertain}
                      onChange={(v) =>
                        setArbre({
                          ...arbre,
                          ...v,
                          porteGreffeRef: v.porteGreffeId && v.portGreffe ? { id: v.porteGreffeId, nom: v.portGreffe } : null,
                        })
                      }
                    />
                  </div>
                </div>

                <ChampsObtention id="arbre" arbre={arbre} onChange={(valeurs) => setArbre({ ...arbre, ...valeurs })} />

                <div className="space-y-2 rounded-lg border border-emerald-200 bg-emerald-50/60 p-3">
                  <Label htmlFor="arbre-parcelle-du-verger">Parcelle du verger</Label>
                  <Select
                    value={arbre.parcelleGeoId || "__none__"}
                    onValueChange={(value) =>
                      setArbre({
                        ...arbre,
                        parcelleGeoId: value === "__none__" ? null : value,
                      })
                    }
                    disabled={parcellesLoading}
                  >
                    <SelectTrigger id="arbre-parcelle-du-verger">
                      <SelectValue
                        placeholder={parcellesNonLues ? "Parcelles non chargées" : parcellesLoading ? "Chargement…" : "Aucune parcelle"}
                      />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none__">Aucune parcelle</SelectItem>
                      {parcellesVerger.map((parcelle) => (
                        <SelectItem key={parcelle.id} value={parcelle.id}>
                          {parcelle.nom}
                          {parcelle.usage ? ` — ${parcelle.usage}` : ""}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <p className="text-xs text-muted-foreground">
                    Vous pouvez rattacher, déplacer ou retirer cet arbre d’une parcelle,
                    puis enregistrer avec « Sauvegarder ».
                  </p>
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <Label htmlFor="arbre-rang">Rang</Label>
                      <Input id="arbre-rang" maxLength={RANG_MAX} value={arbre.rang ?? ""} onChange={(e) => setArbre({ ...arbre, rang: e.target.value || null })} placeholder="B" />
                    </div>
                    <div>
                      <Label htmlFor="arbre-place">Place dans le rang</Label>
                      <ChampNombre id="arbre-place" entier min="1" value={arbre.place ?? ""} onChange={(e) => setArbre({ ...arbre, place: e.target.value ? parseInt(e.target.value) : null })} placeholder="8" />
                    </div>
                  </div>
                  {!parcellesLoading && parcellesVerger.length === 0 && (
                    <p className="text-xs text-amber-700">
                      Aucune parcelle catégorisée Verger n’est disponible dans votre plan.
                    </p>
                  )}
                </div>

                {/* Bug #1 — Conduite (formeTaille) + Circonférence + GPS lat/lng */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <Label htmlFor="arbre-conduite">Conduite</Label>
                    <Select
                      value={arbre.formeTaille || "_none"}
                      onValueChange={(v) =>
                        setArbre({ ...arbre, formeTaille: v === "_none" ? null : v })
                      }
                    >
                      <SelectTrigger id="arbre-conduite">
                        <SelectValue placeholder="—" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="_none">— Non défini</SelectItem>
                        {CONDUITES_ARBRE.map((c) => (
                          <SelectItem key={c} value={c}>{c}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Label htmlFor="arbre-circonference-tronc">Circonférence tronc (cm)</Label>
                    <ChampNombre id="arbre-circonference-tronc"
                      step="any"
                      min="0"
                      value={arbre.circonferenceCm ?? ""}
                      onChange={(e) =>
                        setArbre({
                          ...arbre,
                          circonferenceCm: e.target.value ? parseFloat(e.target.value) : null,
                        })
                      }
                      placeholder="ex: 15 (utile PCAE/HVE)"
                    />
                  </div>
                  <div>{/* spacer */}</div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <Label htmlFor="arbre-gps-latitude">GPS Latitude</Label>
                    <ChampNombre id="arbre-gps-latitude" negatif
                      step="0.000001"
                      value={arbre.gpsLat ?? ""}
                      onChange={(e) => {
                        setArbre({
                          ...arbre,
                          gpsLat: e.target.value ? parseFloat(e.target.value) : null,
                        })
                        setGpsAccuracy(null)
                      }}
                      placeholder="ex: 49.183456"
                    />
                  </div>
                  <div>
                    <Label htmlFor="arbre-gps-longitude">GPS Longitude</Label>
                    <ChampNombre id="arbre-gps-longitude" negatif
                      step="0.000001"
                      value={arbre.gpsLng ?? ""}
                      onChange={(e) => {
                        setArbre({
                          ...arbre,
                          gpsLng: e.target.value ? parseFloat(e.target.value) : null,
                        })
                        setGpsAccuracy(null)
                      }}
                      placeholder="ex: 0.345678"
                    />
                  </div>
                </div>

                {/* Feedback LVBB40430 — plus de recopie manuelle : géolocalisation
                    en un tap ou pointage sur l'orthophoto IGN. */}
                <div className="-mt-2 flex flex-wrap items-center gap-2">
                  <GpsPositionButton
                    key={arbre.id}
                    onPosition={(fix) => {
                      // Seules les coordonnées changent : une note écrite pendant la recherche du signal reste.
                      setArbre((courant) => courant && { ...courant, gpsLat: roundCoord(fix.lat), gpsLng: roundCoord(fix.lng) })
                      setGpsAccuracy(fix.accuracy)
                    }}
                  />
                  <Button type="button" variant="outline" size="sm" onClick={() => setGpsPickerOpen(true)}>
                    <MapIcon className="h-4 w-4 mr-1.5" />
                    Choisir sur la carte
                  </Button>
                  {gpsAccuracy != null && (
                    <span className="text-xs text-muted-foreground">
                      précision ± {Math.round(gpsAccuracy)} m
                    </span>
                  )}
                  <span className="text-xs text-muted-foreground">
                    — puis « Sauvegarder » en haut de page
                  </span>
                </div>

                {/* Dates, provenance et achat */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <Label htmlFor="arbre-date-plantation">Date plantation</Label>
                    <Input id="arbre-date-plantation"
                      type="date"
                      value={jourCivilStocke(arbre.datePlantation) ?? ""}
                      onChange={(e) => setArbre({ ...arbre, datePlantation: e.target.value })}
                    />
                  </div>
                  <div>
                    <Label htmlFor="arbre-age-a-la-plantation">Âge à la plantation (ans)</Label>
                    <ChampNombre id="arbre-age-a-la-plantation" entier
                      min="0"
                      value={arbre.age ?? ""}
                      onChange={(e) =>
                        setArbre({ ...arbre, age: e.target.value ? parseInt(e.target.value) : null })
                      }
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <Label htmlFor="arbre-fournisseur-pepiniere">Fournisseur / Pépinière</Label>
                    <Combobox id="arbre-fournisseur-pepiniere"
                      value={arbre.fournisseur || ""}
                      onValueChange={(v) => setArbre({ ...arbre, fournisseur: v })}
                      options={fournisseurOptions}
                      placeholder="Ex: Pépinière du Morvan"
                    />
                  </div>
                  <div>
                    <Label htmlFor="arbre-date-dachat">Date d’achat</Label>
                    <Input id="arbre-date-dachat"
                      type="date"
                      value={jourCivilStocke(arbre.dateAchat) ?? ""}
                      onChange={(e) => setArbre({ ...arbre, dateAchat: e.target.value })}
                    />
                  </div>
                  <div>
                    <Label htmlFor="arbre-prix-dachat">Prix d’achat ({symbole})</Label>
                    <ChampNombre id="arbre-prix-dachat"
                      step="0.01"
                      min="0"
                      value={arbre.prixAchat ?? ""}
                      onChange={(e) =>
                        setArbre({
                          ...arbre,
                          prixAchat: e.target.value ? parseFloat(e.target.value) : null,
                        })
                      }
                    />
                  </div>
                </div>

                {/* Caractéristiques physiques */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <Label htmlFor="arbre-envergure">Envergure (m)</Label>
                    <ChampNombre id="arbre-envergure"
                      step="any"
                      min="0"
                      placeholder="2"
                      value={arbre.envergure ?? ""}
                      // « 0,5 » passe par « 0 » : un repli sur 2 en cours de frappe donnait 2,5 m.
                      onChange={(e) =>
                        setArbre({ ...arbre, envergure: e.target.value ? parseFloat(e.target.value) : null })
                      }
                    />
                  </div>
                  <div>
                    <Label htmlFor="arbre-hauteur">Hauteur (m)</Label>
                    <ChampNombre id="arbre-hauteur"
                      step="any"
                      min="0"
                      value={arbre.hauteur ?? ""}
                      onChange={(e) =>
                        setArbre({
                          ...arbre,
                          hauteur: e.target.value ? parseFloat(e.target.value) : null,
                        })
                      }
                    />
                  </div>
                  <div>
                    <Label htmlFor="arbre-etat">État</Label>
                    <Select
                      value={arbre.etat || ""}
                      onValueChange={(v) => setArbre({ ...arbre, etat: v })}
                    >
                      <SelectTrigger id="arbre-etat">
                        <SelectValue placeholder="Sélectionner" />
                      </SelectTrigger>
                      <SelectContent>
                        {ETATS.map((e) => (
                          <SelectItem key={e.value} value={e.value}>
                            {e.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                {/* Production */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <Label htmlFor="arbre-productif">Productif</Label>
                    <Select
                      value={arbre.productif ? "oui" : "non"}
                      onValueChange={(v) => setArbre({ ...arbre, productif: v === "oui" })}
                    >
                      <SelectTrigger id="arbre-productif">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="oui">Oui</SelectItem>
                        <SelectItem value="non">Non</SelectItem>
                      </SelectContent>
                    </Select>
                    {/* Avertissement cohérence productif/âge (cmpmqv4og). */}
                    {(() => {
                      const w = checkProductifCoherence(arbre.espece, arbre.datePlantation, arbre.productif)
                      if (!w) return null
                      return (
                        <p className="mt-1 flex items-start gap-1 text-xs text-amber-700">
                          <AlertTriangle className="h-3.5 w-3.5 mt-0.5 shrink-0" />
                          <span>{w.message}</span>
                        </p>
                      )
                    })()}
                  </div>
                  <div>
                    <Label htmlFor="arbre-premiere-annee-de-production">Première année de production</Label>
                    <ChampNombre id="arbre-premiere-annee-de-production" entier
                      min="1900"
                      max="2100"
                      value={arbre.anneeProduction ?? ""}
                      onChange={(e) =>
                        setArbre({
                          ...arbre,
                          anneeProduction: e.target.value ? parseInt(e.target.value) : null,
                        })
                      }
                    />
                  </div>
                  <div>
                    <Label htmlFor="arbre-rendement-moyen">Rendement moyen (kg/an)</Label>
                    <ChampNombre id="arbre-rendement-moyen"
                      step="any"
                      min="0"
                      value={arbre.rendementMoyen ?? ""}
                      onChange={(e) =>
                        setArbre({
                          ...arbre,
                          rendementMoyen: e.target.value ? parseFloat(e.target.value) : null,
                        })
                      }
                    />
                  </div>
                </div>

                {/* Pollinisateur */}
                <div>
                  <Label htmlFor="arbre-variete-pollinisatrice">Variété pollinisatrice</Label>
                  <Combobox id="arbre-variete-pollinisatrice"
                    value={arbre.pollinisateur || ""}
                    onValueChange={(v) => setArbre({ ...arbre, pollinisateur: v })}
                    options={varieteOptions}
                    placeholder="Ex: Granny Smith"
                  />
                </div>

                {/* Notes */}
                <div>
                  <Label htmlFor="arbre-notes">Notes</Label>
                  <Textarea id="arbre-notes"
                    value={arbre.notes || ""}
                    onChange={(e) => setArbre({ ...arbre, notes: e.target.value })}
                    rows={3}
                  />
                </div>
              </CardContent>
            </Card>
            </ZoneSaisie>
          </TabsContent>

          <TabsContent value="recoltes">
            <Card>
              <CardHeader>
                <CardTitle className="text-base flex items-center justify-between">
                  <span>Récoltes de cet arbre</span>
                  {recoltesArbre.length > 0 && (
                    <span className="text-sm font-normal text-muted-foreground">
                      Total {formatNombre(recoltesArbre.reduce((s, r) => s + (r.quantite || 0), 0), 3)} kg
                      {" · "}
                      {recoltesArbre.length} récolte{recoltesArbre.length > 1 ? "s" : ""}
                      {" · "}
                      {formatNombre(recoltesArbre.reduce((s, r) => s + (recolteArbreAVenir(r) ? 0 : resteLotRecolteArbre(r)), 0), 3)} kg en stock
                    </span>
                  )}
                </CardTitle>
              </CardHeader>
              <CardContent>
                {recoltesLoading ? (
                  <p className="text-muted-foreground text-sm">Chargement…</p>
                ) : echecRecoltes ? (
                  <EchecChargement message="Les récoltes de cet arbre n’ont pas pu être chargées." onReessayer={() => setTentativeRecoltes((n) => n + 1)} />
                ) : recoltesArbre.length === 0 ? (
                  <p className="text-muted-foreground text-sm mb-4">
                    Aucune récolte enregistrée pour cet arbre.
                  </p>
                ) : (
                  <div className="overflow-x-auto mb-4">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b text-left text-muted-foreground">
                          <th className="p-2 font-medium">Date</th>
                          <th className="p-2 font-medium text-right">Récolté</th>
                          <th className="p-2 font-medium text-right">Reste</th>
                          <th className="p-2 font-medium">Qualité</th>
                          <th className="p-2 font-medium">Statut</th>
                        </tr>
                      </thead>
                      <tbody>
                        {recoltesArbre.map((r) => {
                          const etat = etatLotRecolteArbre(r)
                          return (
                          <tr key={r.id} className="border-b hover:bg-slate-50">
                            <td className="p-2 whitespace-nowrap">
                              {jourAffiche(r.date)}
                            </td>
                            <td className="p-2 text-right whitespace-nowrap">{formatNombre(r.quantite, 3)} kg</td>
                            <td className="p-2 text-right font-medium whitespace-nowrap">{formatNombre(etat.reste, 3)} kg</td>
                            <td className="p-2 capitalize">{r.qualite || "—"}</td>
                            <td className="p-2">
                              {etat.libelle}
                              {etat.sorties.map((sortie) => (
                                <span key={sortie} className="block text-xs text-muted-foreground">{sortie}</span>
                              ))}
                            </td>
                          </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
                <Link href="/verger?tab=productions&sub=recoltes">
                  <Button variant="outline" size="sm">Voir toutes les récoltes</Button>
                </Link>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="operations">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Opérations sur cet arbre</CardTitle>
              </CardHeader>
              <CardContent>
                <OperationsDeLArbre arbreId={arbre.id} onRecoltes={() => setTentativeRecoltes((n) => n + 1)} />
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="greffes">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Greffes</CardTitle>
              </CardHeader>
              <CardContent>
                <GreffesDeLArbre
                  arbre={{ id: arbre.id, nom: arbre.nom, espece: arbre.espece, variete: arbre.variete, porteGreffe: libellePorteGreffe(arbre), retire: arbre.etat === "mort" || Boolean(arbre.dateSuppression) }}
                  ouvrirSaisie={greffer}
                  onSaisieOuverte={saisieGreffeOuverte}
                />
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      </div>

      <DeleteConfirmDialog
        open={confirmDeleteOpen}
        onOpenChange={setConfirmDeleteOpen}
        entityLabel={`l'arbre "${arbre.nom}"`}
        warning={avertissementSuppressionArbre(arbre)}
        onConfirm={performDelete}
      />

      {/* Feedback LVBB40430 — sélecteur de position sur carte satellite */}
      <GpsMapPickerDialog
        open={gpsPickerOpen}
        onOpenChange={setGpsPickerOpen}
        initialLat={arbre.gpsLat}
        initialLng={arbre.gpsLng}
        contextPoints={autresArbresGps}
        title={`Position de « ${arbre.nom} »`}
        onConfirm={(lat, lng) => {
          setArbre({ ...arbre, gpsLat: lat, gpsLng: lng })
          setGpsAccuracy(null)
        }}
      />
    </div>
  )
}
