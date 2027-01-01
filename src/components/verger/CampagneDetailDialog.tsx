"use client"

import { useDevise } from "@/hooks/use-devise"

/**
 * Détail d'une campagne de plantation : etapes (Gantt simplifié) + observations
 */

import * as React from "react"
import { useDerniereDemande } from "@/hooks/use-derniere-demande"
import { ouvrirApercu } from "@/lib/apercu-document"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { confirmDialog } from "@/lib/global-dialog"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Card, CardContent } from "@/components/ui/card"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import {
  Check,
  TreeDeciduous,
  CalendarClock,
  Plus,
  Trash2,
  Edit2,
  Save,
  X,
  HelpCircle,
} from "lucide-react"
import Link from "next/link"
import { useToast } from "@/hooks/use-toast"
import { getAidesByType, NIVEAU_LIBELLE } from "@/data/aides-plantation"
import { nomEssenceCampagne } from "@/lib/verger/essence-campagne"
import { cibleDe, type ArbreCible, type LotCible } from "@/lib/verger/cible"
import { libelleVolumeBois } from "@/lib/verger/production-bois"
import { formatMontantDevise, formatNombre } from "@/lib/format-utils"
import { envoyerAvecFichesLiees } from "@/lib/verger/demande-fiches-liees"
import { ChampNombre } from "@/components/ui/champ-decimal"
import { jourLocalISO, jourAffiche, jourCivilStocke } from "@/lib/jour-civil"
import { InventaireCampagne } from "@/components/verger/InventaireCampagne"
import { labelNature, labelStatut, labelTypeFormation } from "@/lib/verger/libelles-campagne"
import { usePeutEcrire, ZoneSaisie } from "@/components/exploitation/ZoneSaisie"

const ETAPE_LIBELLES: Record<string, string> = {
  preparation_sol: "Préparation du sol",
  plantation: "Plantation",
  regarnissage: "Regarnissage",
  degagement: "Dégagement",
  elagage_formation: "Élagage de formation",
  protection_gibier: "Protection gibier",
  fertilisation: "Fertilisation",
  arrosage: "Arrosage",
  evaluation: "Évaluation de reprise",
}

interface Campagne {
  id: number
  nom: string
  typeFormation: string
  nature: string
  cause: string | null
  peuplementPrecedent: string | null
  essencePrecedente: string | null
  ageAvantCoupe: number | null
  surfacePrecedenteHa: number | null
  productionBoisId: number | null
  productionBois: { id: number; type: string; date: string; volumeM3: number | null; arbre: ArbreCible | null; lotArbres?: LotCible | null; effectifConcerne?: number | null } | null
  statut: string
  surfaceHa: number | null
  nombrePlants: number | null
  densitePlantsParHa: number | null
  tauxReprise: number | null
  datePlantationPrevue: string | null
  datePlantationReelle: string | null
  essenceLibre: string | null
  varieteOuProvenance: string | null
  porteGreffe: { id: string; nom: string; vigueur: number | null } | null
  typePlant: string | null
  conduite: string | null
  pepiniere: string | null
  budgetPrevu: number | null
  coutReel: number | null
  aidesObtenues: string | null
  montantAides: number | null
  protectionType: string | null
  objectifs: string | null
  notes: string | null
  parcelleGeo: { id: string; nom: string } | null
  zoneVerger: { id: number; nom: string } | null
  espece: { id: string; nom: string | null; nomLatin: string | null } | null
  etapes: Etape[]
  observations: Observation[]
  lignes: RangCampagne[]
}

interface RangCampagne { id: number; rang: string | null; variete: string | null; nombrePlants: number }

const CAUSE_LIBELLES: Record<string, string> = {
  coupe_programmee: "Coupe programmée",
  scolytes: "Scolytes",
  tempete: "Tempête / Chablis",
  secheresse: "Sécheresse / Dépérissement",
  incendie: "Incendie",
  maladie: "Maladie",
  echec_plantation: "Échec plantation précédente",
  renouvellement_normal: "Renouvellement de cycle",
  autre: "Autre",
}

interface Etape {
  id: number
  type: string
  ordre: number
  description: string | null
  datePrevue: string | null
  dateRealisation: string | null
  fait: boolean
  cout: number | null
  notes: string | null
}

interface Observation {
  id: number
  date: string
  nbVivants: number | null
  nbMorts: number | null
  nbManquants: number | null
  tauxReprise: number | null
  hauteurMoyenneCm: number | null
  vigueur: string | null
  problemes: string | null
  notes: string | null
}

interface Props {
  campagneId: number
  open: boolean
  onOpenChange: (open: boolean) => void
  onUpdate?: () => void
}

