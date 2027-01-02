"use client"

/**
 * Sous-onglet Lait — PROMPT 17.
 *
 * Trois vues :
 *  - Collecte : calendrier biquotidien (7 derniers jours × Matin/Soir) avec
 *    saisie rapide volume + bouton "Idem hier"
 *  - Fabrications : liste LotFromage + création depuis collectes non affectées
 *  - Courbe lactation : par animal (305 j depuis dernière mise-bas)
 */

import { LienSuiviLot } from "@/components/blocage/LienSuiviLot"
import { lireJson, useLecture } from "@/hooks/use-chargement"
import { useAnneeSousOnglet } from "@/hooks/use-annee-sous-onglet"
import { lireNombreSaisi, versChampNombre } from "@/lib/saisie/nombre"
import { ChampDecimal, ChampNombre } from "@/components/ui/champ-decimal"
import * as React from "react"
import { urlApercu } from "@/lib/apercu-document"
import { useSearchParams } from "next/navigation"
import { ongletLaitDepuisSub } from "@/lib/elevage/onglets-production"
import { updateDashboardSearchParams } from "@/lib/dashboard-navigation"
import { Milk, FileText, LineChart, Pencil, Plus, Copy, Loader2, Trash2, ShieldAlert, TrendingUp, TrendingDown, Minus, Trophy, Truck, Warehouse } from "lucide-react"
import { LivraisonLaitSubTab } from "./LivraisonLaitSubTab"
import { AffinageSubTab } from "./AffinageSubTab"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { useToast } from "@/hooks/use-toast"
import { usePeutEcrire } from "@/components/exploitation/ZoneSaisie"
import { confirmDialog } from "@/lib/global-dialog"
import { CODE_FICHE_CHANGEE } from "@/lib/api/etat-vu"
import { envoyerAvecConfirmationLait } from "@/lib/elevage/confirmation-lait"
import { signalerFromagesEcartes } from "@/lib/elevage/signalement-fromages"
import { champsDateLimite, erreurSaisieDateLimite, libelleDateLimite, type TypeDateLimite } from "@/lib/elevage/date-limite-fromage"
import { jourCivilStocke, libelleJourCivil, jourAffiche } from "@/lib/jour-civil"
import { ChampDateLimiteFromage } from "./ChampDateLimiteFromage"
import type { BilanLait } from "@/lib/elevage/bilan-lait"
import { derniereAttenteLait } from "@/lib/elevage/attentes"
import type { OrigineLactation } from "@/lib/elevage/lactation-origine"
import { BilanLaitResume } from "./BilanLaitResume"
import { todayLocalISO, formatNombre } from '@/lib/format-utils'
import { MESSAGE_FABRICATION_FUTURE } from '@/lib/interventions/date-realisee'
import { INGREDIENTS_FROMAGE_DEFAUT } from "@/lib/elevage/etiquette-fromage"
import { exigerReponse, LISTE_NON_CHARGEE } from "@/lib/elevage/liste-non-chargee"
import { EchecChargement } from "@/components/verger/EchecChargement"
import {
  listerCiblesCollecteLait,
  plafondCollecteLait,
} from "@/lib/elevage/cibles-collecte-lait"

type Animal = {
  id: number
  nom: string | null
  identifiant: string | null
  sexe?: string | null
  orientationProduction?: string | null
  lot?: { id: number; nom: string | null } | null
  especeAnimale?: {
    production?: string | null
    productions?: string[]
    nom?: string | null
  }
}
type Lot = {
  id: number
  nom: string | null
  quantiteActuelle?: number
  effectifCalcule?: number
  especeAnimale?: {
    production?: string | null
    productions?: string[]
    nom?: string | null
  }
}
type Collecte = {
  id: string
  date: string
  traite: "Matin" | "Soir" | "Unique"
  animalId: number | null
  lotId: number | null
  quantiteLitres: string | number
  // Ticket cms1vbllb — analyses saisies depuis la grille (Dialog par case)
  mgGpl: string | number | null
  mpGpl: string | number | null
  cellulesParMl: number | null
  temperatureC: string | number | null
  ecarteAttente: boolean
  /** Écartement demandé par l'éleveur : seul un choix explicite le lève. */
  ecarteManuel?: boolean
  lotFromageId: string | null
  /** `verrouille` : des ventes, même annulées, ou des sorties de cave interdisent de supprimer la fabrication. */
  lotFromage: { id: string; numeroLot: string; typeFromage: string; volumeLaitUtiliseL: string | number; verrouille: boolean } | null
  notes?: string | null
  animal: { id: number; nom: string | null; identifiant: string | null } | null
  lot: { id: number; nom: string | null } | null
  causeAttente: {
    traitement: string
    motif: string | null
    finAttenteLait: string
  } | null
  /** Traite bloquée à la main (`src/lib/blocage`), depuis ce jour. */
  blocage?: { date: string; motif: string } | null
}
/** Même règle que l'enregistrement : le blocage retient les fabrications faites à partir de son jour. */
const traiteBloquee = (c: Pick<Collecte, "blocage">, dateFabrication: string) => !!c.blocage && c.blocage.date <= dateFabrication
type AttenteLaitActive = {
  traitement: string
  cible: { type: "animal" | "lot"; id: number | null; label: string }
  lait: { remiseVente: string } | null
}
type LotFromage = {
  id: string
  numeroLot: string
  dateFabrication: string
  typeFromage: string
  volumeLaitUtiliseL: string
  nbPieces: number
  poidsTotalKg: string
  dlc: string | null
  dluo: string | null
  statutBioSnapshot: string | null
  traitementThermique: string
  ingredients?: string | null
  notes?: string | null
  collectes: { id: string; quantiteLitres: string; ecarteAttente: boolean }[]
  ventesProduit: { id: number }[]
}

/** Litres écartés parmi les traites d'une fabrication ; 0 si aucune ne l'est. */
const litresEcartes = (lot: LotFromage) =>
  lot.collectes.reduce((total, c) => (c.ecarteAttente ? total + Number(c.quantiteLitres) : total), 0)

function todayIso(): string {
  return todayLocalISO()
}
/** Les collectes proposées à une fabrication : celles des 60 jours qui la précèdent. */
const FENETRE_COLLECTES_JOURS = 60
function addDaysIso(iso: string, n: number): string {
  const d = new Date(iso)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().split("T")[0]
}

export function LaitSubTab({ year }: { year?: number }) {
  // Lien direct (`?sub=cave`, catalogue des stocks) : ouvre ce sous-onglet.
  const ongletUrl = ongletLaitDepuisSub(useSearchParams().get("sub"))
  const [onglet, setOnglet] = React.useState<string>(ongletUrl ?? "collecte")
  React.useEffect(() => { if (ongletUrl) setOnglet(ongletUrl) }, [ongletUrl])
  // L'adresse suit l'onglet choisi, l'année reste : recharger ou partager le lien
  // ramenait au sous-onglet du lien d'arrivée.
  const changerOnglet = (valeur: string) => {
    setOnglet(valeur)
    const params = new URLSearchParams(window.location.search)
    params.set("sub", valeur)
    updateDashboardSearchParams(params, "replace")
  }
  return (
    <Tabs value={onglet} onValueChange={changerOnglet} className="space-y-4">
      <TabsList className="flex-wrap h-auto gap-y-1">
        <TabsTrigger value="collecte" className="flex items-center gap-1.5">
          <Milk className="h-4 w-4" />
          Collecte
        </TabsTrigger>
        <TabsTrigger value="fabrications" className="flex items-center gap-1.5">
          <FileText className="h-4 w-4" />
          Fabrications
        </TabsTrigger>
        <TabsTrigger value="lactation" className="flex items-center gap-1.5">
          <LineChart className="h-4 w-4" />
          Lactation
        </TabsTrigger>
        <TabsTrigger value="qualite" className="flex items-center gap-1.5">
          <ShieldAlert className="h-4 w-4" />
          Qualité
        </TabsTrigger>
        <TabsTrigger value="palmares" className="flex items-center gap-1.5">
          <Trophy className="h-4 w-4" />
          Palmarès
        </TabsTrigger>
        <TabsTrigger value="livraisons" className="flex items-center gap-1.5">
          <Truck className="h-4 w-4" />
          Livraisons
        </TabsTrigger>
        <TabsTrigger value="cave" className="flex items-center gap-1.5">
          <Warehouse className="h-4 w-4" />
          Cave
        </TabsTrigger>
      </TabsList>

      <TabsContent value="collecte">
        <CollecteView />
      </TabsContent>
      <TabsContent value="fabrications">
        <FabricationsView anneeEntete={year} />
      </TabsContent>
      <TabsContent value="lactation">
        <LactationView />
      </TabsContent>
      <TabsContent value="qualite">
        <QualiteView year={year} />
      </TabsContent>
      <TabsContent value="palmares">
        <PalmaresView anneeEntete={year} />
      </TabsContent>
      <TabsContent value="livraisons">
        <LivraisonLaitSubTab year={year} />
      </TabsContent>
      <TabsContent value="cave">
        <AffinageSubTab />
      </TabsContent>
    </Tabs>
  )
}

// ============================================================
// Vue Palmarès — classement des animaux par lactation (PROMPT 21)
// ============================================================

type LactationSynthese = {
  rang: number | null
  debut: string
  fin: string | null
  enCours: boolean
  jours: number
  laitTotal: number
  lait305: number
  nbTraites: number
  moyenneJour: number
  pic: number
  tbMoyen: number | null
  tpMoyen: number | null
  cellulesMoy: number | null
}
type LignePalmares = {
  animalId: number
  nom: string | null
  identifiant: string | null
  espece: string | null
  nbLactations: number
  lactation: LactationSynthese
}
type StatsPalmares = {
  annee: number
  nbChevres: number
  lait305Moyen: number | null
  moyenneJourTroupeau: number | null
  meilleure: { nom: string | null; lait305: number } | null
}

type TriPalmares = "lait305" | "moyenneJour" | "pic" | "tbMoyen" | "tpMoyen"

