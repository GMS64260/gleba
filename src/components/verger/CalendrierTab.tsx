"use client"

/**
 * Onglet Calendrier & Taches du verger - Stats, graphiques et operations en attente
 */

import { todayLocalISO } from "@/lib/format-utils"
import { jourAffiche } from "@/lib/jour-civil"
import { DelaiTraitementDialog } from "@/components/verger/DelaiTraitementDialog"
import { confirmerAvantEcheance } from "@/components/verger/confirmer-echeance"
import { estTraitementDeLotPrevu, useTraitementLotFait } from "@/components/verger/TraitementLotFait"
import { delaiTraitementASaisir, type OperationDelai } from "@/lib/verger/delai-traitement"
import * as React from "react"
import Link from "next/link"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  PieChart,
  Pie,
  Cell,
  Legend,
  AreaChart,
  Area,
} from "recharts"
import { ResponsiveContainer } from "@/components/ui/responsive-container"
import {
  TreeDeciduous,
  TrendingUp,
  TrendingDown,
  Apple,
  Axe,
  Wrench,
  ClipboardCheck,
  Check,
  Archive,
  CalendarClock,
  CalendarRange,
  HelpCircle,
  ChevronDown,
  ChevronRight,
} from "lucide-react"
import { useDerniereDemande } from "@/hooks/use-derniere-demande"
import { useDevise } from "@/hooks/use-devise"
import { useToast } from "@/hooks/use-toast"
import { usePeutEcrire } from "@/components/exploitation/ZoneSaisie"
import { EchecChargement } from "./EchecChargement"
import { VergerCalendarView } from "./VergerCalendarView"
import { TreeCareGantt, type EspeceArbreGantt } from "./TreeCareGantt"
import { kpiCardClass, kpiSubtleClass } from "@/lib/kpi-theme"
import { LigneRegistre } from "@/components/accueil/LigneRegistre"
import { PastilleEtat, type EtatRegistre } from "@/components/accueil/PastilleEtat"
import { libelleOperationArbre } from "@/lib/verger/operation-label"
import { cibleDe, type LigneCiblee } from "@/lib/verger/cible"
import { LienCible } from "@/components/verger/ChoixCible"
import { ApresRecolteDialog } from "@/components/verger/ApresRecolteDialog"
import { LotADecider } from "@/components/verger/LotADecider"
import { PreparerSaisonDialog } from "@/components/verger/PreparerSaisonDialog"
import { cleDecision, useDecisionsReportees } from "@/hooks/use-decisions-reportees"
import { libellePoidsBois, libelleVolumeBois } from "@/lib/verger/production-bois"
import { formatMontantDevise, formatNombre } from "@/lib/format-utils"
import { confirmDialog } from "@/lib/global-dialog"
import { cleLotOperation, effectifLot, libelleParcelles, lotsParSaison, regrouperOperations, type LotOperations } from "@/lib/verger/lots-operations"
import {
  debutDeJour,
  statutOperationArbre,
  type StatutOperationArbre,
} from "@/lib/operation-arbre-statut"

interface DashboardArbresData {
  stats: {
    arbresTotal: number
    arbresFruitiers: number
    arbresPetitsFruits: number
    arbresLianes?: number
    arbresForestiers: number
    arbresProductifs: number
    arbresSansParcelle?: number
    arbresEnLot?: number
    nbLots?: number
    recoltesFruitsAnnee: number
    recoltesFruitsCount: number
    recoltesFruitsAnneePrecedente: number
    productionBoisAnnee: number
    productionBoisKg: number
    venteBoisAnnee: number
    operationsEnAttente: number
    // Bug #6 — KPI verger
    surfaceVergerHa?: number
    pyramideAge?: {
      age_0_5: number
      age_5_15: number
      age_15_30: number
      age_30_plus: number
      sansDate: number
    }
    topEspeces?: { espece: string; count: number }[]
  }
  charts: {
    recoltesFruitsMois: { mois: string; quantite: number }[]
    productionBoisMois: { mois: string; volumeM3: number }[]
    boisParDestination: { destination: string; volumeM3: number; couleur: string }[]
    topRecoltesArbres: { arbreId: number; nom: string; type: string; quantite: number }[]
    arbresParType: { type: string; count: number; couleur: string }[]
  }
  activity: {
    prochainesOperations: {
      id: number
      type: string
      datePrevue: string
      arbre: { id: number; nom: string; type: string }
    }[]
    arbresAttention: { id: number; nom: string; type: string; etat: string }[]
  }
  meta: {
    year: number
    generatedAt: string
  }
}

interface OperationArbre extends LigneCiblee {
  id: number
  arbreId: number | null
  lotArbresId?: number | null
  effectifConcerne?: number | null
  type: string
  description: string | null
  produit: string | null
  quantite: number | null
  unite: string | null
  dar?: number | null
  notes: string | null
  cout?: number | null
  datePrevue: string | null
  fenetreDebut: string | null
  dateLimite: string | null
  abandonneeLe: string | null
  aConfirmer?: boolean
  fait: boolean
}

type Lot = LotOperations<OperationArbre>

const TITRES_ACTION = {
  fait: ["opération validée", "opérations validées"],
  solder: ["opération soldée", "opérations soldées"],
  planifier: ["travail planifié", "travaux planifiés"],
  ecarter: ["proposition écartée", "propositions écartées"],
} as const

interface CalendrierTabProps {
  year: number
}

/** Au-delà, on renvoie vers l'onglet Opérations plutôt que de dérouler 80 lignes. */
const MAX_ARBRES_DEPLIES = 25

/** État de registre d'un lot selon sa place dans la saison. */
const ETAT_LOT: Record<LotCardProps["variante"], { etat: EtatRegistre; libelle: string }> = {
  a_faire: { etat: "attention", libelle: "À faire" },
  a_venir: { etat: "neutre", libelle: "Prévu" },
  depassee: { etat: "neutre", libelle: "Hors saison" },
}

const CLASSES_SOLDER =
  "inline-flex min-h-11 items-center gap-1 rounded-lg px-3 text-sm font-medium text-ardoise transition-colors duration-fast hover:bg-lin-doux hover:text-encre focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sauge disabled:opacity-50"

const CLASSES_FAIT_ARBRE =
  "inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-sauge transition-colors duration-fast hover:bg-sauge-doux focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sauge disabled:opacity-50"

