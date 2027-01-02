"use client"

/**
 * Onglet Reproduction - Naissances + Calculateur gestation
 */

import type { ReponseConsanguinite } from "@/lib/reproduction"
import * as React from "react"
import { useDerniereDemande } from "@/hooks/use-derniere-demande"
import { urlApercu } from "@/lib/apercu-document"
import { useSearchParams } from "next/navigation"
import {
  Baby,
  Plus,
  Pencil,
  RefreshCw,
  Calendar,
  Calculator,
  Trash2,
  Heart,
  Activity,
  UserPlus,
  CalendarClock,
  Dna,
} from "lucide-react"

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
import { saisieInvalide } from "@/lib/saisie/saisies-invalides"
import { useToast } from "@/hooks/use-toast"
import { usePeutEcrire } from "@/components/exploitation/ZoneSaisie"
import { refusDansDialogue, useVersionFiche } from "@/hooks/use-version-fiche"
import { confirmDialog } from "@/lib/global-dialog"
import { AnimalCombobox } from "./AnimalCombobox"
import { useFiliereSelection, capacitesSelection, filiereMatch } from "@/lib/elevage/filiere-context"
import { especeBaseId, libellePetit, naitParEclosion, peuventSeReproduire } from "@/lib/elevage/espece-base"
import { ReservationsSubTab } from "./ReservationsSubTab"
import { SelectionSubTab } from "./SelectionSubTab"
import { normaliserSousOnglet } from "@/lib/elevage/filiere-ui"
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from "@/components/ui/chart"
import { BarChart, Bar, XAxis, YAxis, Legend } from "recharts"
import { ResponsiveContainer } from "@/components/ui/responsive-container"
import { formatNombre, todayLocalISO } from '@/lib/format-utils'
import { termePrevu } from '@/lib/elevage/terme-gestation'
import { merePresenteALaNaissance } from "@/lib/elevage/sortie-animal"
import { saillieDeLaMiseBas, sailliesParTerme } from "@/lib/elevage/saillie-mise-bas"
import { jourCivilStocke, jourLocalISO, jourAffiche, libelleJourCivil, anneeCivile, moisCivil } from "@/lib/jour-civil"
import { updateDashboardSearchParams } from "@/lib/dashboard-navigation"
import { useAnneeSousOnglet } from "@/hooks/use-annee-sous-onglet"
import { ChampNombre } from "@/components/ui/champ-decimal"
import { lireNombreSaisi } from "@/lib/saisie/nombre"
import { CODE_FICHE_CHANGEE, avecEtatVu, vueVersion } from "@/lib/api/etat-vu"
import { PAS_LISTE } from "@/lib/api/plafond-liste"
import { SuiteListe } from "@/components/ui/suite-liste"
import { exigerReponse, LISTE_NON_CHARGEE, listeVide } from "@/lib/elevage/liste-non-chargee"
import { lignesDe, lireListesDeChoix, useListesDeChoix } from "@/hooks/use-listes-de-choix"
import { ListesNonLues } from "@/components/ui/listes-non-lues"
import { EchecChargement } from "@/components/verger/EchecChargement"

// ============================================================
// Types
// ============================================================

interface PetitNaissance {
  id?: string
  numero?: number
  sexe: "male" | "femelle" | null
  boucleProvisoire: string | null
  boucleDefinitive?: string | null
  modeElevage: "sous_mere" | "biberon" | null
  poids: number | null
  couleur?: string | null
  vivant?: boolean
  // PROMPT 31 — fiche animale générée pour ce petit (idempotence QA #4)
  animalId?: number | null
}

// Ligne de saisie d'un cabri dans le formulaire (valeurs en chaîne)
type PetitRow = {
  sexe: string
  boucleProvisoire: string
  boucleDefinitive: string
  modeElevage: string
  poids: string
  couleur: string
  vivant: boolean
}

interface Naissance {
  /** Version de fiche, renvoyée à la modification. */
  version?: number
  id: number
  date: string
  nombreNes: number
  nombreVivants: number
  nombreMales: number | null
  nombreFemelles: number | null
  poidsTotal: number | null
  pereIdentifiant: string | null
  identifiantsProvisoires: string | null
  identifiantsDefinitifs: string | null
  notes: string | null
  mereId: number | null
  lotId: number | null
  saillieId?: string | null
  petits: PetitNaissance[]
  lot: { id: number; nom: string | null; especeAnimale?: { id: string; nom: string; filiere?: string | null } } | null
  mere: {
    id: number
    nom: string | null
    identifiant: string | null
    race: string | null
    especeAnimale: {
      id: string
      nom: string
      filiere: string | null
      dureeGestation: number | null
      dureeCouvaison: number | null
    }
  } | null
}

interface NaissanceStats {
  totalNaissances: number
  totalNes: number
  totalVivants: number
  totalMales: number
  totalFemelles: number
  tauxSurvie: number | null
  parMois: { mois: number; nes: number; vivants: number }[]
}

interface AnimalFemelle {
  id: number
  nom: string | null
  identifiant: string | null
  race: string | null
  dateNaissance?: string | null
  statut: string
  dateSortie?: string | null
  especeAnimale: {
    id: string
    nom: string
    filiere: string | null
    dureeGestation: number | null
    dureeCouvaison: number | null
  }
}

// QA caprin cms1va1q7 — une femelle ne peut pas avoir mis bas avant d'avoir
// vécu au moins une gestation complète de son espèce : les chevrettes de
// 0-2 jours n'ont rien à faire dans la liste « Mère ». Fallback prudent
// 60 j quand l'espèce ne renseigne pas de durée de gestation.
function mereBiologiquementPossible(f: AnimalFemelle, dateMiseBas: Date): boolean {
  if (!f.dateNaissance) return true // âge inconnu : ne pas exclure à tort
  const ageJours = (dateMiseBas.getTime() - new Date(f.dateNaissance).getTime()) / 86_400_000
  const minimum = f.especeAnimale.dureeGestation ?? 60
  return ageJours >= minimum
}

const MOIS_LABELS = ['Jan', 'Fév', 'Mar', 'Avr', 'Mai', 'Jun', 'Jul', 'Août', 'Sep', 'Oct', 'Nov', 'Déc']

// ============================================================
// Composant principal
// ============================================================