function PalmaresView({ anneeEntete }: { anneeEntete?: number }) {
  const [lignes, setLignes] = React.useState<LignePalmares[]>([])
  const [stats, setStats] = React.useState<StatsPalmares | null>(null)
  const [loading, setLoading] = React.useState(true)
  const { annee, setAnnee, annees } = useAnneeSousOnglet(anneeEntete)
  const [tri, setTri] = React.useState<TriPalmares>("lait305")
  const [nonCharge, setNonCharge] = React.useState(false)

  React.useEffect(() => {
    let annule = false
    setLoading(true)
    setNonCharge(false)
    fetch(`/api/elevage/palmares-lait?annee=${annee}`)
      .then((r) => { exigerReponse(r); return r.json() })
      .then((j) => {
        if (annule) return
        setLignes(j.data || [])
        setStats(j.stats || null)
      })
      // Sans réponse, ni classement vide, ni celui de l'année quittée.
      .catch(() => { if (!annule) { setLignes([]); setStats(null); setNonCharge(true) } })
      .finally(() => { if (!annule) setLoading(false) })
    // La réponse d'une année quittée ne remplace pas celle affichée.
    return () => { annule = true }
  }, [annee])

  const triees = React.useMemo(() => {
    const val = (l: LignePalmares): number => {
      const v = l.lactation[tri]
      return typeof v === "number" ? v : -1
    }
    return [...lignes].sort((a, b) => val(b) - val(a))
  }, [lignes, tri])

  const moyenne305 = stats?.lait305Moyen ?? null

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Trophy className="h-5 w-5 text-amber-500" />
              Palmarès laitier
            </CardTitle>
            <CardDescription>
              Classement des animaux ayant des collectes par lactation (lait 305 j cumulé d’après vos traites saisies, pic, TB/TP) pour piloter réforme
              et renouvellement. La lactation de référence est celle de l’année sélectionnée. En contrôle laitier
              mensuel, le cumul reflète les traites enregistrées, pas une lactation standardisée interpolée.
            </CardDescription>
          </div>
          <div className="flex items-end gap-2">
            <select
              aria-label="Année du palmarès"
              className="h-9 rounded-md border border-slate-300 px-2 bg-white text-sm"
              value={annee}
              onChange={(e) => setAnnee(parseInt(e.target.value, 10))}
            >
              {annees.map((a) => <option key={a} value={a}>{a}</option>)}
            </select>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {stats && stats.nbChevres > 0 && (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="rounded-lg border p-3">
              <div className="text-xs text-slate-500">Animaux classés</div>
              <div className="text-xl font-semibold">{stats.nbChevres}</div>
            </div>
            <div className="rounded-lg border p-3">
              <div className="text-xs text-slate-500">Lait 305 j moyen</div>
              <div className="text-xl font-semibold">{ouTiret(stats.lait305Moyen)} <span className="text-sm text-slate-400">L</span></div>
            </div>
            <div className="rounded-lg border p-3">
              <div className="text-xs text-slate-500">Moyenne troupeau</div>
              <div className="text-xl font-semibold">{ouTiret(stats.moyenneJourTroupeau)} <span className="text-sm text-slate-400">L/j</span></div>
            </div>
            <div className="rounded-lg border p-3 bg-amber-50 border-amber-200">
              <div className="text-xs text-slate-500">Meilleure</div>
              <div className="text-base font-semibold truncate" title={stats.meilleure?.nom ?? ""}>
                {stats.meilleure?.nom ?? "—"}
              </div>
              <div className="text-xs text-amber-700">{formatNombre(stats.meilleure?.lait305 ?? 0, 1)} L / 305 j</div>
            </div>
          </div>
        )}

        <div className="flex items-center gap-2 text-xs text-slate-600">
          <span>Trier par :</span>
          {([
            ["lait305", "Lait 305 j"],
            ["moyenneJour", "Moyenne/j"],
            ["pic", "Pic"],
            ["tbMoyen", "TB"],
            ["tpMoyen", "TP"],
          ] as [TriPalmares, string][]).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => setTri(k)}
              className={`px-2 py-1 rounded border ${tri === k ? "bg-slate-800 text-white border-slate-800" : "bg-white border-slate-300 hover:bg-slate-50"}`}
            >
              {label}
            </button>
          ))}
        </div>

        {loading ? (
          <div className="text-sm text-slate-500">Chargement…</div>
        ) : nonCharge ? (
          <div role="alert" className="text-sm text-slate-500 bg-slate-50 p-4 rounded">{LISTE_NON_CHARGEE}</div>
        ) : triees.length === 0 ? (
          <div className="text-sm text-slate-500 bg-slate-50 p-4 rounded">
            Aucune lactation exploitable pour {annee}. Enregistrez les mises-bas (onglet Reproduction) et les collectes
            de lait par animal pour bâtir le palmarès.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead className="border-b">
                <tr>
                  <th className="p-2 text-left w-8">#</th>
                  <th className="p-2 text-left">Animal</th>
                  <th className="p-2 text-center">Lact.</th>
                  <th className="p-2 text-right">Lait 305 j</th>
                  <th className="p-2 text-right">Moyenne/j</th>
                  <th className="p-2 text-right">Pic</th>
                  <th className="p-2 text-right">TB / TP</th>
                  <th className="p-2 text-right">Cellules</th>
                  <th className="p-2 text-center">DIM</th>
                </tr>
              </thead>
              <tbody>
                {triees.map((l, i) => {
                  const sousMoyenne = moyenne305 != null && l.lactation.lait305 < moyenne305 * 0.7
                  return (
                    <tr key={l.animalId} className="border-b hover:bg-slate-50">
                      <td className="p-2 text-slate-400">{i + 1}</td>
                      <td className="p-2 font-medium">
                        {l.nom || l.identifiant || `#${l.animalId}`}
                        {sousMoyenne && (
                          <Badge variant="outline" className="ml-2 text-[10px] bg-red-50 text-red-700 border-red-200">
                            sous la moyenne
                          </Badge>
                        )}
                      </td>
                      <td className="p-2 text-center text-slate-500">
                        {l.lactation.rang ?? "?"}
                        {l.nbLactations > 1 ? `/${l.nbLactations}` : ""}
                      </td>
                      <td className="p-2 text-right font-semibold">
                        {formatNombre(l.lactation.lait305, 1)} L
                        {l.lactation.enCours && (
                          <span className="text-[10px] text-blue-600 ml-1" title="Lactation en cours">▸</span>
                        )}
                      </td>
                      <td className="p-2 text-right">{formatNombre(l.lactation.moyenneJour, 2)} L</td>
                      <td className="p-2 text-right text-slate-600">{formatNombre(l.lactation.pic, 2)} L</td>
                      <td className="p-2 text-right text-slate-600">
                        {ouTiret(l.lactation.tbMoyen)} / {ouTiret(l.lactation.tpMoyen)}
                      </td>
                      <td className="p-2 text-right text-slate-600">
                        {l.lactation.cellulesMoy != null ? fmtCellules(l.lactation.cellulesMoy) : "—"}
                      </td>
                      <td className="p-2 text-center text-slate-500">
                        {l.lactation.enCours ? `${l.lactation.jours} j` : `${l.lactation.jours} j`}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            <p className="text-xs text-slate-400 mt-2">
              ▸ = lactation en cours (le lait 305 j n’est pas encore complet). TB/TP en g/L. « Lact. » = rang de lactation.
            </p>
          </div>
        )}
      </CardContent>
    </Card>
  )
}

// ============================================================
// Vue Qualité — cellules & mammites (PROMPT 20)
// ============================================================

type LigneQualite = {
  type: "animal" | "lot"
  id: number
  nom: string | null
  identifiant: string | null
  espece: string | null
  categorie: string
  seuils: { surveillance: number; alerte: number }
  derniere: { date: string; cellules: number | null; mg: number | null; mp: number | null } | null
  moyenneCellules: number | null
  moyenneMg: number | null
  moyenneMp: number | null
  nbMesures: number
  nbAnalyses?: number
  derniereAnalyse?: { date: string; mg: number | null; mp: number | null } | null
  tendance: "hausse" | "baisse" | "stable" | null
  statut: "ok" | "surveillance" | "alerte"
}
type TroupeauQualite = {
  fenetreJours: number | null
  periode?: { mode: "periode" | "fenetre"; start: string | null; end: string }
  nbSuivis: number
  nbAvecMesure: number
  nbSansMesure: number
  cellulesMoyennes: number | null
  tbMoyen: number | null
  tpMoyen: number | null
  nbAlerte: number
  nbSurveillance: number
}

const STATUT_BADGE: Record<string, string> = {
  alerte: "bg-red-100 text-red-800 border-red-200",
  surveillance: "bg-amber-100 text-amber-800 border-amber-200",
  ok: "bg-emerald-100 text-emerald-800 border-emerald-200",
}
const STATUT_LABEL: Record<string, string> = {
  alerte: "Alerte mammite",
  surveillance: "À surveiller",
  ok: "Correct",
}

/** Numération en ×10³/mL → libellé lisible (ex. 1 250 → « 1,25 M/mL »). */
/** Litres, taux butyreux ou protéique : deux décimales au plus, « — » si la mesure manque. */
function ouTiret(v: number | null | undefined): string {
  return v == null ? "—" : formatNombre(v, 2)
}

function fmtCellules(v: number | null | undefined): string {
  if (v == null) return "—"
  if (v >= 1000) return `${(v / 1000).toLocaleString("fr-FR", { maximumFractionDigits: 2 })} M/mL`
  return `${v.toLocaleString("fr-FR")} k/mL`
}

function TendanceIcon({ t }: { t: LigneQualite["tendance"] }) {
  if (t === "hausse") return <TrendingUp className="h-4 w-4 text-red-600" aria-label="En hausse" />
  if (t === "baisse") return <TrendingDown className="h-4 w-4 text-emerald-600" aria-label="En baisse" />
  if (t === "stable") return <Minus className="h-4 w-4 text-slate-400" aria-label="Stable" />
  return <span className="text-slate-300">—</span>
}

type ModeQualite = "90" | "180" | "365" | "exercice" | "personnalisee"
function modeQualite(valeur: string | null): ModeQualite {
  return valeur === "90" || valeur === "365" || valeur === "exercice" || valeur === "personnalisee" ? valeur : "180"
}
function dateQualite(date: string): string {
  return new Date(`${date.slice(0, 10)}T12:00:00Z`).toLocaleDateString("fr-FR", { timeZone: "UTC" })
}

function QualiteView({ year }: { year?: number }) {
  const searchParams = useSearchParams()
  const modeUrl = searchParams.get("qualitePeriode")
  const startUrl = searchParams.get("qualiteStart")
  const endUrl = searchParams.get("qualiteEnd")
  const annee = year ?? new Date().getFullYear()
  const [mode, setMode] = React.useState(() => modeQualite(modeUrl))
  const [start, setStart] = React.useState(startUrl ?? `${annee}-01-01`)
  const [end, setEnd] = React.useState(endUrl ?? `${annee}-12-31`)
  React.useEffect(() => {
    setMode(modeQualite(modeUrl))
    setStart(startUrl ?? `${annee}-01-01`)
    setEnd(endUrl ?? `${annee}-12-31`)
  }, [modeUrl, startUrl, endUrl, annee])
  const choisir = (nouveauMode: ModeQualite, debut = start, fin = end) => {
    setMode(nouveauMode)
    setStart(debut)
    setEnd(fin)
    const params = new URLSearchParams(window.location.search)
    params.set("qualitePeriode", nouveauMode)
    if (nouveauMode === "personnalisee") {
      params.set("qualiteStart", debut)
      params.set("qualiteEnd", fin)
    } else {
      params.delete("qualiteStart")
      params.delete("qualiteEnd")
    }
    updateDashboardSearchParams(params, "replace")
  }
  const glissante = mode === "90" || mode === "180" || mode === "365"
  const debut = mode === "exercice" ? `${annee}-01-01` : start
  const fin = mode === "exercice" ? `${annee}-12-31` : end
  const bornesInvalides = !glissante && (!debut || !fin || debut > fin)
  const parametres = glissante ? `fenetre=${mode}` : new URLSearchParams({ start: debut, end: fin }).toString()

  const [lignes, setLignes] = React.useState<LigneQualite[]>([])
  const [troupeau, setTroupeau] = React.useState<TroupeauQualite | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [erreur, setErreur] = React.useState<string | null>(null)
  const [tentative, setTentative] = React.useState(0)
  const [masquerSansMesure, setMasquerSansMesure] = React.useState(true)

  React.useEffect(() => {
    let controller: AbortController | undefined
    const charger = async () => {
      controller?.abort()
      const requete = new AbortController()
      controller = requete
      setLoading(true)
      setErreur(null)
      setLignes([])
      setTroupeau(null)
      if (bornesInvalides) {
        setErreur("Renseignez une date de début et une date de fin dans l’ordre chronologique.")
        setLoading(false)
        return
      }
      try {
        const reponse = await fetch(`/api/elevage/qualite-lait?${parametres}`, {
          signal: requete.signal,
          cache: "no-store",
        })
        const j = await reponse.json()
        if (!reponse.ok) {
          if (reponse.status === 400 && typeof j?.error === "string") {
            if (!requete.signal.aborted) setErreur(`${j.champ === "start" ? "Début : " : j.champ === "end" ? "Fin : " : ""}${j.error}`)
            return
          }
          throw new Error("Chargement des analyses refusé")
        }
        if (!Array.isArray(j?.data)) throw new Error("Réponse des analyses invalide")
        // Vérifier aussi après lecture du corps : il peut finir après l’annulation.
        if (requete.signal.aborted) return
        setLignes(j.data)
        setTroupeau(j.troupeau || null)
      } catch {
        if (!requete.signal.aborted) setErreur("Impossible de charger les analyses de qualité du lait. Réessayez dans un instant.")
      } finally {
        if (!requete.signal.aborted) setLoading(false)
      }
    }
    void charger()
    window.addEventListener("gleba:exploitation-changee", charger)
    return () => {
      controller?.abort()
      window.removeEventListener("gleba:exploitation-changee", charger)
    }
  }, [parametres, bornesInvalides, tentative])

  // Une analyse aux seuls taux butyreux et protéique est une analyse : la
  // ligne reste affichée, sans statut de numération.
  const visibles = masquerSansMesure ? lignes.filter((l) => (l.nbAnalyses ?? l.nbMesures) > 0) : lignes

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div>
            <CardTitle className="flex items-center gap-2">
              <ShieldAlert className="h-5 w-5 text-red-600" />
              Cellules & qualité du lait
            </CardTitle>
            <CardDescription>
              Détection des mammites subcliniques à partir des analyses saisies (numération cellulaire, TB, TP).
              Seuils adaptés à la filière — la chèvre a une numération de base naturellement plus haute que la vache.
            </CardDescription>
          </div>
          <div className="flex min-w-0 flex-wrap items-end gap-2">
            <select
              aria-label="Période des analyses"
              className="h-9 rounded-md border border-slate-300 px-2 bg-white text-sm"
              value={mode}
              onChange={(e) => choisir(modeQualite(e.target.value))}
            >
              <option value={90}>90 jours</option>
              <option value={180}>180 jours</option>
              <option value={365}>1 an</option>
              <option value="exercice">Exercice {annee}</option>
              <option value="personnalisee">Période personnalisée</option>
            </select>
            {mode === "personnalisee" && <>
              <label className="text-sm">Début inclus
                <Input aria-label="Début des analyses" type="date" value={start} onChange={(e) => choisir(mode, e.target.value, end)} className="w-40" />
              </label>
              <label className="text-sm">Fin incluse
                <Input aria-label="Fin des analyses" type="date" value={end} onChange={(e) => choisir(mode, start, e.target.value)} className="w-40" />
              </label>
            </>}
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-slate-600" aria-live="polite">
          {glissante ? `Fenêtre glissante de ${mode} jours` : mode === "exercice" ? `Exercice ${annee}` : "Période personnalisée"}
          {troupeau?.periode
            ? troupeau.periode.start === null
              ? ` : jusqu’au ${dateQualite(troupeau.periode.end)} inclus.`
              : ` : du ${dateQualite(troupeau.periode.start)} au ${dateQualite(troupeau.periode.end)} inclus.`
            : !glissante && !bornesInvalides ? ` : du ${dateQualite(debut)} au ${dateQualite(fin)} inclus.` : ""}
        </p>
        {/* Synthèse troupeau */}
        {troupeau && (
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
            <div className="rounded-lg border p-3">
              <div className="text-xs text-slate-500">Cellules moyennes</div>
              <div className="text-xl font-semibold">{fmtCellules(troupeau.cellulesMoyennes)}</div>
            </div>
            <div className="rounded-lg border p-3">
              <div className="text-xs text-slate-500">TB / TP moyens</div>
              <div className="text-xl font-semibold">
                {ouTiret(troupeau.tbMoyen)} <span className="text-sm text-slate-400">/</span> {ouTiret(troupeau.tpMoyen)}
                <span className="text-xs text-slate-400 ml-1">g/L</span>
              </div>
            </div>
            <div className={`rounded-lg border p-3 ${troupeau.nbAlerte > 0 ? "border-red-200 bg-red-50" : ""}`}>
              <div className="text-xs text-slate-500">En alerte</div>
              <div className={`text-xl font-semibold ${troupeau.nbAlerte > 0 ? "text-red-700" : ""}`}>
                {troupeau.nbAlerte}
              </div>
            </div>
            <div className={`rounded-lg border p-3 ${troupeau.nbSurveillance > 0 ? "border-amber-200 bg-amber-50" : ""}`}>
              <div className="text-xs text-slate-500">À surveiller</div>
              <div className={`text-xl font-semibold ${troupeau.nbSurveillance > 0 ? "text-amber-700" : ""}`}>
                {troupeau.nbSurveillance}
              </div>
            </div>
          </div>
        )}

        {troupeau && troupeau.nbSansMesure > 0 && (
          <label className="flex items-center gap-2 text-xs text-slate-600">
            <input
              type="checkbox"
              checked={masquerSansMesure}
              onChange={(e) => setMasquerSansMesure(e.target.checked)}
            />
            Masquer les {troupeau.nbSansMesure} animaux sans analyse sur la période
          </label>
        )}

        {loading ? (
          <div role="status" className="text-sm text-slate-500">Chargement…</div>
        ) : erreur ? (
          <div role="alert" className="space-y-2 rounded border border-red-200 bg-red-50 p-4 text-sm text-red-800">
            <p>{erreur}</p>
            <Button type="button" variant="outline" onClick={() => setTentative((n) => n + 1)}>
              Réessayer
            </Button>
          </div>
        ) : visibles.length === 0 ? (
          <div className="text-sm text-slate-500 bg-slate-50 p-4 rounded">
            Aucune analyse de lait saisie sur la période. Renseignez la numération cellulaire (et TB/TP) lors de la
            saisie des collectes pour activer la détection des mammites.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead className="border-b">
                <tr>
                  <th className="p-2 text-left">Animal / Lot</th>
                  <th className="p-2 text-left">Statut</th>
                  <th className="p-2 text-right">Dernière numération</th>
                  <th className="p-2 text-center">Tendance</th>
                  <th className="p-2 text-right">Moyenne</th>
                  <th className="p-2 text-right">TB / TP</th>
                  <th className="p-2 text-center">Mesures</th>
                  <th className="p-2 text-right">Le</th>
                </tr>
              </thead>
              <tbody>
                {visibles.map((l) => (
                  <tr key={`${l.type}-${l.id}`} className="border-b hover:bg-slate-50">
                    <td className="p-2 font-medium">
                      {l.nom || l.identifiant || `${l.type === "lot" ? "Lot" : "#"}${l.id}`}
                      {l.type === "lot" && <Badge variant="outline" className="ml-2 text-[10px]">Lot</Badge>}
                    </td>
                    <td className="p-2">
                      {l.nbMesures > 0 ? (
                        <Badge variant="outline" className={STATUT_BADGE[l.statut]}>
                          {STATUT_LABEL[l.statut]}
                        </Badge>
                      ) : (l.nbAnalyses ?? 0) > 0 ? (
                        <span className="text-xs text-slate-500">sans numération</span>
                      ) : (
                        <span className="text-xs text-slate-400">pas d’analyse</span>
                      )}
                    </td>
                    <td className="p-2 text-right font-semibold">
                      {fmtCellules(l.derniere?.cellules)}
                    </td>
                    <td className="p-2 text-center">
                      <div className="inline-flex justify-center">
                        <TendanceIcon t={l.tendance} />
                      </div>
                    </td>
                    <td className="p-2 text-right text-slate-600">{fmtCellules(l.moyenneCellules)}</td>
                    <td className="p-2 text-right text-slate-600">
                      {ouTiret(l.derniere?.mg ?? l.derniereAnalyse?.mg ?? l.moyenneMg)} / {ouTiret(l.derniere?.mp ?? l.derniereAnalyse?.mp ?? l.moyenneMp)}
                    </td>
                    <td className="p-2 text-center text-slate-500">{l.nbAnalyses ?? l.nbMesures}</td>
                    <td className="p-2 text-right text-xs text-slate-500">
                      {(l.derniere ?? l.derniereAnalyse) ? jourAffiche((l.derniere ?? l.derniereAnalyse)!.date) : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="text-xs text-slate-400 mt-2">
              Seuils indicatifs de conduite de troupeau (mammites subcliniques), pas des seuils réglementaires de paie du lait.
            </p>
          </div>
        )}
      </CardContent>
    </Card>
  )
}

// ============================================================
// Vue Collecte — calendrier biquotidien
// ============================================================

function CollecteView() {
  const peutEcrire = usePeutEcrire()
  const { toast } = useToast()
  const searchParams = useSearchParams()
  const cibleUrl = searchParams.get("laitCible") === "lot" ? "lot" : "animal"
  const idUrl = Number.parseInt(searchParams.get("laitId") || "", 10)
  const [animaux, setAnimaux] = React.useState<Animal[]>([])
  const [lots, setLots] = React.useState<Lot[]>([])
  const [collectes, setCollectes] = React.useState<Collecte[]>([])
  const [attentesLait, setAttentesLait] = React.useState<AttenteLaitActive[]>([])
  const [bilans, setBilans] = React.useState<{ jours7: BilanLait; mois: BilanLait } | null>(null)
  const [endDate, setEndDate] = React.useState(todayIso())
  const [loading, setLoading] = React.useState(true)
  const [savingKey, setSavingKey] = React.useState<string | null>(null)
  const [showMobileGrid, setShowMobileGrid] = React.useState(false)
  // D334 — collecte dont on saisit les analyses (cellules, TB, TP).
  const [collecteAnalysee, setCollecteAnalysee] = React.useState<Collecte | null>(null)
  const [collecteRectifiee, setCollecteRectifiee] = React.useState<Collecte | null>(null)
  const [target, setTarget] = React.useState<"animal" | "lot">(cibleUrl)
  const [selectedId, setSelectedId] = React.useState<number | null>(Number.isFinite(idUrl) ? idUrl : null)

  const days = React.useMemo(() => {
    return Array.from({ length: 7 }, (_, i) => addDaysIso(endDate, -i)).reverse()
  }, [endDate])

  // Fenêtre de 7 jours et cible (animal ou lot) : la dernière demande gagne.
  // Tant que la fenêtre demandée n'est pas chargée, les cases sont fermées :
  // elles affichaient les traites de l'ancienne fenêtre sous les nouveaux
  // jours, une case paraissait vide et la saisie écrasait une traite existante.
  const [fenetreEnChargement, setFenetreEnChargement] = React.useState(false)
  const { recharger: reload } = useLecture(
    `collectes:${endDate}:${target}`,
    (signal) => {
      const from = addDaysIso(endDate, -6)
      const to = endDate
      // Une erreur n'est ni une fenêtre vide, ni un troupeau vide, ni une absence
      // de délai d'attente : les cases restent fermées et l'erreur est dite.
      const lire = (url: string) => fetch(url, { signal }).then((r) => { exigerReponse(r); return r.json() })
      return Promise.all([
        lire("/api/elevage/animaux?statut=actif"),
        lire("/api/elevage/lots?statut=actif"),
        lire(`/api/elevage/collectes-lait?from=${from}&to=${to}`),
        lire("/api/elevage/attentes"),
        // Bilan matière des 7 jours affichés et du mois (2026-11-03) ; un échec
        // n'empêche pas la saisie.
        fetch(`/api/elevage/bilan-lait?date=${to}`, { signal }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
      ])
    },
    (reponse) => {
      if (reponse.etat === "chargement") {
        setLoading(true)
        if (!reponse.rafraichissement) setFenetreEnChargement(true)
        return
      }
      setLoading(false)
      if (reponse.etat === "erreur") {
        // Fermée aussi après un rafraîchissement en échec : la grille affichée n'est pas confirmée par le serveur.
        setFenetreEnChargement(true)
        toast({ variant: "destructive", title: "Collectes non chargées", description: "La saisie reste fermée pour ne pas écraser une traite existante. Touchez « Rafraîchir »." })
        return
      }
      setFenetreEnChargement(false)
      const [a, l, c, attentes, bilan] = reponse.donnees
      {
        setBilans(bilan?.jours7 && bilan?.mois ? bilan : null)
        const { animaux: aList, lots: lList } = listerCiblesCollecteLait<Animal, Lot>(
          a.data,
          l.data,
        )
        setAnimaux(aList)
        setLots(lList)
        setCollectes(c.data || [])
        setAttentesLait(attentes.data || [])
        setSelectedId((current) => {
          const listeCourante = target === "animal" ? aList : lList
          if (current != null && listeCourante.some((item) => item.id === current)) return current
          if (listeCourante.length > 0) return listeCourante[0].id
          if (target === "animal" && lList.length > 0) {
            setTarget("lot")
            return lList[0].id
          }
          if (target === "lot" && aList.length > 0) {
            setTarget("animal")
            return aList[0].id
          }
          return null
        })
      }
    },
  )

  // La cible de traite fait partie de l'URL : un rechargement, un favori ou
  // un retour navigateur conserve l'animal/lot en cours au lieu de revenir au
  // premier animal de la liste.
  React.useEffect(() => {
    if (selectedId == null) return
    const params = new URLSearchParams(searchParams.toString())
    if (params.get("laitCible") === target && params.get("laitId") === String(selectedId)) return
    params.set("laitCible", target)
    params.set("laitId", String(selectedId))
    // API History : router.replace sur la seule query est un no-op en
    // production, la cible n'entrait jamais dans l'URL (QA cmv2ec55b).
    updateDashboardSearchParams(params, "replace")
  }, [searchParams, selectedId, target])

  const findCollecte = (day: string, traite: "Matin" | "Soir"): Collecte | undefined => {
    return collectes.find((c) => {
      const cDay = jourCivilStocke(c.date)
      if (cDay !== day || c.traite !== traite) return false
      if (target === "animal") return c.animalId === selectedId
      return c.lotId === selectedId
    })
  }

  const saveCollecte = async (day: string, traite: "Matin" | "Soir", quantite: number) => {
    if (selectedId == null) return
    const selected = (target === "animal" ? animaux : lots).find((item) => item.id === selectedId)
    const effectif = target === "lot"
      ? ((selected as Lot | undefined)?.effectifCalcule ?? (selected as Lot | undefined)?.quantiteActuelle ?? 1)
      : 1
    const plafond = plafondCollecteLait(selected?.especeAnimale?.nom, target, effectif)
    const confirmerVolumeInhabituel = quantite > plafond
    if (confirmerVolumeInhabituel) {
      if (!window.confirm(`Volume inhabituel pour une traite (${formatNombre(quantite, 3)} L, plafond indicatif ${formatNombre(plafond, 1)} L). Confirmer ?`)) return
    }
    const key = `${day}-${traite}`
    setSavingKey(key)
    try {
      const res = await fetch("/api/elevage/collectes-lait", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          date: day,
          traite,
          animalId: target === "animal" ? selectedId : null,
          lotId: target === "lot" ? selectedId : null,
          quantiteLitres: quantite,
          confirmerVolumeInhabituel,
        }),
      })
      const json = await res.json()
      if (!res.ok) {
        toast({ variant: "destructive", title: "Traite non enregistrée", description: json.error || "Échec de la saisie" })
        // La grille revient à ce qui est enregistré : la cellule ne garde pas
        // une valeur que le serveur a refusée.
        reload()
      } else {
        // Ticket cms1v9rj5 — le POST signale l'écartement automatique (délai
        // d'attente vétérinaire) via `info` : sans ce toast, l'utilisateur ne
        // savait pas que son lait venait d'être écarté.
        if (json.info) {
          toast({ title: "Lait écarté (délai d'attente)", description: json.info })
        }
        reload()
        signalerFromagesEcartes(json)
      }
    } catch {
      toast({ variant: "destructive", title: "Traite non enregistrée", description: "Connexion interrompue : la valeur saisie n'a pas été enregistrée." })
      reload()
    } finally {
      setSavingKey(null)
    }
  }

  // Seul chemin qui remet dans le lait utilisable une traite écartée à la main :
  // corriger un soin ou redater la traite ne lève plus ce choix.
  const [leveeEnCours, setLeveeEnCours] = React.useState<string | null>(null)
  const leverEcartement = async (c: Collecte) => {
    const question = c.lotFromage
      ? `Cette traite a servi au lot ${c.lotFromage.numeroLot}. Sans écartement, Gleba ne demandera plus de confirmation pour elle avant de vendre ce fromage.`
      : "Remettre cette traite dans le lait utilisable ? Elle pourra de nouveau être transformée ou vendue."
    if (!(await confirmDialog(question, { title: "Lever l’écartement", confirmLabel: "Lever l’écartement", variant: "warning" }))) return
    setLeveeEnCours(c.id)
    try {
      const res = await fetch("/api/elevage/collectes-lait", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: c.id, ecarteAttente: false }),
      }).catch(() => null)
      const json = await res?.json().catch(() => null)
      if (!res?.ok) {
        toast({ variant: "destructive", title: "Écartement non levé", description: json?.error ?? "Vérifiez votre connexion puis réessayez." })
        return
      }
      toast({ title: json?.info ? "Traite toujours écartée" : "Écartement levé", description: json?.info ?? undefined })
      reload()
    } finally {
      setLeveeEnCours(null)
    }
  }

  const idemHier = async (day: string, traite: "Matin" | "Soir") => {
    const veille = addDaysIso(day, -1)
    let prev = findCollecte(veille, traite)
    // La veille de la première colonne est hors de la fenêtre chargée : elle
    // se lit à la demande, au lieu de ne rien faire sans message (D224).
    if (!prev && !days.includes(veille)) {
      const res = await fetch(`/api/elevage/collectes-lait?from=${veille}&to=${veille}`).catch(() => null)
      const json = res?.ok ? await res.json().catch(() => null) : null
      // Une panne n'est pas une veille sans traite.
      if (!json) {
        toast({ variant: "destructive", title: "Traite de la veille non lue", description: "Vérifiez la connexion puis réessayez, ou saisissez la quantité." })
        return
      }
      prev = (json.data as Collecte[] | undefined)?.find((c) =>
        jourCivilStocke(c.date) === veille && c.traite === traite &&
        (target === "animal" ? c.animalId === selectedId : c.lotId === selectedId))
    }
    if (!prev) {
      toast({ title: "Rien à recopier", description: `Aucune traite du ${traite.toLowerCase()} enregistrée le ${veille.split("-").reverse().join("/")}.` })
      return
    }
    await saveCollecte(day, traite, Number(prev.quantiteLitres))
  }

  const totalMatin = collectes
    .filter((c) => c.traite === "Matin" && ((target === "animal" && c.animalId === selectedId) || (target === "lot" && c.lotId === selectedId)))
    .reduce((s, c) => s + Number(c.quantiteLitres), 0)
  const totalSoir = collectes
    .filter((c) => c.traite === "Soir" && ((target === "animal" && c.animalId === selectedId) || (target === "lot" && c.lotId === selectedId)))
    .reduce((s, c) => s + Number(c.quantiteLitres), 0)
  const collectesEcartees = collectes.filter((collecte) =>
    collecte.ecarteAttente
    && (
      (target === "animal" && collecte.animalId === selectedId)
      || (target === "lot" && collecte.lotId === selectedId)
    )
  )
  const totalEcarte = collectesEcartees.reduce(
    (total, collecte) => total + Number(collecte.quantiteLitres),
    0
  )
  const today = todayIso()
  const selectedAnimal =
    target === "animal" ? animaux.find((animal) => animal.id === selectedId) : null
  const attenteLaitSelectionnee = derniereAttenteLait(attentesLait, (attente) =>
    (target === "lot" && attente.cible.type === "lot" && attente.cible.id === selectedId) ||
    (target === "animal" && (
      (attente.cible.type === "animal" && attente.cible.id === selectedId) ||
      (attente.cible.type === "lot" && attente.cible.id === selectedAnimal?.lot?.id)
    ))
  )

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Milk className="h-5 w-5 text-blue-600" />
          Calendrier de collecte
        </CardTitle>
        <CardDescription>
          Saisie biquotidienne (Matin / Soir) sur 7 jours glissants. Cliquez sur une case pour saisir le volume, « Idem hier » recopie la valeur de la veille.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* Sélecteur cible + période */}
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <Label className="text-xs">Cible</Label>
            <div className="flex gap-1">
              <Button
                size="sm"
                variant={target === "animal" ? "default" : "outline"}
                onClick={() => {
                  setTarget("animal")
                  setSelectedId(animaux[0]?.id ?? null)
                }}
                disabled={animaux.length === 0}
              >
                Animal
              </Button>
              <Button
                size="sm"
                variant={target === "lot" ? "default" : "outline"}
                onClick={() => {
                  setTarget("lot")
                  setSelectedId(lots[0]?.id ?? null)
                }}
                disabled={lots.length === 0}
              >
                Lot
              </Button>
            </div>
          </div>
          <div className="min-w-[200px]">
            <Label className="text-xs">{target === "animal" ? "Animal" : "Lot"}</Label>
            <select
              className="block h-9 w-full rounded-md border border-slate-300 px-2 bg-white"
              value={selectedId ?? ""}
              onChange={(e) => setSelectedId(parseInt(e.target.value, 10) || null)}
            >
              {(target === "animal" ? animaux : lots).map((x) => (
                <option key={x.id} value={x.id}>
                  {target === "animal"
                    ? `${(x as Animal).nom || (x as Animal).identifiant || `Animal #${x.id}`}${(x as Animal).nom && (x as Animal).identifiant ? ` (${(x as Animal).identifiant})` : ""} · ${x.especeAnimale?.nom || "Espèce non renseignée"}`
                    : `${x.nom || `Lot #${x.id}`} · ${x.especeAnimale?.nom || "Espèce non renseignée"}`}
                </option>
              ))}
            </select>
          </div>
          <div>
            <Label className="text-xs">Fin de période</Label>
            <Input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="w-40" />
          </div>
          <Button variant="outline" size="sm" onClick={reload} disabled={loading}>
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : "Rafraîchir"}
          </Button>
        </div>

        {animaux.length === 0 && lots.length === 0 && (
          <div className="text-sm text-slate-500 bg-slate-50 p-4 rounded">
            Aucun animal ni lot actif n&apos;est encore enregistré dans le cheptel.
          </div>
        )}

        {/* Grille jours × traites */}
        {selectedId != null && (
          <>
          <section className="space-y-3 rounded-lg border border-blue-100 bg-blue-50/40 p-3 lg:hidden">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-semibold text-blue-950">Saisie rapide aujourd&apos;hui</h3>
                <p className="break-words text-xs text-blue-800 [overflow-wrap:anywhere]">
                  {target === "animal"
                    ? selectedAnimal?.nom || selectedAnimal?.identifiant || `Animal #${selectedId}`
                    : lots.find((lot) => lot.id === selectedId)?.nom || `Lot #${selectedId}`}
                </p>
              </div>
              {endDate !== today && (
                <Button type="button" size="sm" variant="outline" onClick={() => setEndDate(today)}>
                  Revenir à aujourd&apos;hui
                </Button>
              )}
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="w-full"
              onClick={() => setShowMobileGrid((visible) => !visible)}
            >
              {showMobileGrid ? "Masquer la grille 7 jours" : "Afficher la grille 7 jours"}
            </Button>
            {attenteLaitSelectionnee?.lait && (
              <div className="rounded-md border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900">
                <strong>Lait à écarter</strong> · {attenteLaitSelectionnee.traitement} · remise en vente le{" "}
                {jourAffiche(attenteLaitSelectionnee.lait.remiseVente)}
              </div>
            )}
            {endDate === today && (
              <div className="grid grid-cols-2 gap-3">
                {(["Matin", "Soir"] as const).map((traite) => {
                  const collecte = findCollecte(today, traite)
                  const key = `${today}-${traite}`
                  return (
                    <div key={traite} className="rounded-md border bg-white p-2">
                      <p className="mb-1 text-center text-sm font-medium">{traite}</p>
                      <div className="flex justify-center">
                        <CellSaisie
                          value={collecte ? Number(collecte.quantiteLitres) : null}
                          saving={savingKey === key || fenetreEnChargement}
                          ecarte={collecte?.ecarteAttente}
                          causeAttente={collecte?.causeAttente}
                          affecte={collecte?.lotFromage != null}
                          analysesSaisies={collecte ? aDesAnalyses(collecte) : false}
                          onAnalyses={collecte ? () => setCollecteAnalysee(collecte) : undefined}
                          onRectifier={collecte?.lotFromage ? () => setCollecteRectifiee(collecte) : undefined}
                          onSave={(value) => saveCollecte(today, traite, value)}
                          onIdemHier={() => idemHier(today, traite)}
                        />
                      </div>
                      {collecte?.ecarteAttente && (
                        <p className="mt-1 text-center text-[11px] font-medium text-amber-800">
                          Collecte écartée
                        </p>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </section>
          <div className={`${showMobileGrid ? "overflow-x-auto" : "hidden"} lg:block lg:overflow-x-auto`}>
            <table className="min-w-full text-sm">
              <thead>
                <tr className="border-b">
                  <th className="text-left p-2">Jour</th>
                  {days.map((d) => (
                    <th key={d} className="p-2 text-center">
                      {(libelleJourCivil(d, { weekday: "short", day: "2-digit", month: "2-digit" }) ?? "")}
                    </th>
                  ))}
                  <th className="p-2 text-right">Total</th>
                </tr>
              </thead>
              <tbody>
                {(["Matin", "Soir"] as const).map((traite) => {
                  const total = days.reduce((s, d) => s + Number(findCollecte(d, traite)?.quantiteLitres ?? 0), 0)
                  return (
                    <tr key={traite} className="border-b">
                      <td className="p-2 font-medium">{traite}</td>
                      {days.map((d) => {
                        const c = findCollecte(d, traite)
                        const key = `${d}-${traite}`
                        return (
                          <td key={d} className="p-1 text-center">
                            <CellSaisie
                              value={c ? Number(c.quantiteLitres) : null}
                              saving={savingKey === key || fenetreEnChargement}
                              ecarte={c?.ecarteAttente}
                              causeAttente={c?.causeAttente}
                              affecte={c?.lotFromage != null}
                              analysesSaisies={c ? aDesAnalyses(c) : false}
                              onAnalyses={c ? () => setCollecteAnalysee(c) : undefined}
                              onRectifier={c?.lotFromage ? () => setCollecteRectifiee(c) : undefined}
                              onSave={(v) => saveCollecte(d, traite, v)}
                              onIdemHier={() => idemHier(d, traite)}
                            />
                          </td>
                        )
                      })}
                      <td className="p-2 text-right font-semibold">{formatNombre(total, 2)} L</td>
                    </tr>
                  )
                })}
                <tr className="bg-slate-50">
                  <td className="p-2 font-semibold">Total / jour</td>
                  {days.map((d) => {
                    const total = (["Matin", "Soir"] as const).reduce(
                      (s, t) => s + Number(findCollecte(d, t)?.quantiteLitres ?? 0),
                      0
                    )
                    return (
                      <td key={d} className="p-2 text-center font-semibold">
                        {total > 0 ? `${formatNombre(total, 2)} L` : "—"}
                      </td>
                    )
                  })}
                  <td className="p-2 text-right font-bold text-blue-700">
                    {formatNombre(totalMatin + totalSoir, 2)} L
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          </>
        )}

        {/* Légende */}
        <div className="flex flex-wrap gap-3 text-xs text-slate-600">
          <span className="inline-flex items-center gap-1">
            <span className="inline-block w-3 h-3 bg-amber-100 border border-amber-300 rounded-sm" />
            Lait écarté (temps d’attente vétérinaire ou à la main)
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="inline-block w-3 h-3 bg-emerald-100 border border-emerald-300 rounded-sm" />
            Affecté à un lot fromage
          </span>
        </div>

        {collectesEcartees.length > 0 && (
          <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-medium text-amber-900">Lait exclu sur la période</p>
              <Badge className="border-amber-300 bg-amber-100 text-amber-900">
                {totalEcarte.toLocaleString("fr-FR", { maximumFractionDigits: 2 })} L
              </Badge>
            </div>
            <ul className="mt-2 space-y-2">
              {collectesEcartees.map((collecte) => (
                <li key={collecte.id} className="rounded-md border border-amber-100 bg-white/80 p-2 text-sm">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="font-medium">
                      {jourAffiche(collecte.date)} · {collecte.traite}
                    </span>
                    <span className="font-semibold text-amber-800">
                      {Number(collecte.quantiteLitres).toLocaleString("fr-FR", { maximumFractionDigits: 2 })} L exclus
                    </span>
                  </div>
                  {collecte.causeAttente ? (
                    <p className="mt-1 text-xs text-slate-600">
                      Traitement : <strong>{collecte.causeAttente.traitement}</strong>
                      {collecte.causeAttente.motif ? ` · Motif : ${collecte.causeAttente.motif}` : ""}
                      {" · "}délai lait jusqu&apos;au{" "}
                      <strong>{jourAffiche(collecte.causeAttente.finAttenteLait)} inclus</strong>
                      {collecte.ecarteManuel ? ". Écartée aussi à la main." : ""}
                    </p>
                  ) : (
                    <p className="mt-1 text-xs text-slate-600">Motif : écartement manuel.</p>
                  )}
                  {collecte.lotFromage && (
                    <p className="mt-1 text-xs text-amber-800">
                      Déjà transformé : {collecte.lotFromage.typeFromage} · {collecte.lotFromage.numeroLot}. Vérifiez ce lot dans la cave.
                    </p>
                  )}
                  {(!collecte.causeAttente || collecte.ecarteManuel) && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="mt-2"
                      disabled={!peutEcrire || leveeEnCours !== null}
                      onClick={() => void leverEcartement(collecte)}
                    >
                      {leveeEnCours === collecte.id && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}
                      Lever l’écartement
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
        <TraitesHorsGrille
          collectes={collectes}
          animaux={animaux}
          lots={lots}
          onRectifier={peutEcrire ? setCollecteRectifiee : undefined}
        />
        <BilanLaitResume bilans={bilans} />
        <DialogueAnalysesCollecte
          collecte={collecteAnalysee}
          onFermer={() => setCollecteAnalysee(null)}
          onEnregistre={() => { setCollecteAnalysee(null); reload() }}
        />
        <DialogueVolumeTransforme
          collecte={collecteRectifiee}
          onFermer={() => setCollecteRectifiee(null)}
          onEnregistre={() => { setCollecteRectifiee(null); reload() }}
        />
      </CardContent>
    </Card>
  )
}

/**
 * Traites déjà dans un fromage que la grille ne montre pas : traite « Unique »,
 * animal ou lot sorti du cheptel. Leur volume se corrige aussi.
 */
export function TraitesHorsGrille(props: {
  collectes: Pick<Collecte, "id" | "date" | "traite" | "animalId" | "lotId" | "animal" | "lot" | "quantiteLitres" | "lotFromage">[]
  animaux: { id: number }[]
  lots: { id: number }[]
  onRectifier?: (collecte: Collecte) => void
}) {
  const dansLaGrille = (c: (typeof props.collectes)[number]) => c.traite !== "Unique"
    && (c.animalId != null ? props.animaux.some((a) => a.id === c.animalId) : props.lots.some((l) => l.id === c.lotId))
  const hors = props.collectes.filter((c) => c.lotFromage && !dansLaGrille(c))
  if (!hors.length) return null
  return (
    <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-3">
      <p className="font-medium text-emerald-900">Autres traites de la période, déjà dans un fromage</p>
      <ul className="mt-2 space-y-2">
        {hors.map((c) => (
          <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-emerald-100 bg-white/80 p-2 text-sm">
            <span>
              {jourAffiche(c.date)} · {c.traite} · {c.animal?.nom || c.animal?.identifiant || c.lot?.nom || "animal ou lot non nommé"} ·{" "}
              {formatNombre(Number(c.quantiteLitres), 3)} L dans {c.lotFromage?.numeroLot}
            </span>
            {props.onRectifier && (
              <Button type="button" variant="outline" size="sm" className="min-h-11" onClick={() => props.onRectifier?.(c as Collecte)}>
                Corriger le volume
              </Button>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}

const aDesAnalyses = (c: Collecte) => c.cellulesParMl != null || c.mgGpl != null || c.mpGpl != null

/**
 * D334 — résultats d'analyse d'une traite (numération cellulaire, taux
 * butyreux et protéique). L'onglet Qualité les lit sur la collecte, mais
 * aucun écran ne permettait de les saisir. Un lait déjà transformé garde ses
 * analyses modifiables : seul son volume est protégé.
 */
export function DialogueAnalysesCollecte(props: {
  collecte: Pick<Collecte, "id" | "date" | "traite" | "quantiteLitres" | "cellulesParMl" | "mgGpl" | "mpGpl"> | null
  onFermer: () => void
  onEnregistre: () => void
}) {
  const { toast } = useToast()
  const { collecte } = props
  const [cellules, setCellules] = React.useState("")
  const [tb, setTb] = React.useState("")
  const [tp, setTp] = React.useState("")
  const [envoi, setEnvoi] = React.useState(false)
  const [erreur, setErreur] = React.useState<string | null>(null)
  React.useEffect(() => {
    setCellules(collecte?.cellulesParMl != null ? String(collecte.cellulesParMl) : "")
    setTb(collecte?.mgGpl != null ? versChampNombre(Number(collecte.mgGpl)) : "")
    setTp(collecte?.mpGpl != null ? versChampNombre(Number(collecte.mpGpl)) : "")
    setErreur(null)
  }, [collecte])
  if (!collecte) return null

  const enregistrer = async (e: React.FormEvent) => {
    e.preventDefault()
    const lus = { cellulesParMl: lireNombreSaisi(cellules), mgGpl: lireNombreSaisi(tb), mpGpl: lireNombreSaisi(tp) }
    if (Object.values(lus).some((n) => Number.isNaN(n))) return setErreur("Un des résultats n’est pas un nombre.")
    if (lus.cellulesParMl !== null && (!Number.isInteger(lus.cellulesParMl) || lus.cellulesParMl < 0 || lus.cellulesParMl > 20000)) {
      return setErreur("Cellules : un nombre entier de milliers par mL (ex. 650 pour 650 000), 20 000 au plus.")
    }
    for (const taux of [lus.mgGpl, lus.mpGpl]) {
      if (taux !== null && (taux < 0 || taux > 80)) return setErreur("Taux butyreux et protéique : entre 0 et 80 g/L.")
    }
    setEnvoi(true)
    setErreur(null)
    try {
      const res = await fetch("/api/elevage/collectes-lait", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: collecte.id, ...lus }),
      })
      const json = await res.json().catch(() => null)
      if (!res.ok) return setErreur((typeof json?.error === "string" && json.error) || "Analyses non enregistrées.")
      toast({ title: "Analyses enregistrées" })
      props.onEnregistre()
      signalerFromagesEcartes(json)
    } catch {
      setErreur("Analyses non enregistrées. Vérifiez votre connexion puis réessayez.")
    } finally {
      setEnvoi(false)
    }
  }

  const jour = jourAffiche(collecte.date)
  return (
    <Dialog open onOpenChange={(ouvert) => { if (!ouvert) props.onFermer() }}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Analyses de la traite</DialogTitle>
          <DialogDescription>
            {collecte.traite} du {jour}, {Number(collecte.quantiteLitres).toLocaleString("fr-FR", { maximumFractionDigits: 2 })} L. Laissez vide un résultat non mesuré.
          </DialogDescription>
        </DialogHeader>
        <LienSuiviLot type="lait" id={collecte.id} nom={`de la traite du ${jour}, ${collecte.traite.toLowerCase()}`}>Où est passé ce lait, et blocage</LienSuiviLot>
        <form onChange={() => setErreur(null)} className="space-y-3" onSubmit={enregistrer} noValidate>
          <div className="space-y-1">
            <Label htmlFor="analyse-cellules">Cellules (milliers par mL)</Label>
            <ChampDecimal id="analyse-cellules" value={cellules} onValeur={setCellules} placeholder="ex. 650" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label htmlFor="analyse-tb">Taux butyreux (g/L)</Label>
              <ChampDecimal id="analyse-tb" value={tb} onValeur={setTb} placeholder="ex. 42,6" />
            </div>
            <div className="space-y-1">
              <Label htmlFor="analyse-tp">Taux protéique (g/L)</Label>
              <ChampDecimal id="analyse-tp" value={tp} onValeur={setTp} placeholder="ex. 36,2" />
            </div>
          </div>
          {erreur && <p role="alert" className="text-sm text-red-700">{erreur}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={props.onFermer} disabled={envoi}>Annuler</Button>
            <Button type="submit" disabled={envoi}>{envoi ? "Enregistrement…" : "Enregistrer les analyses"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/**
 * QA-132 : volume d'une traite déjà transformée. Le fromage reçoit la même
 * correction et garde ses ventes ; les deux valeurs restent notées. C'est la
 * seule voie quand la fabrication ne se supprime plus.
 */
export function DialogueVolumeTransforme(props: {
  collecte: Pick<Collecte, "id" | "date" | "traite" | "quantiteLitres" | "lotFromage" | "notes"> | null
  onFermer: () => void
  onEnregistre: () => void
}) {
  const { toast } = useToast()
  const { collecte } = props
  const lot = collecte?.lotFromage ?? null
  const [volume, setVolume] = React.useState("")
  const [envoi, setEnvoi] = React.useState(false)
  const [erreur, setErreur] = React.useState<string | null>(null)
  React.useEffect(() => {
    setVolume(collecte ? versChampNombre(Number(collecte.quantiteLitres)) : "")
    setErreur(null)
  }, [collecte])
  if (!collecte || !lot) return null

  const actuel = Number(collecte.quantiteLitres)
  const enregistrer = async (e: React.FormEvent) => {
    e.preventDefault()
    const n = lireNombreSaisi(volume)
    if (n === null || Number.isNaN(n) || n < 0) return setErreur("Indiquez le volume réel de cette traite, en litres.")
    if (n === actuel) return setErreur("C’est déjà le volume enregistré.")
    setEnvoi(true)
    setErreur(null)
    const envoyer = (confirmerVolumeInhabituel: boolean) => fetch("/api/elevage/collectes-lait", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: collecte.id,
        quantiteLitres: n,
        confirmerVolumeInhabituel,
        rectifierFromage: { quantiteLitres: actuel, volumeLaitUtiliseL: Number(lot.volumeLaitUtiliseL) },
      }),
    })
    try {
      let res = await envoyer(false)
      let json = await res.json().catch(() => null)
      if (res.status === 422 && json?.code === "VOLUME_LAIT_INHABITUEL") {
        if (!(await confirmDialog(json.error, { title: "Volume inhabituel", confirmLabel: "Enregistrer ce volume", variant: "warning" }))) return
        res = await envoyer(true)
        json = await res.json().catch(() => null)
      }
      if (!res.ok) {
        const message = (typeof json?.error === "string" && json.error) || "Volume non corrigé."
        // Les volumes affichés ne sont plus ceux du serveur : la grille se relit.
        if (json?.code === CODE_FICHE_CHANGEE) {
          toast({ variant: "destructive", title: "Volume non corrigé", description: message })
          return props.onEnregistre()
        }
        return setErreur(message)
      }
      const f = json?.fromageRectifie as { numeroLot: string; avant: number; apres: number } | undefined
      toast({ title: "Volume corrigé", description: f && `Lait du fromage ${f.numeroLot} : ${formatNombre(f.apres, 2)} L au lieu de ${formatNombre(f.avant, 2)} L.` })
      props.onEnregistre()
      signalerFromagesEcartes(json)
    } catch {
      setErreur("Connexion interrompue : la correction est peut-être enregistrée. Vous pouvez la renvoyer, elle ne comptera qu’une fois.")
    } finally {
      setEnvoi(false)
    }
  }

  return (
    <Dialog open onOpenChange={(ouvert) => { if (!ouvert) props.onFermer() }}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Corriger le volume de la traite</DialogTitle>
          <DialogDescription>
            {collecte.traite} du {jourAffiche(collecte.date)}. Ce lait est dans le fromage {lot.numeroLot} ({formatNombre(Number(lot.volumeLaitUtiliseL), 2)} L de lait).
          </DialogDescription>
        </DialogHeader>
        <form onChange={() => setErreur(null)} className="space-y-3" onSubmit={enregistrer} noValidate>
          <p className="text-sm text-slate-700">
            Le lait du fromage est corrigé du même écart. Ses ventes, ses pièces et sa cave ne changent pas, et l’ancien volume reste noté.
          </p>
          <p className="text-sm text-slate-700">
            {lot.verrouille
              ? "Ce fromage garde des ventes, même annulées, ou des sorties de cave : sa fabrication ne se supprime plus. La date et le rattachement de la traite restent donc figés."
              : "Si c’est la date ou le choix des traites qui est faux, supprimez la fabrication (onglet Fabrications), puis refaites-la."}
          </p>
          <div className="space-y-1">
            <Label htmlFor="volume-transforme">Volume réel (L)</Label>
            <ChampDecimal id="volume-transforme" value={volume} onValeur={setVolume} />
          </div>
          {collecte.notes && <p className="whitespace-pre-line break-words text-xs text-slate-500">{collecte.notes}</p>}
          {erreur && <p role="alert" className="text-sm text-red-700">{erreur}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={props.onFermer} disabled={envoi}>Annuler</Button>
            <Button type="submit" disabled={envoi}>{envoi ? "Enregistrement…" : "Corriger la traite et le fromage"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function CellSaisie(props: {
  value: number | null
  saving: boolean
  ecarte?: boolean
  causeAttente?: Collecte["causeAttente"]
  affecte?: boolean
  /** Des résultats d'analyse sont déjà saisis sur cette collecte. */
  analysesSaisies?: boolean
  /** Ouvre la saisie des analyses ; absent tant qu'aucune traite n'existe. */
  onAnalyses?: () => void
  /** Corrige le volume d'une traite déjà transformée, avec celui de son fromage. */
  onRectifier?: () => void
  onSave: (v: number) => void
  onIdemHier: () => void
}) {
  const peutEcrire = usePeutEcrire()
  const [v, setV] = React.useState<string>(props.value != null ? String(props.value) : "")
  React.useEffect(() => {
    setV(props.value != null ? String(props.value) : "")
  }, [props.value])
  const bg = props.ecarte ? "bg-amber-50" : props.affecte ? "bg-emerald-50" : ""
  return (
    <div
      className={`relative inline-flex flex-col items-center gap-0.5 p-1 rounded ${bg}`}
      title={
        props.ecarte
          ? (props.causeAttente
              ? `Lait exclu : ${props.causeAttente.traitement}, délai jusqu'au ${jourAffiche(props.causeAttente.finAttenteLait)} inclus`
              : "Lait exclu manuellement")
            + (props.affecte ? ". Ce lait est déjà dans un fromage." : "")
          : props.affecte
            ? 'Lait déjà dans un fromage. « Corriger le volume » rectifie la traite et le fromage ensemble.'
            : undefined
      }
    >
      <ChampNombre brut
        step="any"
        min="0"
        value={v}
        disabled={!peutEcrire || props.saving || props.affecte}
        onChange={(e) => setV(e.target.value)}
        onBlur={() => {
          const n = lireNombreSaisi(v)
          // Cellule vidée ou illisible : rien n'est effacé, elle reprend la
          // traite enregistrée (elle restait vide alors que le total la comptait, D152).
          if (n === null || Number.isNaN(n)) {
            setV(versChampNombre(props.value))
            return
          }
          if (n !== props.value) props.onSave(n)
        }}
        className="h-11 w-20 touch-manipulation rounded border border-slate-300 text-center text-base sm:w-16 sm:text-sm"
        placeholder="—"
      />
      {props.value == null && peutEcrire && (
        <button
          type="button"
          // Fermé comme le champ pendant le chargement de la fenêtre : la case
          // paraît vide alors qu'une traite existe peut-être déjà pour ce jour.
          disabled={props.saving}
          onClick={props.onIdemHier}
          title="Recopier la valeur d'hier"
          className="inline-flex min-h-11 touch-manipulation items-center gap-1 px-2 text-xs text-slate-600 hover:text-slate-800"
        >
          <Copy className="inline h-2.5 w-2.5" /> hier
        </button>
      )}
      {props.value != null && props.onAnalyses && (
        <button
          type="button"
          onClick={props.onAnalyses}
          className="inline-flex min-h-11 touch-manipulation items-center px-2 text-xs text-slate-600 underline-offset-2 hover:text-slate-800 hover:underline"
        >
          {props.analysesSaisies ? "Analyses ✓" : "Analyses"}
        </button>
      )}
      {props.onRectifier && peutEcrire && (
        <button
          type="button"
          onClick={props.onRectifier}
          disabled={props.saving}
          className="inline-flex min-h-11 touch-manipulation items-center px-2 text-xs text-slate-600 underline-offset-2 hover:text-slate-800 hover:underline"
        >
          Corriger le volume
        </button>
      )}
    </div>
  )
}

// ============================================================
// Vue Fabrications
// ============================================================

function FabricationsView({ anneeEntete }: { anneeEntete?: number }) {
  const peutEcrire = usePeutEcrire()
  const { toast } = useToast()
  const [lots, setLots] = React.useState<LotFromage[]>([])
  const [loading, setLoading] = React.useState(true)
  const [openCreate, setOpenCreate] = React.useState(false)
  const { annee: year, setAnnee: setYear, annees } = useAnneeSousOnglet(anneeEntete, 6)
  // Correction des ingrédients imprimés sur l'étiquette d'un lot existant.
  const [lotIngredients, setLotIngredients] = React.useState<LotFromage | null>(null)
  const [ingredientsSaisis, setIngredientsSaisis] = React.useState("")
  const [ingredientsEnCours, setIngredientsEnCours] = React.useState(false)
  const enregistrerIngredients = async () => {
    if (!lotIngredients) return
    setIngredientsEnCours(true)
    try {
      const res = await fetch(`/api/elevage/lots-fromage/${lotIngredients.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ingredients: ingredientsSaisis.trim() || null }),
      })
      if (!res.ok) {
        const j = await res.json().catch(() => null)
        toast({ variant: "destructive", title: "Ingrédients non enregistrés", description: j?.error })
        return
      }
      setLotIngredients(null)
      reload()
    } finally {
      setIngredientsEnCours(false)
    }
  }

  const [nonCharge, setNonCharge] = React.useState(false)

  const reload = React.useCallback(() => {
    setLoading(true)
    fetch(`/api/elevage/lots-fromage?year=${year}`)
      .then((r) => { exigerReponse(r); return r.json() })
      .then(({ data }) => { setLots(data || []); setNonCharge(false) })
      .catch(() => { setLots([]); setNonCharge(true) })
      .finally(() => setLoading(false))
  }, [year])

  React.useEffect(() => {
    reload()
  }, [reload])

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div>
            <CardTitle className="flex items-center gap-2">
              <FileText className="h-5 w-5 text-amber-600" />
              Fabrications de fromage
            </CardTitle>
            <CardDescription>
              Numérotation auto L-AAAA-Www-NN. La création affecte les collectes sélectionnées au lot et préserve la traçabilité animal → lot → vente.
            </CardDescription>
          </div>
          <div className="flex items-end gap-2">
            <select
              aria-label="Année des fabrications"
              className="h-9 rounded-md border border-slate-300 px-2 bg-white"
              value={year}
              onChange={(e) => setYear(parseInt(e.target.value))}
            >
              {annees.map((a) => <option key={a} value={a}>{a}</option>)}
            </select>
            <Button onClick={() => setOpenCreate(true)}>
              <Plus className="h-4 w-4 mr-2" />
              Nouveau lot
            </Button>
          </div>
        </div>
      </CardHeader>
      <CardContent>
        {loading ? (
          <div className="text-sm text-slate-500">Chargement…</div>
        ) : lots.length === 0 ? (
          <div className="text-sm text-slate-500 bg-slate-50 p-4 rounded">{nonCharge ? LISTE_NON_CHARGEE : `Aucune fabrication enregistrée pour ${year}.`}</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead className="border-b">
                <tr>
                  <th className="p-2 text-left">N° Lot</th>
                  <th className="p-2 text-left">Date</th>
                  <th className="p-2 text-left">Type</th>
                  <th className="p-2 text-right">Volume</th>
                  <th className="p-2 text-right">Pièces</th>
                  <th className="p-2 text-right">Poids total</th>
                  <th className="p-2 text-center">Traitement</th>
                  <th className="p-2 text-center">Bio</th>
                  <th className="p-2 text-center">Date limite</th>
                  <th className="p-2"></th>
                </tr>
              </thead>
              <tbody>
                {lots.map((l) => (
                  <tr key={l.id} className="border-b hover:bg-slate-50">
                    <td className="p-2 font-mono">
                      {l.numeroLot}
                      <span className="block font-sans"><LienSuiviLot type="fromage" id={l.id} nom={l.numeroLot} /></span>
                      {litresEcartes(l) > 0 && (
                        <span className="mt-0.5 block font-sans text-xs text-amber-700">
                          Contient du lait écarté ({litresEcartes(l).toLocaleString("fr-FR", { maximumFractionDigits: 2 })} L)
                        </span>
                      )}
                      {l.notes && <span className="mt-0.5 block max-w-xs whitespace-pre-line break-words font-sans text-xs text-slate-500">{l.notes}</span>}
                    </td>
                    <td className="p-2">{libelleJourCivil(l.dateFabrication, { day: "2-digit", month: "2-digit", year: "numeric" }) ?? "—"}</td>
                    <td className="p-2">{l.typeFromage}</td>
                    <td className="p-2 text-right">{Number(l.volumeLaitUtiliseL).toLocaleString("fr-FR", { maximumFractionDigits: 2 })} L</td>
                    <td className="p-2 text-right">{l.nbPieces}</td>
                    <td className="p-2 text-right">{formatNombre(Number(l.poidsTotalKg), 3)} kg</td>
                    <td className="p-2 text-center">
                      <Badge variant="outline" className="text-xs">{l.traitementThermique}</Badge>
                    </td>
                    <td className="p-2 text-center">
                      {l.statutBioSnapshot && (
                        <Badge className={l.statutBioSnapshot === "AB" ? "bg-green-100 text-green-800" : "bg-amber-100 text-amber-800"}>
                          {l.statutBioSnapshot}
                        </Badge>
                      )}
                    </td>
                    <td className="p-2 text-center text-xs">{libelleDateLimite(l) ?? "—"}</td>
                    <td className="p-2 text-right">
                      <a
                        href={urlApercu(
                          `/api/elevage/lots-fromage/${l.id}/etiquette`,
                          `Étiquette du lot ${l.numeroLot}`,
                        )}
                        target="_blank"
                        rel="noreferrer"
                      >
                        <Button variant="ghost" size="sm" title="Étiquette PDF — affichée avant impression">
                          <FileText className="h-4 w-4" />
                        </Button>
                      </a>
                      <Button
                        variant="ghost"
                        size="sm"
                        title="Modifier les ingrédients de l'étiquette"
                        aria-label={`Modifier les ingrédients du lot ${l.numeroLot}`}
                        onClick={() => {
                          setLotIngredients(l)
                          setIngredientsSaisis(l.ingredients ?? "")
                        }}
                      >
                        <Pencil className="h-4 w-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        title="Supprimer"
                        disabled={!peutEcrire}
                        onClick={async () => {
                          if (!(await confirmDialog(`Supprimer ${l.numeroLot} ?`))) return
                          const res = await fetch(`/api/elevage/lots-fromage?id=${l.id}`, { method: "DELETE" })
                          if (res.ok) reload()
                          else {
                            const j = await res.json()
                            toast({ variant: "destructive", title: "Refusé", description: j.error })
                          }
                        }}
                      >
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
      <DialogCreationLot
        open={openCreate}
        onOpenChange={setOpenCreate}
        onCreated={(anneeFabrication) => {
          // Une fabrication datée d'une autre année (ressaisie d'historique)
          // s'affiche là où elle vient d'être créée, pas dans l'année courante.
          if (anneeFabrication !== year) setYear(anneeFabrication)
          else reload()
        }}
      />
      <Dialog open={lotIngredients !== null} onOpenChange={(ouvert) => { if (!ouvert) setLotIngredients(null) }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Ingrédients du lot {lotIngredients?.numeroLot}</DialogTitle>
            <DialogDescription>
              Imprimés tels quels sur l’étiquette, après « LAIT … ». Laissez vide si le lait est le seul ingrédient.
            </DialogDescription>
          </DialogHeader>
          <div>
            <Label htmlFor="lot-ingredients-correction">Ingrédients après le lait</Label>
            <Input
              id="lot-ingredients-correction"
              maxLength={300}
              value={ingredientsSaisis}
              onChange={(e) => setIngredientsSaisis(e.target.value)}
              placeholder="Par exemple : sel, jus de citron"
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setLotIngredients(null)}>Annuler</Button>
            <Button onClick={enregistrerIngredients} disabled={ingredientsEnCours}>Enregistrer</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  )
}

export function DialogCreationLot(props: { open: boolean; onOpenChange: (b: boolean) => void; onCreated: (anneeFabrication: number) => void }) {
  const { toast } = useToast()
  const [collectesDispo, setCollectesDispo] = React.useState<Collecte[]>([])
  const [collectesNonLues, setCollectesNonLues] = React.useState(false)
  const [essaiCollectes, setEssaiCollectes] = React.useState(0)
  const [selection, setSelection] = React.useState<Set<string>>(new Set())
  const [form, setForm] = React.useState({
    dateFabrication: todayIso(),
    typeFromage: "Tomme",
    // Signalement 2026-09-29 (éleveur caprin) : « saisir 7 produit 17 ». L'état
    // était un nombre reconverti à chaque frappe (`parseInt(...) || 1`) : le
    // champ ne pouvait jamais être vidé, le 1 par défaut restait devant la
    // saisie. Le formulaire garde la saisie brute (chaîne) et ne la convertit
    // qu'à l'envoi — même règle que les autres champs numériques du module.
    nbPieces: "1",
    poidsTotalKg: "1",
    // Date limite : sa nature (DLC d'un frais, DLUO d'un affiné) est déclarée,
    // sans valeur par défaut (revue du 2026-12-19 : seule la DLUO existait).
    dateLimite: "",
    typeDateLimite: "" as TypeDateLimite | "",
    traitementThermique: "cru",
    statutBioSnapshot: "",
    // Prérempli avec la recette la plus courante ; à corriger selon la fabrication.
    ingredients: INGREDIENTS_FROMAGE_DEFAUT as string,
    allergenes: "",
    numeroAgrement: "",
    notes: "",
  })
  const [saving, setSaving] = React.useState(false)

  // Signalement 2026-09-27 : un éleveur ressaisissant son historique 2025 ne
  // pouvait « pas saisir la fabrication de fromages » — la fenêtre des
  // collectes proposées partait d'AUJOURD'HUI (60 j), et le bouton « Créer le
  // lot » reste muet tant qu'aucune collecte n'est cochée. La fenêtre suit
  // désormais la date de fabrication saisie : les 60 jours qui la précèdent.
  const dateFabricationValide = /^\d{4}-\d{2}-\d{2}$/.test(form.dateFabrication)
  const fenetreDebut = dateFabricationValide ? addDaysIso(form.dateFabrication, -FENETRE_COLLECTES_JOURS) : null
  const erreurDateLimite = erreurSaisieDateLimite(form.typeDateLimite, form.dateLimite, dateFabricationValide ? form.dateFabrication : null)
  React.useEffect(() => {
    if (!props.open || !fenetreDebut) return
    let annule = false
    // Les collectes de l'ancienne fenêtre ne restent pas cochables pendant la lecture.
    setCollectesDispo([])
    setCollectesNonLues(false)
    lireJson<{ data?: Collecte[] }>(`/api/elevage/collectes-lait?from=${fenetreDebut}&to=${form.dateFabrication}`)
      .then(({ data }) => {
        if (annule) return
        const dispo = (data || []).filter((c: Collecte) => !c.lotFromageId && !c.ecarteAttente)
        setCollectesDispo(dispo)
        // Une collecte cochée qui sort de la fenêtre, ou bloquée, n'est plus comptée.
        setSelection((prev) => new Set(dispo.filter((c: Collecte) => prev.has(c.id) && !traiteBloquee(c, form.dateFabrication)).map((c: Collecte) => c.id)))
      })
      // « Aucune collecte » ferait fabriquer sans lait : une lecture ratée se dit.
      .catch(() => { if (!annule) setCollectesNonLues(true) })
    return () => {
      annule = true
    }
  }, [props.open, fenetreDebut, form.dateFabrication, essaiCollectes])

  const volumeSelection = collectesDispo
    .filter((c) => selection.has(c.id))
    .reduce((s, c) => s + Number(c.quantiteLitres), 0)
  // Fabrication sans collecte saisie (reprise d'un historique, lait acheté) : la
  // route l'admet avec un volume déclaré, mais l'écran exigeait une collecte
  // cochée. Sans traite saisie, aucun lot n'entrait en cave et aucune vente de
  // fromage n'était possible.
  const [volumeSansCollecte, setVolumeSansCollecte] = React.useState("")
  const volumeDeclare = lireNombreSaisi(volumeSansCollecte)
  const volumeFabrication = selection.size > 0 ? volumeSelection : volumeDeclare !== null && volumeDeclare > 0 ? volumeDeclare : 0

  const submit = async () => {
    const dates = champsDateLimite(form.typeDateLimite, form.dateLimite)
    if (erreurDateLimite || !dates) return
    // Même trou que la cave (FB-KY5BSB) : la limite du champ n'arrête rien ici.
    if (form.dateFabrication > todayLocalISO()) { toast({ variant: "destructive", title: "Date à corriger", description: MESSAGE_FABRICATION_FUTURE }); return }
    // Ces champs sont hors formulaire : rien d'autre ne les vérifie. Zéro pièce en
    // créait une en cave, un poids négatif devenait 0 kg (revue du 2026-12-27).
    const nbPieces = lireNombreSaisi(form.nbPieces)
    const poidsTotalKg = lireNombreSaisi(form.poidsTotalKg)
    const refus = nbPieces === null || !Number.isInteger(nbPieces) || nbPieces < 1
      ? { title: "Nombre de pièces à corriger", description: "Une fabrication compte au moins 1 pièce, en nombre entier." }
      : poidsTotalKg !== null && !(poidsTotalKg >= 0)
        ? { title: "Poids total à corriger", description: "Indiquez le poids total du lot en kg, par exemple 0,8." }
        : selection.size === 0 && volumeDeclare !== null && !(volumeDeclare > 0)
          ? { title: "Volume de lait à corriger", description: "Indiquez le volume transformé en litres, par exemple 8." }
          : null
    if (refus) { toast({ variant: "destructive", ...refus }); return }
    setSaving(true)
    try {
      // Bilan matière du lait (2026-11-03) : du lait déjà vendu ou livré sur
      // 7 jours demande confirmation avant d'être aussi transformé.
      const envoi = await envoyerAvecConfirmationLait((confirmer) => fetch("/api/elevage/lots-fromage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          dateFabrication: form.dateFabrication,
          typeFromage: form.typeFromage,
          volumeLaitUtiliseL: volumeFabrication,
          nbPieces,
          poidsTotalKg: poidsTotalKg ?? 0,
          ...dates,
          traitementThermique: form.traitementThermique,
          statutBioSnapshot: form.statutBioSnapshot || null,
          ingredients: form.ingredients.trim() || null,
          allergenes: form.allergenes || null,
          numeroAgrement: form.numeroAgrement || null,
          notes: form.notes || null,
          collecteIds: Array.from(selection),
          ...(confirmer ? { confirmerLaitIndisponible: true } : {}),
        }),
      }))
      if (!envoi) return
      const { res, json } = envoi
      if (!res.ok) {
        toast({ variant: "destructive", title: "Erreur", description: json.error || "Échec" })
      } else {
        toast({ title: "Lot créé", description: String(json.data?.numeroLot ?? "") })
        // La date limite et sa nature ne repartent pas sur le lot suivant : un
        // affiné après un frais garderait sinon « DLC » sans qu'on le voie.
        setForm((f) => ({ ...f, dateLimite: "", typeDateLimite: "" }))
        props.onOpenChange(false)
        props.onCreated(parseInt(form.dateFabrication.slice(0, 4), 10) || new Date().getFullYear())
      }
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Nouvelle fabrication</DialogTitle>
          <DialogDescription>
            Sélectionnez les collectes à affecter au lot. Le volume utilisé sera la somme des collectes sélectionnées.
          </DialogDescription>
        </DialogHeader>

        <div className="grid md:grid-cols-2 gap-3">
          <div>
            <Label htmlFor="lot-date-fabrication">Date de fabrication</Label>
            <Input id="lot-date-fabrication" type="date" required max={todayLocalISO()} value={form.dateFabrication} onChange={(e) => setForm({ ...form, dateFabrication: e.target.value })} />
          </div>
          <div>
            <Label>Type de fromage</Label>
            <Input value={form.typeFromage} onChange={(e) => setForm({ ...form, typeFromage: e.target.value })} placeholder="Tomme, Crottin..." />
          </div>
          <div>
            <Label>Nombre de pièces</Label>
            <ChampNombre entier min="1" step="1" inputMode="numeric" value={form.nbPieces} onChange={(e) => setForm({ ...form, nbPieces: e.target.value })} />
          </div>
          <div>
            <Label>Poids total (kg)</Label>
            <ChampNombre step="0.01" min="0" inputMode="decimal" value={form.poidsTotalKg} onChange={(e) => setForm({ ...form, poidsTotalKg: e.target.value })} />
          </div>
          <ChampDateLimiteFromage
            id="lot-date-limite"
            type={form.typeDateLimite}
            jour={form.dateLimite}
            jourFabrication={dateFabricationValide ? form.dateFabrication : null}
            onType={(typeDateLimite) => setForm({ ...form, typeDateLimite })}
            onJour={(dateLimite) => setForm({ ...form, dateLimite })}
          />
          <div>
            <Label>Traitement thermique</Label>
            <select className="block h-10 w-full rounded-md border border-slate-300 px-2 bg-white" value={form.traitementThermique} onChange={(e) => setForm({ ...form, traitementThermique: e.target.value })}>
              <option value="cru">au lait cru</option>
              <option value="thermise">au lait thermisé</option>
              <option value="pasteurise">au lait pasteurisé</option>
            </select>
          </div>
          <div>
            <Label>Statut Bio</Label>
            <select className="block h-10 w-full rounded-md border border-slate-300 px-2 bg-white" value={form.statutBioSnapshot} onChange={(e) => setForm({ ...form, statutBioSnapshot: e.target.value })}>
              <option value="">— Non renseigné —</option>
              <option value="AB">AB</option>
              <option value="C1">C1</option>
              <option value="C2">C2</option>
              <option value="C3">C3</option>
              <option value="Conventionnel">Conventionnel</option>
            </select>
          </div>
          <div>
            <Label>N° agrément sanitaire</Label>
            <Input value={form.numeroAgrement} onChange={(e) => setForm({ ...form, numeroAgrement: e.target.value })} placeholder="CE FR XX-XXX-XXX (optionnel)" />
          </div>
          <div className="md:col-span-2">
            <Label htmlFor="lot-ingredients">Ingrédients après le lait</Label>
            <Input id="lot-ingredients" maxLength={300} value={form.ingredients} onChange={(e) => setForm({ ...form, ingredients: e.target.value })} />
            <p className="mt-1 text-xs text-muted-foreground">Imprimés tels quels sur l’étiquette, après « LAIT … ». Laissez vide si le lait est le seul ingrédient.</p>
          </div>
          <div className="md:col-span-2">
            <Label>Allergènes additionnels</Label>
            <Input value={form.allergenes} onChange={(e) => setForm({ ...form, allergenes: e.target.value })} placeholder="(le lait est déjà mentionné par défaut)" />
          </div>
        </div>

        {selection.size === 0 && (
          <div className="mt-4 space-y-1">
            <Label htmlFor="volume-sans-collecte">Volume de lait utilisé, sans collecte saisie (L)</Label>
            <ChampNombre
              id="volume-sans-collecte"
              min={0}
              step="any"
              value={volumeSansCollecte}
              onChange={(e) => setVolumeSansCollecte(e.target.value)}
              placeholder="ex. 40"
            />
            <p className="text-xs text-muted-foreground">
              À renseigner seulement si les traites de ce lait ne sont pas saisies (reprise d’un historique, lait acheté). Sinon cochez les collectes ci-dessous : leur volume est repris.
            </p>
          </div>
        )}

        <div className="mt-4">
          <div className="flex items-center justify-between mb-2">
            <Label>Collectes disponibles ({collectesDispo.filter((c) => !traiteBloquee(c, form.dateFabrication)).length})</Label>
            <span className="text-sm font-semibold text-blue-700">
              Volume sélection : {formatNombre(volumeSelection, 2)} L
            </span>
          </div>
          <div className="max-h-64 overflow-y-auto border rounded">
            {collectesNonLues ? (
              <EchecChargement message="Les collectes de lait n’ont pas pu être chargées." onReessayer={() => setEssaiCollectes((n) => n + 1)} />
            ) : collectesDispo.length === 0 ? (
              <div className="p-4 text-sm text-slate-500">
                Aucune collecte disponible dans les {FENETRE_COLLECTES_JOURS} jours précédant le{" "}
                {dateFabricationValide ? jourAffiche(form.dateFabrication) : "date de fabrication"}
                {" "}: toutes affectées ou écartées, ou aucune collecte saisie sur cette période. Changez la date de fabrication
                pour retrouver les collectes d’une autre période.
              </div>
            ) : (
              <table className="w-full text-xs">
                <tbody>
                  {collectesDispo.map((c) => {
                    const bloquee = traiteBloquee(c, form.dateFabrication)
                    return (
                    <tr key={c.id} className={`border-b ${bloquee ? "text-slate-600" : "hover:bg-slate-50"}`}>
                      <td className="p-2">
                        <input
                          type="checkbox"
                          disabled={bloquee}
                          aria-describedby={bloquee ? `traite-bloquee-${c.id}` : undefined}
                          aria-label={`Utiliser la collecte du ${jourAffiche(c.date)}, ${c.traite}, ${formatNombre(Number(c.quantiteLitres), 3)} L`}
                          checked={selection.has(c.id)}
                          onChange={(e) => {
                            const next = new Set(selection)
                            if (e.target.checked) next.add(c.id)
                            else next.delete(c.id)
                            setSelection(next)
                          }}
                        />
                      </td>
                      <td className="p-2">{jourAffiche(c.date)}</td>
                      <td className="p-2">{c.traite}</td>
                      <td className="p-2">
                        {c.animal ? c.animal.nom || c.animal.identifiant : c.lot ? c.lot.nom || `Lot #${c.lot.id}` : "—"}
                        {bloquee && (
                          <span id={`traite-bloquee-${c.id}`} className="block text-red-700">
                            Bloquée depuis le {jourAffiche(c.blocage!.date)} : {c.blocage!.motif}
                          </span>
                        )}
                      </td>
                      <td className="p-2 text-right font-semibold">{formatNombre(Number(c.quantiteLitres), 3)} L</td>
                    </tr>
                    )
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => props.onOpenChange(false)}>Annuler</Button>
          <Button onClick={submit} disabled={saving || volumeFabrication === 0 || !!erreurDateLimite}>
            {saving ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Plus className="h-4 w-4 mr-2" />}
            Créer le lot
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// ============================================================
// Vue Lactation
// ============================================================

function LactationView() {
  const { toast } = useToast()
  const peutEcrire = usePeutEcrire()
  const [animaux, setAnimaux] = React.useState<Animal[]>([])
  const [selectedId, setSelectedId] = React.useState<number | null>(null)
  const [data, setData] = React.useState<{
    dim: number | null
    origineLactation: OrigineLactation
    dimEstime: boolean
    courbe: { dim: number; date: string; volume: number; moyenne7j: number }[]
    moyenne7j?: number | null
    joursMesures?: number
    lactationLongue?: boolean
    suggererTarissement?: boolean
  } | null>(null)
  const [savingLL, setSavingLL] = React.useState(false)
  const [animauxNonLus, setAnimauxNonLus] = React.useState(false)
  const [lactationNonLue, setLactationNonLue] = React.useState(false)

  const lireAnimaux = React.useCallback(() => {
    setAnimauxNonLus(false)
    lireJson<{ data?: Animal[] }>("/api/elevage/animaux?statut=actif")
      .then(({ data }) => {
        // Ticket cmsog9reb — même filtre que la vue Collecte : seules les
        // femelles d'espèces laitières sont proposées (pas de chien/chat/NAC).
        const { animaux: list } = listerCiblesCollecteLait<Animal, Lot>(data || [], null)
        setAnimaux(list)
        if (list.length > 0) setSelectedId(list[0].id)
      })
      .catch(() => setAnimauxNonLus(true))
  }, [])
  React.useEffect(lireAnimaux, [lireAnimaux])

  // Lactation de l'animal affiché. Au changement d'animal, la fiche de
  // l'ancien est retirée aussitôt : « Lactation longue » envoyait sinon
  // l'inverse du drapeau de l'animal précédent à l'animal choisi (D202).
  const { recharger: reloadLactation } = useLecture<NonNullable<typeof data>>(
    selectedId == null ? null : `lactation:${selectedId}`,
    (signal) => lireJson(`/api/elevage/lactation?animalId=${selectedId}`, signal),
    (reponse) => {
      setLactationNonLue(reponse.etat === "erreur")
      if (reponse.etat === "pret") setData(reponse.donnees)
      else if (reponse.etat === "erreur" || !reponse.rafraichissement) setData(null)
    },
  )

  const toggleLactationLongue = async () => {
    if (selectedId == null || data == null) return
    setSavingLL(true)
    try {
      const reponse = await fetch(`/api/elevage/animaux/${selectedId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lactationLongue: !data.lactationLongue }),
      })
      if (!reponse.ok) throw new Error((await reponse.json().catch(() => null))?.error)
      void reloadLactation()
    } catch (erreur) {
      toast({ variant: "destructive", title: "Lactation longue non enregistrée", description: (erreur instanceof Error && erreur.message) || "Vérifiez votre connexion, puis réessayez." })
    } finally {
      setSavingLL(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <LineChart className="h-5 w-5 text-purple-600" />
          Courbe de lactation 305 j
        </CardTitle>
        <CardDescription>
          {data?.origineLactation === "mise_bas" && data.dimEstime === false
            ? "DIM = jours depuis la dernière mise-bas. Suggestion de tarissement hors lactation longue : au-delà de 270 jours, ou après 60 jours si la production récente mesurée est inférieure à 0,5 L/j (au moins 3 jours mesurés)."
            : data?.origineLactation === "premiere_collecte" && data.dimEstime
              ? "Courbe estimée à partir des collectes disponibles dans les 305 derniers jours. Le début réel de lactation est inconnu ; aucune suggestion de tarissement."
              : "Le début de lactation est inconnu. Une mise-bas ou des collectes sont nécessaires pour situer la courbe."}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div>
          <Label className="text-xs">Animal</Label>
          <select
            className="block h-9 w-full max-w-sm rounded-md border border-slate-300 px-2 bg-white"
            value={selectedId ?? ""}
            onChange={(e) => setSelectedId(parseInt(e.target.value, 10) || null)}
          >
            {animaux.map((a) => (
              <option key={a.id} value={a.id}>
                {a.nom || a.identifiant || `Animal #${a.id}`}{a.nom && a.identifiant ? ` (${a.identifiant})` : ""} · {a.especeAnimale?.nom || "Espèce non renseignée"}
              </option>
            ))}
          </select>
        </div>
        {animauxNonLus && <EchecChargement message="Les animaux n’ont pas pu être chargés." onReessayer={lireAnimaux} />}
        {lactationNonLue && <EchecChargement message="La courbe de lactation n’a pas pu être chargée." onReessayer={() => void reloadLactation()} />}

        {data && (
          <>
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <Badge variant="outline">
                {data.origineLactation === "mise_bas" && data.dimEstime === false
                  ? `DIM : ${data.dim ?? "—"} j`
                  : data.origineLactation === "premiere_collecte" && data.dimEstime
                    ? `Âge estimé : ${data.dim ?? "—"} j depuis la première collecte disponible`
                    : "Âge de lactation inconnu"}
              </Badge>
              <Badge variant="outline">
                {data.moyenne7j != null
                  ? `Moyenne des ${data.joursMesures ?? 7} derniers jours mesurés : ${formatNombre(data.moyenne7j, 2)} L/j`
                  : "Moyenne récente : pas assez de traites individuelles"}
              </Badge>
              {data.origineLactation === "mise_bas" && data.dimEstime === false && data.suggererTarissement && (
                <Badge className="bg-amber-100 text-amber-800">⚠ Tarissement à envisager</Badge>
              )}
              {data.lactationLongue && (
                <Badge className="bg-violet-100 text-violet-800">Lactation longue</Badge>
              )}
              <Button
                variant="outline"
                size="sm"
                onClick={toggleLactationLongue}
                disabled={!peutEcrire || savingLL}
                className="ml-auto text-xs"
              >
                {savingLL ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : data.lactationLongue ? (
                  "Repasser en lactation normale"
                ) : (
                  "Marquer en lactation longue"
                )}
              </Button>
            </div>
            <SparkLactation points={data.courbe} />
          </>
        )}
      </CardContent>
    </Card>
  )
}

function SparkLactation(props: { points: { dim: number; volume: number; moyenne7j: number }[] }) {
  if (!props.points || props.points.length === 0) {
    return <div className="text-sm text-slate-500">Pas encore de données de collecte pour cet animal.</div>
  }
  const w = 720
  const h = 200
  const padX = 40
  const padY = 20
  const xs = props.points
  const maxV = Math.max(...xs.map((p) => p.volume), ...xs.map((p) => p.moyenne7j), 1)
  const x = (dim: number) => padX + ((dim / 305) * (w - 2 * padX))
  const y = (v: number) => h - padY - ((v / maxV) * (h - 2 * padY))

  const polyVol = xs.map((p) => `${x(p.dim)},${y(p.volume)}`).join(" ")
  const polyAvg = xs.map((p) => `${x(p.dim)},${y(p.moyenne7j)}`).join(" ")

  return (
    <div className="overflow-x-auto">
      <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-auto" style={{ maxWidth: w }}>
        {/* Grille horizontale */}
        {[0, 0.25, 0.5, 0.75, 1].map((r) => (
          <line key={r} x1={padX} y1={padY + r * (h - 2 * padY)} x2={w - padX} y2={padY + r * (h - 2 * padY)} stroke="#e2e8f0" strokeWidth="1" />
        ))}
        {/* Repère 100, 200, 305 DIM */}
        {[0, 100, 200, 305].map((d) => (
          <g key={d}>
            <line x1={x(d)} y1={padY} x2={x(d)} y2={h - padY} stroke="#e2e8f0" strokeWidth="0.5" />
            <text x={x(d)} y={h - 4} fontSize="9" textAnchor="middle" fill="#64748b">{d}j</text>
          </g>
        ))}
        {/* Polyline volume jour */}
        <polyline points={polyVol} fill="none" stroke="#94a3b8" strokeWidth="1" opacity="0.6" />
        {/* Moyenne 7j */}
        <polyline points={polyAvg} fill="none" stroke="#7c3aed" strokeWidth="2" />
        {/* Axe Y */}
        <text x={4} y={padY + 4} fontSize="9" fill="#64748b">{formatNombre(maxV, 1)} L</text>
        <text x={4} y={h - padY} fontSize="9" fill="#64748b">0</text>
      </svg>
      <div className="text-xs text-slate-500 mt-1">
        Volume journalier (gris) — Moyenne mobile 7 j (violet)
      </div>
    </div>
  )
}