export function CampagneDetailDialog({ campagneId, open, onOpenChange, onUpdate }: Props) {
  const peutEcrire = usePeutEcrire()
  const devise = useDevise()
  const formatMontant = (value: number) => devise === null ? "—" : formatMontantDevise(value, devise)
  const { toast } = useToast()
  const [campagne, setCampagne] = React.useState<Campagne | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [editingStatut, setEditingStatut] = React.useState(false)

  // Aperçu du dossier de campagne (2026-08-19).
  //
  // Historique : un lien `<a href>` ne déclenchait rien depuis cette modale
  // Radix (clic intercepté), d'où un téléchargement forcé par blob + `<a
  // download>`. Mais un dossier de plantation se RELIT avant d'être transmis, et
  // un téléchargement natif sort de l'application — il bloque net un contrôle
  // mené au navigateur. On ouvre donc l'écran d'aperçu, depuis un gestionnaire
  // de clic (jamais un lien, pour la même raison qu'avant).
  const handleExportPdf = React.useCallback(() => {
    if (!campagne) return
    ouvrirApercu(
      `/api/arbres/campagnes/${campagne.id}/export`,
      `Dossier de campagne ${campagne.nom ?? campagne.id}`,
    )
  }, [campagne])
  // Bug #ybnkt — Tabs en non-controlled re-démontaient sur chaque load(),
  // ramenant l'utilisateur à l'Aperçu après un toggle d'étape. On contrôle
  // l'onglet actif et on ne le reset que lorsque la modale s'ouvre.
  const [activeTab, setActiveTab] = React.useState<string>("apercu")
  React.useEffect(() => {
    if (open) setActiveTab("apercu")
  }, [open])

  // Nouvelle observation
  const [isSubmittingObs, setIsSubmittingObs] = React.useState(false)
  const [obsForm, setObsForm] = React.useState({
    date: jourLocalISO(new Date()),
    nbVivants: "",
    nbMorts: "",
    nbManquants: "",
    hauteurMoyenneCm: "",
    vigueur: "",
    problemes: "",
    notes: "",
  })

  const derniereDemande = useDerniereDemande()
  const load = React.useCallback(async () => {
    const actuelle = derniereDemande()
    setLoading(true)
    try {
      const res = await fetch(`/api/arbres/campagnes/${campagneId}`)
      if (res.ok) {
        const data = await res.json()
        if (!actuelle()) return
        setCampagne(data)
      } else {
        // Sur échec, fermer la modale : sinon campagne reste null, le
        // composant rend null et le parent garde selectedId → impossible
        // de rouvrir la même campagne.
        toast({ title: "Erreur", description: "Impossible de charger la campagne", variant: "destructive" })
        onOpenChange(false)
      }
    } catch {
      if (!actuelle()) return
      toast({ title: "Erreur", description: "Impossible de charger la campagne", variant: "destructive" })
      onOpenChange(false)
    } finally {
      if (actuelle()) setLoading(false)
    }
  }, [campagneId, toast, onOpenChange, derniereDemande])

  React.useEffect(() => {
    if (open) load()
  }, [open, load])

  /** Écrit, relit la campagne, dit le refus ou la coupure ; faux si rien n'est enregistré. */
  const ecrire = async (chemin: string, init: RequestInit, echec: string): Promise<boolean> => {
    try {
      const res = await fetch(`/api/arbres/campagnes/${campagneId}${chemin}`, init)
      if (res.ok) {
        load()
        onUpdate?.()
        return true
      }
      const data = await res.json().catch(() => null)
      toast({ title: echec, description: data?.error, variant: "destructive" })
    } catch {
      toast({ title: echec, description: "Vérifiez votre connexion, puis réessayez.", variant: "destructive" })
    }
    return false
  }
  const enJson = (method: string, corps: object): RequestInit => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(corps) })

  const toggleEtape = async (etape: Etape) => {
    const newFait = !etape.fait
    const corps = { fait: newFait, dateRealisation: newFait ? jourLocalISO(new Date()) : null }
    try {
      // Plantation redatée alors que des fiches portent une autre date : la personne tranche d'abord.
      const res = await envoyerAvecFichesLiees((fichesLiees) => fetch(`/api/arbres/campagnes/${campagneId}/etapes/${etape.id}`, enJson("PUT", { ...corps, fichesLiees })))
      if (!res) return
      if (!res.ok) {
        const data = await res.json().catch(() => null)
        toast({ title: "Étape non modifiée", description: data?.error, variant: "destructive" })
        return
      }
      load()
      onUpdate?.()
      toast({ title: newFait ? "Étape marquée comme faite" : "Étape rouverte" })
    } catch {
      toast({ title: "Étape non modifiée", description: "Vérifiez votre connexion, puis réessayez.", variant: "destructive" })
    }
  }

  const deleteEtape = async (etape: Etape) => {
    if (!(await confirmDialog(`Supprimer l'étape "${etape.description || ETAPE_LIBELLES[etape.type]}" ?`))) return
    await ecrire(`/etapes/${etape.id}`, { method: "DELETE" }, "Étape non supprimée")
  }

  // FB-BA8KU8 — reconnue par son type, jamais par son libellé.
  const etapesPlantation = campagne?.etapes.filter((e) => e.type === "plantation") ?? []
  const [datePlantation, setDatePlantation] = React.useState("")
  const [plantationEnCours, setPlantationEnCours] = React.useState(false)
  React.useEffect(() => {
    if (open) setDatePlantation(jourLocalISO(new Date()))
  }, [open])

  const retablirPlantation = async (): Promise<Etape> => {
    const res = await fetch(`/api/arbres/campagnes/${campagneId}/etapes`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type: "plantation" }),
    })
    const data = await res.json().catch(() => null)
    if (!res.ok) throw new Error(data?.error || "L'étape de plantation n'a pas pu être rétablie")
    return data
  }

  /** Rétablit l'étape de plantation si elle manque, puis l'enregistre comme faite si une date est donnée. */
  const enregistrerPlantation = async (date?: string) => {
    if (plantationEnCours) return
    setPlantationEnCours(true)
    try {
      const etape = etapesPlantation[0] ?? (await retablirPlantation())
      if (date) {
        const res = await envoyerAvecFichesLiees((fichesLiees) => fetch(`/api/arbres/campagnes/${campagneId}/etapes/${etape.id}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ fait: true, dateRealisation: date, fichesLiees }),
        }))
        if (!res) return
        if (!res.ok) {
          const data = await res.json().catch(() => null)
          throw new Error(data?.error || "La date de plantation n'a pas pu être enregistrée")
        }
      }
      toast({ title: date ? "Plantation enregistrée" : "Étape de plantation rétablie" })
    } catch (err) {
      toast({ title: "Erreur", description: err instanceof Error ? err.message : "Enregistrement impossible", variant: "destructive" })
    } finally {
      // Même après un échec : l'étape a pu être rétablie sans la date.
      setPlantationEnCours(false)
      load()
      onUpdate?.()
    }
  }

  const submitObservation = async (e: React.FormEvent) => {
    e.preventDefault()
    if (isSubmittingObs) return
    if (!obsForm.nbVivants && !obsForm.notes) {
      toast({ title: "Saisir au moins le nombre de plants vivants ou une note", variant: "destructive" })
      return
    }
    setIsSubmittingObs(true)
    try {
      if (await ecrire("/observations", enJson("POST", obsForm), "Observation non enregistrée")) {
        toast({ title: "Observation enregistrée" })
        setObsForm({ date: jourLocalISO(new Date()), nbVivants: "", nbMorts: "", nbManquants: "", hauteurMoyenneCm: "", vigueur: "", problemes: "", notes: "" })
      }
    } finally {
      setIsSubmittingObs(false)
    }
  }

  const updateStatut = async (statut: string) => {
    if (await ecrire("", enJson("PUT", { statut }), "Statut non modifié")) setEditingStatut(false)
  }

  if (!campagne && !loading) return null

  const aides = campagne ? getAidesByType(campagne.typeFormation) : []

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent lecture className="sm:max-w-[900px] max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <TreeDeciduous className="h-5 w-5 text-lime-600" />
            {campagne?.nom || "Chargement..."}
            {/* Bug #7 — Export PDF dossier campagne (aides PCAE / Plantons en Normandie). */}
            {campagne && (
              <button
                type="button"
                onClick={handleExportPdf}
                className="ml-auto text-xs px-2 py-1 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-700 font-normal"
                title="Afficher le dossier complet pour montage d'aides — téléchargeable depuis l'aperçu"
              >
                {"📄 Dossier PDF"}
              </button>
            )}
          </DialogTitle>
          <DialogDescription>
            Suivi détaillé de la campagne de plantation
          </DialogDescription>
        </DialogHeader>

        {loading && !campagne ? (
          <div className="text-center py-8 text-muted-foreground">Chargement...</div>
        ) : campagne ? (
          <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
            <TabsList className="flex h-auto w-full flex-wrap gap-y-1 sm:grid sm:grid-cols-5">
              <TabsTrigger value="apercu">Aperçu</TabsTrigger>
              <TabsTrigger value="etapes">Étapes ({campagne.etapes.length})</TabsTrigger>
              <TabsTrigger value="suivi">Suivi reprise ({campagne.observations.length})</TabsTrigger>
              <TabsTrigger value="inventaire">Inventaire</TabsTrigger>
              <TabsTrigger value="aides">Aides ({aides.length})</TabsTrigger>
            </TabsList>

            {/* Aperçu */}
            <TabsContent value="apercu" className="space-y-3">
              <Card>
                <CardContent className="p-4 grid grid-cols-2 md:grid-cols-3 gap-3 text-sm">
                  <Info label="Type" value={labelTypeFormation(campagne.typeFormation)} />
                  <Info label="Nature" value={labelNature(campagne.nature, campagne.typeFormation)} />
                  <div>
                    <p className="text-xs text-muted-foreground">Statut</p>
                    {editingStatut ? (
                      <div className="flex items-center gap-1">
                        <Select value={campagne.statut} onValueChange={updateStatut}>
                          <SelectTrigger className="h-7 text-xs">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="planifiee">Planifiée</SelectItem>
                            <SelectItem value="prep_sol">Prépa. sol</SelectItem>
                            <SelectItem value="plantation">Plantation</SelectItem>
                            <SelectItem value="suivi">Suivi</SelectItem>
                            <SelectItem value="terminee">Terminée</SelectItem>
                            <SelectItem value="echec">Échec</SelectItem>
                          </SelectContent>
                        </Select>
                        <Button variant="ghost" size="sm" onClick={() => setEditingStatut(false)} aria-label="Garder le statut actuel"><X className="h-3 w-3" /></Button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-1">
                        <Badge>{labelStatut(campagne.statut)}</Badge>
                        {peutEcrire && <Button variant="ghost" size="sm" onClick={() => setEditingStatut(true)} aria-label="Changer le statut"><Edit2 className="h-3 w-3" /></Button>}
                      </div>
                    )}
                  </div>
                  <Info label="Surface" value={campagne.surfaceHa != null ? `${formatNombre(campagne.surfaceHa, 4)} ha` : "—"} />
                  <NombrePlants key={[campagne.nombrePlants, ...campagne.lignes.map((l) => l.nombrePlants)].join("-")} campagne={campagne} modifiable={peutEcrire} onFait={() => { void load(); onUpdate?.() }} />
                  <Info label="Densité" value={campagne.densitePlantsParHa != null ? `${Math.round(campagne.densitePlantsParHa)}/ha` : "—"} />
                  <Info label="Essence" value={nomEssenceCampagne(campagne) || "—"} />
                  <Info label="Variété/Provenance" value={campagne.varieteOuProvenance || "—"} />
                  {/* QA cmsqn6gds — porte-greffe, type de plant et conduite,
                      saisis à l'assistant et bien persistés, n'étaient
                      restitués nulle part : ce sont pourtant les trois
                      déterminants de la distance de plantation, de la taille
                      de formation et de la mise à fruit. */}
                  {(campagne.porteGreffe || campagne.typePlant || campagne.conduite) && (
                    <>
                      <Info label="Porte-greffe" value={campagne.porteGreffe?.nom || "—"} />
                      <Info label="Type de plant" value={campagne.typePlant || "—"} />
                      <Info label="Conduite" value={campagne.conduite || "—"} />
                    </>
                  )}
                  <Info label="Pépinière" value={campagne.pepiniere || "—"} />
                  <Info label="Date plantation prévue" value={campagne.datePlantationPrevue ? jourAffiche(campagne.datePlantationPrevue) : "—"} />
                  <Info label="Date plantation réelle" value={campagne.datePlantationReelle ? jourAffiche(campagne.datePlantationReelle) : "—"} />
                  <Info label="Taux de reprise" value={campagne.tauxReprise !== null ? `${formatNombre(campagne.tauxReprise, 1)} %` : "—"} />
                  <Info label="Localisation" value={campagne.parcelleGeo?.nom || campagne.zoneVerger?.nom || "—"} />
                  <Info label="Protection" value={campagne.protectionType || "—"} />
                  <Info label="Objectifs" value={campagne.objectifs || "—"} />
                  <Info label="Budget prévu" value={campagne.budgetPrevu != null ? formatMontant(campagne.budgetPrevu) : "—"} />
                  <CoutReel key={String(campagne.coutReel)} campagne={campagne} affiche={campagne.coutReel != null ? formatMontant(campagne.coutReel) : "—"} modifiable={peutEcrire} onFait={() => { void load(); onUpdate?.() }} />
                  <Info label="Aides perçues" value={campagne.montantAides != null ? formatMontant(campagne.montantAides) : "—"} />
                </CardContent>
              </Card>
              {/* Contexte de la replantation (si applicable) */}
              {(campagne.nature === "replantation_apres_coupe" || campagne.nature === "replantation_apres_mortalite" || campagne.cause || campagne.peuplementPrecedent) && (
                <Card className="border-amber-300 bg-amber-50/30">
                  <CardContent className="p-4 space-y-2">
                    <p className="text-sm font-medium text-amber-900">Contexte de la replantation</p>
                    <div className="grid grid-cols-2 md:grid-cols-3 gap-3 text-sm">
                      <Info label="Cause" value={campagne.cause ? (CAUSE_LIBELLES[campagne.cause] || campagne.cause) : "—"} />
                      <Info label="Essence précédente" value={campagne.essencePrecedente || "—"} />
                      <Info label="Âge à la coupe" value={campagne.ageAvantCoupe ? `${campagne.ageAvantCoupe} ans` : "—"} />
                      <Info label="Surface initiale" value={campagne.surfacePrecedenteHa != null ? `${formatNombre(campagne.surfacePrecedenteHa, 4)} ha` : "—"} />
                      {campagne.productionBois && (
                        <div className="col-span-2 md:col-span-3">
                          <p className="text-xs text-muted-foreground">Coupe d&apos;origine</p>
                          <p className="font-medium text-sm">
                            {jourAffiche(campagne.productionBois.date)}
                            {campagne.productionBois.arbre || campagne.productionBois.lotArbres ? ` — ${cibleDe(campagne.productionBois).libelle}` : ""}
                            {campagne.productionBois.volumeM3 ? ` (${libelleVolumeBois(campagne.productionBois.volumeM3)})` : ""}
                          </p>
                        </div>
                      )}
                    </div>
                    {campagne.peuplementPrecedent && (
                      <div>
                        <p className="text-xs text-muted-foreground">Description peuplement précédent</p>
                        <p className="text-sm whitespace-pre-wrap">{campagne.peuplementPrecedent}</p>
                      </div>
                    )}
                  </CardContent>
                </Card>
              )}

              {campagne.notes && (
                <Card>
                  <CardContent className="p-4">
                    <p className="text-xs text-muted-foreground mb-1">Notes</p>
                    <p className="text-sm whitespace-pre-wrap">{campagne.notes}</p>
                  </CardContent>
                </Card>
              )}
            </TabsContent>

            {/* Etapes */}
            <TabsContent value="etapes" className="space-y-3">
              {etapesPlantation.length === 0 && (
                <Card className="border-amber-300 bg-amber-50/50">
                  <CardContent className="p-3 text-sm text-amber-900 space-y-2">
                    <p>
                      Cette campagne n&apos;a pas d&apos;étape de plantation. Elle est nécessaire pour
                      enregistrer la date réelle et suivre la reprise.
                    </p>
                    {peutEcrire && <Button type="button" variant="outline" className="h-11" disabled={plantationEnCours} onClick={() => enregistrerPlantation()}>
                      <Plus className="h-4 w-4" />Rétablir l&apos;étape de plantation
                    </Button>}
                  </CardContent>
                </Card>
              )}
              {campagne.etapes.length === 0 ? (
                <Card><CardContent className="py-8 text-center text-muted-foreground">Aucune étape planifiée</CardContent></Card>
              ) : (
                <div className="space-y-2">
                  {campagne.etapes.map((etape) => (
                    <Card key={etape.id} className={etape.fait ? "bg-green-50/40" : ""}>
                      <CardContent className="p-3 flex items-center gap-3">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => toggleEtape(etape)}
                          disabled={!peutEcrire}
                          aria-pressed={etape.fait}
                          aria-label={`Fait : ${etape.description || ETAPE_LIBELLES[etape.type] || etape.type}`}
                          title={etape.fait ? "Annuler « fait »" : "Marquer comme fait"}
                          className="flex-shrink-0"
                        >
                          {etape.fait ? (
                            <Check className="h-4 w-4 text-green-600" />
                          ) : (
                            <div className="h-4 w-4 border-2 rounded" />
                          )}
                        </Button>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className={`font-medium text-sm ${etape.fait ? "line-through text-muted-foreground" : ""}`}>
                              {etape.description || ETAPE_LIBELLES[etape.type] || etape.type}
                            </span>
                            <Badge variant="outline" className="text-xs">{ETAPE_LIBELLES[etape.type] || etape.type}</Badge>
                          </div>
                          <div className="flex items-center gap-3 text-xs text-muted-foreground mt-0.5">
                            {etape.datePrevue && (
                              <span><CalendarClock className="h-3 w-3 inline mr-1" />Prévue : {jourAffiche(etape.datePrevue)}</span>
                            )}
                            {etape.dateRealisation && (
                              <span>✓ Réalisée : {jourAffiche(etape.dateRealisation)}</span>
                            )}
                            {etape.cout != null && <span>{formatMontant(etape.cout)}</span>}
                          </div>
                          {etape.type === "plantation" && etapesPlantation.length === 1 && (
                            <p className="text-xs text-muted-foreground mt-1">
                              Nécessaire au suivi de reprise : cette étape ne peut pas être supprimée.
                            </p>
                          )}
                          {/* Bug feedback testeur 2026-05-25 (cmplk4f5x) —
                              alerte quand dateRealisation < datePrevue, signe
                              probable d'erreur de saisie (ex. préparation
                              trous prévue 31/10 mais réalisée 25/05). */}
                          {etape.datePrevue && etape.dateRealisation &&
                            new Date(etape.dateRealisation) < new Date(etape.datePrevue) && (() => {
                              // cmpm73k8u — préciser le délai pour situer l'écart
                              // (ex. trous préparés 159 j avant la date prévue).
                              const jours = Math.round(
                                (new Date(etape.datePrevue).getTime() - new Date(etape.dateRealisation).getTime())
                                / 86400000
                              )
                              return (
                                <div className="text-xs text-amber-700 mt-1 flex items-center gap-1">
                                  ⚠ Date réalisée {jours} j avant la date prévue — vérifier la cohérence.
                                </div>
                              )
                            })()}
                        </div>
                        {peutEcrire && !(etape.type === "plantation" && etapesPlantation.length === 1) && (
                          <Button
                            variant="ghost"
                            className="h-11 w-11 flex-shrink-0 p-0"
                            aria-label={`Supprimer l'étape ${etape.description || ETAPE_LIBELLES[etape.type] || etape.type}`}
                            onClick={() => deleteEtape(etape)}
                          >
                            <Trash2 className="h-3.5 w-3.5 text-red-500" />
                          </Button>
                        )}
                      </CardContent>
                    </Card>
                  ))}
                </div>
              )}
            </TabsContent>

            {/* Suivi reprise */}
            <TabsContent value="suivi" className="space-y-3">
              {/* Ticket cmsog61e5 — pas d'observation de reprise avant la
                  plantation : l'API renvoie 400, on prévient et on désactive
                  le formulaire tant que datePlantationReelle est vide. */}
              {!campagne.datePlantationReelle && (
                <Card className="border-amber-300 bg-amber-50/50">
                  <CardContent className="p-3 text-sm text-amber-900 space-y-3">
                    <div className="flex items-start gap-2">
                      <HelpCircle className="h-4 w-4 mt-0.5 flex-shrink-0" />
                      <span>
                        La plantation n&apos;est pas encore enregistrée : indiquez sa date réelle
                        pour pouvoir suivre la reprise.
                        {etapesPlantation.length === 0 && " L'étape de plantation, absente de cette campagne, sera rétablie."}
                      </span>
                    </div>
                    <ZoneSaisie espace="space-y-3">
                    <form
                      className="flex flex-wrap items-end gap-2"
                      onSubmit={(e) => {
                        e.preventDefault()
                        void enregistrerPlantation(datePlantation)
                      }}
                    >
                      <div>
                        <Label htmlFor="campagne-date-plantation" className="text-xs">Date réelle de plantation</Label>
                        <Input
                          id="campagne-date-plantation"
                          type="date"
                          required
                          max={jourLocalISO(new Date())}
                          value={datePlantation}
                          onChange={(e) => setDatePlantation(e.target.value)}
                          className="h-11 bg-background text-foreground"
                        />
                      </div>
                      <Button type="submit" className="h-11" disabled={plantationEnCours}>
                        <Save className="h-4 w-4" />{plantationEnCours ? "Enregistrement..." : "Enregistrer la plantation"}
                      </Button>
                    </form>
                    </ZoneSaisie>
                  </CardContent>
                </Card>
              )}
              {/* Form nouvelle observation : retiré en consultation, les observations restent lisibles dessous. */}
              {peutEcrire && <Card>
                <CardContent className="p-4">
                  <form onSubmit={submitObservation}>
                    <fieldset disabled={!campagne.datePlantationReelle} className="space-y-3 disabled:opacity-60">
                    <p className="font-medium text-sm flex items-center gap-2">
                      <Plus className="h-4 w-4" />
                      Nouvelle observation
                    </p>
                    {campagne.nombrePlants === 0 && (
                      <p className="text-sm text-amber-800">
                        Cette campagne compte 0 plant : corrigez « Plants prévus » dans l&apos;aperçu avant de noter un comptage.
                      </p>
                    )}
                    <div>
                      <Label htmlFor="campagne-jour-releve" className="text-xs">Date du relevé *</Label>
                      <Input id="campagne-jour-releve" type="date" required className="h-11 sm:w-48"
                        min={jourCivilStocke(campagne.datePlantationReelle) ?? undefined} max={jourLocalISO(new Date())}
                        value={obsForm.date} onChange={(e) => setObsForm({ ...obsForm, date: e.target.value })} />
                    </div>
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                      <div>
                        <Label htmlFor="campagne-plants-vivants" className="text-xs">Plants vivants</Label>
                        <ChampNombre id="campagne-plants-vivants" entier min={0} step={1} max={campagne.nombrePlants ?? undefined} value={obsForm.nbVivants} onChange={(e) => setObsForm({ ...obsForm, nbVivants: e.target.value })} className="h-8" />
                      </div>
                      <div>
                        <Label htmlFor="campagne-morts" className="text-xs">Morts</Label>
                        <ChampNombre id="campagne-morts" entier min={0} max={campagne.nombrePlants ?? undefined} value={obsForm.nbMorts} onChange={(e) => setObsForm({ ...obsForm, nbMorts: e.target.value })} className="h-8" />
                      </div>
                      <div>
                        <Label htmlFor="campagne-manquants" className="text-xs">Manquants</Label>
                        <ChampNombre id="campagne-manquants" entier min={0} max={campagne.nombrePlants ?? undefined} value={obsForm.nbManquants} onChange={(e) => setObsForm({ ...obsForm, nbManquants: e.target.value })} className="h-8" />
                      </div>
                      <div>
                        <Label htmlFor="campagne-hauteur-moy" className="text-xs">Hauteur moy. (cm)</Label>
                        <ChampNombre id="campagne-hauteur-moy" step="0.1" value={obsForm.hauteurMoyenneCm} onChange={(e) => setObsForm({ ...obsForm, hauteurMoyenneCm: e.target.value })} className="h-8" />
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <Label htmlFor="campagne-vigueur" className="text-xs">Vigueur</Label>
                        <Select value={obsForm.vigueur} onValueChange={(v) => setObsForm({ ...obsForm, vigueur: v })}>
                          <SelectTrigger id="campagne-vigueur" className="h-8"><SelectValue placeholder="—" /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="excellente">Excellente</SelectItem>
                            <SelectItem value="bonne">Bonne</SelectItem>
                            <SelectItem value="moyenne">Moyenne</SelectItem>
                            <SelectItem value="faible">Faible</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      <div>
                        <Label htmlFor="campagne-problemes-rencontres" className="text-xs">Problèmes rencontrés</Label>
                        <Input id="campagne-problemes-rencontres"
                          value={obsForm.problemes}
                          onChange={(e) => setObsForm({ ...obsForm, problemes: e.target.value })}
                          placeholder="gibier, sécheresse, ..."
                          className="h-8"
                        />
                      </div>
                    </div>
                    <div>
                      <Label htmlFor="campagne-notes" className="text-xs">Notes</Label>
                      <Textarea id="campagne-notes"
                        value={obsForm.notes}
                        onChange={(e) => setObsForm({ ...obsForm, notes: e.target.value })}
                        rows={2}
                      />
                    </div>
                    <Button type="submit" size="sm" disabled={isSubmittingObs}>
                      <Save className="h-4 w-4 mr-1" />{isSubmittingObs ? "Enregistrement..." : "Enregistrer l'observation"}
                    </Button>
                    </fieldset>
                  </form>
                </CardContent>
              </Card>}

              {/* Liste observations */}
              {campagne.observations.length === 0 ? (
                <Card><CardContent className="py-6 text-center text-muted-foreground text-sm">Aucune observation enregistrée</CardContent></Card>
              ) : (
                <div className="space-y-2">
                  {campagne.observations.map((obs) => (
                    <Card key={obs.id}>
                      <CardContent className="p-3 text-sm">
                        <div className="flex items-center justify-between mb-1">
                          <span className="font-medium">{jourAffiche(obs.date)}</span>
                          {obs.tauxReprise !== null && (
                            <Badge variant={obs.tauxReprise >= 80 ? "default" : obs.tauxReprise >= 60 ? "secondary" : "destructive"}>
                              Reprise : {formatNombre(obs.tauxReprise, 1)} %
                            </Badge>
                          )}
                        </div>
                        <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-xs text-muted-foreground">
                          {obs.nbVivants !== null && <span>✓ {obs.nbVivants} vivants</span>}
                          {obs.nbMorts !== null && <span>✗ {obs.nbMorts} morts</span>}
                          {obs.nbManquants !== null && <span>? {obs.nbManquants} manquants</span>}
                          {obs.hauteurMoyenneCm !== null && <span>📏 {formatNombre(obs.hauteurMoyenneCm, 3)} cm</span>}
                          {obs.vigueur && <span>💪 {obs.vigueur}</span>}
                          {obs.problemes && <span>⚠️ {obs.problemes}</span>}
                        </div>
                        {obs.notes && <p className="mt-2 text-xs whitespace-pre-wrap">{obs.notes}</p>}
                      </CardContent>
                    </Card>
                  ))}
                </div>
              )}
            </TabsContent>

            {/* Rangs plantés et passage aux fiches ou aux lots du verger */}
            <TabsContent value="inventaire">
              <InventaireCampagne key={campagne.datePlantationReelle ?? "prevue"} campagneId={campagne.id} />
            </TabsContent>

            {/* Aides */}
            <TabsContent value="aides" className="space-y-3">
              <p className="text-sm text-muted-foreground">
                Dispositifs d&apos;aide compatibles avec ce type de plantation.
              </p>
              {aides.length === 0 ? (
                <Card><CardContent className="py-6 text-center text-muted-foreground text-sm">Aucune aide spécifique référencée pour ce type. <Link href="/verger/aides" className="underline">Voir tout le catalogue</Link></CardContent></Card>
              ) : (
                <div className="space-y-2">
                  {aides.map((aide) => (
                    <Card key={aide.id}>
                      <CardContent className="p-3">
                        <div className="flex items-start justify-between gap-2 mb-1">
                          <p className="font-medium text-sm">{aide.nom}</p>
                          <Badge variant="outline" className="text-xs flex-shrink-0">{NIVEAU_LIBELLE[aide.niveau]}</Badge>
                        </div>
                        <p className="text-xs text-muted-foreground mb-1">{aide.organisme}</p>
                        <p className="text-xs mb-2">{aide.description}</p>
                        {aide.tauxAide && <p className="text-xs"><span className="font-medium">Taux :</span> {aide.tauxAide}</p>}
                        <a href={aide.url} target="_blank" rel="noopener noreferrer" className="text-xs text-blue-600 underline">En savoir plus →</a>
                      </CardContent>
                    </Card>
                  ))}
                  <div className="text-center pt-2">
                    <Link href="/verger/aides"><Button variant="outline" size="sm"><HelpCircle className="h-4 w-4 mr-1" />Voir tout le catalogue d&apos;aides</Button></Link>
                  </div>
                </div>
              )}
            </TabsContent>
          </Tabs>
        ) : null}
      </DialogContent>
    </Dialog>
  )
}