export function ReproductionTab({ year }: { year?: number } = {}) {
  // QA caprin cms1v9baa / cms1vc12t — lire l'URL via useSearchParams (réactif
  // aux navigations App Router), plus jamais window.location pendant le render :
  // au premier render après un router.push, window.location portait encore
  // l'ANCIENNE URL → sub=naissances ignoré, raccourci « + Naissance » cassé.
  const searchParams = useSearchParams()
  const requestedSub = searchParams.get("sub")
  // Filière d'atelier : adapte les sous-onglets (compagnie/équin/NAC ≠ rente).
  const filiereSel = useFiliereSelection()
  const caps = capacitesSelection(filiereSel)
  const compagnie = caps.dashboard === "compagnie"
  const allowedSubs = [
    "saillies",
    "naissances",
    "calculateur",
    ...(!compagnie ? ["campagnes", "indicateurs"] : []),
    ...(caps.reservations ? ["reservations"] : []),
    ...(caps.selection ? ["selection"] : []),
  ]
  const initialSub = allowedSubs.includes(requestedSub || "") ? requestedSub! : "saillies"
  const [openNewBirth, setOpenNewBirth] = React.useState(false)
  const birthOpened = React.useCallback(() => setOpenNewBirth(false), [])
  const [activeSub, setActiveSub] = React.useState(initialSub)
  const allowedSubsKey = allowedSubs.join("|")

  // Deep-link : un changement de ?sub= dans l'URL (raccourci, lien partagé)
  // bascule le sous-onglet, même après le montage.
  React.useEffect(() => {
    if (requestedSub && allowedSubs.includes(requestedSub)) setActiveSub(requestedSub)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestedSub, allowedSubsKey])

  // « + Naissance » ouvre le formulaire une seule fois : resté dans l'adresse,
  // il se rouvrait vierge au retour sur l'onglet et au rechargement (même cas
  // que « + Soin », QA cmswtrpr5), avec un risque de double saisie.
  React.useEffect(() => {
    if (searchParams.get("action") !== "nouvelle-naissance") return
    setOpenNewBirth(true)
    const params = new URLSearchParams(searchParams.toString())
    params.delete("action")
    updateDashboardSearchParams(params, "replace")
  }, [searchParams])

  const changerSousOnglet = (sub: string) => {
    setActiveSub(sub)
    // L'adresse suit l'onglet choisi : recharger ramenait celui du lien d'arrivée.
    const params = new URLSearchParams(window.location.search)
    if (!params.has("sub")) return
    params.set("sub", sub)
    updateDashboardSearchParams(params, "replace")
  }

  React.useEffect(() => {
    setActiveSub((current) => normaliserSousOnglet(current, allowedSubs, initialSub))
    // allowedSubsKey représente précisément les capacités qui rendent les
    // sous-onglets disponibles.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allowedSubsKey, initialSub])

  return (
    <Tabs value={activeSub} onValueChange={changerSousOnglet} className="space-y-4">
      <TabsList className="flex-wrap h-auto gap-y-1">
        <TabsTrigger value="saillies" className="flex items-center gap-1.5">
          <Heart className="h-4 w-4" />
          {compagnie ? "Accouplements" : "Saillies"}
        </TabsTrigger>
        <TabsTrigger value="naissances" className="flex items-center gap-1.5">
          <Baby className="h-4 w-4" />
          {compagnie ? "Portées" : "Naissances"}
        </TabsTrigger>
        <TabsTrigger value="calculateur" className="flex items-center gap-1.5">
          <Calculator className="h-4 w-4" />
          Calculateur
        </TabsTrigger>
        {!compagnie && (
        <TabsTrigger value="campagnes" className="flex items-center gap-1.5">
          <Calendar className="h-4 w-4" />
          Campagnes
        </TabsTrigger>
        )}
        {!compagnie && (
        <TabsTrigger value="indicateurs" className="flex items-center gap-1.5">
          <Activity className="h-4 w-4" />
          Indicateurs
        </TabsTrigger>
        )}
        {(caps.reservations || caps.selection) && (
          <>
            {caps.reservations && (
              <TabsTrigger value="reservations" className="flex items-center gap-1.5">
                <CalendarClock className="h-4 w-4" />
                Réservations
              </TabsTrigger>
            )}
            {caps.selection && (
              <TabsTrigger value="selection" className="flex items-center gap-1.5">
                <Dna className="h-4 w-4" />
                Sélection
              </TabsTrigger>
            )}
          </>
        )}
      </TabsList>

      <TabsContent value="saillies">
        <SailliesSubTab year={year} />
      </TabsContent>
      <TabsContent value="naissances">
        <NaissancesSubTab initialOpen={openNewBirth} onOpened={birthOpened} year={year} />
      </TabsContent>
      <TabsContent value="calculateur">
        <CalculateurSubTab />
      </TabsContent>
      {!compagnie && (
      <TabsContent value="campagnes">
        <CampagnesSubTab />
      </TabsContent>
      )}
      {!compagnie && (
      <TabsContent value="indicateurs">
        <IndicateursSubTab year={year} />
      </TabsContent>
      )}
      {(caps.reservations || caps.selection) && (
        <>
          {caps.reservations && (
            <TabsContent value="reservations">
              <ReservationsSubTab />
            </TabsContent>
          )}
          {caps.selection && (
            <TabsContent value="selection">
              <SelectionSubTab />
            </TabsContent>
          )}
        </>
      )}
    </Tabs>
  )
}

// ============================================================
// Campagnes de lutte / reproduction (PROMPT 24)
// ============================================================

type Campagne = {
  id: string
  nom: string
  typeConduite: string
  espece: string | null
  especeAnimaleId: string | null
  filiere: string | null
  dateDebut: string
  dateFin: string | null
  objectifMiseBas: string | null
  // Fenêtre projetée depuis la période de lutte + gestation de l'espèce :
  // seule échéance calculable en monte naturelle de groupe (friction 2026-08-14).
  fenetreMiseBas: { debut: string; fin: string } | null
  notes: string | null
  nbSaillies: number
  tauxReussite: number | null
}
const TYPES_CONDUITE = [
  "Monte naturelle",
  "Désaisonnement lumineux",
  "Traitement hormonal",
  "Effet bouc",
  "IA",
] as const

function nouveauFormulaireCampagne() {
  return { nom: "", typeConduite: "Monte naturelle", especeAnimaleId: "", dateDebut: todayLocalISO(), dateFin: "", objectifMiseBas: "", notes: "" }
}

function CampagnesSubTab() {
  const peutEcrire = usePeutEcrire()
  const { toast } = useToast()
  const filiereSel = useFiliereSelection()
  const [campagnes, setCampagnes] = React.useState<Campagne[]>([])
  const [nonCharge, setNonCharge] = React.useState(false)
  const [especes, setEspeces] = React.useState<{ id: string; nom: string }[]>([])
  const [loading, setLoading] = React.useState(true)
  const [open, setOpen] = React.useState(false)
  const [form, setForm] = React.useState(nouveauFormulaireCampagne)
  const [saving, setSaving] = React.useState(false)

  const changerOuverture = (ouvert: boolean) => {
    if (ouvert) setForm(nouveauFormulaireCampagne())
    setOpen(ouvert)
  }

  const reload = React.useCallback(() => {
    setLoading(true)
    fetch("/api/elevage/campagnes")
      .then((r) => { exigerReponse(r); return r.json() })
      .then((j) => { setCampagnes(j.data || []); setNonCharge(false) })
      .catch(() => { setCampagnes([]); setNonCharge(true) })
      .finally(() => setLoading(false))
  }, [])

  React.useEffect(() => { reload() }, [reload])
  const listes = useListesDeChoix(React.useCallback(() => lireListesDeChoix({
    "espèces": { url: "/api/elevage/especes-animales", recevoir: (json) => setEspeces(lignesDe<{ id: string; nom: string }>(json).map((e) => ({ id: e.id, nom: e.nom }))) },
  }), []))

  const submit = async () => {
    if (saisieInvalide()) return
    if (!form.nom.trim()) {
      toast({ variant: "destructive", title: "Nom requis" })
      return
    }
    setSaving(true)
    try {
      const res = await fetch("/api/elevage/campagnes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nom: form.nom,
          typeConduite: form.typeConduite,
          especeAnimaleId: form.especeAnimaleId || null,
          dateDebut: form.dateDebut,
          dateFin: form.dateFin || null,
          objectifMiseBas: form.objectifMiseBas || null,
          notes: form.notes || null,
        }),
      })
      if (!res.ok) {
        const j = await res.json()
        toast({ variant: "destructive", title: "Erreur", description: j.error || "Échec" })
      } else {
        toast({ title: "Campagne créée" })
        changerOuverture(false)
        reload()
      }
    } finally {
      setSaving(false)
    }
  }

  const supprimer = async (c: Campagne) => {
    if (!(await confirmDialog(`Supprimer la campagne « ${c.nom} » ? Les saillies rattachées seront détachées.`))) return
    const res = await fetch(`/api/elevage/campagnes?id=${c.id}`, { method: "DELETE" })
    if (res.ok) reload()
    else toast({ variant: "destructive", title: "Suppression impossible" })
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Calendar className="h-5 w-5 text-rose-600" />
              Campagnes de lutte
            </CardTitle>
            <CardDescription>
              Planifiez les périodes de lutte (monte, désaisonnement, effet bouc) pour étaler les mises-bas et suivre la
              réussite par groupe. Rattachez-y les saillies dans l’onglet Saillies.
            </CardDescription>
          </div>
          <Button onClick={() => changerOuverture(true)}>
            <Plus className="h-4 w-4 mr-2" />
            Nouvelle campagne
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        {loading ? (
          <div className="text-sm text-slate-500">Chargement…</div>
        ) : campagnes.length === 0 ? (
          <div className="text-sm text-slate-500 bg-slate-50 p-4 rounded">
            {nonCharge ? LISTE_NON_CHARGEE : "Aucune campagne. Créez-en une pour planifier une période de lutte et regrouper les saillies."}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead className="border-b">
                <tr>
                  <th className="p-2 text-left">Campagne</th>
                  <th className="p-2 text-left">Conduite</th>
                  <th className="p-2 text-left">Période</th>
                  <th className="p-2 text-left">Mise-bas visée</th>
                  <th className="p-2 text-center">Saillies</th>
                  <th className="p-2 text-center">Réussite</th>
                  <th className="p-2"></th>
                </tr>
              </thead>
              <tbody>
                {campagnes.filter((c) => filiereMatch(filiereSel, c.filiere)).map((c) => (
                  <tr key={c.id} className="border-b hover:bg-slate-50">
                    <td className="p-2 font-medium">
                      {c.nom}
                      {c.espece && <span className="text-xs text-slate-400 ml-1">· {c.espece}</span>}
                    </td>
                    <td className="p-2"><Badge variant="outline">{c.typeConduite}</Badge></td>
                    <td className="p-2 text-slate-600">
                      {jourAffiche(c.dateDebut)}
                      {c.dateFin ? ` → ${jourAffiche(c.dateFin)}` : ""}
                    </td>
                    <td className="p-2 text-slate-600">
                      {c.objectifMiseBas
                        ? jourAffiche(c.objectifMiseBas)
                        : c.fenetreMiseBas
                          ? `${jourAffiche(c.fenetreMiseBas.debut)} → ${jourAffiche(c.fenetreMiseBas.fin)} (estimée)`
                          : "—"}
                    </td>
                    <td className="p-2 text-center">{c.nbSaillies}</td>
                    <td className="p-2 text-center">
                      {c.tauxReussite != null ? (
                        <Badge variant="outline" className={c.tauxReussite >= 80 ? "bg-emerald-50 text-emerald-700" : c.tauxReussite >= 50 ? "bg-amber-50 text-amber-700" : "bg-red-50 text-red-700"}>
                          {formatNombre(c.tauxReussite, 3)} %
                        </Badge>
                      ) : "—"}
                    </td>
                    <td className="p-2 text-right">
                      <Button variant="ghost" size="sm" disabled={!peutEcrire} onClick={() => supprimer(c)} title="Supprimer">
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>

      <Dialog open={open} onOpenChange={changerOuverture}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Nouvelle campagne de lutte</DialogTitle>
            <DialogDescription>Regroupe une période de reproduction et ses saillies.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3">
            <ListesNonLues listes={listes} suite="" />
            <div>
              <Label>Nom</Label>
              <Input value={form.nom} onChange={(e) => setForm({ ...form, nom: e.target.value })} placeholder="Lutte printemps 2026" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label>Conduite</Label>
                <select className="block h-10 w-full rounded-md border border-slate-300 px-2 bg-white" value={form.typeConduite} onChange={(e) => setForm({ ...form, typeConduite: e.target.value })}>
                  {TYPES_CONDUITE.map((t) => <option key={t} value={t}>{t}</option>)}
                </select>
              </div>
              <div>
                <Label>Espèce (option.)</Label>
                <select className="block h-10 w-full rounded-md border border-slate-300 px-2 bg-white" value={form.especeAnimaleId} onChange={(e) => setForm({ ...form, especeAnimaleId: e.target.value })}>
                  <option value="">— Toutes —</option>
                  {especes.map((e) => <option key={e.id} value={e.id}>{e.nom}</option>)}
                </select>
              </div>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <Label>Début</Label>
                <Input type="date" required value={form.dateDebut} onChange={(e) => setForm({ ...form, dateDebut: e.target.value })} />
              </div>
              <div>
                <Label>Fin (option.)</Label>
                <Input type="date" value={form.dateFin} onChange={(e) => setForm({ ...form, dateFin: e.target.value })} />
              </div>
            </div>
            <div>
              <Label>Mise-bas visée (option.)</Label>
              <Input type="date" value={form.objectifMiseBas} onChange={(e) => setForm({ ...form, objectifMiseBas: e.target.value })} />
            </div>
            <div>
              <Label>Notes</Label>
              <Textarea value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} rows={2} />
            </div>
          </div>
          <div className="flex justify-end gap-2 mt-2">
            <Button variant="outline" onClick={() => changerOuverture(false)}>Annuler</Button>
            <Button onClick={submit} disabled={saving}>{saving ? "…" : "Créer"}</Button>
          </div>
        </DialogContent>
      </Dialog>
    </Card>
  )
}

// ============================================================
// Indicateurs de reproduction (PROMPT 23)
// ============================================================

type ReproData = {
  annee: number
  periode: {
    nbSaillies: number
    nbSailliesAvecIssue: number
    nbMiseBas: number
    tauxFertilite: number | null
    prolificite: number | null
    prolificiteVivants: number | null
    mortaliteNaissance: number | null
  }
  historique: {
    ivvMoyenJours: number | null
    nbFemellesIvv: number
    agePremierPartJours: number | null
    nbFemellesAgePremierPart: number
  }
}

function joursEnLisible(j: number | null): string {
  if (j == null) return "—"
  if (j >= 365) {
    const ans = Math.floor(j / 365)
    const mois = Math.round((j % 365) / 30)
    return mois > 0 ? `${ans} an${ans > 1 ? "s" : ""} ${mois} mois` : `${ans} an${ans > 1 ? "s" : ""}`
  }
  if (j >= 60) return `${Math.round(j / 30)} mois`
  return `${j} j`
}

type EtatTroupeau = {
  data: { id: number; nom: string | null; identifiant: string | null; espece: string | null; etat: string; label: string; parite?: string; labelParite?: string }[]
  repartition: Record<string, number>
  labels: Record<string, string>
  repartitionParite?: Record<string, number>
  labelsParite?: Record<string, string>
}
const ETAT_COULEUR: Record<string, string> = {
  lactation: "bg-blue-100 text-blue-800 border-blue-200",
  lactation_gestante: "bg-violet-100 text-violet-800 border-violet-200",
  gestante: "bg-pink-100 text-pink-800 border-pink-200",
  gestante_tarie: "bg-amber-100 text-amber-800 border-amber-200",
  vide: "bg-slate-100 text-slate-700 border-slate-200",
  nullipare: "bg-emerald-100 text-emerald-800 border-emerald-200",
}

function IndicateursSubTab({ year }: { year?: number }) {
  const filiereSel = useFiliereSelection()
  const [data, setData] = React.useState<ReproData | null>(null)
  const [etat, setEtat] = React.useState<EtatTroupeau | null>(null)
  const [loading, setLoading] = React.useState(true)
  // L'année suit celle de l'en-tête de l'élevage (D81 : l'onglet ouvrait
  // l'année en cours sous un en-tête resté sur l'année précédente). Le
  // sélecteur local reste une surcharge, réalignée dès que l'en-tête change.
  const { annee, setAnnee, annees: anneesProposees } = useAnneeSousOnglet(year)
  const [essai, setEssai] = React.useState(0)

  React.useEffect(() => {
    let annule = false
    setLoading(true)
    const fp = filiereSel !== "toutes" ? `&filiere=${filiereSel}` : ""
    fetch(`/api/elevage/repro-indicateurs?annee=${annee}${fp}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (!annule) setData(j) })
      .catch(() => { if (!annule) setData(null) })
      .finally(() => { if (!annule) setLoading(false) })
    return () => { annule = true }
  }, [annee, filiereSel, essai])

  const etatLu = useListesDeChoix(React.useCallback((encoreUtile) => {
    // Le bloc de la filière quittée ne reste pas sous la nouvelle.
    setEtat(null)
    const fp = filiereSel !== "toutes" ? `?filiere=${filiereSel}` : ""
    return lireListesDeChoix({
      "état physiologique du troupeau": { url: `/api/elevage/etat-physiologique${fp}`, recevoir: (json) => { lignesDe(json); setEtat(json as NonNullable<typeof etat>) } },
    }, encoreUtile)
  }, [filiereSel]))

  const p = data?.periode
  const h = data?.historique

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Activity className="h-5 w-5 text-rose-600" />
              Indicateurs de reproduction
            </CardTitle>
            <CardDescription>
              Fertilité, prolificité et mortinatalité sur l’année ; intervalle entre mises-bas (IVV) et âge au premier
              part sur tout l’historique.
            </CardDescription>
          </div>
          <select
            className="h-9 rounded-md border border-slate-300 px-2 bg-white text-sm"
            value={annee}
            onChange={(e) => setAnnee(parseInt(e.target.value, 10))}
          >
            {anneesProposees.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
        </div>
      </CardHeader>
      <CardContent className="space-y-5">
        {loading ? (
          <div className="text-sm text-slate-500">Chargement…</div>
        ) : !p || !h ? (
          <EchecChargement message="Les indicateurs n’ont pas pu être lus." onReessayer={() => setEssai((n) => n + 1)} />
        ) : (
          <>
            <div>
              <div className="text-xs font-semibold text-slate-500 uppercase mb-2">Campagne {data?.annee}</div>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <ReproTile
                  label="Fertilité"
                  value={p.tauxFertilite != null ? `${formatNombre(p.tauxFertilite, 3)} %` : "—"}
                  sub={`${p.nbSailliesAvecIssue} saillie(s) avec issue`}
                />
                <ReproTile
                  label="Prolificité"
                  value={p.prolificite != null ? formatNombre(p.prolificite, 1) : "—"}
                  sub={p.prolificiteVivants != null ? `${formatNombre(p.prolificiteVivants, 1)} vivants / MB` : "nés par mise-bas"}
                />
                <ReproTile
                  label="Mortinatalité"
                  value={p.mortaliteNaissance != null ? `${formatNombre(p.mortaliteNaissance, 1)} %` : "—"}
                  tone={p.mortaliteNaissance != null && p.mortaliteNaissance > 15 ? "bad" : "neutral"}
                  sub="nés − vivants"
                />
                <ReproTile label="Mises-bas" value={`${p.nbMiseBas}`} sub={`${p.nbSaillies} saillie(s)`} />
              </div>
            </div>
            <div>
              <div className="text-xs font-semibold text-slate-500 uppercase mb-2">Structurel (historique)</div>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <ReproTile
                  label="IVV moyen"
                  value={joursEnLisible(h.ivvMoyenJours)}
                  sub={`${h.nbFemellesIvv} femelle(s) suivie(s)`}
                />
                <ReproTile
                  label="Âge au 1er part"
                  value={joursEnLisible(h.agePremierPartJours)}
                  sub={`${h.nbFemellesAgePremierPart} femelle(s)`}
                />
              </div>
            </div>
            <ListesNonLues listes={etatLu} intro="Non lu" suite="" />
            {etat && etat.data.length > 0 && (
              <div>
                <div className="text-xs font-semibold text-slate-500 uppercase mb-2">État physiologique du troupeau</div>
                {/* QA caprin cms1vgm9n — deux dimensions : état du cycle
                    (gestante / lactation / tarie / vide) + parité. Une
                    chevrette gestante n'apparaît plus « Nullipare ». */}
                <div className="flex flex-wrap gap-2 mb-1.5">
                  {Object.entries(etat.repartition)
                    .sort((a, b) => b[1] - a[1])
                    .map(([k, n]) => (
                      <Badge key={k} variant="outline" className={ETAT_COULEUR[k] || ""}>
                        {etat.labels[k] || k} : {n}
                      </Badge>
                    ))}
                </div>
                {etat.repartitionParite && (
                  <div className="flex flex-wrap gap-2 mb-3 items-center">
                    <span className="text-[11px] text-slate-400 uppercase">Parité</span>
                    {Object.entries(etat.repartitionParite)
                      .sort((a, b) => b[1] - a[1])
                      .map(([k, n]) => (
                        <Badge key={k} variant="outline" className="bg-white text-slate-600 border-slate-200">
                          {etat.labelsParite?.[k] || k} : {n}
                        </Badge>
                      ))}
                  </div>
                )}
                <div className="overflow-x-auto">
                  <table className="min-w-full text-sm">
                    <tbody>
                      {etat.data.map((f) => (
                        <tr key={f.id} className="border-b">
                          <td className="p-1.5 font-medium">{f.nom && f.identifiant ? `${f.nom} · ${f.identifiant}` : f.nom || f.identifiant || `#${f.id}`}</td>
                          <td className="p-1.5 text-slate-500 text-xs">{f.espece}</td>
                          <td className="p-1.5">
                            <Badge variant="outline" className={ETAT_COULEUR[f.etat] || ""}>{f.label}</Badge>
                          </td>
                          <td className="p-1.5 text-xs text-slate-500">{f.labelParite || ""}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
            <p className="text-xs text-slate-400">
              Fertilité = saillies fécondantes / saillies avec issue connue. IVV = intervalle moyen entre deux
              mises-bas successives. État physiologique déduit des mises-bas, saillies gestantes et dernières traites.
            </p>
          </>
        )}
      </CardContent>
    </Card>
  )
}

function ReproTile({
  label,
  value,
  sub,
  tone = "neutral",
}: {
  label: string
  value: string
  sub?: string
  tone?: "neutral" | "bad"
}) {
  return (
    <div className="rounded-lg border p-3">
      <div className="text-xs text-slate-500">{label}</div>
      <div className={`text-xl font-semibold ${tone === "bad" ? "text-red-700" : "text-slate-800"}`}>{value}</div>
      {sub && <div className="text-xs text-slate-400 mt-0.5">{sub}</div>}
    </div>
  )
}

// ============================================================
// Naissances
// ============================================================

function NaissancesSubTab({ initialOpen = false, onOpened, year }: { initialOpen?: boolean; onOpened?: () => void; year?: number }) {
  const peutEcrire = usePeutEcrire()
  const { toast } = useToast()
  const [isLoading, setIsLoading] = React.useState(true)
  const filiereSel = useFiliereSelection()
  const [naissances, setNaissances] = React.useState<Naissance[]>([])
  const [limite, setLimite] = React.useState(PAS_LISTE)
  const [totalLignes, setTotalLignes] = React.useState(0)
  // Sommes du serveur sur toute la période : la liste, elle, s'arrête aux lignes chargées.
  const [statsServeur, setStatsServeur] = React.useState<NaissanceStats | null>(null)
  const [nonCharge, setNonCharge] = React.useState(false)
  const [choixNonLus, setChoixNonLus] = React.useState<string[]>([])
  const [femelles, setFemelles] = React.useState<AnimalFemelle[]>([])
  // Lots actifs pour rattacher une portée (élevage en lot, cmpm79lql)
  const [lots, setLots] = React.useState<{ id: number; nom: string | null; especeAnimale: { id: string; nom: string; filiere?: string | null } }[]>([])
  // QA caprin cms1v6ctk — saillies rattachables (sans mise-bas déjà liée),
  // proposées pour chaîner mise en lutte → saillie → gestation → mise-bas.
  const [sailliesOuvertes, setSailliesOuvertes] = React.useState<{
    id: string; femelleId: number; date: string; type: string; statut: string
    dateMiseBasAttendue: string; maleLabel: string | null
  }[]>([])
  const [isDialogOpen, setIsDialogOpen] = React.useState(false)
  const [isSavingNaissance, setIsSavingNaissance] = React.useState(false)
  const [naissanceSubmitError, setNaissanceSubmitError] = React.useState<string | null>(null)
  const [creerFichesAnimales, setCreerFichesAnimales] = React.useState(true)
  // QA 2026-05-15 — édition par ligne
  const [editingNaissId, setEditingNaissId] = React.useState<number | null>(null)
  const versionNaissance = useVersionFiche()
  React.useEffect(() => {
    if (!initialOpen) return
    setEditingNaissId(null)
    setIsDialogOpen(true)
    onOpened?.()
  }, [initialOpen, onOpened])
  // Feedback d’une éleveuse caprine 2026-07-24 — création d'un lot des petits
  // à la volée (sinon, sans lot actif, le champ « Lot des petits » restait vide
  // et inutilisable).
  const [creatingLot, setCreatingLot] = React.useState(false)
  const [newLotName, setNewLotName] = React.useState("")
  const [savingLot, setSavingLot] = React.useState(false)

  const EMPTY_NAISS_FORM = {
    mereId: "", lotId: "", pereIdentifiant: "", identifiantsProvisoires: "", identifiantsDefinitifs: "",
    date: todayLocalISO(),
    nombreNes: "", nombreVivants: "",
    nombreMales: "", nombreFemelles: "",
    poidsTotal: "", notes: "",
    // QA caprin cms1v6ctk — saillie/IA d'origine (chaînage repro)
    saillieId: "",
    // PROMPT 29 — détail par cabri (optionnel)
    petits: [] as PetitRow[],
  }
  const [formData, setFormData] = React.useState(EMPTY_NAISS_FORM)

  // Mères et lots proposés scopés à l'atelier courant (pas de chèvre sous
  // « Chiens & chats »). La résolution par id garde la liste complète.
  // QA caprin cms1va1q7 — exclure les femelles biologiquement trop jeunes
  // (nées il y a moins d'une gestation de leur espèce) ; la mère de la
  // naissance en cours d'édition reste sélectionnable.
  const dateMiseBasSaisie = formData.date ? new Date(formData.date) : new Date()
  const mereSelPourLots = femelles.find((f) => String(f.id) === formData.mereId)
  // Ticket cmud1e386 — une femelle morte, abattue ou vendue reste proposée
  // pour une mise bas antérieure à sa sortie (naissances oubliées).
  const femellesCibles = femelles.filter((f) =>
    filiereMatch(filiereSel, f.especeAnimale.filiere) &&
    (String(f.id) === formData.mereId ||
      (mereBiologiquementPossible(f, dateMiseBasSaisie) && merePresenteALaNaissance(f, dateMiseBasSaisie))))
  // QA cmsqmty0u — le « Lot des petits » proposait les 11 lots de
  // l'exploitation toutes espèces confondues : des poussins pouvaient être
  // versés dans un lot de chèvres sans avertissement, faussant les effectifs
  // de deux ateliers. Dès qu'une mère est choisie, seuls les lots de son
  // espèce de base restent proposés (même équivalence que le formulaire
  // animal : brebis_lacaune et brebis sont la même espèce).
  const especeBaseMere = mereSelPourLots?.especeAnimale?.id
    ? especeBaseId(mereSelPourLots.especeAnimale.id)
    : null
  const lotsCibles = lots.filter((l) =>
    filiereMatch(filiereSel, l.especeAnimale?.filiere) &&
    (!especeBaseMere || !l.especeAnimale?.id || especeBaseId(l.especeAnimale.id) === especeBaseMere))

  // QA caprin cms1v6ctk — saillies proposables pour la mère choisie : encore
  // ouvertes (En attente / Gestante), triées par proximité avec la date saisie.
  const sailliesProposables = React.useMemo(() => {
    const mereId = parseInt(formData.mereId, 10)
    if (!Number.isFinite(mereId)) return []
    return sailliesParTerme(sailliesOuvertes.filter((s) => s.femelleId === mereId), formData.date ? new Date(formData.date) : new Date())
  }, [sailliesOuvertes, formData.mereId, formData.date])

  // Pré-sélection automatique : saillie dont la mise-bas attendue est à ±15 j
  // de la date saisie (création uniquement).
  React.useEffect(() => {
    if (editingNaissId !== null || formData.saillieId || sailliesProposables.length === 0) return
    const best = saillieDeLaMiseBas(sailliesProposables, formData.date ? new Date(formData.date) : new Date())
    if (best) setFormData((f) => (f.saillieId ? f : { ...f, saillieId: best.id }))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sailliesProposables, editingNaissId])

  // La saillie et le lot proposés sont ceux de la mère. Gardés après un
  // changement de mère, ils partaient sans être affichés : la saillie d'une
  // autre femelle était close, des chevreaux entraient dans un lot d'agneaux.
  const choisirMere = (mereId: string) => setFormData((f) => {
    if (mereId === f.mereId) return f
    const espece = femelles.find((a) => String(a.id) === mereId)?.especeAnimale?.id
    const especeLot = lots.find((l) => String(l.id) === f.lotId)?.especeAnimale?.id
    const lotGarde = !espece || !especeLot || especeBaseId(espece) === especeBaseId(especeLot)
    return { ...f, mereId, saillieId: "", lotId: lotGarde ? f.lotId : "" }
  })

  const resetNaissForm = () => {
    setEditingNaissId(null)
    versionNaissance.oublier()
    setNaissanceSubmitError(null)
    setCreerFichesAnimales(true)
    setFormData(EMPTY_NAISS_FORM)
  }

  const handleEditNaiss = (n: Naissance) => {
    setEditingNaissId(n.id)
    versionNaissance.retenir(n)
    setFormData({
      mereId: n.mereId ? n.mereId.toString() : "",
      lotId: n.lotId ? n.lotId.toString() : "",
      pereIdentifiant: n.pereIdentifiant ?? "",
      identifiantsProvisoires: n.identifiantsProvisoires ?? "",
      identifiantsDefinitifs: n.identifiantsDefinitifs ?? "",
      // Jour civil, celui que la route compare : `split('T')` lisait la veille
      // d'une naissance saisie entre minuit et 2 h (heure de Paris).
      date: jourCivilStocke(n.date) ?? "",
      nombreNes: n.nombreNes.toString(),
      nombreVivants: n.nombreVivants.toString(),
      nombreMales: n.nombreMales != null ? n.nombreMales.toString() : "",
      nombreFemelles: n.nombreFemelles != null ? n.nombreFemelles.toString() : "",
      poidsTotal: n.poidsTotal != null ? n.poidsTotal.toString() : "",
      notes: n.notes ?? "",
      saillieId: n.saillieId ?? "",
      petits: (n.petits ?? []).map((p) => ({
        sexe: p.sexe ?? "",
        boucleProvisoire: p.boucleProvisoire ?? "",
        boucleDefinitive: p.boucleDefinitive ?? "",
        modeElevage: p.modeElevage ?? "",
        poids: p.poids != null ? String(p.poids) : "",
        couleur: p.couleur ?? "",
        vivant: p.vivant ?? true,
      })),
    })
    setIsDialogOpen(true)
  }

  // PROMPT 29 — gestion des lignes de cabris + dérivation des agrégats
  const aggregatsDepuisPetits = (petits: PetitRow[]) => {
    const poids = petits.reduce((s, p) => s + (parseFloat(p.poids) || 0), 0)
    return {
      nombreNes: String(petits.length),
      nombreVivants: String(petits.filter((p) => p.vivant).length),
      nombreMales: String(petits.filter((p) => p.sexe === "male").length),
      nombreFemelles: String(petits.filter((p) => p.sexe === "femelle").length),
      poidsTotal: poids > 0 ? String(Math.round(poids * 1000) / 1000) : "",
    }
  }
  const setPetits = (updater: (prev: PetitRow[]) => PetitRow[]) => {
    setFormData((f) => {
      const petits = updater(f.petits)
      // Si le détail est renseigné, les compteurs en découlent.
      return { ...f, petits, ...(petits.length > 0 ? aggregatsDepuisPetits(petits) : {}) }
    })
  }
  const EMPTY_PETIT: PetitRow = {
    sexe: "",
    boucleProvisoire: "",
    boucleDefinitive: "",
    modeElevage: "sous_mere",
    poids: "",
    couleur: "",
    vivant: true,
  }
  const ajouterPetit = () => setPetits((prev) => [...prev, { ...EMPTY_PETIT }])
  const retirerPetit = (i: number) => setPetits((prev) => prev.filter((_, idx) => idx !== i))
  const majPetit = (i: number, patch: Partial<PetitRow>) =>
    setPetits((prev) => prev.map((p, idx) => (idx === i ? { ...p, ...patch } : p)))
  const genererPetits = () => {
    const n = parseInt(formData.nombreNes) || 0
    if (n < 1) { toast({ variant: "destructive", title: "Renseignez d'abord le nombre de nés" }); return }
    const provisoires = formData.identifiantsProvisoires.split(/[,;\n]+/).map((v) => v.trim()).filter(Boolean)
    const definitifs = formData.identifiantsDefinitifs.split(/[,;\n]+/).map((v) => v.trim()).filter(Boolean)
    setPetits(() => Array.from({ length: n }, (_, index) => ({
      ...EMPTY_PETIT,
      boucleProvisoire: provisoires[index] ?? "",
      boucleDefinitive: definitifs[index] ?? "",
    })))
  }

  // Crée un lot des petits à la volée (ex. « Chevreaux 2026 ») et le sélectionne.
  // L'espèce est reprise de la mère choisie ; la quantité initiale part du nombre
  // de nés vivants saisi (≥ 1).
  const createLotInline = async () => {
    const nom = newLotName.trim()
    if (!nom) { toast({ variant: "destructive", title: "Nom du lot requis" }); return }
    const mere = femelles.find(f => String(f.id) === formData.mereId)
    const especeAnimaleId = mere?.especeAnimale.id
    if (!especeAnimaleId) {
      toast({ variant: "destructive", title: "Sélectionnez d'abord la mère", description: "Le lot des petits reprend son espèce." })
      return
    }
    setSavingLot(true)
    try {
      // Le lot naît vide : c'est l'enregistrement de la naissance qui le crédite
      // des nés vivants (`quantiteActuelle += vivants`, plafond = initial +
      // naissances). Le créer avec `nombreVivants` comptait les petits deux fois.
      const quantite = 0
      const res = await fetch('/api/elevage/lots', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ especeAnimaleId, nom, quantiteInitiale: quantite }),
      })
      const json = await res.json()
      if (!res.ok) { toast({ variant: "destructive", title: "Erreur", description: json.error || "Création impossible" }); return }
      const lot = json.data
      setLots(prev => [...prev, {
        id: lot.id,
        nom: lot.nom,
        especeAnimale: {
          id: lot.especeAnimale?.id ?? mere.especeAnimale.id,
          nom: lot.especeAnimale?.nom ?? mere.especeAnimale.nom,
          filiere: lot.especeAnimale?.filiere ?? mere.especeAnimale.filiere,
        },
      }])
      setFormData(f => ({ ...f, lotId: String(lot.id) }))
      setNewLotName("")
      setCreatingLot(false)
      toast({ title: "Lot créé", description: nom })
    } finally {
      setSavingLot(false)
    }
  }

  const derniereDemande = useDerniereDemande()
  const fetchData = React.useCallback(async () => {
    const actuelle = derniereDemande()
    setIsLoading(true)
    try {
      const [naissRes, animauxRes, lotsRes, sailliesRes] = await Promise.all([
        // Revue 2026-09-28 — `year` était reçu mais ignoré : 100 naissances les
        // plus récentes toutes années, troncature silencieuse au-delà.
        fetch(`/api/elevage/naissances?limit=${limite}${year ? `&annee=${year}` : ''}`),
        fetch('/api/elevage/animaux?sexe=femelle'),
        fetch('/api/elevage/lots?statut=actif'),
        fetch('/api/elevage/saillies'),
      ])
      if (!actuelle()) return
      setChoixNonLus([...(animauxRes.ok ? [] : ["femelles"]), ...(lotsRes.ok ? [] : ["lots"]), ...(sailliesRes.ok ? [] : ["saillies"])])

      if (naissRes.ok) {
        const result = await naissRes.json()
        if (!actuelle()) return
        setNaissances(result.data)
        setTotalLignes(result.stats?.totalNaissances ?? result.data.length)
        setStatsServeur(result.stats ?? null)
      }
      if (animauxRes.ok) {
        const result = await animauxRes.json()
        if (!actuelle()) return
        setFemelles(result.data || [])
      }
      if (lotsRes.ok) {
        const result = await lotsRes.json()
        if (!actuelle()) return
        setLots(result.data || [])
      }
      if (sailliesRes.ok) {
        // QA caprin cms1v6ctk — saillies encore rattachables : pas de mise-bas
        // déjà liée et statut non clos.
        const result = await sailliesRes.json()
        if (!actuelle()) return
        type SaillieApi = {
          id: string; date: string; type: string; statut: string
          dateMiseBasAttendue: string
          femelle: { id: number } | null
          male: { nom: string | null; identifiant: string | null } | null
          pereExterneRef?: string | null
          miseBas: { id: number } | null
        }
        setSailliesOuvertes(((result.data || []) as SaillieApi[])
          .filter((s) => !s.miseBas && (s.statut === 'En attente' || s.statut === 'Gestante') && s.femelle)
          .map((s) => ({
            id: s.id,
            femelleId: s.femelle!.id,
            date: s.date,
            type: s.type,
            statut: s.statut,
            dateMiseBasAttendue: s.dateMiseBasAttendue,
            maleLabel: s.male ? (s.male.nom || s.male.identifiant) : (s.pereExterneRef ?? null),
          })))
      }
      exigerReponse(naissRes)
      setNonCharge(false)
    } catch {
      if (!actuelle()) return
      setNaissances([])
      setNonCharge(true)
      toast({ variant: "destructive", title: "Erreur", description: "Impossible de charger les données" })
    } finally {
      if (actuelle()) setIsLoading(false)
    }
  }, [toast, year, limite, derniereDemande])

  React.useEffect(() => { fetchData() }, [fetchData])

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (isSavingNaissance) return
    const submitted = new FormData(e.currentTarget)
    const submittedValue = (name: string, fallback: string) => {
      const value = submitted.get(name)
      return typeof value === "string" ? value : fallback
    }
    const submittedNombreNes = submittedValue("nombreNes", formData.nombreNes)
    const submittedNombreVivants = submittedValue("nombreVivants", formData.nombreVivants)
    if (submittedNombreNes === "" || submittedNombreVivants === "") {
      const description = "Renseignez le nombre de nés et de vivants."
      setNaissanceSubmitError(description)
      toast({ variant: "destructive", title: "Données incomplètes", description })
      return
    }
    setIsSavingNaissance(true)
    setNaissanceSubmitError(null)
    try {
      const isEdit = editingNaissId !== null
      // Feedback Marc 2026-05-16 — Naissance : le formulaire stocke
      // tous ses champs en chaîne (Select & Input) mais l'API attend
      // des nombres (Zod `z.number()`). Avant cette normalisation, le
      // POST renvoyait systématiquement 400 « Données invalides » et
      // l'utilisateur voyait juste « Impossible d'enregistrer ». On
      // convertit explicitement chaque champ vers son type cible.
      const toIntOrNull = (s: string) => {
        if (!s || s.trim() === "") return null
        const n = parseInt(s, 10)
        return Number.isFinite(n) ? n : null
      }
      const toFloatOrNull = (s: string) => {
        // Relu du formulaire, le poids garde sa virgule : `parseFloat("2,5")` rendait 2.
        const n = lireNombreSaisi(s)
        return n !== null && Number.isFinite(n) ? n : null
      }
      // cms1vadee — lorsque le détail par petit est utilisé, les listes
      // agrégées sont dérivées des mêmes lignes : aucune double saisie des
      // boucles et aucune divergence entre l'en-tête et les petits.
      const identifiantsProvisoires = formData.petits.length
        ? formData.petits.map((p) => p.boucleProvisoire.trim()).filter(Boolean).join(", ")
        : submittedValue("identifiantsProvisoires", formData.identifiantsProvisoires).trim()
      const identifiantsDefinitifs = formData.petits.length
        ? formData.petits.map((p) => p.boucleDefinitive.trim()).filter(Boolean).join(", ")
        : submittedValue("identifiantsDefinitifs", formData.identifiantsDefinitifs).trim()
      const payload = {
        ...(isEdit ? { id: editingNaissId } : {}),
        mereId: toIntOrNull(formData.mereId),
        lotId: toIntOrNull(formData.lotId),
        pereIdentifiant: submittedValue("pereIdentifiant", formData.pereIdentifiant).trim() || null,
        identifiantsProvisoires: identifiantsProvisoires || null,
        identifiantsDefinitifs: identifiantsDefinitifs || null,
        date: submittedValue("date", formData.date) || undefined,
        nombreNes: toIntOrNull(submittedNombreNes) ?? 0,
        nombreVivants: toIntOrNull(submittedNombreVivants) ?? 0,
        nombreMales: toIntOrNull(submittedValue("nombreMales", formData.nombreMales)),
        nombreFemelles: toIntOrNull(submittedValue("nombreFemelles", formData.nombreFemelles)),
        poidsTotal: toFloatOrNull(submittedValue("poidsTotal", formData.poidsTotal)),
        notes: submittedValue("notes", formData.notes).trim() || null,
        // QA caprin cms1v6ctk — chaînage saillie → mise-bas (création : l'API
        // solde la saillie en « Mise-bas réalisée » et débloque la fertilité)
        ...(isEdit ? {} : { saillieId: formData.saillieId || null }),
        // PROMPT 29 — détail par cabri (tableau vide = pas de détail / effacé en édition)
        petits: formData.petits.map((p) => ({
          sexe: p.sexe === "male" || p.sexe === "femelle" ? p.sexe : null,
          boucleProvisoire: p.boucleProvisoire?.trim() || null,
          boucleDefinitive: p.boucleDefinitive?.trim() || null,
          modeElevage: p.modeElevage === "sous_mere" || p.modeElevage === "biberon" ? p.modeElevage : null,
          poids: toFloatOrNull(p.poids),
          couleur: p.couleur?.trim() || null,
          vivant: p.vivant,
        })),
      }
      const response = await fetch('/api/elevage/naissances', {
        method: isEdit ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(isEdit ? versionNaissance.joindre(payload) : payload),
      })
      // Naissance modifiée ailleurs : la saisie reste ouverte, un second envoi l'impose.
      const refusVersion = isEdit ? await refusDansDialogue(response, versionNaissance) : null
      if (refusVersion) {
        setNaissanceSubmitError(refusVersion)
        toast({ variant: "destructive", title: "Modifiée ailleurs", description: refusVersion })
        return
      }
      const responsePayload = await response.json().catch(() => null)
      if (!response.ok) {
        // Récupérer le détail d'erreur (Zod) pour informer précisément.
        let description = "Impossible d'enregistrer"
        try {
          const err = responsePayload
          if (err?.error) description = String(err.error)
          if (err?.details?.fieldErrors) {
            const firstField = Object.entries(err.details.fieldErrors)[0]
            if (firstField && Array.isArray(firstField[1]) && firstField[1].length > 0) {
              description = `${firstField[0]} : ${firstField[1][0]}`
            }
          }
        } catch { /* ignore */ }
        throw new Error(description)
      }
      let fichesCreees = 0
      let erreurFiches: string | null = null
      if (
        !isEdit &&
        creerFichesAnimales &&
        formData.petits.some((petit) => petit.vivant) &&
        responsePayload?.data?.id
      ) {
        const fichesResponse = await fetch(
          `/api/elevage/naissances/${responsePayload.data.id}/fiches`,
          { method: "POST" },
        )
        const fichesPayload = await fichesResponse.json().catch(() => null)
        if (fichesResponse.ok) {
          fichesCreees = fichesPayload?.data?.created ?? 0
        } else {
          erreurFiches =
            fichesPayload?.error ||
            "La naissance est enregistrée, mais les fiches animales restent à créer."
        }
      }
      toast({
        title: erreurFiches
          ? "Naissance enregistrée — fiches à terminer"
          : isEdit
            ? "Naissance mise à jour"
            : fichesCreees
              ? "Naissance et fiches enregistrées"
              : "Naissance enregistrée",
        description: erreurFiches
          ? `${erreurFiches} Utilisez le bouton « Créer les fiches » dans l’historique.`
          : `${payload.nombreNes} né(s), ${payload.nombreVivants} vivant(s)${fichesCreees ? ` · ${fichesCreees} fiche(s) animale(s) créée(s)` : ""}`,
        ...(erreurFiches ? { variant: "destructive" as const } : {}),
      })
      setIsDialogOpen(false)
      resetNaissForm()
      fetchData()
    } catch (err) {
      const description = err instanceof Error ? err.message : "Impossible d'enregistrer"
      setNaissanceSubmitError(description)
      toast({
        variant: "destructive",
        title: "Erreur",
        description,
      })
    } finally {
      setIsSavingNaissance(false)
    }
  }

  const handleDelete = async (naissance: Naissance) => {
    if (!(await confirmDialog("Supprimer cette naissance ?"))) return
    try {
      const res = await fetch(avecEtatVu(`/api/elevage/naissances?id=${naissance.id}`, vueVersion(naissance)), { method: 'DELETE' })
      if (res.ok) {
        toast({ title: "Naissance supprimée" })
        fetchData()
      } else {
        const p = await res.json().catch(() => null)
        const changee = p?.code === CODE_FICHE_CHANGEE
        toast({ variant: "destructive", title: changee ? "Naissance modifiée ailleurs" : "Erreur", description: p?.error || "Impossible de supprimer la naissance" })
        if (changee) fetchData()
      }
    } catch {
      toast({ variant: "destructive", title: "Erreur" })
    }
  }

  // QA #4 — Créer une fiche Animal nominative par petit vivant (idempotent).
  const [creationFiches, setCreationFiches] = React.useState<number | null>(null)
  const petitsSansFiche = (n: Naissance) =>
    (n.petits ?? []).filter((p) => p.vivant !== false && p.animalId == null).length
  const handleCreerFiches = async (n: Naissance) => {
    const nb = petitsSansFiche(n)
    if (nb === 0) return
    const evenement = naitParEclosion(n.mere?.especeAnimale ?? n.lot?.especeAnimale) ? "éclosion" : "mise bas"
    if (!(await confirmDialog(`Créer ${nb} fiche(s) animale(s) à partir des petits de cette ${evenement} ? Chaque fiche sera ensuite disponible dans « Animaux & Lots ».`))) return
    setCreationFiches(n.id)
    try {
      const res = await fetch(`/api/elevage/naissances/${n.id}/fiches`, { method: 'POST' })
      const p = await res.json().catch(() => null)
      if (res.ok) {
        toast({ title: `${p?.data?.created ?? nb} fiche(s) créée(s)`, description: "Retrouvez-les dans Animaux & Lots." })
        fetchData()
      } else {
        toast({ variant: "destructive", title: "Erreur", description: p?.error || "Impossible de créer les fiches" })
      }
    } catch {
      toast({ variant: "destructive", title: "Erreur" })
    } finally {
      setCreationFiches(null)
    }
  }

  // Preparer donnees graphique
  // Vocabulaire dérivé de l'espèce de la mère (chiot/chaton/cabri…) + contexte filière.
  const mereSel = femelles.find((f) => String(f.id) === formData.mereId)
  const lotSel = lots.find((l) => String(l.id) === formData.lotId)
  const petitMots = libellePetit(mereSel?.especeAnimale?.id ?? lotSel?.especeAnimale?.id)
  const capS = petitMots.s.charAt(0).toUpperCase() + petitMots.s.slice(1)
  const capP = petitMots.p.charAt(0).toUpperCase() + petitMots.p.slice(1)
  const compagnieNaiss = filiereSel !== "toutes" && filiereSel !== "rente"
  const idProvLbl = compagnieNaiss ? "Identifiants provisoires" : "Boucles provisoires"
  const idDefLbl = compagnieNaiss ? "Puce / identifiant définitif" : "Boucles définitives"
  // Ticket cmv292a85 — l'espèce du lot compte autant que celle de la mère.
  const eclosionSel = naitParEclosion(mereSel?.especeAnimale ?? lotSel?.especeAnimale)
  const libelleEvenementNaissance = eclosionSel
    ? "Éclosion"
    : mereSel || lotSel
      ? "Mise bas"
      : "Mise bas / naissance"
  const libellesModeElevage = eclosionSel
    ? { sous_mere: "Sous la mère", biberon: "En éleveuse", aide: "élevé sous la mère ou en éleveuse" }
    : { sous_mere: "Sous mère", biberon: "Biberon", aide: "élevé sous mère ou au biberon" }

  // Portées de l'atelier courant + KPIs recalculés dessus : les stats renvoyées
  // par l'API sont globales à l'exploitation, elles fuiteraient les autres
  // filières dans les tuiles (audit filière 2026-07-25).
  // QA caprin cms1vlsa9 — le sélecteur d'année global filtre aussi les mises-bas.
  const naissancesF = React.useMemo(
    () => naissances.filter((n) =>
      filiereMatch(filiereSel, n.mere?.especeAnimale?.filiere ?? n.lot?.especeAnimale?.filiere) &&
      (year == null || anneeCivile(n.date) === year)),
    [naissances, filiereSel, year]
  )
  const stats = React.useMemo<NaissanceStats | null>(() => {
    if (naissancesF.length === 0) return null
    if (filiereSel === "toutes" && statsServeur) return { ...statsServeur, tauxSurvie: statsServeur.tauxSurvie === null ? null : Math.round(statsServeur.tauxSurvie) }
    let totalNes = 0, totalVivants = 0, totalMales = 0, totalFemelles = 0
    const parMois = Array.from({ length: 12 }, (_, i) => ({ mois: i + 1, nes: 0, vivants: 0 }))
    for (const n of naissancesF) {
      totalNes += n.nombreNes || 0
      totalVivants += n.nombreVivants || 0
      totalMales += n.nombreMales || 0
      totalFemelles += n.nombreFemelles || 0
      const m = moisCivil(n.date)
      if (m != null) { parMois[m].nes += n.nombreNes || 0; parMois[m].vivants += n.nombreVivants || 0 }
    }
    return {
      totalNaissances: naissancesF.length,
      totalNes, totalVivants, totalMales, totalFemelles,
      tauxSurvie: totalNes > 0 ? Math.round((totalVivants / totalNes) * 100) : null,
      parMois,
    }
  }, [naissancesF, filiereSel, statsServeur])
  const naissancesIncluentEclosions = naissancesF.some((n) =>
    naitParEclosion(n.mere?.especeAnimale ?? n.lot?.especeAnimale))
  const nbFichesPetitsACreer = naissancesF.reduce(
    (total, naissance) => total + petitsSansFiche(naissance),
    0
  )

  const chartData = React.useMemo(() => {
    if (!stats?.parMois) return []
    return MOIS_LABELS.map((label, i) => ({
      mois: label,
      nes: stats.parMois[i]?.nes || 0,
      vivants: stats.parMois[i]?.vivants || 0,
    }))
  }, [stats])

  return (
    <div className="space-y-4">
      {/* Stats */}
      {filiereSel !== "toutes" && naissances.length < totalLignes && (
        <p className="text-sm text-muted-foreground">
          Ces totaux portent sur les {naissances.length} naissances les plus récentes, sur {totalLignes}. Affichez la suite en bas de la liste pour les compléter.
        </p>
      )}
      {stats && stats.totalNaissances > 0 && (
        <div className="grid gap-3 grid-cols-2 lg:grid-cols-5">
          <Card className="bg-gradient-to-br from-pink-400 to-pink-500 text-white">
            <CardHeader className="pb-1 pt-3 px-4">
              <CardDescription className="text-pink-100 text-xs">Naissances</CardDescription>
              <CardTitle className="text-2xl">{stats.totalNaissances}</CardTitle>
            </CardHeader>
            <CardContent className="pb-3 px-4">
              <p className="text-xs text-pink-100">
                {naissancesIncluentEclosions ? "mises bas / éclosions" : "mises bas"}
              </p>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-1 pt-3 px-4">
              <CardDescription className="text-xs">Total nés</CardDescription>
              <CardTitle className="text-2xl">{stats.totalNes}</CardTitle>
            </CardHeader>
          </Card>
          <Card>
            <CardHeader className="pb-1 pt-3 px-4">
              <CardDescription className="text-xs">Vivants</CardDescription>
              <CardTitle className="text-2xl text-green-600">{stats.totalVivants}</CardTitle>
            </CardHeader>
          </Card>
          <Card>
            <CardHeader className="pb-1 pt-3 px-4">
              <CardDescription className="text-xs">Taux survie</CardDescription>
              <CardTitle className={`text-2xl ${(stats.tauxSurvie || 0) >= 80 ? 'text-green-600' : 'text-orange-600'}`}>
                {stats.tauxSurvie !== null ? `${formatNombre(stats.tauxSurvie, 3)}%` : '-'}
              </CardTitle>
            </CardHeader>
          </Card>
          <Card>
            <CardHeader className="pb-1 pt-3 px-4">
              <CardDescription className="text-xs">Sexes</CardDescription>
              <CardTitle className="text-lg">
                {stats.totalMales > 0 && <span className="text-blue-600">{stats.totalMales}M</span>}
                {stats.totalMales > 0 && stats.totalFemelles > 0 && ' / '}
                {stats.totalFemelles > 0 && <span className="text-pink-600">{stats.totalFemelles}F</span>}
                {stats.totalMales === 0 && stats.totalFemelles === 0 && '-'}
              </CardTitle>
            </CardHeader>
          </Card>
        </div>
      )}

      {nbFichesPetitsACreer > 0 && (
        <div className="flex items-start gap-3 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm">
          <UserPlus className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700" />
          <div>
            <p className="font-medium text-emerald-900">
              {nbFichesPetitsACreer} nouveau-né{nbFichesPetitsACreer > 1 ? "s" : ""} sans fiche animale
            </p>
            <p className="text-emerald-800">
              Une naissance multiple n&apos;ajoute pas silencieusement les animaux au cheptel.
              Utilisez « Créer les fiches » sur la naissance concernée pour générer une fiche par petit vivant.
            </p>
          </div>
        </div>
      )}

      {/* Graphique naissances par mois */}
      {stats && stats.totalNaissances > 0 && (
        <Card className="min-w-0">
          <CardHeader>
            <CardTitle className="text-sm">Naissances par mois</CardTitle>
          </CardHeader>
          <CardContent className="min-w-0 overflow-hidden">
            <ChartContainer config={{}} className="h-[200px] aspect-auto">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData}>
                  <XAxis dataKey="mois" tick={{ fontSize: 12 }} />
                  <YAxis tick={{ fontSize: 12 }} />
                  <ChartTooltip content={<ChartTooltipContent />} />
                  {/* Légende pour distinguer les 2 séries (cmpmr6l75) : sans
                      elle, les 2 barres d'un même mois semblaient être 2 mois. */}
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar dataKey="nes" fill="#f472b6" radius={[4, 4, 0, 0]} name="Nés" />
                  <Bar dataKey="vivants" fill="#34d399" radius={[4, 4, 0, 0]} name="Vivants" />
                </BarChart>
              </ResponsiveContainer>
            </ChartContainer>
          </CardContent>
        </Card>
      )}

      {/* Actions */}
      <div className="flex items-center justify-end gap-2">
        <Button variant="outline" size="sm" onClick={fetchData} aria-label="Actualiser" title="Actualiser">
          <RefreshCw className="h-4 w-4" />
        </Button>
        <Dialog open={isDialogOpen} onOpenChange={(open) => { setIsDialogOpen(open); if (!open) resetNaissForm() }}>
          <DialogTrigger asChild>
            <Button size="sm" onClick={() => setEditingNaissId(null)}><Plus className="h-4 w-4 mr-1" />Nouvelle naissance</Button>
          </DialogTrigger>
          <DialogContent className="w-[calc(100%-2rem)] max-h-[calc(100dvh-2rem)] max-w-md overflow-y-auto">
            <DialogHeader>
              <DialogTitle>{editingNaissId ? "Modifier la naissance" : "Enregistrer une naissance"}</DialogTitle>
              <DialogDescription>
                {editingNaissId
                  ? `Édition de la naissance #${editingNaissId}`
                  : compagnieNaiss
                    ? (eclosionSel ? "Éclosion / couvée" : "Mise bas / portée")
                    : libelleEvenementNaissance}
              </DialogDescription>
            </DialogHeader>
            <form onSubmit={handleSubmit} noValidate onChange={() => setNaissanceSubmitError(null)} className="space-y-4">
              <ListesNonLues listes={{ nonLues: choixNonLus, enCours: isLoading, reessayer: () => void fetchData() }} suite="" />
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label>Mère</Label>
                  <AnimalCombobox
                    animaux={femellesCibles}
                    value={formData.mereId}
                    onChange={choisirMere}
                    placeholder="N° de boucle ou nom…"
                    emptyLabel="Sélectionner la mère…"
                  />
                </div>
                {/* Rattachement à un lot (élevage en lot sans mère
                    nominative, ex. lapins) — cmpm79lql. La portée est
                    alors comptée dans l'effectif du lot. */}
                <div className="space-y-2">
                  <Label>Lot des petits (optionnel)</Label>
                  {creatingLot ? (
                    <div className="flex gap-2">
                      <Input
                        autoFocus
                        value={newLotName}
                        onChange={(e) => setNewLotName(e.target.value)}
                        onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); createLotInline() } }}
                        placeholder={`Nom du lot, ex. « ${capP} 2026 »`}
                      />
                      <Button type="button" size="sm" onClick={createLotInline} disabled={savingLot}>
                        {savingLot ? "…" : "Créer"}
                      </Button>
                      <Button type="button" size="sm" variant="outline" onClick={() => { setCreatingLot(false); setNewLotName("") }}>
                        Annuler
                      </Button>
                    </div>
                  ) : (
                    <div className="flex gap-2">
                      <div className="flex-1">
                        <Select value={formData.lotId || "__none__"} onValueChange={(v) => setFormData(f => ({ ...f, lotId: v === "__none__" ? "" : v }))}>
                          <SelectTrigger><SelectValue placeholder="Aucun lot — rattacher plus tard" /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="__none__">Aucun lot</SelectItem>
                            {lotsCibles.map(l => (
                              <SelectItem key={l.id} value={l.id.toString()}>
                                {l.nom || `Lot #${l.id}`} ({l.especeAnimale.nom})
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                      <Button type="button" size="sm" variant="outline" onClick={() => setCreatingLot(true)}>
                        <Plus className="h-4 w-4 mr-1" />Nouveau
                      </Button>
                    </div>
                  )}
                  <p className="text-xs text-muted-foreground">Choisissez un lot existant (ex. « {capP} 2026 ») ou créez-en un ici. Aucun lot n’est créé automatiquement à l’enregistrement.</p>
                </div>
              </div>
              {formData.petits.length === 0 ? (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="space-y-2"><Label>{idProvLbl}</Label><Input name="identifiantsProvisoires" value={formData.identifiantsProvisoires} onChange={(e) => setFormData(f => ({ ...f, identifiantsProvisoires: e.target.value }))} placeholder="Une ou plusieurs, séparées par des virgules" /></div>
                  <div className="space-y-2"><Label>{idDefLbl}</Label><Input name="identifiantsDefinitifs" value={formData.identifiantsDefinitifs} onChange={(e) => setFormData(f => ({ ...f, identifiantsDefinitifs: e.target.value }))} placeholder="À compléter lors de la pose" /></div>
                </div>
              ) : (
                <p className="rounded-md bg-blue-50 px-3 py-2 text-xs text-blue-800">
                  Les listes de boucles sont calculées automatiquement depuis le détail de chaque {petitMots.s}.
                </p>
              )}
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label>Date *</Label>
                  <Input name="date" type="date" required max={editingNaissId === null ? todayLocalISO() : undefined} value={formData.date} onChange={(e) => setFormData(f => ({ ...f, date: e.target.value }))} />
                </div>
                <div className="space-y-2">
                  <Label>Père (identifiant)</Label>
                  <Input name="pereIdentifiant" value={formData.pereIdentifiant} onChange={(e) => setFormData(f => ({ ...f, pereIdentifiant: e.target.value }))} placeholder="Optionnel" />
                </div>
              </div>
              {/* QA caprin cms1v6ctk — rattachement à la saillie/IA d'origine :
                  solde la saillie (statut « Mise-bas réalisée ») et débloque
                  fertilité / fécondité / IVMB. Création uniquement. */}
              {editingNaissId === null && formData.mereId && sailliesProposables.length > 0 && (
                <div className="space-y-2">
                  <Label>Saillie / IA d&apos;origine</Label>
                  <select
                    className="w-full h-10 rounded-md border border-slate-300 px-2 bg-white text-sm"
                    value={formData.saillieId}
                    onChange={(e) => setFormData(f => ({ ...f, saillieId: e.target.value }))}
                  >
                    <option value="">— Aucune (saillie non enregistrée) —</option>
                    {sailliesProposables.map((s) => (
                      <option key={s.id} value={s.id}>
                        {jourAffiche(s.date)} · {s.type}
                        {s.maleLabel ? ` · ${s.maleLabel}` : ''} — mise-bas attendue {jourAffiche(s.dateMiseBasAttendue)}
                      </option>
                    ))}
                  </select>
                  <p className="text-[11px] text-muted-foreground">
                    Le rattachement clôt la saillie et alimente la fertilité (mises-bas / saillies).
                  </p>
                </div>
              )}
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label>Nombre nés *</Label>
                  <ChampNombre entier name="nombreNes" min="0" value={formData.nombreNes} onChange={(e) => setFormData(f => ({ ...f, nombreNes: e.target.value }))} />
                </div>
                <div className="space-y-2">
                  <Label>Nombre vivants *</Label>
                  <ChampNombre entier name="nombreVivants" min="0" value={formData.nombreVivants} onChange={(e) => setFormData(f => ({ ...f, nombreVivants: e.target.value }))} />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-4">
                <div className="space-y-2">
                  <Label>Mâles</Label>
                  <ChampNombre entier name="nombreMales" min="0" value={formData.nombreMales} onChange={(e) => setFormData(f => ({ ...f, nombreMales: e.target.value }))} />
                </div>
                <div className="space-y-2">
                  <Label>Femelles</Label>
                  <ChampNombre entier name="nombreFemelles" min="0" value={formData.nombreFemelles} onChange={(e) => setFormData(f => ({ ...f, nombreFemelles: e.target.value }))} />
                </div>
                <div className="space-y-2">
                  <Label>Poids total (kg)</Label>
                  <ChampNombre name="poidsTotal" step="0.01" value={formData.poidsTotal} onChange={(e) => setFormData(f => ({ ...f, poidsTotal: e.target.value }))} />
                </div>
              </div>

              {/* PROMPT 29 — détail par cabri */}
              <div className="space-y-2 border rounded-lg p-3 bg-slate-50/60">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <Label className="text-sm">Détail des {petitMots.p} (optionnel)</Label>
                  <div className="flex gap-2">
                    {formData.nombreNes && formData.petits.length === 0 ? (
                      <Button type="button" size="sm" variant="outline" onClick={genererPetits}>
                        Générer {formData.nombreNes} ligne(s)
                      </Button>
                    ) : null}
                    <Button type="button" size="sm" variant="outline" onClick={ajouterPetit}>
                      <Plus className="h-4 w-4 mr-1" />{capS}
                    </Button>
                  </div>
                </div>
                {formData.petits.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    Une ligne par {petitMots.s} : sexe, identifiant provisoire, {libellesModeElevage.aide}, poids. Les
                    compteurs (nés/vivants/mâles/femelles) et le poids total se calculent automatiquement.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {formData.petits.map((p, i) => (
                      <div key={i} className="grid grid-cols-12 gap-2 items-center">
                        <span className="col-span-12 sm:col-span-1 text-xs font-semibold text-slate-600">{capS} {i + 1}</span>
                        <select
                          className="col-span-6 sm:col-span-2 h-9 rounded-md border border-slate-300 px-1 bg-white text-sm"
                          value={p.sexe}
                          onChange={(e) => majPetit(i, { sexe: e.target.value })}
                        >
                          <option value="">Sexe…</option>
                          <option value="femelle">Femelle</option>
                          <option value="male">Mâle</option>
                        </select>
                        <Input
                          className="col-span-6 sm:col-span-2 h-9"
                          value={p.boucleProvisoire}
                          onChange={(e) => majPetit(i, { boucleProvisoire: e.target.value })}
                          placeholder={compagnieNaiss ? "Identifiant" : "Boucle provisoire"}
                        />
                        <Input
                          className="col-span-6 sm:col-span-2 h-9"
                          value={p.boucleDefinitive}
                          onChange={(e) => majPetit(i, { boucleDefinitive: e.target.value })}
                          placeholder={compagnieNaiss ? "Identifiant définitif" : "Boucle définitive"}
                        />
                        <select
                          className="col-span-6 sm:col-span-2 h-9 rounded-md border border-slate-300 px-1 bg-white text-sm"
                          value={p.modeElevage}
                          onChange={(e) => majPetit(i, { modeElevage: e.target.value })}
                        >
                          <option value="sous_mere">{libellesModeElevage.sous_mere}</option>
                          <option value="biberon">{libellesModeElevage.biberon}</option>
                        </select>
                        <ChampNombre
                          className="col-span-4 sm:col-span-2 h-9"
                          step="0.01"
                          value={p.poids}
                          onChange={(e) => majPetit(i, { poids: e.target.value })}
                          placeholder="Poids"
                        />
                        {compagnieNaiss && (
                          <Input
                            className="col-span-6 sm:col-span-2 h-9"
                            value={p.couleur}
                            onChange={(e) => majPetit(i, { couleur: e.target.value })}
                            placeholder="Robe"
                          />
                        )}
                        <label className="col-span-6 sm:col-span-1 flex items-center gap-1 text-xs text-slate-600">
                          <input type="checkbox" checked={p.vivant} onChange={(e) => majPetit(i, { vivant: e.target.checked })} />
                          vivant
                        </label>
                        <button
                          type="button"
                          onClick={() => retirerPetit(i)}
                          className="col-span-2 sm:col-span-1 flex justify-center text-slate-400 hover:text-red-600"
                          title={`Retirer ce ${petitMots.s}`}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <Label>Notes</Label>
                <Textarea name="notes" value={formData.notes} onChange={(e) => setFormData(f => ({ ...f, notes: e.target.value }))} rows={2} placeholder="Complications, observations..." />
              </div>
              {!editingNaissId && formData.petits.length > 0 && (
                <label className="flex items-start gap-3 rounded-md border border-emerald-200 bg-emerald-50 p-3">
                  <Checkbox
                    checked={creerFichesAnimales}
                    onCheckedChange={(checked) => setCreerFichesAnimales(checked === true)}
                  />
                  <span className="text-sm">
                    <span className="block font-medium text-emerald-900">
                      Créer les fiches animales à l&apos;enregistrement
                    </span>
                    <span className="block text-xs text-emerald-800">
                      Une fiche active sera créée pour chaque ligne cochée « vivant ». Les morts-nés ne créent jamais de fiche.
                    </span>
                  </span>
                </label>
              )}
              <div className="flex justify-end gap-2 pt-4">
                {naissanceSubmitError && (
                  <p role="alert" className="mr-auto text-sm text-red-600">{naissanceSubmitError}</p>
                )}
                <Button type="button" variant="outline" onClick={() => { setIsDialogOpen(false); resetNaissForm() }} disabled={isSavingNaissance}>Annuler</Button>
                <Button type="submit" disabled={isSavingNaissance}>
                  {isSavingNaissance ? "Enregistrement…" : editingNaissId ? "Mettre à jour" : "Enregistrer"}
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
      </div>

      {/* Table */}
      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Historique des naissances</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {isLoading ? (
            <div className="p-8 space-y-4">{[...Array(5)].map((_, i) => <Skeleton key={i} className="h-12 w-full" />)}</div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Mère</TableHead>
                  <TableHead>Lot</TableHead>
                  <TableHead>Espèce</TableHead>
                  <TableHead className="text-right">Nés</TableHead>
                  <TableHead className="text-right">Vivants</TableHead>
                  <TableHead className="text-right">M / F</TableHead>
                  <TableHead className="text-right">Poids</TableHead>
                  <TableHead>Boucles</TableHead>
                  <TableHead>Notes</TableHead>
                  <TableHead></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {naissancesF.map((n) => (
                  <TableRow key={n.id}>
                    <TableCell>{jourAffiche(n.date)}</TableCell>
                    <TableCell className="font-medium">
                      {n.mere ? (
                        <>
                          {n.mere.identifiant
                            ? <span className="font-mono">{n.mere.identifiant}</span>
                            : (n.mere.nom || `#${n.mere.id}`)}
                          {n.mere.identifiant && n.mere.nom && (
                            <div className="text-xs font-normal text-muted-foreground">{n.mere.nom}</div>
                          )}
                        </>
                      ) : '-'}
                    </TableCell>
                    <TableCell>{n.lot ? (n.lot.nom || `Lot #${n.lot.id}`) : '-'}</TableCell>
                    <TableCell>{n.mere?.especeAnimale.nom || n.lot?.especeAnimale?.nom || '-'}</TableCell>
                    <TableCell className="text-right font-bold">{n.nombreNes}</TableCell>
                    <TableCell className="text-right text-green-600 font-bold">{n.nombreVivants}</TableCell>
                    <TableCell className="text-right">
                      {n.nombreMales !== null || n.nombreFemelles !== null
                        ? `${n.nombreMales || 0}M / ${n.nombreFemelles || 0}F`
                        : '-'
                      }
                    </TableCell>
                    <TableCell className="text-right">{n.poidsTotal ? `${formatNombre(n.poidsTotal, 3)} kg` : '-'}</TableCell>
                    <TableCell className="text-xs">
                      {n.petits && n.petits.length > 0 ? (
                        <div className="space-y-0.5">
                          {n.petits.map((p, i) => (
                            <div key={p.id ?? i} className="whitespace-nowrap">
                              <span className="font-semibold">{p.sexe === 'male' ? '♂' : p.sexe === 'femelle' ? '♀' : '•'}</span>{' '}
                              {p.boucleProvisoire
                                ? <span className="font-mono">{p.boucleProvisoire}</span>
                                : `${libellePetit(n.mere?.especeAnimale?.id ?? n.lot?.especeAnimale?.id).s} ${p.numero ?? i + 1}`}
                              {p.modeElevage ? <span className="text-muted-foreground"> · {p.modeElevage === 'biberon'
                                ? (naitParEclosion(n.mere?.especeAnimale ?? n.lot?.especeAnimale) ? 'éleveuse' : 'bib')
                                : 'ss mère'}</span> : ''}
                              {p.poids != null ? <span className="text-muted-foreground"> · {formatNombre(p.poids, 3)} kg</span> : ''}
                              {p.vivant === false ? <span className="text-red-600"> · mort-né</span> : ''}
                              {p.animalId != null ? <span className="text-green-600"> · fiche ✓</span> : ''}
                            </div>
                          ))}
                        </div>
                      ) : (
                        <>
                          <div>{n.identifiantsProvisoires ? `Prov. ${n.identifiantsProvisoires}` : '—'}</div>
                          {n.identifiantsDefinitifs && <div>Déf. {n.identifiantsDefinitifs}</div>}
                          {/* QA caprin cms1vliej — une mise-bas avec des vivants
                              mais AUCUNE fiche ni détail des petits est un trou
                              de traçabilité (pas de bouclage, pas de date de
                              naissance individuelle) : on le signale. */}
                          {!n.identifiantsProvisoires && !n.identifiantsDefinitifs && n.nombreVivants > 0 && (
                            <Badge variant="outline" className="mt-0.5 bg-amber-50 text-amber-800 border-amber-300 text-[10px]">
                              Non créées : {n.nombreVivants} fiche{n.nombreVivants > 1 ? 's' : ''}
                            </Badge>
                          )}
                        </>
                      )}
                    </TableCell>
                    <TableCell className="text-muted-foreground text-sm max-w-[150px] truncate">{n.notes || '-'}</TableCell>
                    <TableCell>
                      <div className="flex items-center gap-1">
                        {petitsSansFiche(n) > 0 && (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleCreerFiches(n)}
                            disabled={!peutEcrire || creationFiches === n.id}
                            title={`Créer ${petitsSansFiche(n)} fiche(s) animale(s) et les retrouver dans Animaux & Lots`}
                            aria-label={`Créer ${petitsSansFiche(n)} fiche(s) animale(s) pour les petits de cette naissance`}
                            className="text-emerald-700 hover:text-emerald-900"
                          >
                            <UserPlus className="h-3.5 w-3.5 mr-1" />
                            <span className="text-xs">Créer les fiches ({petitsSansFiche(n)})</span>
                          </Button>
                        )}
                        <Button variant="ghost" size="sm" onClick={() => handleEditNaiss(n)} title="Modifier" className="text-slate-600 hover:text-slate-900">
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        <Button variant="ghost" size="sm" disabled={!peutEcrire} onClick={() => handleDelete(n)} className="text-red-600 hover:text-red-700" title="Supprimer">
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
                {naissancesF.length === 0 && (
                  <TableRow><TableCell colSpan={11} className="text-center py-8 text-muted-foreground">{nonCharge ? LISTE_NON_CHARGEE : listeVide("Aucune naissance enregistrée", { annee: year, selection: filiereSel !== "toutes" })}</TableCell></TableRow>
                )}
              </TableBody>
            </Table>
          )}
          {!isLoading && <SuiteListe affichees={naissances.length} total={totalLignes} nom="naissances" onSuite={() => setLimite((n) => n + PAS_LISTE)} />}
        </CardContent>
      </Card>
    </div>
  )
}

// ============================================================
// Calculateur de gestation / couvaison
// ============================================================

function CalculateurSubTab() {
  const [especes, setEspeces] = React.useState<{ id: string; nom: string; type: string; dureeGestation: number | null; dureeCouvaison: number | null }[]>([])
  const [selectedEspece, setSelectedEspece] = React.useState<string>("")
  const [dateAccouplement, setDateAccouplement] = React.useState(todayLocalISO())

  const especesLues = useListesDeChoix(React.useCallback(() => lireListesDeChoix({
    "espèces": { url: "/api/elevage/especes-animales", recevoir: (json) => setEspeces(lignesDe(json)) },
  }), []))

  const espece = especes.find(e => e.id === selectedEspece)
  const duree = espece?.type === 'volaille' ? espece.dureeCouvaison : espece?.dureeGestation
  const typeLabel = espece?.type === 'volaille' ? 'Couvaison' : 'Gestation'

  // D387 — terme compté en jours civils (src/lib/elevage/terme-gestation.ts).
  const terme = React.useMemo(() => termePrevu(dateAccouplement, duree), [duree, dateAccouplement])
  const dateNaissancePrevue = terme?.date ?? null
  const joursRestants = terme?.joursRestants ?? null

  return (
    <div className="space-y-4 max-w-lg">
      <Card>
        <CardHeader>
          <CardTitle className="text-sm flex items-center gap-2">
            <Calculator className="h-4 w-4 text-pink-600" />
            Calculateur de gestation / couvaison
          </CardTitle>
          <CardDescription>
            Estimez la date de naissance en fonction de l’espèce et la date d’accouplement
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <ListesNonLues listes={especesLues} suite="" />
          <div className="space-y-2">
            <Label>Espèce</Label>
            <Select value={selectedEspece} onValueChange={setSelectedEspece}>
              <SelectTrigger><SelectValue placeholder="Sélectionner..." /></SelectTrigger>
              <SelectContent>
                {/* QA caprin cms1vo866 — n'offrir que les espèces dont la durée
                    UTILE est connue (gestation pour mammifère, couvaison pour
                    volaille) : les « (?j gestation) » ne produisaient rien. */}
                {especes.filter(e => (e.type === 'volaille' ? e.dureeCouvaison : e.dureeGestation)).map(e => (
                  <SelectItem key={e.id} value={e.id}>
                    {e.nom} ({e.type === 'volaille' ? `${e.dureeCouvaison || '?'}j couvaison` : `${e.dureeGestation || '?'}j gestation`})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label>Date d’accouplement / mise en couveuse</Label>
            <Input type="date" value={dateAccouplement} onChange={(e) => setDateAccouplement(e.target.value)} />
          </div>

          {espece && duree && dateNaissancePrevue && (
            <div className="bg-pink-50 rounded-lg p-4 space-y-3">
              <div className="flex items-center gap-2">
                <Baby className="h-5 w-5 text-pink-600" />
                <span className="font-medium text-pink-700">{typeLabel} : {duree} jours</span>
              </div>
              <div className="text-center py-3">
                <p className="text-sm text-muted-foreground">Date prévue de naissance</p>
                <p className="text-2xl font-bold text-pink-700">
                  {libelleJourCivil(dateNaissancePrevue, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
                </p>
                {joursRestants !== null && (
                  <Badge className={`mt-2 ${joursRestants <= 0 ? 'bg-green-100 text-green-800' : joursRestants <= 7 ? 'bg-orange-100 text-orange-800' : 'bg-pink-100 text-pink-800'}`}>
                    {terme?.libelle}
                  </Badge>
                )}
              </div>

              {/* Barre de progression */}
              <div className="space-y-1">
                <div className="flex justify-between text-xs text-muted-foreground">
                  <span>Accouplement</span>
                  <span>Naissance</span>
                </div>
                <div className="h-3 bg-pink-200 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-pink-500 rounded-full transition-all"
                    style={{ width: `${Math.min(100, Math.max(0, ((duree - (joursRestants || 0)) / duree) * 100))}%` }}
                  />
                </div>
                <p className="text-xs text-center text-muted-foreground">
                  Jour {Math.max(0, duree - (joursRestants || 0))} / {duree}
                </p>
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}

// ============================================================
// PROMPT 18 — Saillies / IA / Transferts d'embryon
// ============================================================

interface SaillieRow {
  /** Version de fiche, renvoyée à la modification. */
  version?: number
  /** Campagne de lutte à laquelle la saillie est rattachée. */
  campagneId?: string | null
  id: string
  date: string
  type: string
  femelle: { id: number; nom: string | null; identifiant: string | null; race: string | null; especeAnimale: { id: string; nom: string; filiere: string | null } }
  male: { id: number; nom: string | null; identifiant: string | null; race: string | null } | null
  agentInseminateur: string | null
  semenceLot: string | null
  pereExterneRef: string | null
  confirmationGestation: string | null
  dateMiseBasAttendue: string
  dateTarissementPrevue: string | null
  statut: string
  notes: string | null
  miseBas: { id: number; date: string; nombreNes: number; nombreVivants: number } | null
}

function SailliesSubTab({ year }: { year?: number } = {}) {
  const peutEcrire = usePeutEcrire()
  const { toast } = useToast()
  const caps = capacitesSelection(useFiliereSelection())
  const filiereSel = useFiliereSelection()
  const [saillies, setSaillies] = React.useState<SaillieRow[]>([])
  const [animaux, setAnimaux] = React.useState<{ id: number; nom: string | null; identifiant: string | null; sexe: string | null; race: string | null; especeAnimale?: { nom?: string | null; filiere?: string | null } | null }[]>([])
  const [loading, setLoading] = React.useState(true)
  const [open, setOpen] = React.useState(false)
  const [filtreStatut, setFiltreStatut] = React.useState<string>("")
  const [nonCharge, setNonCharge] = React.useState(false)
  // QA 2026-05-15 — saillie en cours d'édition (null = mode création)
  const [editingSaillie, setEditingSaillie] = React.useState<SaillieRow | null>(null)

  const reload = React.useCallback(() => {
    setLoading(true)
    const params = new URLSearchParams()
    if (filtreStatut) params.set("statut", filtreStatut)
    Promise.all([
      fetch(`/api/elevage/saillies?${params.toString()}`).then((r) => { exigerReponse(r); return r.json() }),
      fetch("/api/elevage/animaux?statut=actif").then((r) => { exigerReponse(r); return r.json() }),
    ])
      .then(([s, a]) => {
        setSaillies(s.data || [])
        setAnimaux(a.data || [])
        setNonCharge(false)
      })
      .catch(() => {
        setSaillies([])
        setNonCharge(true)
      })
      .finally(() => setLoading(false))
  }, [filtreStatut])

  React.useEffect(() => {
    reload()
  }, [reload])

  // Review caprin 2026-07-21 — confirmer l'issue d'une saillie depuis la liste.
  // Sans ça, toute saillie restait « En attente » à vie → alertes mise-bas /
  // tarissement, état physiologique « gestante » et taux de fertilité jamais
  // déclenchés. Passer à « Gestante » horodate aussi la confirmation.
  const STATUTS = ["En attente", "Gestante", "Non gestante", "Avortement", "Mise-bas réalisée"]
  const changerStatut = async (s: SaillieRow, statut: string) => {
    if (statut === s.statut) return
    const body: Record<string, unknown> = { id: s.id, statut }
    if (statut === "Gestante" && !s.confirmationGestation) {
      body.confirmationGestation = todayLocalISO()
    }
    const res = await fetch("/api/elevage/saillies", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    })
    if (res.ok) {
      toast({ title: "Statut mis à jour", description: statut === "Gestante" ? "Gestation confirmée — alertes mise-bas et tarissement activées." : undefined })
      reload()
    } else {
      const j = await res.json().catch(() => ({}))
      toast({ variant: "destructive", title: "Erreur", description: j.error })
    }
  }

  // Filtrage par filière de l'atelier sélectionné (via l'espèce de la femelle).
  // QA caprin cms1vlsa9 — le sélecteur d'année global filtre désormais la liste
  // (année de la saillie). Sans année fournie : tout l'historique.
  // Revue 2026-09-28 — une saillie de novembre dont la mise-bas tombe en avril
  // appartient aux deux exercices : filtrer sur la seule année de la saillie
  // masquait la gestation en cours (10 gestantes à cheval, 2 comptes).
  const sailliesFiliere = saillies.filter((s) => filiereMatch(filiereSel, s.femelle.especeAnimale?.filiere))
  const visibleSaillies = sailliesFiliere.filter((s) =>
    year == null ||
    anneeCivile(s.date) === year ||
    (s.dateMiseBasAttendue != null && anneeCivile(s.dateMiseBasAttendue) === year))
  // Alertes : calculées sur TOUTES les saillies de l'atelier (pas la liste
  // filtrée par année), mises-bas dans les 7 prochains jours OU dépassées et
  // jamais soldées (un retard n'a pas de borne basse), tarissements ≤ 14 j.
  // Comparaison en JOURS civils : une mise bas prévue aujourd'hui, stockée à
  // minuit, était « dépassée » dès le matin et sortait du bandeau des 7 jours
  // (équipe debug, D321). Même règle pour un tarissement prévu aujourd'hui.
  const aujourdhui = todayLocalISO()
  const dansJours = (n: number) => jourLocalISO(new Date(Date.now() + n * 86_400_000))
  const dans7j = dansJours(7)
  const dans14j = dansJours(14)
  const jourDe = (d: string | Date | null | undefined) => jourCivilStocke(d)
  const misesBasImminentes = sailliesFiliere.filter((s) => {
    const jour = jourDe(s.dateMiseBasAttendue)
    return s.statut === "Gestante" && !!jour && jour >= aujourdhui && jour <= dans7j
  })
  const misesBasDepassees = sailliesFiliere.filter((s) => {
    const jour = jourDe(s.dateMiseBasAttendue)
    return s.statut === "Gestante" && !!jour && jour < aujourdhui
  })
  const tarissementsAProgrammer = sailliesFiliere.filter((s) => {
    const jour = jourDe(s.dateTarissementPrevue)
    return s.statut === "Gestante" && !!jour && jour >= aujourdhui && jour <= dans14j
  })

  return (
    <div className="space-y-4">
      {(misesBasImminentes.length > 0 || misesBasDepassees.length > 0 || tarissementsAProgrammer.length > 0) && (
        <Card className="border-amber-200 bg-amber-50">
          <CardContent className="py-3 text-sm space-y-1">
            {misesBasDepassees.length > 0 && (
              <div>
                <strong>⚠ Mises-bas dépassées, à régulariser (naissance à enregistrer ou saillie à corriger) :</strong>{" "}
                {misesBasDepassees.map((s) => `${s.femelle.nom || s.femelle.identifiant || `#${s.femelle.id}`} (attendue le ${jourAffiche(s.dateMiseBasAttendue)})`).join(", ")}
              </div>
            )}
            {misesBasImminentes.length > 0 && (
              <div>
                <strong>⚠ Mises-bas attendues dans les 7 jours :</strong>{" "}
                {misesBasImminentes.map((s) => `${s.femelle.nom || s.femelle.identifiant || `#${s.femelle.id}`} (${jourAffiche(s.dateMiseBasAttendue)})`).join(", ")}
              </div>
            )}
            {caps.tarissement && tarissementsAProgrammer.length > 0 && (
              <div>
                <strong>🥛 Tarissements à programmer (≤14 j) :</strong>{" "}
                {tarissementsAProgrammer.map((s) => `${s.femelle.nom || s.femelle.identifiant || `#${s.femelle.id}`} (${jourAffiche(s.dateTarissementPrevue!)})`).join(", ")}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div>
              <CardTitle className="flex items-center gap-2">
                <Heart className="h-5 w-5 text-pink-600" />
                Saillies
              </CardTitle>
              <CardDescription>
                Date de mise-bas attendue calculée automatiquement selon la durée de gestation de l’espèce.
                Alerte consanguinité au moment de la création.
              </CardDescription>
            </div>
            {/* Revue du 2026-11-01 — à 390 px ce groupe débordait (page de
                472 px) : il passe à la ligne. */}
            <div className="flex flex-wrap items-end gap-2">
              <select
                className="h-9 rounded-md border border-slate-300 px-2 bg-white text-sm"
                value={filtreStatut}
                onChange={(e) => setFiltreStatut(e.target.value)}
              >
                <option value="">Tous statuts</option>
                <option value="En attente">En attente</option>
                <option value="Gestante">Gestante</option>
                <option value="Non gestante">Non gestante</option>
                <option value="Mise-bas réalisée">Mise-bas réalisée</option>
                <option value="Avortement">Avortement</option>
              </select>
              {/* QA caprin cms1vlsa9 — le carnet PDF suit l'année sélectionnée
                  (un carnet s'imprime pour le contrôle, pas l'année courante par défaut). */}
              <a
                href={urlApercu(
                  `/api/elevage/carnet-saillies?year=${year ?? new Date().getFullYear()}${filiereSel !== "toutes" ? `&filiere=${filiereSel}` : ""}`,
                  `Carnet de saillies ${year ?? new Date().getFullYear()}`,
                )}
                target="_blank"
                rel="noreferrer"
              >
                <Button variant="outline" size="sm" title="Carnet de saillies PDF">
                  <Calendar className="h-4 w-4 mr-1" />
                  Carnet PDF
                </Button>
              </a>
              <Button size="sm" onClick={() => { setEditingSaillie(null); setOpen(true) }}>
                <Plus className="h-4 w-4 mr-1" />
                Nouvelle saillie
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {loading ? (
            <Skeleton className="h-40 w-full" />
          ) : visibleSaillies.length === 0 ? (
            <div className="text-sm text-slate-500 bg-slate-50 p-4 rounded">
              {nonCharge ? LISTE_NON_CHARGEE : saillies.length > 0 && year != null
                ? `Aucune saillie en ${year} — changez l'année sélectionnée pour voir l'historique.`
                : 'Aucune saillie enregistrée.'}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full text-sm">
                <thead className="border-b">
                  <tr>
                    <th className="p-2 text-left">Date</th>
                    <th className="p-2 text-left">Type</th>
                    <th className="p-2 text-left">Femelle</th>
                    <th className="p-2 text-left">Mâle / IA</th>
                    <th className="p-2 text-left">Mise-bas att.</th>
                    {caps.tarissement && <th className="p-2 text-left">Tariss.</th>}
                    <th className="p-2 text-left">Statut</th>
                    <th className="p-2"></th>
                  </tr>
                </thead>
                <tbody>
                  {visibleSaillies.map((s) => (
                    <tr key={s.id} className="border-b hover:bg-slate-50">
                      <td className="p-2">{jourAffiche(s.date)}</td>
                      <td className="p-2">{s.type}</td>
                      <td className="p-2">{s.femelle.nom || s.femelle.identifiant || `#${s.femelle.id}`}</td>
                      <td className="p-2">
                        {s.male
                          ? s.male.nom || s.male.identifiant || `#${s.male.id}`
                          : s.pereExterneRef || (s.agentInseminateur ? `IA ${s.agentInseminateur}` : "—")}
                      </td>
                      <td className="p-2">{jourAffiche(s.dateMiseBasAttendue)}</td>
                      {caps.tarissement && (
                        <td className="p-2 text-xs">
                          {s.dateTarissementPrevue ? jourAffiche(s.dateTarissementPrevue) : "—"}
                        </td>
                      )}
                      <td className="p-2">
                        <select
                          className={`text-xs rounded border px-1.5 py-1 cursor-pointer ${
                            s.statut === "Gestante" ? "bg-blue-50 border-blue-200 text-blue-800" :
                            s.statut === "Mise-bas réalisée" ? "bg-green-50 border-green-200 text-green-800" :
                            s.statut === "Avortement" ? "bg-red-50 border-red-200 text-red-800" :
                            s.statut === "Non gestante" ? "bg-slate-50 border-slate-200 text-slate-600" :
                            "bg-amber-50 border-amber-200 text-amber-800"
                          }`}
                          value={s.statut}
                          disabled={!peutEcrire}
                          onChange={(e) => changerStatut(s, e.target.value)}
                          title="Confirmer l'issue de la saillie"
                          aria-label={`Issue de la saillie de ${s.femelle.nom || s.femelle.identifiant || `#${s.femelle.id}`} du ${jourAffiche(s.date)}`}
                        >
                          {STATUTS.map((st) => <option key={st} value={st}>{st}</option>)}
                        </select>
                      </td>
                      <td className="p-2">
                        <div className="flex items-center gap-1">
                          <Button
                            variant="ghost"
                            size="sm"
                            title="Modifier"
                            className="text-slate-600 hover:text-slate-900"
                            onClick={() => { setEditingSaillie(s); setOpen(true) }}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={!peutEcrire}
                            aria-label={`Supprimer la saillie de ${s.femelle.nom || s.femelle.identifiant || `#${s.femelle.id}`} du ${jourAffiche(s.date)}`}
                            onClick={async () => {
                              if (!(await confirmDialog("Supprimer cette saillie ?"))) return
                              const res = await fetch(`/api/elevage/saillies?id=${s.id}`, { method: "DELETE" })
                              if (res.ok) reload()
                              else {
                                const j = await res.json()
                                toast({ variant: "destructive", title: "Refusé", description: j.error })
                              }
                            }}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      <DialogSaillie
        open={open}
        onOpenChange={(b) => { setOpen(b); if (!b) setEditingSaillie(null) }}
        animaux={animaux.filter((a) => filiereMatch(filiereSel, a.especeAnimale?.filiere))}
        onCreated={reload}
        editingSaillie={editingSaillie}
      />
    </div>
  )
}

// QA 2026-05-15 — édition par ligne pour SailliesSubTab
function DialogSaillie(props: {
  open: boolean
  onOpenChange: (b: boolean) => void
  animaux: { id: number; nom: string | null; identifiant: string | null; sexe: string | null; race: string | null; especeAnimaleId?: string | null; especeAnimale?: { id?: string | null; nom?: string | null; filiere?: string | null } | null }[]
  onCreated: () => void
  editingSaillie?: SaillieRow | null
}) {
  const { toast } = useToast()
  const isEdit = !!props.editingSaillie
  const versionSaillie = useVersionFiche()
  const [form, setForm] = React.useState({
    date: todayLocalISO(),
    femelleId: 0,
    maleId: 0,
    type: "Monte naturelle",
    agentInseminateur: "",
    semenceLot: "",
    pereExterneRef: "",
    notes: "",
    campagneId: "",
  })
  // Campagnes de lutte proposées : le formulaire n'en parlait pas, et aucune
  // saillie saisie ici n'était rattachée à sa campagne (équipe debug, D320).
  const [campagnes, setCampagnes] = React.useState<Campagne[]>([])
  const [campagnesNonLues, setCampagnesNonLues] = React.useState<string[]>([])
  const [essaiCampagnes, setEssaiCampagnes] = React.useState(0)
  // Vrai dès que la personne a choisi (ou retiré) la campagne elle-même.
  const campagneChoisie = React.useRef(false)
  React.useEffect(() => {
    if (!props.open) return
    let actif = true
    campagneChoisie.current = false
    void lireListesDeChoix({ "campagnes de lutte": { url: "/api/elevage/campagnes", recevoir: (json) => setCampagnes(lignesDe<Campagne>(json)) } }, () => actif)
      .then((echecs) => { if (actif) setCampagnesNonLues(echecs) })
    return () => { actif = false }
  }, [props.open, essaiCampagnes])

  // Pré-remplir depuis editingSaillie quand on ouvre en mode édition
  React.useEffect(() => {
    if (props.open && props.editingSaillie) {
      versionSaillie.retenir(props.editingSaillie)
      const s = props.editingSaillie
      setForm({
        date: jourCivilStocke(s.date) ?? "",
        femelleId: s.femelle.id,
        maleId: s.male?.id ?? 0,
        type: s.type ?? "Monte naturelle",
        agentInseminateur: s.agentInseminateur ?? "",
        semenceLot: s.semenceLot ?? "",
        pereExterneRef: s.pereExterneRef ?? "",
        notes: s.notes ?? "",
        campagneId: s.campagneId ?? "",
      })
    } else if (props.open && !props.editingSaillie) {
      setForm({
        date: todayLocalISO(),
        femelleId: 0, maleId: 0, type: "Monte naturelle",
        agentInseminateur: "", semenceLot: "", pereExterneRef: "", notes: "", campagneId: "",
      })
    }
  }, [props.open, props.editingSaillie, versionSaillie])

  // Campagnes de l'ESPÈCE de la femelle (la filière « rente » réunit chèvres,
  // brebis et vaches) dont la période contient la date. Rien n'est proposé
  // d'office tant que la femelle n'est pas choisie.
  const especeDe = (a?: (typeof props.animaux)[number]) => a?.especeAnimaleId ?? a?.especeAnimale?.id ?? null
  const femelleChoisie = props.animaux.find((a) => a.id === form.femelleId)
  const especeFemelle = especeDe(femelleChoisie)
  const campagnesProposees = campagnes.filter((c) => !especeFemelle || !c.especeAnimaleId || c.especeAnimaleId === especeFemelle)
  const idCampagneDeLaDate = (() => {
    if (!form.date || !femelleChoisie) return ""
    const dansPeriode = campagnesProposees.filter((c) =>
      (jourCivilStocke(c.dateDebut) ?? "") <= form.date && (!c.dateFin || (jourCivilStocke(c.dateFin) ?? "") >= form.date))
    return dansPeriode.length === 1 ? dansPeriode[0].id : ""
  })()
  // À la création, la seule campagne en cours à cette date est proposée d'office.
  React.useEffect(() => {
    if (isEdit || campagneChoisie.current || !props.open) return
    setForm((f) => (f.campagneId === idCampagneDeLaDate ? f : { ...f, campagneId: idCampagneDeLaDate }))
  }, [idCampagneDeLaDate, isEdit, props.open])
  const [warning, setWarning] = React.useState<string | null>(null)
  const [saving, setSaving] = React.useState(false)

  const femelles = props.animaux.filter((a) => a.sexe === "femelle")
  // Le mâle d'une saillie déjà enregistrée reste affiché, même mal choisi.
  const males = props.animaux.filter((a) => a.sexe === "male" && (peuventSeReproduire(especeFemelle, especeDe(a)) || a.id === props.editingSaillie?.male?.id))

  // Détection consanguinité à la volée
  // D346 — hors monte naturelle le mâle est masqué et n'est pas envoyé : son
  // alerte de parenté ne concerne plus la saillie saisie.
  const maleControle = form.type === "Monte naturelle" ? form.maleId : 0
  React.useEffect(() => {
    if (!form.femelleId || !maleControle) {
      setWarning(null)
      return
    }
    // Réponse d'un couple précédent ignorée : l'avertissement affiché est
    // toujours celui du couple choisi.
    let annule = false
    setWarning(null)
    fetch(`/api/elevage/consanguinite?femelleId=${form.femelleId}&maleId=${maleControle}`)
      .then((r) => (r.ok ? (r.json() as Promise<ReponseConsanguinite>) : null))
      .then((j) => {
        if (annule || !j) return
        const noms = (j.ancetres ?? []).map((a) => a.nom || a.identifiant || `animal n° ${a.id}`).join(", ")
        setWarning(j.consanguinite ? `⚠ Ancêtre(s) commun(s) sur 3 générations : ${noms}` : null)
      })
      .catch(() => {})
    return () => { annule = true }
  }, [form.femelleId, maleControle])

  const submit = async () => {
    if (saisieInvalide()) return
    if (!form.femelleId) {
      toast({ variant: "destructive", title: "Femelle requise" })
      return
    }
    setSaving(true)
    try {
      const body = {
        ...(isEdit ? { id: props.editingSaillie!.id } : {}),
        date: form.date,
        femelleId: form.femelleId,
        maleId: form.type === "Monte naturelle" && form.maleId ? form.maleId : null,
        type: form.type,
        agentInseminateur: form.type === "IA" ? form.agentInseminateur || null : null,
        semenceLot: form.type === "IA" ? form.semenceLot || null : null,
        pereExterneRef: form.pereExterneRef || null,
        notes: form.notes || null,
        // En modification, la campagne ne part que si elle a été changée ici :
        // un formulaire qui ne l'aurait pas relue ne détache rien.
        ...(!isEdit || campagneChoisie.current ? { campagneId: form.campagneId || null } : {}),
      }
      const res = await fetch("/api/elevage/saillies", {
        method: isEdit ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(isEdit ? versionSaillie.joindre(body) : body),
      })
      // Saillie modifiée ailleurs : la saisie reste ouverte, un second envoi l'impose.
      const refusVersion = isEdit ? await refusDansDialogue(res, versionSaillie) : null
      if (refusVersion) {
        toast({ variant: "destructive", title: "Modifiée ailleurs", description: refusVersion })
        return
      }
      const json = await res.json()
      if (!res.ok) {
        toast({ variant: "destructive", title: "Erreur", description: json.error || "Échec" })
      } else {
        if (json.warnings?.length > 0) {
          toast({ title: isEdit ? "Saillie mise à jour" : "Saillie enregistrée", description: json.warnings[0].message })
        } else {
          toast({ title: isEdit ? "Saillie mise à jour" : "Saillie enregistrée" })
        }
        props.onOpenChange(false)
        props.onCreated()
      }
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>{isEdit ? `Modifier la saillie #${props.editingSaillie!.id}` : "Nouvelle saillie"}</DialogTitle>
          <DialogDescription>
            La date de mise-bas attendue sera recalculée automatiquement selon l’espèce de la femelle.
          </DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <Label>Date saillie</Label>
            <Input type="date" required value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
          </div>
          <div>
            <Label>Type</Label>
            <select className="block h-10 w-full rounded-md border border-slate-300 px-2 bg-white" value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>
              <option value="Monte naturelle">Monte naturelle</option>
              <option value="IA">Insémination artificielle</option>
              <option value="Transfert embryon">Transfert d’embryon</option>
            </select>
          </div>
          <div className="col-span-2 empty:hidden">
            <ListesNonLues listes={{ nonLues: campagnesNonLues, enCours: false, reessayer: () => setEssaiCampagnes((n) => n + 1) }} />
          </div>
          {campagnesProposees.length > 0 && (
            <div className="col-span-2">
              <Label htmlFor="saillie-campagne">Campagne de lutte</Label>
              <select
                id="saillie-campagne"
                className="block h-10 w-full rounded-md border border-slate-300 px-2 bg-white"
                value={form.campagneId}
                onChange={(e) => { campagneChoisie.current = true; setForm({ ...form, campagneId: e.target.value }) }}
              >
                <option value="">Aucune campagne</option>
                {campagnesProposees.map((c) => (
                  <option key={c.id} value={c.id}>{c.nom}</option>
                ))}
              </select>
            </div>
          )}
          <div className="col-span-2">
            <Label>Femelle *</Label>
            <AnimalCombobox
              animaux={femelles}
              value={form.femelleId ? String(form.femelleId) : ""}
              onChange={(v) => {
                const femelleId = v ? parseInt(v) : 0
                const espece = especeDe(props.animaux.find((a) => a.id === femelleId))
                const especeCampagne = campagnes.find((c) => c.id === form.campagneId)?.especeAnimaleId
                // Une campagne d'une autre espèce n'est plus dans la liste : elle ne part plus non
                // plus. En modification, son retrait est envoyé ; en création, l'offre d'office reprend.
                const autreEspece = !!espece && !!especeCampagne && especeCampagne !== espece
                if (autreEspece) campagneChoisie.current = isEdit
                const maleCompatible = peuventSeReproduire(espece, especeDe(props.animaux.find((a) => a.id === form.maleId)))
                setForm({ ...form, femelleId, maleId: maleCompatible ? form.maleId : 0, campagneId: autreEspece ? "" : form.campagneId })
              }}
              placeholder="N° de boucle ou nom…"
              emptyLabel="— Sélectionner —"
            />
          </div>
          {form.type === "Monte naturelle" && (
            <div className="col-span-2">
              <Label>Mâle (cheptel)</Label>
              <AnimalCombobox
                animaux={males}
                value={form.maleId ? String(form.maleId) : ""}
                onChange={(v) => setForm({ ...form, maleId: v ? parseInt(v) : 0 })}
                placeholder="N° de boucle ou nom…"
                emptyLabel="— Aucun (saillie externe) —"
              />
            </div>
          )}
          {form.type === "IA" && (
            <>
              <div>
                <Label>Agent inséminateur</Label>
                <Input value={form.agentInseminateur} onChange={(e) => setForm({ ...form, agentInseminateur: e.target.value })} placeholder="n° agrément" />
              </div>
              <div>
                <Label>Lot semence</Label>
                <Input value={form.semenceLot} onChange={(e) => setForm({ ...form, semenceLot: e.target.value })} />
              </div>
            </>
          )}
          {form.type !== "Monte naturelle" && (
            <div className="col-span-2">
              <Label>Référence père externe (optionnel)</Label>
              {/* QA caprin cms1vlsa9 — libellé neutre : « n° taureau » pour une chèvre était absurde */}
              <Input value={form.pereExterneRef} onChange={(e) => setForm({ ...form, pereExterneRef: e.target.value })} placeholder="Nom, n° du reproducteur, centre d'IA..." />
            </div>
          )}
          <div className="col-span-2">
            <Label>Notes</Label>
            <Textarea rows={2} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
          </div>
        </div>

        {warning && (
          <div className="bg-amber-50 border border-amber-200 text-amber-800 p-2 rounded text-sm mt-2">{warning}</div>
        )}

        <div className="flex justify-end gap-2 mt-4">
          <Button variant="outline" onClick={() => props.onOpenChange(false)}>Annuler</Button>
          <Button onClick={submit} disabled={saving}>
            {!isEdit && <Plus className="h-4 w-4 mr-1" />}
            {isEdit ? "Mettre à jour" : "Enregistrer"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
