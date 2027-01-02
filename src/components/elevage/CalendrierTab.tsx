"use client"

/**
 * Onglet Calendrier Elevage - Vue hebdomadaire des taches
 * Pattern inspire du CalendrierTab potager
 */

import { ListeRepliable } from "@/components/ui/liste-repliable"
import { useSaisieDelaisAttente } from "@/components/elevage/SaisieDelaisAttente"
import { refusValidationSoin } from "@/lib/elevage/vue-soin"
import { dateRealisationPourFait } from '@/lib/elevage/date-realisation'
import * as React from "react"
import { useDerniereDemande } from "@/hooks/use-derniere-demande"
import { useSearchParams } from "next/navigation"
import {
  Stethoscope,
  Egg,
  Package,
  ChevronLeft,
  ChevronRight,
  Check,
  AlertTriangle,
  TrendingUp,
  Info,
  CalendarClock,
} from "lucide-react"

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip"
import {
  CONSEQUENCE_REOUVERTURE,
  CONSEQUENCE_REOUVERTURE_INJECTION,
  DialogueAnnulationSoin,
  type DemandeAnnulationSoin,
  type RequeteAnnulationSoin,
} from "./DialogueAnnulationSoin"
import { useToast } from "@/hooks/use-toast"
import { updateDashboardSearchParams } from "@/lib/dashboard-navigation"
import { useFiliereSelection, capacitesSelection } from "@/lib/elevage/filiere-context"
import { formatRemisesEnVente } from "@/lib/elevage/remise-vente-label"
import { SoinDetailDialog } from "@/components/elevage/SoinDetailDialog"
import { libelleTypeSoin } from "@/lib/elevage/types-soin"
import { LigneRegistre } from "@/components/accueil/LigneRegistre"
import { PastilleEtat } from "@/components/accueil/PastilleEtat"
import { etatEcheance } from "@/lib/accueil/elevage"
import type { EcheanceElevage } from "@/lib/elevage/agenda.server"
import type { EcheanceATraiter } from "@/lib/elevage/echeances-administratives"
import { TraiterEcheanceDialog } from "@/components/elevage/TraiterEcheanceDialog"
import { libelleDatePrevue, libelleRetard } from "@/lib/accueil/etat-tache"
import { jourCivilStocke, jourLocalISO, jourAffiche } from "@/lib/jour-civil"
import { formatNombre } from "@/lib/format-utils"

// ============================================================
// Types
// ============================================================

interface SoinTask {
  id: number
  version?: number
  /** Empreinte d'une injection de protocole (`vueInjection`). */
  vu?: string
  injectionId?: string | null
  numeroInjection?: number | null
  nombreInjections?: number | null
  date: string
  dateReelle: string
  datePrevue: string | null
  type: string
  description: string | null
  produit: string | null
  dose: string | null
  voie: string | null
  remiseVenteLait?: string | null
  remiseVenteOeufs?: string | null
  remiseVenteViande?: string | null
  cout: number | null
  fait: boolean
  animal: { id: number; nom: string; identifiant: string } | null
  lot: { id: number; nom: string } | null
}

interface ProductionEntry {
  id: number
  date: string
  quantite: number
  casses: number | null
  lot: { id: number; nom: string } | null
}

interface ConsoEntry {
  id: number
  date: string
  quantite: number
  aliment: { id: string; nom: string }
  lot: { id: number; nom: string } | null
}

interface ReproEntry {
  id: string
  kind: 'mise_bas' | 'tarissement' | 'fenetre_mise_bas'
  date: string
  femelle: { id: number; nom: string | null; identifiant: string | null } | null
  // Fenêtre de mise-bas d'une campagne de lutte : libellé de la campagne
  // (aucune femelle individuelle en monte naturelle de groupe).
  libelle?: string
}

interface TachesData {
  soins: SoinTask[]
  productions: ProductionEntry[]
  consommations: ConsoEntry[]
  reproduction?: ReproEntry[]
  stats: {
    soinsTotal: number
    soinsFaits: number
    soinsRestants: number
    totalOeufs: number
    totalConsoKg: number
    estimationOeufsJour: number
    estimationSource?: 'theorique' | 'historique' | 'mixte'
    nbLotsPondeuses: number
    aPonte?: boolean
  }
}

type AgendaEcheance = {
  id: string
  kind: EcheanceElevage["kind"]
  date: string | null
  joursRestants: number | null
  titre: string
  detail?: string
  gravite: 'info' | 'attention' | 'urgent'
  administrative?: EcheanceATraiter
}

type AttenteActive = {
  key: string
  traitement: string
  cible: { label: string; nom?: string | null }
  lait: { remiseVente: string } | null
  viande: { remiseVente: string } | null
  // QA 2026-09-28 — un lot de pondeuses sous vermifuge était listé sans date :
  // l'API renvoyait bien le délai œufs, l'écran ne le lisait pas.
  oeufs?: { remiseVente: string } | null
}

const JOURS = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim']

// ============================================================
// Helpers
// ============================================================