interface LotCardProps {
  lot: Lot
  variante: "a_faire" | "a_venir" | "depassee"
  deplie: boolean
  onToggle: () => void
  enCours: string | null
  onTraiterLot: (lot: Lot, action: "fait" | "solder") => void
  onMarquerFait: (operation: OperationArbre) => void
}

/**
 * Une ligne = un geste agricole sur N arbres, avec l'action qui va avec.
 * L'utilisateur pense « je taille en vert mes pommiers », pas « je valide 33
 * opérations » : le lot est l'unité de travail, l'arbre le détail.
 */
function LotCard({
  lot,
  variante,
  deplie,
  onToggle,
  enCours,
  onTraiterLot,
  onMarquerFait,
}: LotCardProps) {
  const nb = lot.operations.length
  const peutEcrire = usePeutEcrire()
  const occupe = enCours !== null
  // P4 « une liste est un registre » (2026-10-09) : le lot est une ligne de
  // registre (liseré, verbe, une action « Fait sur les N »), la liste des
  // arbres se déplie sous la ligne. Plus de fond ambre ou citron.
  const { etat, libelle } = ETAT_LOT[variante]

  return (
    <div className="rounded-lg border border-lin-doux bg-craie">
      <LigneRegistre
        etat={etat}
        titre={
          <button
            type="button"
            onClick={onToggle}
            aria-expanded={deplie}
            className="-my-1.5 flex min-h-11 min-w-0 max-w-full items-center gap-1.5 text-left hover:underline"
          >
            {deplie ? (
              <ChevronDown className="h-4 w-4 shrink-0 text-ardoise" aria-hidden />
            ) : (
              <ChevronRight className="h-4 w-4 shrink-0 text-ardoise" aria-hidden />
            )}
            <span className="truncate">{lot.libelle}</span>
          </button>
        }
        meta={[
          libelleOperationArbre(lot.type),
          effectifLot(lot),
          libelleParcelles(lot.parcelles),
          lot.fenetre ? `fenêtre ${lot.fenetre}` : "",
          !lot.fenetre && lot.echeance ? `prévu le ${jourAffiche(lot.echeance)}` : "",
        ]}
        pastille={<PastilleEtat etat={etat} libelle={libelle} className="hidden sm:inline-flex" />}
        secondaire={
          peutEcrire && variante === "depassee" ? (
            <button
              type="button"
              disabled={occupe}
              className={CLASSES_SOLDER}
              onClick={(e) => { if (e.detail > 1) return; onTraiterLot(lot, "solder") }}
            >
              <Archive className="h-4 w-4" aria-hidden />
              {enCours === `${lot.cle}:solder` ? "…" : "Solder"}
            </button>
          ) : undefined
        }
        action={{
          libelle: enCours === `${lot.cle}:fait` ? "…" : nb === 1 ? "Fait" : nb === lot.nbArbres ? `Fait sur les ${nb}` : `Fait (${nb} interventions)`,
          onClick: () => onTraiterLot(lot, "fait"),
          disabled: occupe,
        }}
      />

      {deplie && (
        <div className="border-t border-lin-doux px-3 py-1">
          <ul className="divide-y divide-lin-doux">
            {lot.operations.slice(0, MAX_ARBRES_DEPLIES).map((operation) => {
              const cible = cibleDe(operation)
              return <li key={operation.id} className="flex items-center justify-between gap-2 py-1">
                <LienCible ligne={operation} className="min-w-0 truncate text-sm hover:underline" />
                {peutEcrire && <button
                  type="button"
                  className={CLASSES_FAIT_ARBRE}
                  disabled={occupe}
                  aria-label={`Fait pour ${cible.nom}`}
                  title={cible.genre === "lot" ? "Fait pour ce lot" : "Fait pour cet arbre"}
                  onClick={(e) => { if (e.detail > 1) return; onMarquerFait(operation) }}
                >
                  <Check className="h-4 w-4" aria-hidden />
                </button>}
              </li>
            })}
          </ul>
          {nb > MAX_ARBRES_DEPLIES && (
            <p className="py-2 text-xs text-muted-foreground">
              et {nb - MAX_ARBRES_DEPLIES} autres —{" "}
              <Link href="/verger?tab=operations" className="underline">
                voir toutes les opérations
              </Link>
            </p>
          )}
        </div>
      )}
    </div>
  )
}