/** Le nombre de plants se corrige ici : tous les taux de reprise en dépendent. */
function NombrePlants({ campagne, modifiable, onFait }: { campagne: { id: number; nombrePlants: number | null; lignes: RangCampagne[] }; modifiable: boolean; onFait: () => void }) {
  const { toast } = useToast()
  const [ouvert, setOuvert] = React.useState(false)
  const [saisie, setSaisie] = React.useState(campagne.nombrePlants === null ? "" : String(campagne.nombrePlants))
  // Une campagne détaillée se corrige rang par rang : son total en est la somme.
  const rangs = campagne.lignes.length > 1 ? campagne.lignes : null
  const [parRang, setParRang] = React.useState<Record<number, string>>(() => Object.fromEntries(campagne.lignes.map((l) => [l.id, String(l.nombrePlants)])))
  const [envoi, setEnvoi] = React.useState(false)
  if (!ouvert) {
    return (
      <div className="flex items-end gap-1">
        <Info label="Plants prévus" value={campagne.nombrePlants != null ? campagne.nombrePlants.toLocaleString("fr-FR") : "—"} />
        {modifiable && <Button variant="ghost" size="sm" onClick={() => setOuvert(true)} aria-label="Corriger le nombre de plants"><Edit2 className="h-3 w-3" /></Button>}
      </div>
    )
  }
  const enregistrer = async (e: React.FormEvent) => {
    e.preventDefault()
    if (envoi) return
    setEnvoi(true)
    try {
      const res = await fetch(`/api/arbres/campagnes/${campagne.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(rangs ? { lignes: rangs.map((l) => ({ id: l.id, nombrePlants: Number(parRang[l.id]) })) } : { nombrePlants: saisie === "" ? null : Number(saisie) }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok) throw new Error(data?.error || "Le nombre de plants n’a pas pu être corrigé.")
      toast({ title: "Nombre de plants corrigé" })
      setOuvert(false)
      onFait()
    } catch (e) {
      toast({ title: "Correction impossible", description: e instanceof TypeError || !(e instanceof Error) ? "Vérifiez votre connexion, puis réessayez." : e.message, variant: "destructive" })
    } finally {
      setEnvoi(false)
    }
  }
  if (rangs) {
    const total = rangs.reduce((s, l) => s + (Number(parRang[l.id]) || 0), 0)
    return (
      <form onSubmit={enregistrer} className="col-span-2 space-y-2 rounded-md border p-3 md:col-span-3">
        <p className="text-xs text-muted-foreground">Plants prévus, rang par rang</p>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {rangs.map((l, i) => (
            <div key={l.id}>
              <Label htmlFor={`campagne-rang-${l.id}`} className="break-words text-xs text-muted-foreground">{[l.rang ? `Rang ${l.rang}` : `Rang n° ${i + 1}`, l.variete].filter(Boolean).join(", ")} *</Label>
              <ChampNombre id={`campagne-rang-${l.id}`} entier required min="1" value={parRang[l.id] ?? ""} onChange={(e) => setParRang((v) => ({ ...v, [l.id]: e.target.value }))} className="h-11" />
            </div>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" className="h-11" disabled={envoi}>Enregistrer {formatNombre(total)} plants</Button>
          <Button type="button" variant="ghost" className="h-11" onClick={() => setOuvert(false)}>Annuler</Button>
        </div>
      </form>
    )
  }
  return (
    <form onSubmit={enregistrer} className="space-y-1">
      <Label htmlFor="campagne-nombre-plants" className="text-xs text-muted-foreground">Plants prévus</Label>
      <div className="flex items-center gap-1">
        <ChampNombre id="campagne-nombre-plants" entier min={0} value={saisie} onChange={(e) => setSaisie(e.target.value)} className="h-9 w-24" />
        <Button type="submit" size="sm" disabled={envoi}>OK</Button>
        <Button type="button" variant="ghost" size="sm" onClick={() => setOuvert(false)} aria-label="Garder le nombre actuel"><X className="h-3 w-3" /></Button>
      </div>
    </form>
  )
}

/** Le coût réel se saisit ici : c'est lui qui crée la dépense de la campagne en comptabilité. */
function CoutReel({ campagne, affiche, modifiable, onFait }: { campagne: { id: number; coutReel: number | null }; affiche: string; modifiable: boolean; onFait: () => void }) {
  const { toast } = useToast()
  const [ouvert, setOuvert] = React.useState(false)
  const [saisie, setSaisie] = React.useState(campagne.coutReel === null ? "" : String(campagne.coutReel).replace(".", ","))
  const [envoi, setEnvoi] = React.useState(false)
  if (!ouvert) {
    return (
      <div className="flex items-end gap-1">
        <Info label="Coût réel" value={affiche} />
        {modifiable && <Button variant="ghost" size="sm" onClick={() => setOuvert(true)} aria-label="Corriger le coût réel"><Edit2 className="h-3 w-3" /></Button>}
      </div>
    )
  }
  const enregistrer = async (e: React.FormEvent) => {
    e.preventDefault()
    if (envoi) return
    setEnvoi(true)
    try {
      const res = await fetch(`/api/arbres/campagnes/${campagne.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ coutReel: saisie.trim() === "" ? null : saisie }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok) throw new Error(data?.error || "Le coût réel n’a pas pu être enregistré.")
      toast({ title: "Coût réel enregistré", description: "La dépense de la campagne suit ce montant." })
      setOuvert(false)
      onFait()
    } catch (e) {
      toast({ title: "Enregistrement impossible", description: e instanceof TypeError || !(e instanceof Error) ? "Vérifiez votre connexion, puis réessayez." : e.message, variant: "destructive" })
    } finally {
      setEnvoi(false)
    }
  }
  return (
    <form onSubmit={enregistrer} className="space-y-1">
      <Label htmlFor="campagne-cout-reel" className="text-xs text-muted-foreground">Coût réel</Label>
      <div className="flex items-center gap-1">
        <ChampNombre id="campagne-cout-reel" min={0} step="0.01" value={saisie} onChange={(e) => setSaisie(e.target.value)} className="h-9 w-28" />
        <Button type="submit" size="sm" disabled={envoi}>OK</Button>
        <Button type="button" variant="ghost" size="sm" onClick={() => setOuvert(false)} aria-label="Garder le coût actuel"><X className="h-3 w-3" /></Button>
      </div>
    </form>
  )
}

function Info({ label, value }: { label: string; value: string | number }) {
  return (
    <div>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="font-medium">{value}</p>
    </div>
  )
}