function getWeekStart(offset: number): Date {
  const now = new Date()
  const day = now.getDay()
  const diff = (day === 0 ? -6 : 1 - day) + offset * 7
  const start = new Date(now)
  start.setDate(now.getDate() + diff)
  start.setHours(0, 0, 0, 0)
  return start
}

// QA cmv5jwqub (2026-10-12) — la semaine consultée repartait sur la semaine
// courante à chaque rechargement : l'offset ne vivait que dans l'état React.
// L'URL porte désormais le lundi affiché (`?semaine=AAAA-MM-JJ`, absent pour
// la semaine courante), comme `tab`/`sub` pour les onglets.
const SEMAINE_PARAM = "semaine"

/** Lundi 00:00 (heure locale) de la semaine contenant `date`. */
function lundiDe(date: Date): Date {
  const d = new Date(date)
  const day = d.getDay()
  d.setDate(d.getDate() + (day === 0 ? -6 : 1 - day))
  d.setHours(0, 0, 0, 0)
  return d
}

/** AAAA-MM-JJ en heure locale (pas d'ISO UTC : un lundi 00:00 à Paris serait un dimanche). */
const cleJourLocal = jourLocalISO

/** Décalage en semaines entre la semaine courante et celle du paramètre d'URL ; 0 si absent ou invalide. */
function offsetDepuisParam(param: string | null): number {
  if (!param || !/^\d{4}-\d{2}-\d{2}$/.test(param)) return 0
  const [annee, mois, jour] = param.split("-").map(Number)
  const cible = new Date(annee, mois - 1, jour)
  // `new Date(2026, 12, 45)` ne donne pas NaN, il déborde : on exige l'aller-retour.
  if (cible.getFullYear() !== annee || cible.getMonth() !== mois - 1 || cible.getDate() !== jour) return 0
  return Math.round((lundiDe(cible).getTime() - lundiDe(new Date()).getTime()) / (7 * 86_400_000))
}

// QA caprin cms1vlsa9 — l'année est indispensable : en caprin on navigue en
// permanence à cheval sur deux années civiles (lutte octobre → mise-bas mars).
function formatDateRange(start: Date, end: Date): string {
  const opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' }
  const optsSansAnnee: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short' }
  const memeAnnee = start.getFullYear() === end.getFullYear()
  return `${start.toLocaleDateString('fr-FR', memeAnnee ? optsSansAnnee : opts)} - ${end.toLocaleDateString('fr-FR', opts)}`
}

// QA caprin cms1vbkl4 — nom + boucle : reconnaissance rapide en bâtiment.
/** Verbe de la pastille d'une échéance d'agenda. */
function libelleEcheance(e: Pick<AgendaEcheance, 'joursRestants' | 'gravite'>): string {
  if (e.joursRestants === null) return e.gravite === 'urgent' ? 'Urgent' : 'À prévoir'
  if (e.joursRestants < 0) return 'En retard'
  if (e.joursRestants === 0) return "Aujourd'hui"
  return `Sous ${e.joursRestants} j`
}

/** Jours entiers écoulés depuis la date prévue (0 si à venir ou aujourd'hui). */
function joursDeRetard(date: string): number {
  const prevue = jourCivilStocke(date)
  return prevue ? Math.max(0, Math.round((Date.parse(jourLocalISO(new Date())) - Date.parse(prevue)) / 86_400_000)) : 0
}

function libelleCibleSoin(soin: Pick<SoinTask, 'animal' | 'lot'>): string {
  if (soin.lot?.nom) return soin.lot.nom
  const a = soin.animal
  if (!a) return '-'
  if (a.nom && a.identifiant) return `${a.nom} · ${a.identifiant}`
  return a.nom || a.identifiant || '-'
}

// Bug cmp8rtr5m (Marc 2026-05-16) — Off-by-one calendrier élevage.
// `toISOString()` retourne du UTC : un dimanche local 00:00 CEST devient
// samedi 22:00 UTC, donc split('T')[0] décale la clé d'un jour. On clé
// désormais sur le couple année-mois-jour local de la date.
const localDateKey = jourLocalISO

// ============================================================
// Composant principal
// ============================================================