export function CalendrierTab({ year }: CalendrierTabProps) {
  const peutEcrire = usePeutEcrire()
  const devise = useDevise()
  const { toast } = useToast()
  const [data, setData] = React.useState<DashboardArbresData | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [operations, setOperations] = React.useState<OperationArbre[]>([])
  const [arbresAttention, setArbresAttention] = React.useState<{ id: number; nom: string; type: string; etat: string }[]>([])
  const [especesUtilisateur, setEspecesUtilisateur] = React.useState<EspeceArbreGantt[]>([])
  const [lotsDeplies, setLotsDeplies] = React.useState<Record<string, boolean>>({})
  const [fenetresDepasseesDepliees, setFenetresDepasseesDepliees] = React.useState(false)
  const [enCours, setEnCours] = React.useState<string | null>(null)
  // D365 — le calendrier mensuel charge ses propres opérations : il est relu
  // après chaque validation faite depuis les listes, sinon il gardait « À faire ».
  const [versionCalendrier, setVersionCalendrier] = React.useState(0)
  const [echec, setEchec] = React.useState({ chiffres: false, operations: false, arbres: false })
  const [tentative, setTentative] = React.useState(0)
  const reessayer = () => setTentative((n) => n + 1)
  // Une récolte pesée depuis cet écran compte aussitôt dans les chiffres de l'année affichée.
  const nouvelleLecture = useDerniereDemande()
  const relireChiffres = React.useCallback(async () => {
    const estActuelle = nouvelleLecture()
    const res = await fetch(`/api/arbres/stats?year=${year}`).catch(() => null)
    const chiffres = res?.ok ? await res.json().catch(() => null) : null
    if (!estActuelle()) return
    if (chiffres) setData(chiffres)
    setEchec((e) => ({ ...e, chiffres: !chiffres }))
  }, [year, nouvelleLecture])
  // Une opération cochée ou décochée dans la grille quitte ou rejoint les
  // listes : on les relit, la dernière lecture demandée l'emporte.
  const lectureOperations = React.useRef(0)
  const relireOperations = React.useCallback(async () => {
    const lecture = ++lectureOperations.current
    try {
      const res = await fetch("/api/arbres/operations?fait=false")
      if (lecture !== lectureOperations.current) return
      if (res.ok) setOperations(await res.json())
      setEchec((e) => ({ ...e, operations: !res.ok }))
    } catch {
      if (lecture === lectureOperations.current) setEchec((e) => ({ ...e, operations: true }))
    }
  }, [])

  /** Retire aussitôt ce qui vient d'être traité, puis relit : une lecture partie avant ne le ramène pas. */
  const retirerOperations = React.useCallback((ids: number[]) => {
    const traites = new Set(ids)
    setOperations((prev) => prev.filter((operation) => !traites.has(operation.id)))
    void relireOperations()
  }, [relireOperations])

  React.useEffect(() => {
    // Année changée pendant la lecture : ses chiffres ne s'affichent pas sous la nouvelle.
    let perimee = false
    nouvelleLecture()
    async function fetchData() {
      const lecture = ++lectureOperations.current
      setLoading(true)
      try {
        const [statsRes, opsRes, arbresRes] = await Promise.all([
          fetch(`/api/arbres/stats?year=${year}`),
          fetch("/api/arbres/operations?fait=false"),
          fetch("/api/arbres"),
        ])

        if (perimee) return
        const recente = lecture === lectureOperations.current
        setEchec((e) => ({ chiffres: !statsRes.ok, operations: recente ? !opsRes.ok : e.operations, arbres: !arbresRes.ok }))
        if (statsRes.ok) {
          const chiffres = await statsRes.json()
          if (perimee) return
          setData(chiffres)
        }

        if (opsRes.ok) {
          const ops: OperationArbre[] = await opsRes.json()
          // Le tri par statut est dérivé (voir `statutOperationArbre`) : une
          // fenêtre encore ouverte reste à faire, une fenêtre refermée n'est pas
          // un retard, une opération soldée disparaît des listes d'action.
          if (lecture === lectureOperations.current) setOperations(ops)
        }

        if (arbresRes.ok) {
          const arbres = await arbresRes.json()
          setArbresAttention(
            arbres.filter((a: { etat: string }) => ["mauvais", "moyen"].includes(a.etat))
          )
          // Couples espèce/type uniques pour le Gantt d'entretien.
          // cmsofzh0w — le type de l'arbre accompagne l'espèce : la frise ne
          // doit pas afficher un calendrier fruitier pour un arbre forestier.
          const paires = new Map<string, EspeceArbreGantt>()
          for (const a of arbres as Array<{ espece: string | null; type: string | null }>) {
            if (!a.espece) continue
            const cle = `${a.espece}::${a.type ?? ""}`
            if (!paires.has(cle)) paires.set(cle, { espece: a.espece, type: a.type ?? null })
          }
          setEspecesUtilisateur([...paires.values()])
        }
      } catch {
        if (!perimee) setEchec({ chiffres: true, operations: true, arbres: true })
      } finally {
        if (!perimee) setLoading(false)
      }
    }
    fetchData()
    return () => { perimee = true }
  }, [year, tentative, nouvelleLecture])

  // Trois lots, dérivés d'une seule règle de statut partagée avec le briefing
  // et les autres écrans. `aujourdhui` est figé au rendu : recalculer minuit à
  // chaque itération ferait basculer un lot au passage de la journée.
  const { lotsAFaire, lotsAVenir, lotsDepasses, lotsADecider, compteurs } = React.useMemo(() => {
    const aujourdhui = debutDeJour()
    const parStatut = new Map<StatutOperationArbre, OperationArbre[]>()
    for (const operation of operations) {
      const statut = statutOperationArbre(operation, aujourdhui)
      const bucket = parStatut.get(statut)
      if (bucket) bucket.push(operation)
      else parStatut.set(statut, [operation])
    }
    const aFaire = [
      ...(parStatut.get("a_faire") ?? []),
      ...(parStatut.get("en_retard") ?? []),
    ]
    const aVenir = parStatut.get("a_venir") ?? []
    const depassees = parStatut.get("fenetre_depassee") ?? []
    const aDecider = parStatut.get("a_confirmer") ?? []
    return {
      lotsAFaire: regrouperOperations(aFaire),
      lotsAVenir: regrouperOperations(aVenir),
      lotsDepasses: regrouperOperations(depassees),
      lotsADecider: regrouperOperations(aDecider),
      compteurs: {
        aFaire: aFaire.length,
        aVenir: aVenir.length,
        depassees: depassees.length,
        aDecider: aDecider.length,
      },
    }
  }, [operations])
  const { reportes, reporter } = useDecisionsReportees()
  const { aDeciderPlusTard, aDeciderMaintenant } = React.useMemo(() => {
    const propositions = lotsADecider.flatMap((l) => l.operations)
    const plusTard = (o: OperationArbre) => reportes.has(cleLotOperation(o)) || reportes.has(cleDecision(o.id))
    return { aDeciderPlusTard: regrouperOperations(propositions.filter(plusTard)), aDeciderMaintenant: regrouperOperations(propositions.filter((o) => !plusTard(o))) }
  }, [lotsADecider, reportes])
  const [saisonOuverte, setSaisonOuverte] = React.useState(false)
  const [recolteOp, setRecolteOp] = React.useState<(OperationArbre & { date: string }) | null>(null)

  // Traitement prévu sur un lot d'arbres : le registre se remplit avant de cocher.
  const cocherTelQuel = React.useRef<(op: OperationArbre) => void>(() => {})
  const { demander: demanderRegistre, dialogue: traitementFait } = useTraitementLotFait<OperationArbre>((op) => cocherTelQuel.current(op))

  /**
   * Un seul geste pour un lot entier. `fait` enregistre la réalisation,
   * `solder` acte qu'une fenêtre refermée ne sera pas rattrapée cette saison.
   */
  // Verrou synchrone : l'état `enCours` n'est lu qu'au rendu suivant, deux clics
  // rapprochés partaient tous les deux.
  const traitementEnCours = React.useRef(false)
  const traiterLot = React.useCallback(
    async (lot: Lot, action: "fait" | "solder" | "planifier" | "ecarter"): Promise<boolean> => {
      if (traitementEnCours.current) return false
      // Un traitement de lot d'arbres se note un par un : chacun a sa ligne au registre.
      const auRegistre = action === "fait" ? lot.operations.filter(estTraitementDeLotPrevu) : []
      const aTraiter = lot.operations.filter((operation) => !auRegistre.includes(operation))
      const resteAuRegistre = auRegistre.length === 0 ? undefined
        : `${auRegistre.length > 1 ? `${auRegistre.length} lots d’arbres se notent` : "1 lot d’arbres se note"} à part, pour le registre phytosanitaire : dépliez « ${lot.libelle} », puis « Fait » en face de chaque lot.`
      if (aTraiter.length === 0) {
        if (auRegistre.length === 1) demanderRegistre(auRegistre[0])
        else toast({ title: "Un traitement par lot d’arbres", description: resteAuRegistre })
        return false
      }
      traitementEnCours.current = true
      const ids = aTraiter.map((operation) => operation.id)
      setEnCours(`${lot.cle}:${action}`)
      try {
        if (action === "fait" && !(await confirmerAvantEcheance(aTraiter))) return false
        const res = await fetch("/api/arbres/operations/bulk", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ids, action: action === "ecarter" ? "solder" : action, jour: todayLocalISO() }),
        })
        if (!res.ok) {
          const payload = await res.json().catch(() => null)
          throw new Error(payload?.error || "échec")
        }
        const { count } = await res.json()
        // Planifiés, ils changent de liste ; le reste quitte les tâches.
        if (action === "planifier") setOperations((prev) => prev.map((o) => (ids.includes(o.id) ? { ...o, aConfirmer: false } : o)))
        retirerOperations(action === "planifier" ? [] : ids)
        setVersionCalendrier((v) => v + 1)
        const recoltes = action === "fait" && lot.type === "recolte"
        toast({
          title: `${count} ${TITRES_ACTION[action][count > 1 ? 1 : 0]}`,
          description:
            action === "solder"
              ? "Conservées comme non réalisées. « Préparer la saison » proposera celles de l’an prochain."
              : action === "ecarter" ? "« Préparer la saison » les proposera de nouveau l’an prochain."
              : recoltes && ids.length > 1 ? "Aucun poids n’est entré en stock : pesez chaque récolte depuis l’onglet Opérations."
              : resteAuRegistre,
        })
        if (recoltes && ids.length === 1) setRecolteOp({ ...aTraiter[0], fait: true, date: todayLocalISO() })
        return true
      } catch (err) {
        toast({
          variant: "destructive",
          title: "Traitement impossible",
          description: err instanceof Error ? err.message : undefined,
        })
        // Un arbre retiré ou un lot clos ailleurs quitte la liste : le même geste passe alors pour les autres.
        void relireOperations()
        setVersionCalendrier((v) => v + 1)
        return false
      } finally {
        setEnCours(null)
        traitementEnCours.current = false
      }
    },
    [toast, retirerOperations, relireOperations, demanderRegistre]
  )

  const saisonsDepassees = React.useMemo(() => lotsParSaison(lotsDepasses), [lotsDepasses])

  /** Clôt UNE saison, celle qui est nommée : la liste réunit toutes les années. */
  const solderSaison = React.useCallback(async ({ saison, lots, ids }: (typeof saisonsDepassees)[number]) => {
    if (traitementEnCours.current) return
    traitementEnCours.current = true
    setEnCours("tout-solder")
    const nom = saison === null ? "sans date" : `${saison}`
    try {
      const gestes = lots.slice(0, 5).map((lot) => `${lot.libelle} (${[lot.fenetre, effectifLot(lot)].filter(Boolean).join(", ")})`)
      if (lots.length > 5) gestes.push(`et ${lots.length - 5} autre${lots.length > 6 ? "s" : ""} travaux`)
      const accord = await confirmDialog(
        `${ids.length > 1 ? `${ids.length} interventions seront closes` : "1 intervention sera close"} sans être notées comme faites : ${gestes.join(" ; ")}. Les autres années ne changent pas.`,
        { title: `Solder la saison ${nom} ?`, confirmLabel: `Solder ${nom}`, variant: "warning" },
      )
      if (!accord) return
      const res = await fetch("/api/arbres/operations/bulk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids, action: "solder", jour: todayLocalISO() }),
      })
      if (!res.ok) {
        const payload = await res.json().catch(() => null)
        throw new Error(payload?.error || "échec")
      }
      const { count } = await res.json()
      retirerOperations(ids)
      setVersionCalendrier((v) => v + 1)
      toast({
        title: `${count} ${count > 1 ? "opérations soldées" : "opération soldée"}`,
        description: `Saison ${nom} close. Ces travaux restent dans l'historique comme non réalisés.`,
      })
    } catch (err) {
      toast({
        variant: "destructive",
        title: "Traitement impossible",
        description: err instanceof Error ? err.message : undefined,
      })
    } finally {
      setEnCours(null)
      traitementEnCours.current = false
    }
  }, [toast, retirerOperations])

  // Arbres suivis en lot : un effectif et une espèce, ni type, ni âge, ni état par arbre.
  const enLot = data?.stats.arbresEnLot ?? 0
  const horsLots = enLot > 0 ? " Hors arbres suivis en lot." : ""

  // Lianes fruitières (kiwi, vigne) : type d'arbre à part entière depuis le 2026-10-19.
  const nbLianes = data?.stats.arbresLianes ?? 0

  // Feedback Marc 2026-05-16 — V4 Bug 5 : afficher "+0% vs 2025"
  // quand 2025 = 0 kg est trompeur (Maraîchage affichait "Pas de
  // comparatif" dans le même cas). On expose désormais un flag
  // `hasComparatif` pour rendre "N/A" si N-1 < 5 kg (seuil de
  // pertinence) comme dans potager/CalendrierTab.
  const yearDiff = React.useMemo(() => {
    if (!data?.stats) return { diff: 0, percent: "0", hasComparatif: false }
    const current = data.stats.recoltesFruitsAnnee
    const previous = data.stats.recoltesFruitsAnneePrecedente
    const hasComparatif = previous >= 5 && year <= new Date().getFullYear()
    const diff = current - previous
    const percent = previous > 0 ? Math.round((diff / previous) * 100) : 0
    return { diff, percent: percent.toString(), hasComparatif }
  }, [data?.stats, year])

  const [delaiOp, setDelaiOp] = React.useState<OperationDelai | null>(null)

  const cocherFait = async (op: OperationArbre) => {
    try {
      const res = await fetch(`/api/arbres/operations/${op.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fait: true, date: todayLocalISO() }),
      })
      if (res.ok) {
        retirerOperations([op.id])
        setVersionCalendrier((v) => v + 1)
        toast({ title: "Fait !" })
        if (op.type === "recolte") setRecolteOp({ ...op, fait: true, date: todayLocalISO() })
        // Traitement coché « fait » sans délai : on le demande sur place.
        const maj = (await res.json().catch(() => null)) as OperationDelai | null
        if (maj && delaiTraitementASaisir(maj)) setDelaiOp(maj)
      } else {
        const refus = await res.json().catch(() => null)
        toast({ variant: "destructive", title: "Validation impossible", description: refus?.error })
        // L'arbre a été retiré, le lot clos ou le travail supprimé ailleurs : les listes montrent l'état du moment.
        void relireOperations()
        setVersionCalendrier((v) => v + 1)
      }
    } catch {
      toast({ variant: "destructive", title: "Erreur" })
    }
  }

  cocherTelQuel.current = (op) => void cocherFait(op)
  const handleMarkDone = (op: OperationArbre) => {
    if (estTraitementDeLotPrevu(op)) demanderRegistre(op)
    else void cocherFait(op)
  }

  return (
    <div className="space-y-6">
      <DelaiTraitementDialog operation={delaiOp} onClose={() => setDelaiOp(null)} />
      {traitementFait}
      <ApresRecolteDialog operation={recolteOp} onClose={() => setRecolteOp(null)} onChange={() => void relireChiffres()} />
      <PreparerSaisonDialog ouvert={saisonOuverte} onClose={() => setSaisonOuverte(false)} onFait={() => { void relireOperations(); setVersionCalendrier((v) => v + 1) }} />
      {/* Stats Cards */}
      {echec.chiffres ? <EchecChargement message={`Les chiffres du verger en ${year} n’ont pas pu être chargés.`} onReessayer={reessayer} /> : (
      <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
        <Card className={kpiCardClass("neutre")}>
          <CardHeader className="pb-1 pt-3 px-4">
            <CardDescription className={`${kpiSubtleClass("neutre")} text-xs`}>Total arbres</CardDescription>
            <CardTitle className="text-2xl">
              {/* QA Hélène 2026-05-15 — Bug #9 : on garde l'ancienne
                  valeur visible pendant le refetch (stale-while-revalidate)
                  pour éviter le big number absent ~2s pendant qu'on
                  recharge après un ajout. Skeleton seulement au premier
                  chargement (data = null). */}
              {data == null ? <Skeleton className="h-8 w-12 bg-slate-500" /> : data.stats.arbresTotal || 0}
            </CardTitle>
          </CardHeader>
          <CardContent className="pb-3 px-4">
            <p className={`text-xs ${kpiSubtleClass("neutre")}`}>{data?.stats.arbresProductifs || 0} fruitiers productifs</p>
            {enLot > 0 && (
              <p className={`text-xs ${kpiSubtleClass("neutre")}`}>
                dont {enLot} en lot ({data?.stats.nbLots} lot{(data?.stats.nbLots ?? 0) > 1 ? "s" : ""})
              </p>
            )}
            {/* Fix verger 2026-05-31 (bug #2) — Rend explicite l'écart entre
                le total verger (tous les arbres) et la liste Parcelles (arbres
                rattachés à une parcelle) : N arbre(s) orphelin(s) sans
                parcelle. */}
            {data?.stats.arbresSansParcelle ? (
              <p className={`text-xs ${kpiSubtleClass("neutre")}`}>
                dont {data.stats.arbresSansParcelle} sans parcelle
              </p>
            ) : null}
          </CardContent>
        </Card>

        {/* Bug #6 — Surface verger (ha) */}
        <Card className={kpiCardClass("neutre")}>
          <CardHeader className="pb-1 pt-3 px-4">
            <CardDescription className={`${kpiSubtleClass("neutre")} text-xs`}>Surface verger</CardDescription>
            <CardTitle className="text-2xl">
              {loading ? <Skeleton className="h-8 w-16 bg-slate-500" /> : `${formatNombre(data?.stats.surfaceVergerHa ?? 0, 4)} ha`}
            </CardTitle>
          </CardHeader>
          <CardContent className="pb-3 px-4">
            <p className={`text-xs ${kpiSubtleClass("neutre")}`}>
              Parcelles avec arbres
            </p>
          </CardContent>
        </Card>

        <Card className={kpiCardClass("neutre")}>
          <CardHeader className="pb-1 pt-3 px-4">
            <CardDescription className={`${kpiSubtleClass("neutre")} text-xs`}>Fruitiers</CardDescription>
            <CardTitle className="text-2xl">
              {loading ? <Skeleton className="h-8 w-12 bg-slate-500" /> : data?.stats.arbresFruitiers || 0}
            </CardTitle>
          </CardHeader>
          <CardContent className="pb-3 px-4">
            <p className={`text-xs ${kpiSubtleClass("neutre")}`}>
              + {data?.stats.arbresPetitsFruits || 0} petits fruits
              {nbLianes > 0 ? `, ${nbLianes} liane${nbLianes > 1 ? "s" : ""}` : ""}
              {enLot > 0 ? " (hors lots)" : ""}
            </p>
          </CardContent>
        </Card>

        <Card className={kpiCardClass("revenu")}>
          <CardHeader className="pb-1 pt-3 px-4">
            <CardDescription className={`${kpiSubtleClass("revenu")} text-xs`}>Récoltes fruits {year}</CardDescription>
            <CardTitle className="text-2xl">
              {loading ? <Skeleton className="h-8 w-16 bg-emerald-400" /> : `${formatNombre(data?.stats.recoltesFruitsAnnee ?? 0, 3)} kg`}
            </CardTitle>
          </CardHeader>
          <CardContent className="pb-3 px-4">
            {yearDiff.hasComparatif ? (
              <div className="flex items-center gap-1 text-xs">
                {yearDiff.diff >= 0 ? (
                  <TrendingUp className="h-3 w-3 text-green-200" />
                ) : (
                  <TrendingDown className="h-3 w-3 text-red-200" />
                )}
                <span className={yearDiff.diff >= 0 ? "text-green-200" : "text-red-200"}>
                  {yearDiff.diff >= 0 ? "+" : ""}{yearDiff.percent}% vs {year - 1}{year === new Date().getFullYear() && " à la même date"}
                </span>
              </div>
            ) : (
              <p className={`text-[10px] ${kpiSubtleClass("revenu")} italic`}>
                Pas de comparatif N-1 disponible
              </p>
            )}
          </CardContent>
        </Card>

        <Card className={kpiCardClass("revenu")}>
          <CardHeader className="pb-1 pt-3 px-4">
            <CardDescription className={`${kpiSubtleClass("revenu")} text-xs`}>Production bois</CardDescription>
            <CardTitle className="text-2xl">
              {loading ? <Skeleton className="h-8 w-16 bg-emerald-400" /> : !data?.stats.productionBoisAnnee && data?.stats.productionBoisKg ? libellePoidsBois(data.stats.productionBoisKg) : libelleVolumeBois(data?.stats.productionBoisAnnee || 0)}
            </CardTitle>
          </CardHeader>
          <CardContent className="pb-3 px-4">
            <p className={`text-xs ${kpiSubtleClass("revenu")}`}>
              {data?.stats.productionBoisAnnee && data.stats.productionBoisKg ? `+ ${libellePoidsBois(data.stats.productionBoisKg)} sans volume · ` : ""}
              {data?.stats.venteBoisAnnee ? `${devise === null ? "—" : formatMontantDevise(data.stats.venteBoisAnnee, devise)} vendus` : "Aucune vente"}
            </p>
          </CardContent>
        </Card>
      </div>
      )}

      {/* Bug #6 — Pyramide d'âge + Top 5 espèces */}
      {(data?.stats.pyramideAge || data?.stats.topEspeces) && (
        <div className="grid gap-3 lg:grid-cols-2">
          {data?.stats.pyramideAge && (
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base flex items-center gap-2">
                  <TreeDeciduous className="h-4 w-4 text-lime-600" />
                  Pyramide d&apos;âge des arbres
                </CardTitle>
                <CardDescription className="text-xs">
                  Tranches d&apos;âge des fruitiers, petits fruits et lianes (basé sur la date de plantation).{horsLots}
                </CardDescription>
              </CardHeader>
              <CardContent>
                {(() => {
                  const p = data.stats.pyramideAge!
                  const totalAvecDate = p.age_0_5 + p.age_5_15 + p.age_15_30 + p.age_30_plus
                  // Bug #20 — Barres figées à 0 sans contexte clair :
                  // si TOUS les arbres sont sans date de plantation, on
                  // remplace la pyramide vide par un message d'invitation
                  // à compléter la donnée (utile pour les aides PCAE/HVE).
                  if (totalAvecDate === 0) {
                    return (
                      <div className="text-center py-6 space-y-2">
                        <p className="text-sm text-slate-700">
                          {p.sansDate} arbre(s) sans date de plantation.
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Renseignez la date de plantation pour calculer la pyramide d&apos;âge
                          (utile aux dossiers PCAE / HVE).
                        </p>
                        <Link
                          href="/verger?tab=arbres"
                          className="inline-block text-xs px-3 py-1.5 rounded-md bg-emerald-600 text-white hover:bg-emerald-700"
                        >
                          Compléter les dates
                        </Link>
                      </div>
                    )
                  }
                  const max = Math.max(p.age_0_5, p.age_5_15, p.age_15_30, p.age_30_plus, 1)
                  const tranches: { label: string; n: number; color: string }[] = [
                    { label: "0 – 5 ans", n: p.age_0_5, color: "bg-emerald-400" },
                    { label: "5 – 15 ans", n: p.age_5_15, color: "bg-lime-500" },
                    { label: "15 – 30 ans", n: p.age_15_30, color: "bg-amber-500" },
                    { label: "30 ans et +", n: p.age_30_plus, color: "bg-orange-600" },
                  ]
                  return (
                    <div className="space-y-2">
                      {tranches.map((t) => (
                        <div key={t.label} className="flex items-center gap-3 text-xs">
                          <div className="w-24 text-muted-foreground">{t.label}</div>
                          <div className="flex-1 h-5 bg-slate-100 rounded overflow-hidden">
                            <div
                              className={`h-full ${t.color}`}
                              style={{ width: `${(t.n / max) * 100}%` }}
                            />
                          </div>
                          <div className="w-12 text-right font-medium">{t.n}</div>
                        </div>
                      ))}
                      {p.sansDate > 0 && (
                        <p className="text-xs text-muted-foreground italic mt-2">
                          {p.sansDate} arbre(s) sans date de plantation
                        </p>
                      )}
                    </div>
                  )
                })()}
              </CardContent>
            </Card>
          )}

          {data?.stats.topEspeces && data.stats.topEspeces.length > 0 && (
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base flex items-center gap-2">
                  <Apple className="h-4 w-4 text-orange-500" />
                  Top espèces du verger
                </CardTitle>
                <CardDescription className="text-xs">
                  Répartition par nombre d&apos;arbres.{horsLots}
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="h-[240px] w-full min-w-0">
                  {/* QA Hélène 2026-05-15 — Bug #4 : `key` basé sur la
                      signature des données force un remount complet
                      quand on ajoute/supprime un arbre, sinon Recharts
                      gardait l'ancien tracé en cache. */}
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart key={data.stats.topEspeces.map((e) => `${e.espece}:${e.count}`).join("|")}>
                      <Pie
                        data={data.stats.topEspeces}
                        cx="50%"
                        cy="45%"
                        innerRadius={35}
                        outerRadius={65}
                        dataKey="count"
                        nameKey="espece"
                        label={false}
                        isAnimationActive={false}
                      >
                        {data.stats.topEspeces.map((_, i) => (
                          <Cell
                            key={i}
                            fill={["#84cc16", "#10b981", "#f59e0b", "#ef4444", "#8b5cf6", "#6b7280"][i % 6]}
                          />
                        ))}
                      </Pie>
                      {/* Bug feedback testeur 2026-05-26 (cmpmqxcwf) — les
                          valeurs n'étaient lisibles qu'au survol. On affiche
                          désormais le nb d'arbres + % directement dans la
                          légende et le tooltip (donut auto-explicatif). */}
                      <Tooltip
                        formatter={(value, name) => {
                          const total = data.stats.topEspeces!.reduce((s, e) => s + e.count, 0)
                          const pct = total > 0 ? Math.round((Number(value) / total) * 100) : 0
                          return [`${value} arbre${Number(value) > 1 ? "s" : ""} (${pct}%)`, name as string]
                        }}
                      />
                      <Legend
                        verticalAlign="bottom"
                        height={36}
                        wrapperStyle={{ fontSize: 11 }}
                        formatter={(value) => {
                          const item = data.stats.topEspeces!.find((e) => e.espece === value)
                          return `${value}${item ? ` (${item.count})` : ""}`
                        }}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              </CardContent>
            </Card>
          )}
        </div>
      )}

      {/* Calendrier des operations */}
      <VergerCalendarView year={year} rafraichir={versionCalendrier} onToggleFait={relireOperations} onRecoltes={relireChiffres} />

      {/* Calendrier d'entretien par espece */}
      {echec.arbres && <EchecChargement message="Les arbres n’ont pas pu être chargés : la frise d’entretien et les arbres à surveiller manquent." onReessayer={reessayer} />}
      {especesUtilisateur.length > 0 && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base flex items-center gap-2">
              <Wrench className="h-4 w-4 text-purple-600" />
              Calendrier d&apos;entretien par espèce
            </CardTitle>
            <CardDescription>
              Périodes recommandées de taille, traitement, fertilisation et récolte
            </CardDescription>
          </CardHeader>
          <CardContent>
            <TreeCareGantt especes={especesUtilisateur} />
          </CardContent>
        </Card>
      )}

      {/* Graphiques */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base flex items-center gap-2">
              <Apple className="h-4 w-4 text-orange-500" />
              Récoltes fruits par mois
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="h-[250px] w-full min-w-0">
              {data?.charts.recoltesFruitsMois && (
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={data.charts.recoltesFruitsMois}>
                    <CartesianGrid strokeDasharray="3 3" />
                    {/* QA cmsqn3n9s — sans interval=0, Recharts saute des ticks (« Nov » absent, trou visible entre Oct et Déc) */}
                    <XAxis dataKey="mois" tick={{ fontSize: 10 }} interval={0} />
                    <YAxis tick={{ fontSize: 12 }} />
                    <Tooltip
                      formatter={(value) => [`${formatNombre(Number(value), 3)} kg`, "Récolte"]}
                      labelStyle={{ fontWeight: "bold" }}
                    />
                    <Area
                      type="monotone"
                      dataKey="quantite"
                      stroke="#f97316"
                      fill="#fed7aa"
                      strokeWidth={2}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              )}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base flex items-center gap-2">
              <Axe className="h-4 w-4 text-amber-600" />
              Production bois par mois
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="h-[250px] w-full min-w-0">
              {data?.charts.productionBoisMois && (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.charts.productionBoisMois}>
                    <CartesianGrid strokeDasharray="3 3" />
                    {/* QA cmsqn3n9s — sans interval=0, Recharts saute des ticks (« Nov » absent, trou visible entre Oct et Déc) */}
                    <XAxis dataKey="mois" tick={{ fontSize: 10 }} interval={0} />
                    <YAxis tick={{ fontSize: 12 }} />
                    <Tooltip
                      formatter={(value) => [`${formatNombre(Number(value), 3)} m³`, "Volume"]}
                      labelStyle={{ fontWeight: "bold" }}
                    />
                    <Bar dataKey="volumeM3" fill="#d97706" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base flex items-center gap-2">
              <TreeDeciduous className="h-4 w-4 text-lime-600" />
              Répartition par type
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="h-[250px] w-full min-w-0">
              {/* QA Hélène 2026-05-15 — Bug #5 : avec un seul type
                  d'arbres (ex. 21 fruitiers, 0 autre), Recharts dessinait
                  un mini-arc 5 % au lieu d'un disque plein. On affiche
                  désormais un disque plein quand il n'y a qu'une seule
                  catégorie + le re-render forcé par `key` (cf #4). */}
              {data?.charts.arbresParType && data.charts.arbresParType.length > 0 && (
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart key={data.charts.arbresParType.map((e) => `${e.type}:${e.count}`).join("|")}>
                    <Pie
                      data={data.charts.arbresParType}
                      cx="50%"
                      cy="50%"
                      innerRadius={data.charts.arbresParType.length === 1 ? 0 : 50}
                      outerRadius={80}
                      startAngle={90}
                      endAngle={data.charts.arbresParType.length === 1 ? -270 : 450}
                      dataKey="count"
                      nameKey="type"
                      isAnimationActive={false}
                      label={({ name, value }) => `${name}: ${value}`}
                    >
                      {data.charts.arbresParType.map((entry, index) => (
                        <Cell key={`cell-${index}`} fill={entry.couleur} />
                      ))}
                    </Pie>
                    <Legend />
                    <Tooltip />
                  </PieChart>
                </ResponsiveContainer>
              )}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-green-600" />
              Top récoltes par arbre
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="h-[250px] w-full min-w-0">
              {data?.charts.topRecoltesArbres && data.charts.topRecoltesArbres.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.charts.topRecoltesArbres} layout="vertical">
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis type="number" tick={{ fontSize: 12 }} />
                    <YAxis
                      type="category"
                      dataKey="nom"
                      tick={{ fontSize: 11 }}
                      width={100}
                    />
                    <Tooltip
                      formatter={(value) => [`${formatNombre(Number(value), 3)} kg`, "Récolte"]}
                    />
                    <Bar dataKey="quantite" fill="#22c55e" radius={[0, 4, 4, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-full flex items-center justify-center text-muted-foreground">
                  Aucune récolte enregistrée
                </div>
              )}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Tâches d'entretien — regroupées par geste agricole, pas par ligne de
          base. Un verger de 86 arbres produit des lots de dizaines d'opérations
          identiques : la liste plate demandait un appui par arbre. */}
      <div className="space-y-6">
        <Card className="border-lime-200">
          <CardHeader className="pb-2">
            <CardTitle className="text-base flex items-center gap-2 text-lime-800">
              <ClipboardCheck className="h-4 w-4 text-lime-600" />
              À faire maintenant ({compteurs.aFaire})
            </CardTitle>
            <CardDescription>
              Opérations dont la fenêtre est ouverte aujourd’hui, la plus urgente en premier.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {echec.operations ? (
              <EchecChargement message="Les opérations du verger n’ont pas pu être chargées." onReessayer={reessayer} />
            ) : lotsAFaire.length === 0 ? (
              <p className="text-muted-foreground text-sm">
                Rien à faire aujourd’hui au verger.
              </p>
            ) : (
              <div className="space-y-2">
                {lotsAFaire.map((lot) => (
                  <LotCard
                    key={lot.cle}
                    lot={lot}
                    variante="a_faire"
                    deplie={!!lotsDeplies[lot.cle]}
                    onToggle={() =>
                      setLotsDeplies((prev) => ({ ...prev, [lot.cle]: !prev[lot.cle] }))
                    }
                    enCours={enCours}
                    onTraiterLot={traiterLot}
                    onMarquerFait={handleMarkDone}
                  />
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        {compteurs.aDecider > 0 && (
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base flex items-center gap-2">
                <HelpCircle className="h-4 w-4 text-slate-500" aria-hidden="true" />
                À décider ({compteurs.aDecider})
              </CardTitle>
              <CardDescription>
                Greffes et traitements possibles selon l’espèce. Tant que rien n’est planifié, ils ne comptent ni dans les travaux, ni dans le temps, ni dans le budget.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              {aDeciderMaintenant.map((lot) => (
                <LotADecider key={lot.cle} lot={lot} enCours={enCours} onDecider={traiterLot} onReporter={reporter} />
              ))}
              {aDeciderPlusTard.length > 0 && (
                <details className="rounded-lg border border-lin-doux">
                  <summary className="flex min-h-11 cursor-pointer items-center px-3 text-sm font-medium">Remis à plus tard ({aDeciderPlusTard.length})</summary>
                  <div className="space-y-2 border-t border-lin-doux p-2">
                    {aDeciderPlusTard.map((lot) => <LotADecider key={lot.cle} lot={lot} enCours={enCours} onDecider={traiterLot} />)}
                  </div>
                </details>
              )}
            </CardContent>
          </Card>
        )}

        <Card>
          <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 space-y-0 pb-2">
            <CardTitle className="text-base flex items-center gap-2">
              <CalendarClock className="h-4 w-4 text-slate-500" />
              À venir ({compteurs.aVenir})
            </CardTitle>
            {peutEcrire && (
              <Button variant="outline" className="h-11" onClick={() => setSaisonOuverte(true)}>
                <CalendarRange className="mr-1 h-4 w-4" aria-hidden="true" />
                Préparer la saison
              </Button>
            )}
          </CardHeader>
          <CardContent>
            {lotsAVenir.length === 0 ? (
              <p className="text-muted-foreground text-sm">{echec.operations ? "Non chargées" : "Aucune opération planifiée"}</p>
            ) : (
              <div className="space-y-2">
                {lotsAVenir.map((lot) => (
                  <LotCard
                    key={lot.cle}
                    lot={lot}
                    variante="a_venir"
                    deplie={!!lotsDeplies[lot.cle]}
                    onToggle={() =>
                      setLotsDeplies((prev) => ({ ...prev, [lot.cle]: !prev[lot.cle] }))
                    }
                    enCours={enCours}
                    onTraiterLot={traiterLot}
                    onMarquerFait={handleMarkDone}
                  />
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Hors saison : masqué du flux de travail. Une opération dont la fenêtre
            est refermée n'est plus faisable cette année — l'afficher parmi les
            tâches était la principale source d'incohérence (125 lignes « en
            retard » impossibles à honorer). On la sort donc des listes, sans
            l'effacer : une ligne sobre permet de solder la saison et de garder
            la trace de ce qui n'a pas été fait. */}
        {compteurs.depassees > 0 && (
          <div className="rounded-lg border border-dashed bg-muted/30 px-3 py-2 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-muted-foreground">
                {compteurs.depassees}{" "}
                {compteurs.depassees > 1 ? "opérations sont hors saison" : "opération est hors saison"}{" "}
                et ne {compteurs.depassees > 1 ? "sont" : "est"} plus réalisable
                {compteurs.depassees > 1 ? "s" : ""} cette année. Masquée
                {compteurs.depassees > 1 ? "s" : ""} des tâches ; « Préparer la saison »
                proposera celle{compteurs.depassees > 1 ? "s" : ""} de l’an prochain.
              </p>
              <div className="flex flex-wrap items-center gap-1">
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-muted-foreground"
                  aria-expanded={fenetresDepasseesDepliees}
                  onClick={() => setFenetresDepasseesDepliees((prev) => !prev)}
                >
                  {fenetresDepasseesDepliees ? (
                    <ChevronDown className="h-4 w-4 mr-1" />
                  ) : (
                    <ChevronRight className="h-4 w-4 mr-1" />
                  )}
                  Détail
                </Button>
                {saisonsDepassees.map((s) => (
                  <Button
                    key={s.saison ?? "sans-date"}
                    size="sm"
                    variant="outline"
                    disabled={!peutEcrire || enCours !== null}
                    onClick={() => solderSaison(s)}
                  >
                    <Archive className="h-4 w-4 mr-1" />
                    Solder {s.saison ?? "sans date"} ({s.ids.length})
                  </Button>
                ))}
              </div>
            </div>
            {fenetresDepasseesDepliees && (
              <div className="mt-2 space-y-2">
                {lotsDepasses.map((lot) => (
                  <LotCard
                    key={lot.cle}
                    lot={lot}
                    variante="depassee"
                    deplie={!!lotsDeplies[lot.cle]}
                    onToggle={() =>
                      setLotsDeplies((prev) => ({ ...prev, [lot.cle]: !prev[lot.cle] }))
                    }
                    enCours={enCours}
                    onTraiterLot={traiterLot}
                    onMarquerFait={handleMarkDone}
                  />
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Arbres a surveiller */}
      {arbresAttention.length > 0 && (
        <Card className="border-yellow-200">
          <CardHeader className="pb-2">
            <CardTitle className="text-base flex items-center gap-2 text-yellow-700">
              <TreeDeciduous className="h-4 w-4" />
              Arbres à surveiller ({arbresAttention.length})
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="rounded-lg border border-lin-doux bg-craie">
              {arbresAttention.map((arbre) => {
                const mauvais = arbre.etat === "mauvais"
                return (
                  <LigneRegistre
                    key={arbre.id}
                    etat={mauvais ? "critique" : "attention"}
                    titre={arbre.nom}
                    meta={[arbre.type.replace("_", " ")]}
                    pastille={
                      <PastilleEtat
                        etat={mauvais ? "critique" : "attention"}
                        libelle={mauvais ? "Mauvais état" : `À surveiller · ${arbre.etat}`}
                        className="hidden sm:inline-flex"
                      />
                    }
                    action={{ libelle: "Voir", href: `/verger/${arbre.id}` }}
                  />
                )
              })}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  )
}