export function CalendrierTab() {
  const { toast } = useToast()
  const filiereSel = useFiliereSelection()
  const caps = capacitesSelection(filiereSel)
  const searchParams = useSearchParams()
  // Semaine lue dans l'URL au montage, puis resynchronisée si l'URL change
  // (retour arrière, lien) ; voir SEMAINE_PARAM.
  const [weekOffset, setWeekOffset] = React.useState(() => offsetDepuisParam(searchParams.get(SEMAINE_PARAM)))
  React.useEffect(() => {
    setWeekOffset(offsetDepuisParam(searchParams.get(SEMAINE_PARAM)))
  }, [searchParams])
  const allerSemaine = React.useCallback((offset: number) => {
    setWeekOffset(offset)
    const params = new URLSearchParams(window.location.search)
    if (offset === 0) params.delete(SEMAINE_PARAM)
    else params.set(SEMAINE_PARAM, cleJourLocal(getWeekStart(offset)))
    updateDashboardSearchParams(params, "replace")
  }, [])
  const [isLoading, setIsLoading] = React.useState(true)
  const [data, setData] = React.useState<TachesData | null>(null)
  const [nonCharge, setNonCharge] = React.useState(false)
  // Bug cmp8smrwe — masquer les tâches déjà faites par défaut.
  const [showFaits, setShowFaits] = React.useState(false)
  // GAP P0 — agenda unifié : échéances à venir (indépendantes de la semaine).
  const [echeances, setEcheances] = React.useState<AgendaEcheance[]>([])
  const [versionAgenda, setVersionAgenda] = React.useState(0)
  const [aTraiter, setATraiter] = React.useState<EcheanceATraiter | null>(null)
  // Évolution terrain 2026-07-29 — les délais viande dépassent souvent
  // l'horizon de 21 jours de l'agenda. Ils restent donc affichés ici jusqu'à
  // leur vraie date de remise en vente, sans aucune borne temporelle.
  const [attentesActives, setAttentesActives] = React.useState<AttenteActive[]>([])
  const [delaisNonCharges, setDelaisNonCharges] = React.useState(false)

  React.useEffect(() => {
    let annule = false
    const fp = filiereSel !== "toutes" ? `&filiere=${filiereSel}` : ""
    Promise.all([
      fetch(`/api/elevage/agenda?jours=21${fp}`).then((r) => (r.ok ? r.json() : null)),
      fetch("/api/elevage/attentes").then((r) => (r.ok ? r.json() : null)),
    ])
      .then(([agenda, attentes]) => {
        if (annule) return
        if (agenda?.echeances) setEcheances(agenda.echeances)
        if (attentes?.data) setAttentesActives(attentes.data)
        setDelaisNonCharges(!agenda?.echeances || !attentes?.data)
      })
      .catch(() => { if (!annule) setDelaisNonCharges(true) })
    return () => { annule = true }
  }, [filiereSel, versionAgenda])

  const weekStart = React.useMemo(() => getWeekStart(weekOffset), [weekOffset])
  const weekEnd = React.useMemo(() => {
    const end = new Date(weekStart)
    end.setDate(end.getDate() + 6)
    end.setHours(23, 59, 59)
    return end
  }, [weekStart])

  // Jours de la semaine
  const weekDays = React.useMemo(() => {
    return JOURS.map((label, i) => {
      const date = new Date(weekStart)
      date.setDate(date.getDate() + i)
      return { label, date, dateKey: localDateKey(date) }
    })
  }, [weekStart])

  const derniereDemande = useDerniereDemande()
  const fetchData = React.useCallback(async () => {
    const actuelle = derniereDemande()
    setIsLoading(true)
    try {
      const res = await fetch(
        `/api/elevage/taches?start=${jourLocalISO(weekStart)}&end=${jourLocalISO(weekEnd)}${filiereSel !== "toutes" ? `&filiere=${filiereSel}` : ""}`
      )
      if (!res.ok) throw new Error("semaine non chargée")
      const lu = await res.json()
      if (!actuelle()) return
      setData(lu)
      setNonCharge(false)
    } catch {
      if (!actuelle()) return
      // L'ancienne semaine ne reste pas affichée sous la nouvelle.
      setData(null)
      setNonCharge(true)
    } finally {
      if (actuelle()) setIsLoading(false)
    }
  }, [weekStart, weekEnd, filiereSel, derniereDemande])

  React.useEffect(() => { fetchData() }, [fetchData])

  // QA #5/#8 — un toucher OUVRE le détail (pas de validation silencieuse).
  const [soinDetail, setSoinDetail] = React.useState<SoinTask | null>(null)

  const { validerSoin, dialogue: dialogueDelais } = useSaisieDelaisAttente()

  // D356 — rouvrir un soin fait (ou une injection réalisée) est une annulation
  // motivée : le serveur la refuse sans motif, comme dans l'onglet Soins.
  const [requeteAnnulation, setRequeteAnnulation] = React.useState<RequeteAnnulationSoin | null>(null)
  const demanderAnnulation = (titre: string, consequence: string, libelleConfirmer: string) =>
    new Promise<DemandeAnnulationSoin | null>((resolve) => {
      setRequeteAnnulation({ titre, consequence, libelleConfirmer, resolve })
    })

  // Toggle soin fait
  const toggleSoin = async (soin: SoinTask, fait: boolean) => {
    // Échéance ancienne : la date réelle est demandée, pas l'instant du clic.
    const dateFait = fait ? undefined : dateRealisationPourFait(soin.datePrevue ?? soin.date)
    if (dateFait === null) return
    let annulation: DemandeAnnulationSoin | null = null
    if (fait) {
      annulation = await demanderAnnulation("Remettre le soin « à faire »", CONSEQUENCE_REOUVERTURE, "Remettre à faire")
      if (!annulation) return
    }
    try {
      const response = await validerSoin('/api/elevage/soins', { id: soin.id, fait: !fait, date: dateFait, versionLue: soin.version, ...(annulation ? { annulation } : {}) })
      if (!response.ok) {
        // Le serveur dit pourquoi (délais d'attente manquants, motif de
        // réouverture…) : le taire laissait un « Erreur » sans issue.
        const { motif, change } = await refusValidationSoin(response)
        if (change) fetchData()
        throw new Error(motif)
      }
      toast({ title: fait ? "Soin rouvert" : "Soin marqué fait" })
      fetchData()
    } catch (error) {
      toast({
        variant: "destructive",
        title: fait ? "Soin non rouvert" : "Soin non enregistré",
        description: (error instanceof Error && error.message) || "Vérifiez votre connexion puis réessayez.",
      })
    }
  }

  const toggleInjection = async (soin: SoinTask, fait: boolean) => {
    if (!soin.injectionId) return toggleSoin(soin, fait)
    const dateInjection = fait ? null : dateRealisationPourFait(soin.date, 'Cette injection')
    if (!fait && dateInjection === null) return
    let annulation: DemandeAnnulationSoin | null = null
    if (fait) {
      annulation = await demanderAnnulation("Rouvrir l’injection", CONSEQUENCE_REOUVERTURE_INJECTION, "Rouvrir l’injection")
      if (!annulation) return
    }
    try {
      const response = await validerSoin(`/api/elevage/soins/${soin.id}/injections`, {
        injectionId: soin.injectionId,
        statut: fait ? 'a_faire' : 'realisee',
        dateRealisee: dateInjection,
        etatVu: soin.vu,
        ...(annulation ? { annulation } : {}),
      })
      if (!response.ok) {
        const { motif, change } = await refusValidationSoin(response)
        if (change) fetchData()
        throw new Error(motif)
      }
      toast({ title: fait ? "Injection rouverte" : "Injection enregistrée" })
      fetchData()
    } catch (error) {
      toast({
        variant: "destructive",
        title: fait ? "Injection non rouverte" : "Injection non enregistrée",
        description: (error instanceof Error && error.message) || "Vérifiez votre connexion puis réessayez.",
      })
    }
  }

  // Grouper evenements par jour
  const eventsByDay = React.useMemo(() => {
    if (!data) return new Map<string, { soins: SoinTask[]; productions: ProductionEntry[]; consommations: ConsoEntry[]; reproduction: ReproEntry[] }>()

    const map = new Map<string, { soins: SoinTask[]; productions: ProductionEntry[]; consommations: ConsoEntry[]; reproduction: ReproEntry[] }>()
    weekDays.forEach(d => map.set(d.dateKey, { soins: [], productions: [], consommations: [], reproduction: [] }))

    // Le jour enregistré : lu à l'heure du navigateur, un vaccin prévu lundi passait au dimanche aux Antilles.
    data.soins.forEach(s => {
      const key = jourCivilStocke(s.date) ?? ""
      if (map.has(key)) map.get(key)!.soins.push(s)
    })
    data.productions.forEach(p => {
      const key = jourCivilStocke(p.date) ?? ""
      if (map.has(key)) map.get(key)!.productions.push(p)
    })
    data.consommations.forEach(c => {
      const key = jourCivilStocke(c.date) ?? ""
      if (map.has(key)) map.get(key)!.consommations.push(c)
    })
    // QA caprin cms1vevyb — mises-bas prévues et tarissements dans la grille.
    data.reproduction?.forEach(r => {
      const key = jourCivilStocke(r.date) ?? ""
      if (map.has(key)) map.get(key)!.reproduction.push(r)
    })

    return map
  }, [data, weekDays])

  const today = localDateKey(new Date())

  // Review caprin 2026-07-21 — un éleveur sans pondeuses (ex. uniquement des
  // chèvres) ne doit pas voir de KPI œufs : « Œufs collectés » et « Taux
  // collecte » n'ont aucun sens et découragent (0 sur ~14 attendus). On
  // n'affiche ces cartes que si l'élevage a une composante ponte réelle.
  // Priorité au flag cheptel `aPonte` (lots + animaux individuels, indépendant
  // de la semaine) ; repli sur les signaux hebdo si l'API ne le renvoie pas.
  const hasPonte = caps.ponte && !!data && (
    data.stats.aPonte ??
    (data.stats.nbLotsPondeuses > 0 || data.stats.totalOeufs > 0 || data.stats.estimationOeufsJour > 0)
  )

  return (
    <div className="space-y-6">
      {dialogueDelais}
      <DialogueAnnulationSoin requete={requeteAnnulation} onFermer={() => setRequeteAnnulation(null)} />
      {/* Navigation semaine */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="sm" aria-label="Semaine précédente" onClick={() => allerSemaine(weekOffset - 1)}>
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <button
            onClick={() => allerSemaine(0)}
            className="text-sm font-medium hover:text-amber-600 min-w-[180px] text-center transition-colors"
          >
            {weekOffset === 0
              ? "Cette semaine"
              : weekOffset === 1
                ? "Semaine prochaine"
                : weekOffset === -1
                  ? "Semaine dernière"
                  : formatDateRange(weekStart, weekEnd)
            }
          </button>
          <Button variant="ghost" size="sm" aria-label="Semaine suivante" onClick={() => allerSemaine(weekOffset + 1)}>
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
      </div>

      {delaisNonCharges && (
        <p role="alert" className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
          Les échéances ou les délais d&apos;attente n&apos;ont pas pu être chargés. Rechargez la page avant de vendre.
        </p>
      )}

      {attentesActives.length > 0 && (
        <Card className="border-red-200 bg-red-50/40">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-sm">
              <AlertTriangle className="h-4 w-4 text-red-600" />
              Produits bloqués — délais vétérinaires actifs
              <Badge variant="secondary">{attentesActives.length}</Badge>
            </CardTitle>
            <CardDescription>
              Ce résumé reste visible au-delà des 21 jours de l&apos;agenda, jusqu&apos;à la remise en vente effective.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="space-y-2">
              {attentesActives.map((attente) => {
                const cible = attente.cible.nom && attente.cible.nom !== attente.cible.label
                  ? `${attente.cible.nom} · ${attente.cible.label}`
                  : attente.cible.label
                return (
                  <li key={attente.key} className="rounded-md border border-red-100 bg-white/80 p-2 text-sm">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="font-medium">{cible}</span>
                      <span className="text-xs text-muted-foreground">— {attente.traitement}</span>
                    </div>
                    <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs">
                      {attente.lait && (
                        <span className="font-medium text-blue-700">
                          Remise en vente du lait le {jourAffiche(attente.lait.remiseVente)}
                        </span>
                      )}
                      {attente.viande && (
                        <span className="font-medium text-red-700">
                          Remise en vente de la viande le {jourAffiche(attente.viande.remiseVente)}
                        </span>
                      )}
                      {attente.oeufs && (
                        <span className="font-medium text-amber-700">
                          Remise en vente des œufs le {jourAffiche(attente.oeufs.remiseVente)}
                        </span>
                      )}
                    </div>
                  </li>
                )
              })}
            </ul>
          </CardContent>
        </Card>
      )}

      <TraiterEcheanceDialog echeance={aTraiter} onClose={() => setATraiter(null)} onEnregistree={() => setVersionAgenda((v) => v + 1)} />
      {/* GAP P0 — Prochaines échéances (agenda unifié, indépendant de la semaine) */}
      {echeances.length > 0 && (
        <Card className="border-amber-200">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex items-center gap-2">
              <CalendarClock className="h-4 w-4 text-amber-600" />
              Prochaines échéances
              <span className="text-xs font-normal text-slate-500">(21 jours)</span>
              {echeances.filter((e) => e.gravite === "urgent").length > 0 && (
                <PastilleEtat etat="critique" libelle={`${echeances.filter((e) => e.gravite === "urgent").length} urgent(s)`} />
              )}
            </CardTitle>
          </CardHeader>
          <CardContent>
            {/* P4 « une liste est un registre » (2026-10-09) : l'état d'une
                échéance se lit en verbe (« En retard », « Aujourd'hui »,
                « Sous 5 j »), plus seulement par la couleur d'un point. */}
            <div className="rounded-lg border border-lin-doux bg-craie">
              <ListeRepliable elements={echeances} limite={15} nom="échéances" enveloppe={(bouton) => <div className="p-2">{bouton}</div>}>
                {(e) => {
                const etat = etatEcheance(e)
                return (
                  <LigneRegistre
                    key={e.id}
                    etat={etat}
                    titre={e.titre}
                    meta={[e.detail ?? "", e.date ? jourAffiche(e.date) : ""]}
                    pastille={<PastilleEtat etat={etat} libelle={libelleEcheance(e)} />}
                    action={e.administrative && { libelle: "Traiter", onClick: () => setATraiter(e.administrative!) }}
                  />
                )
              }}
              </ListeRepliable>
            </div>
          </CardContent>
        </Card>
      )}

      {isLoading ? (
        <div className="space-y-4">
          <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
            {[...Array(4)].map((_, i) => <Skeleton key={i} className="h-20" />)}
          </div>
          <Skeleton className="h-64" />
        </div>
      ) : nonCharge ? (
        <Card role="alert" className="border-amber-200 bg-amber-50">
          <CardContent className="flex flex-wrap items-center justify-between gap-2 py-4">
            <p className="text-sm text-amber-800">Cette semaine n&apos;a pas pu être chargée.</p>
            <Button variant="outline" size="sm" onClick={() => fetchData()}>Réessayer</Button>
          </CardContent>
        </Card>
      ) : data && (
        <>
          {/* Mini-stats semaine */}
          <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
            <div className="bg-blue-50 rounded-lg p-3 text-center">
              <Stethoscope className="h-5 w-5 mx-auto text-blue-600 mb-1" />
              <p className="text-2xl font-bold text-blue-700">{data.stats.soinsRestants}</p>
              {/* QA caprin cms1v9e3a — période explicite + retards antérieurs :
                  « 1 soin à faire » sans mention de la semaine faisait rater
                  les injections en retard visibles ailleurs. */}
              <p className="text-xs text-blue-600">Soins à faire (semaine affichée)</p>
              {data.stats.soinsFaits > 0 && (
                <p className="text-xs text-blue-400 mt-0.5">{data.stats.soinsFaits} fait(s)</p>
              )}
              {(() => {
                const retards = echeances.filter((e) => e.kind === 'soin_retard').length
                return retards > 0 ? (
                  <p className="text-xs font-medium text-red-600 mt-0.5">+ {retards} en retard — voir échéances</p>
                ) : null
              })()}
            </div>
            {hasPonte && (
            <div className="bg-yellow-50 rounded-lg p-3 text-center">
              <Egg className="h-5 w-5 mx-auto text-yellow-600 mb-1" />
              <p className="text-2xl font-bold text-yellow-700">{data.stats.totalOeufs}</p>
              <p className="text-xs text-yellow-600">Œufs collectés</p>
              {data.stats.estimationOeufsJour > 0 && (
                <p
                  className="text-xs text-yellow-400 mt-0.5 cursor-help"
                  title={
                    data.stats.estimationSource === 'historique'
                      ? "Estimation = moyenne observée sur les 60 derniers jours (pas de référentiel race)."
                      : data.stats.estimationSource === 'mixte'
                      ? "Estimation = moyenne entre le référentiel race × saison et l'historique observé (≥ 14 j de saisies)."
                      : "Estimation théorique : effectif × taux de ponte mensuel de la race. Variabilité ± 25 % selon stress, lumière et alimentation."
                  }
                >
                  ~{data.stats.estimationOeufsJour}/jour attendu
                  {data.stats.estimationSource === 'historique' && " (d'après vos saisies)"}
                  {data.stats.estimationSource === 'mixte' && " (ajusté sur vos saisies)"}
                  {data.stats.estimationSource !== 'theorique' && <Info className="inline-block h-2.5 w-2.5 ml-0.5 align-text-top" />}
                </p>
              )}
            </div>
            )}
            <div className="bg-orange-50 rounded-lg p-3 text-center">
              <Package className="h-5 w-5 mx-auto text-orange-600 mb-1" />
              <p className="text-2xl font-bold text-orange-700">{formatNombre(data.stats.totalConsoKg, 3)} kg</p>
              <p className="text-xs text-orange-600">Aliments distribués</p>
            </div>
            {hasPonte && (() => {
              // BUG #4 (audit Julien 15/05/2026) — Taux collecte semaine.
              // Avant : 999 œufs / (14 × 7) × 100 ≈ 1019 % affiché en vert.
              // Désormais on défend en profondeur :
              //   - div par 0 → « — » (pas Infinity %)
              //   - taux > 110 % → rouge + tooltip « anomalie de saisie »
              //   - 95-110 % → vert (saison de pic)
              //   - 0-95 %    → bleu/vert standard
              //
              // Bug feedback testeur 2026-05-26 (cmplojf11) — Le dénominateur
              // était fixe (7 × attenduJour) même si l'éleveur n'avait saisi
              // qu'1 jour sur la semaine, ce qui faisait afficher 14 % au lieu
              // de ~96 %. On compte désormais le nombre de jours qui ont
              // effectivement reçu une saisie pour ajuster le dénominateur.
              const total = data.stats.totalOeufs
              const attenduJour = data.stats.estimationOeufsJour
              const joursAvecSaisie = new Set(
                (data.productions ?? []).map((p) => jourCivilStocke(p.date))
              ).size
              const denominateurJours = Math.max(1, Math.min(7, joursAvecSaisie))
              const attenduSem = attenduJour * denominateurJours
              const ratio = total > 0 && attenduSem > 0 ? (total / attenduSem) * 100 : null
              const anomalie = ratio !== null && ratio > 110
              const labelColor = anomalie ? 'text-red-700' : 'text-green-700'
              const bgColor = anomalie ? 'bg-red-50' : 'bg-green-50'
              const subColor = anomalie ? 'text-red-600' : 'text-green-600'
              const display =
                ratio === null
                  ? '—'
                  : anomalie
                  ? `${Math.round(ratio)} %` // pas de cap, on assume l'overflow visuel
                  : `${Math.round(ratio)} %`
              return (
                <div className={`${bgColor} rounded-lg p-3 text-center`}>
                  <TrendingUp className={`h-5 w-5 mx-auto ${subColor} mb-1`} />
                  {anomalie ? (
                    <TooltipProvider delayDuration={100}>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <p className={`text-2xl font-bold ${labelColor} flex items-center justify-center gap-1 cursor-help`}>
                            {display}
                            <AlertTriangle className="h-4 w-4" />
                          </p>
                        </TooltipTrigger>
                        <TooltipContent side="bottom" className="max-w-xs text-left text-xs">
                          <p className="font-semibold mb-1">Saisie anormale détectée</p>
                          <p>
                            La collecte de la semaine dépasse l&apos;attendu théorique
                            ({Math.round(attenduSem)} œufs pour cet effectif × saison).
                            Vérifiez les dernières saisies ou l&apos;effectif du lot.
                          </p>
                        </TooltipContent>
                      </Tooltip>
                    </TooltipProvider>
                  ) : (
                    <p className={`text-2xl font-bold ${labelColor}`}>{display}</p>
                  )}
                  <p className={`text-xs ${subColor}`}>
                    Taux collecte
                    {joursAvecSaisie > 0 && joursAvecSaisie < 7 ? ` (${joursAvecSaisie}j)` : " sem."}
                  </p>
                </div>
              )
            })()}
          </div>

          {/* Bug cmp8smrwe (Marc 2026-05-16) — Toggle pour masquer les
              tâches faites dans la vue Cette semaine. Par défaut on les
              cache (seules les tâches à faire sont visibles + un footer
              de récap). */}
          <div className="flex items-center justify-end gap-2 text-xs">
            <label className="inline-flex items-center gap-1 cursor-pointer text-muted-foreground">
              <input
                type="checkbox"
                checked={showFaits}
                onChange={(e) => setShowFaits(e.target.checked)}
                className="accent-amber-500"
              />
              Afficher les tâches déjà faites
            </label>
          </div>

          {/* Vue par jour */}
          <div className="grid gap-3 grid-cols-1 md:grid-cols-7">
            {weekDays.map(({ label, date, dateKey }) => {
              const dayEvents = eventsByDay.get(dateKey)
              const isToday = dateKey === today
              const hasSoinsAFaire = dayEvents?.soins.some(s => !s.fait) || false
              const soinsAffiches = dayEvents?.soins.filter(s => showFaits || !s.fait) ?? []
              const soinsFaitsMasques = (dayEvents?.soins.filter(s => s.fait).length ?? 0)
                - (showFaits ? (dayEvents?.soins.filter(s => s.fait).length ?? 0) : 0)

              return (
                <Card
                  key={dateKey}
                  className={`${isToday ? 'ring-2 ring-amber-400 bg-amber-50/50' : ''} ${hasSoinsAFaire ? 'border-blue-200' : ''}`}
                >
                  <CardHeader className="pb-1 pt-2 px-3">
                    <CardTitle className="text-xs font-medium flex items-center justify-between">
                      <span className={isToday ? 'text-amber-700' : 'text-muted-foreground'}>{label}</span>
                      <span className={`text-xs ${isToday ? 'bg-amber-500 text-white px-1.5 py-0.5 rounded-full' : 'text-muted-foreground'}`}>
                        {date.getDate()}
                      </span>
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="px-3 pb-3 space-y-1.5">
                    {/* Soins du jour */}
                    {soinsAffiches.map(soin => (
                      <button
                        key={soin.injectionId ?? `soin-${soin.id}`}
                        onClick={() => setSoinDetail(soin)}
                        className={`w-full text-left p-1.5 rounded text-xs transition-all ${
                          soin.fait
                            ? 'bg-green-50 text-green-700 opacity-60 line-through'
                            : 'bg-blue-50 text-blue-700 hover:bg-blue-100'
                        }`}
                      >
                        <div className="flex items-center gap-1">
                          {soin.fait
                            ? <Check className="h-3 w-3 text-green-500 flex-shrink-0" />
                            : <Stethoscope className="h-3 w-3 text-blue-500 flex-shrink-0" />
                          }
                          <span className="break-words [overflow-wrap:anywhere]">
                            {soin.numeroInjection
                              ? `Injection ${soin.numeroInjection}/${soin.nombreInjections ?? "?"}`
                              : libelleTypeSoin(soin.type)}
                            {soin.produit ? ` · ${soin.produit}` : ""}
                          </span>
                        </div>
                        <p className="ml-4 break-words text-[10px] opacity-70 [overflow-wrap:anywhere]">
                          {libelleCibleSoin(soin)}
                        </p>
                        {(soin.dose || soin.voie) && (
                          <p className="ml-4 text-[10px] font-medium">
                            {[soin.dose && `dose ${soin.dose}`, soin.voie && `voie ${soin.voie}`].filter(Boolean).join(" · ")}
                          </p>
                        )}
                        {formatRemisesEnVente({ lait: soin.remiseVenteLait, oeufs: soin.remiseVenteOeufs, viande: soin.remiseVenteViande }) && (
                          <p className="ml-4 text-[10px] text-amber-700">
                            {formatRemisesEnVente({ lait: soin.remiseVenteLait, oeufs: soin.remiseVenteOeufs, viande: soin.remiseVenteViande })}
                          </p>
                        )}
                      </button>
                    ))}

                    {/* Récap des soins masqués (faits) */}
                    {soinsFaitsMasques > 0 && (
                      <p className="text-[10px] text-green-600 italic pl-1">
                        ✓ {soinsFaitsMasques} fait{soinsFaitsMasques > 1 ? 's' : ''}
                      </p>
                    )}

                    {/* QA caprin cms1vevyb — mises-bas prévues & tarissements.
                        Friction 2026-08-14 — fenêtres de mise-bas des campagnes
                        de lutte (monte naturelle de groupe, sans saillie). */}
                    {dayEvents?.reproduction.map(r => (
                      <div
                        key={r.id}
                        className={`w-full p-1.5 rounded text-xs ${r.kind === 'tarissement' ? 'bg-purple-50 text-purple-700' : 'bg-pink-50 text-pink-700'}`}
                      >
                        <div className="flex items-center gap-1">
                          <CalendarClock className={`h-3 w-3 flex-shrink-0 ${r.kind === 'tarissement' ? 'text-purple-500' : 'text-pink-500'}`} />
                          <span className="break-words font-medium [overflow-wrap:anywhere]">
                            {r.kind === 'mise_bas' ? 'Mise-bas prévue' : r.kind === 'fenetre_mise_bas' ? 'Mises bas (fenêtre)' : 'Tarissement'}
                          </span>
                        </div>
                        {r.femelle && (
                          <p className="ml-4 break-words text-[10px] opacity-70 [overflow-wrap:anywhere]">
                            {r.femelle.nom && r.femelle.identifiant ? `${r.femelle.nom} · ${r.femelle.identifiant}` : r.femelle.nom || r.femelle.identifiant || ''}
                          </p>
                        )}
                        {/* D299 : le nom de la campagne est en fin de libellé ; il passe
                            à la ligne comme les soins au lieu d'être coupé. */}
                        {r.libelle && (
                          <p className="ml-4 break-words text-[10px] opacity-70 [overflow-wrap:anywhere]">{r.libelle}</p>
                        )}
                      </div>
                    ))}

                    {/* Productions du jour */}
                    {dayEvents?.productions.map(prod => (
                      <div
                        key={`prod-${prod.id}`}
                        className="w-full p-1.5 rounded text-xs bg-yellow-50 text-yellow-700"
                      >
                        <div className="flex items-center gap-1">
                          <Egg className="h-3 w-3 text-yellow-500 flex-shrink-0" />
                          <span>{prod.quantite} œufs</span>
                        </div>
                        {prod.lot && <p className="text-[10px] opacity-70 ml-4">{prod.lot.nom}</p>}
                      </div>
                    ))}

                    {/* Consommations du jour */}
                    {dayEvents?.consommations.map(conso => (
                      <div
                        key={`conso-${conso.id}`}
                        className="w-full p-1.5 rounded text-xs bg-orange-50 text-orange-700"
                      >
                        <div className="flex items-center gap-1">
                          <Package className="h-3 w-3 text-orange-500 flex-shrink-0" />
                          <span>{formatNombre(conso.quantite, 3)} kg</span>
                        </div>
                        <p className="text-[10px] opacity-70 ml-4">{conso.aliment.nom}</p>
                      </div>
                    ))}

                    {/* Jour vide */}
                    {(!dayEvents || (dayEvents.soins.length === 0 && dayEvents.productions.length === 0 && dayEvents.consommations.length === 0 && dayEvents.reproduction.length === 0)) && (
                      <p className="text-[10px] text-muted-foreground text-center py-2">-</p>
                    )}
                  </CardContent>
                </Card>
              )
            })}
          </div>

          {/* Liste des soins a faire (section complete) */}
          {data.soins.filter(s => !s.fait).length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="text-sm flex items-center gap-2">
                  <Stethoscope className="h-4 w-4 text-blue-600" />
                  Soins à faire cette semaine
                  <Badge variant="secondary" className="ml-auto">
                    {data.soins.filter(s => !s.fait).length}
                  </Badge>
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="max-h-[300px] overflow-y-auto rounded-lg border border-lin-doux bg-craie">
                  {data.soins.filter(s => !s.fait).map(soin => {
                    const retard = joursDeRetard(soin.date)
                    const etat = retard >= 7 ? "critique" : retard > 0 ? "attention" : "neutre"
                    return (
                      <LigneRegistre
                        key={soin.injectionId ?? `soin-${soin.id}`}
                        etat={etat}
                        titre={libelleCibleSoin(soin)}
                        meta={[
                          libelleTypeSoin(soin.type),
                          soin.produit || soin.description || "",
                          libelleDatePrevue(soin.date),
                          libelleRetard(retard),
                        ]}
                        pastille={<PastilleEtat etat={etat} libelle={retard > 0 ? "En retard" : "À soigner"} className="hidden sm:inline-flex" />}
                        action={{ libelle: "Fait", onClick: () => toggleInjection(soin, soin.fait) }}
                      />
                    )
                  })}
                </div>
              </CardContent>
            </Card>
          )}
        </>
      )}

      <SoinDetailDialog
        soin={soinDetail}
        onClose={() => setSoinDetail(null)}
        onMarquerFait={async (s) => { await toggleInjection(s as SoinTask, false); setSoinDetail(null) }}
        onRouvrir={async (s) => { await toggleInjection(s as SoinTask, true); setSoinDetail(null) }}
      />
    </div>
  )
}
