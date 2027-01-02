"use client"

/**
 * Vue Calendrier mensuel pour les operations du verger
 * Affiche les operations planifiees et realisees sur une grille mensuelle
 */

import { jourCivilStocke } from "@/lib/jour-civil"
import { EchecChargement } from "@/components/verger/EchecChargement"
import { useDerniereDemande } from "@/hooks/use-derniere-demande"
import { todayLocalISO } from "@/lib/format-utils"
import * as React from "react"
import Link from "next/link"
import {
  format,
  startOfMonth,
  endOfMonth,
  startOfWeek,
  endOfWeek,
  addDays,
  isSameMonth,
  isToday,
  addMonths,
  subMonths,
} from "date-fns"
import { fr } from "date-fns/locale"
import {
  Apple,
  ChevronLeft,
  ChevronRight,
  Scissors,
  GitMerge,
  SprayCan,
  Flower2,
  Wrench,
  Check,
} from "lucide-react"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Skeleton } from "@/components/ui/skeleton"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet"
import { useToast } from "@/hooks/use-toast"
import { usePeutEcrire } from "@/components/exploitation/ZoneSaisie"
import { dateReferenceOperationArbre } from "@/lib/verger/annee-operation"
import { libelleOperationArbre, nomOperationArbre } from "@/lib/verger/operation-label"
import { cibleDe, type LigneCiblee } from "@/lib/verger/cible"
import { actionnable, FOCUS_INTERIEUR } from "@/lib/clavier"
import { ApresRecolteDialog } from "@/components/verger/ApresRecolteDialog"
import { DelaiTraitementDialog } from "@/components/verger/DelaiTraitementDialog"
import { confirmerAvantEcheance } from "@/components/verger/confirmer-echeance"
import { estTraitementDeLotPrevu, useTraitementLotFait } from "@/components/verger/TraitementLotFait"
import { delaiTraitementASaisir, type OperationDelai } from "@/lib/verger/delai-traitement"

interface OperationEvent extends LigneCiblee {
  id: number
  arbreId: number | null
  lotArbresId?: number | null
  type: string
  date: string
  datePrevue: string | null
  fenetreDebut?: string | null
  dateLimite?: string | null
  fait: boolean
  /** Opération soldée (abandonnée) : ni faite ni à faire. */
  abandonneeLe?: string | null
  /** Proposée par le référentiel, pas encore décidée. */
  aConfirmer?: boolean
  effectifConcerne?: number | null
  description: string | null
  produit: string | null
  quantite: number | null
  unite: string | null
  dar?: number | null
  notes: string | null
  cout: number | null
}

/** Une proposition n'est pas un travail prévu : elle se décide dans « À décider ». */
const dansLaGrille = (op: OperationEvent) => op.fait || !op.aConfirmer

interface VergerCalendarViewProps {
  year: number
  /** Appelé quand le serveur a validé ou annulé une opération : les listes voisines se relisent. */
  onToggleFait?: () => void
  /** Une récolte vient d'être pesée ou reliée : les chiffres voisins se relisent. */
  onRecoltes?: () => void
  /** Compteur du parent : chaque changement fait relire les opérations (D365). */
  rafraichir?: number
}

const TYPE_CONFIG: Record<string, { icon: React.ComponentType<{ className?: string }>; color: string; bg: string; label: string }> = {
  taille: { icon: Scissors, color: "text-violet-600", bg: "bg-violet-100", label: "Taille" },
  greffe: { icon: GitMerge, color: "text-emerald-600", bg: "bg-emerald-100", label: "Greffe" },
  traitement: { icon: SprayCan, color: "text-red-500", bg: "bg-red-100", label: "Traitement" },
  fertilisation: { icon: Flower2, color: "text-amber-600", bg: "bg-amber-100", label: "Fertilisation" },
  recolte: { icon: Apple, color: "text-green-600", bg: "bg-green-100", label: "Récolte" },
  autre: { icon: Wrench, color: "text-slate-600", bg: "bg-slate-100", label: "Autre" },
}

/** Type affiché : un type inconnu de la légende se range sous « Autre ». */
const typeAffiche = (op: OperationEvent) => (op.type in TYPE_CONFIG ? op.type : "autre")

const WEEK_DAYS = ["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"]

export function VergerCalendarView({ year, rafraichir = 0, onToggleFait, onRecoltes }: VergerCalendarViewProps) {
  const peutEcrire = usePeutEcrire()
  const { toast } = useToast()
  const [currentMonth, setCurrentMonth] = React.useState(() => {
    const now = new Date()
    return new Date(year, now.getMonth(), 1)
  })
  const [operations, setOperations] = React.useState<OperationEvent[]>([])
  const [isLoading, setIsLoading] = React.useState(true)
  const [nonCharge, setNonCharge] = React.useState(false)
  const [openPopoverDay, setOpenPopoverDay] = React.useState<string | null>(null)
  const [selectedDayForMobile, setSelectedDayForMobile] = React.useState<{
    date: Date
    events: OperationEvent[]
  } | null>(null)
  const [daySheetOpen, setDaySheetOpen] = React.useState(false)
  // La légende filtre la grille : rien de choisi, tout s'affiche (ticket du 2026-08-16).
  const [typesChoisis, setTypesChoisis] = React.useState<ReadonlySet<string>>(() => new Set())
  const basculerType = (type: string) =>
    setTypesChoisis((courant) => {
      const suivant = new Set(courant)
      if (!suivant.delete(type)) suivant.add(type)
      return suivant
    })

  // Update month when year changes
  React.useEffect(() => {
    setCurrentMonth((prev) => new Date(year, prev.getMonth(), 1))
  }, [year])

  // Fetch operations for the displayed year. On suit l'année du mois
  // affiché (et pas seulement la prop `year`) : prev/next permet de
  // naviguer vers déc. N-1 / janv. N+1, qui restaient vides faute de
  // refetch.
  const displayedYear = currentMonth.getFullYear()
  const derniereDemande = useDerniereDemande()
  const fetchOps = React.useCallback(async () => {
    const actuelle = derniereDemande()
    setIsLoading(true)
    try {
      const res = await fetch(`/api/arbres/operations?annee=${displayedYear}`)
      if (!res.ok) throw new Error("mois non chargé")
      const lues: OperationEvent[] = await res.json()
      if (!actuelle()) return
      setOperations(lues.filter(dansLaGrille))
      setNonCharge(false)
    } catch {
      if (!actuelle()) return
      // Un mois non lu n'est pas un mois sans travaux.
      setOperations([])
      setNonCharge(true)
    } finally {
      if (actuelle()) setIsLoading(false)
    }
  }, [displayedYear, derniereDemande])
  React.useEffect(() => { void fetchOps() }, [fetchOps, rafraichir])

  const prevMonth = () => setCurrentMonth(subMonths(currentMonth, 1))
  const nextMonth = () => setCurrentMonth(addMonths(currentMonth, 1))
  const goToToday = () => setCurrentMonth(startOfMonth(new Date()))

  const [delaiOp, setDelaiOp] = React.useState<OperationDelai | null>(null)
  const [recolteOp, setRecolteOp] = React.useState<OperationEvent | null>(null)

  const basculerFait = async (op: OperationEvent) => {
    if (!op.fait && !(await confirmerAvantEcheance([op]))) return
    try {
      const res = await fetch(`/api/arbres/operations/${op.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fait: !op.fait,
          ...(op.fait ? {} : { date: todayLocalISO() }),
        }),
      })
      if (res.ok) {
        // L'écran reprend la date enregistrée : une opération faite se range au
        // jour de sa réalisation, pas à sa date prévue (équipe debug, D110).
        const maj = (await res.json().catch(() => null)) as (OperationDelai & { fait?: boolean; aConfirmer?: boolean; date?: string; datePrevue?: string | null }) | null
        setOperations((prev) =>
          prev.map((o) => (o.id === op.id
            ? { ...o, fait: maj?.fait ?? !op.fait, aConfirmer: maj?.aConfirmer ?? o.aConfirmer, date: maj?.date ?? o.date, datePrevue: maj?.datePrevue !== undefined ? maj.datePrevue : o.datePrevue }
            : o)).filter(dansLaGrille)
        )
        onToggleFait?.()
        toast({ title: op.fait ? "Remis en attente" : "Fait !" })
        if (!op.fait && op.type === "recolte") setRecolteOp({ ...op, fait: true, date: todayLocalISO() })
        // Traitement coché « fait » sans délai : on le demande sur place.
        if (!op.fait && maj && delaiTraitementASaisir(maj)) setDelaiOp(maj)
      } else {
        const refus = await res.json().catch(() => null)
        toast({ variant: "destructive", title: "Mise à jour refusée", description: refus?.error })
        // L'arbre a été retiré, le lot clos ou le travail supprimé ailleurs : le mois montre l'état du moment.
        void fetchOps()
        onToggleFait?.()
      }
    } catch {
      toast({ variant: "destructive", title: "Erreur" })
    }
  }

  // Traitement prévu sur un lot : le registre se remplit avant de cocher.
  const { demander: demanderRegistre, dialogue: traitementFait } = useTraitementLotFait<OperationEvent>((op) => void basculerFait(op))
  const handleToggleFait = (op: OperationEvent) => {
    if (estTraitementDeLotPrevu(op)) demanderRegistre(op)
    else void basculerFait(op)
  }

  // Build calendar grid. Mémoïsé sur le mois affiché : un tableau recréé à
  // chaque rendu relançait le décompte du mois, qui en dépend.
  const days = React.useMemo(() => {
    const calendarStart = startOfWeek(startOfMonth(currentMonth), { weekStartsOn: 1 })
    const calendarEnd = endOfWeek(endOfMonth(currentMonth), { weekStartsOn: 1 })
    const jours: Date[] = []
    for (let day = calendarStart; day <= calendarEnd; day = addDays(day, 1)) {
      jours.push(day)
    }
    return jours
  }, [currentMonth])

  // Group operations by day (use datePrevue for planned, date for done)
  const eventsByDay = React.useMemo(() => {
    const map = new Map<string, OperationEvent[]>()
    operations.forEach((op) => {
      if (typesChoisis.size > 0 && !typesChoisis.has(typeAffiche(op))) return
      // Ticket cmsogc0z3 — une opération RÉALISÉE se place à sa date de
      // réalisation (`date`), pas à sa date prévue ; une opération planifiée
      // reste à sa date prévue. Même règle que le filtre d'année de la route
      // et de l'onglet Opérations (src/lib/verger/annee-operation.ts).
      const opDate = dateReferenceOperationArbre(op)
      // Le jour enregistré, pas celui du navigateur : aux Antilles, un travail prévu le 1er tombait le 31.
      const dateKey = jourCivilStocke(opDate)
      if (!dateKey) return
      if (!map.has(dateKey)) {
        map.set(dateKey, [])
      }
      map.get(dateKey)!.push(op)
    })
    return map
  }, [operations, typesChoisis])

  // Panneau du jour sur téléphone : sa liste est relue dans `eventsByDay` à
  // chaque rendu, comme la bulle sur ordinateur. Figée à l'ouverture, une taille
  // marquée faite restait sous son ancienne date (équipe debug, D110).
  const operationsDuPanneau = selectedDayForMobile
    ? eventsByDay.get(format(selectedDayForMobile.date, "yyyy-MM-dd")) ?? []
    : []

  // Count operations this month
  const monthOpsCount = React.useMemo(() => {
    let total = 0
    let done = 0
    let soldees = 0
    days.forEach((d) => {
      if (!isSameMonth(d, currentMonth)) return
      const dateKey = format(d, "yyyy-MM-dd")
      const dayOps = eventsByDay.get(dateKey) || []
      total += dayOps.length
      done += dayOps.filter((o) => o.fait).length
      soldees += dayOps.filter((o) => !o.fait && o.abandonneeLe).length
    })
    // Une opération soldée n'est plus à faire (même règle que l'onglet Opérations).
    return { total, done, remaining: total - done - soldees }
  }, [days, currentMonth, eventsByDay])

  return (
    <Card>
      <DelaiTraitementDialog operation={delaiOp} onClose={() => setDelaiOp(null)} />
      <ApresRecolteDialog operation={recolteOp} onClose={() => setRecolteOp(null)} onChange={onRecoltes} />
      {traitementFait}
      <CardHeader className="pb-2">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <CardTitle className="text-lg flex items-center gap-2">
            Calendrier des opérations
            {monthOpsCount.total > 0 && (
              <Badge variant="secondary" className="text-xs">
                {monthOpsCount.remaining} à faire / {monthOpsCount.total}
              </Badge>
            )}
          </CardTitle>

          <div className="flex flex-wrap items-center gap-1">
            <Button asChild variant="outline" size="sm" className="mr-2 h-8"><Link href="/verger/cueillette">Où cueillir</Link></Button>
            <Button variant="ghost" size="sm" onClick={prevMonth} aria-label="Mois précédent" title="Mois précédent" className="h-8 w-8 p-0">
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={goToToday}
              className="h-8 px-2 text-xs"
            >
              Aujourd&apos;hui
            </Button>
            <Button variant="ghost" size="sm" onClick={nextMonth} aria-label="Mois suivant" title="Mois suivant" className="h-8 w-8 p-0">
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        </div>
        <p className="text-sm text-muted-foreground capitalize">
          {format(currentMonth, "MMMM yyyy", { locale: fr })}
        </p>
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <Skeleton className="h-[350px] w-full" />
        ) : nonCharge ? (
          <EchecChargement message="Les opérations de cette année n’ont pas pu être lues." onReessayer={() => void fetchOps()} />
        ) : (
          <>
            <div className="grid grid-cols-7 gap-px bg-muted rounded-lg overflow-hidden">
              {/* Week day headers */}
              {WEEK_DAYS.map((d) => (
                <div
                  key={d}
                  className="bg-muted py-2 text-center text-xs font-medium text-muted-foreground"
                >
                  {d}
                </div>
              ))}

              {/* Calendar days */}
              {days.map((dayDate, idx) => {
                const dateKey = format(dayDate, "yyyy-MM-dd")
                const dayOps = eventsByDay.get(dateKey) || []
                const isCurrentMonth = isSameMonth(dayDate, currentMonth)
                const isCurrentDay = isToday(dayDate)

                // Group by type
                const byType: Record<string, OperationEvent[]> = {}
                dayOps.forEach((op) => {
                  if (!byType[op.type]) byType[op.type] = []
                  byType[op.type].push(op)
                })
                // Nom du jour pour un lecteur d'écran : « 12 mars : Taille (2), Traitement (1) ».
                const nomJour = `${format(dayDate, "d MMMM", { locale: fr })} : ${Object.entries(byType)
                  .map(([type, ops]) => `${libelleOperationArbre(type)} (${ops.length})`).join(", ")}`

                return (
                  <div
                    key={idx}
                    className={`
                      bg-background min-h-[60px] sm:min-h-[70px] p-1 relative transition-colors
                      ${!isCurrentMonth ? "opacity-40" : ""}
                      ${isCurrentDay ? "ring-2 ring-inset ring-lime-500" : ""}
                    `}
                  >
                    {/* Day number */}
                    <span
                      className={`
                        text-xs font-medium
                        ${isCurrentDay ? "text-lime-600 font-bold" : "text-muted-foreground"}
                      `}
                    >
                      {format(dayDate, "d")}
                    </span>

                    {/* Event indicators */}
                    {dayOps.length > 0 && (
                      <>
                        {/* Desktop: Popover */}
                        <div className="hidden sm:block">
                          <Popover
                            open={openPopoverDay === dateKey}
                            onOpenChange={(open) =>
                              setOpenPopoverDay(open ? dateKey : null)
                            }
                          >
                            <PopoverTrigger asChild>
                              {/* Un vrai bouton : posé sur un `<div>`, le jour ne s'ouvrait qu'à la souris. */}
                              <button type="button" aria-label={nomJour} className={`absolute bottom-1 left-1 right-1 flex gap-0.5 flex-wrap cursor-pointer rounded ${FOCUS_INTERIEUR}`}>
                                {Object.entries(byType).map(([type, ops]) => {
                                  const config = TYPE_CONFIG[type] || TYPE_CONFIG.autre
                                  const Icon = config.icon
                                  const allDone = ops.every((o) => o.fait)
                                  return (
                                    <div
                                      key={type}
                                      className={`relative flex items-center justify-center w-7 h-7 rounded ${
                                        allDone
                                          ? "bg-green-200 ring-1 ring-green-500"
                                          : config.bg
                                      }`}
                                    >
                                      <Icon
                                        className={`h-4 w-4 ${
                                          allDone ? "text-green-700" : config.color
                                        }`}
                                      />
                                      {allDone && (
                                        <span className="absolute -top-1 -right-1 text-green-600 text-[10px]">
                                          ✓
                                        </span>
                                      )}
                                      {ops.length > 1 && !allDone && (
                                        <span className="text-[9px] font-bold ml-px">
                                          {ops.length}
                                        </span>
                                      )}
                                    </div>
                                  )
                                })}
                              </button>
                            </PopoverTrigger>
                            <PopoverContent
                              side="bottom"
                              className="w-auto max-w-[340px] p-2"
                            >
                              <div className="space-y-1">
                                <p className="font-medium text-xs capitalize px-1">
                                  {format(dayDate, "EEEE d MMMM", { locale: fr })}
                                </p>
                                {dayOps.map((op) => {
                                  const config =
                                    TYPE_CONFIG[op.type] || TYPE_CONFIG.autre
                                  const Icon = config.icon
                                  return (
                                    <div
                                      key={op.id}
                                      className="flex items-center gap-1.5 text-xs hover:bg-accent rounded px-1.5 py-1 w-full transition-colors"
                                    >
                                      <button
                                        disabled={!peutEcrire}
                                        onClick={() => handleToggleFait(op)}
                                        aria-pressed={op.fait}
                                        aria-label={`Fait : ${nomOperationArbre(op)}`}
                                        className="flex-shrink-0"
                                        title={
                                          op.fait
                                            ? "Marquer non fait"
                                            : "Marquer fait"
                                        }
                                      >
                                        {op.fait ? (
                                          <Check className="h-4 w-4 text-green-600" />
                                        ) : (
                                          <div className="h-4 w-4 rounded border border-slate-300" />
                                        )}
                                      </button>
                                      <Icon
                                        className={`h-3.5 w-3.5 ${config.color} flex-shrink-0`}
                                      />
                                      <span
                                        className={`truncate ${
                                          op.fait
                                            ? "line-through opacity-60"
                                            : ""
                                        }`}
                                      >
                                        {cibleDe(op).libelle}
                                      </span>
                                      <span className="text-muted-foreground capitalize flex-shrink-0">
                                        {config.label}
                                      </span>
                                      {op.description && (
                                        <span className="text-muted-foreground truncate">
                                          - {op.description}
                                        </span>
                                      )}
                                    </div>
                                  )
                                })}
                              </div>
                            </PopoverContent>
                          </Popover>
                        </div>

                        {/* Mobile: click opens Sheet */}
                        <div
                          className={`sm:hidden absolute bottom-1 left-1 right-1 flex gap-0.5 flex-wrap cursor-pointer ${FOCUS_INTERIEUR}`}
                          aria-label={nomJour}
                          {...actionnable(() => {
                            setSelectedDayForMobile({
                              date: dayDate,
                              events: dayOps,
                            })
                            setDaySheetOpen(true)
                          })}
                        >
                          {Object.entries(byType).map(([type, ops]) => {
                            const config = TYPE_CONFIG[type] || TYPE_CONFIG.autre
                            const Icon = config.icon
                            const allDone = ops.every((o) => o.fait)
                            return (
                              <div
                                key={type}
                                className={`relative flex items-center justify-center w-5 h-5 rounded ${
                                  allDone ? "bg-green-200" : config.bg
                                }`}
                              >
                                <Icon
                                  className={`h-3 w-3 ${
                                    allDone ? "text-green-700" : config.color
                                  }`}
                                />
                                {ops.length > 1 && (
                                  <span className="absolute -top-0.5 -right-0.5 bg-slate-600 text-white text-[7px] w-2.5 h-2.5 rounded-full flex items-center justify-center">
                                    {ops.length}
                                  </span>
                                )}
                              </div>
                            )
                          })}
                        </div>
                      </>
                    )}
                  </div>
                )
              })}
            </div>

            {/* Légende, qui sert aussi de filtre */}
            <div role="group" aria-label="N’afficher que certains travaux" className="flex items-center justify-center gap-1 mt-3 text-xs text-muted-foreground flex-wrap">
              {Object.entries(TYPE_CONFIG).map(([type, config]) => {
                const Icon = config.icon
                const choisi = typesChoisis.has(type)
                return (
                  <button
                    key={type}
                    type="button"
                    aria-pressed={choisi}
                    onClick={() => basculerType(type)}
                    title={choisi ? "Retirer du filtre" : "N’afficher que ces travaux"}
                    className={`flex min-h-11 items-center gap-1 rounded-md px-2 transition-colors hover:bg-muted sm:min-h-8 ${choisi ? "bg-muted font-medium text-foreground ring-1 ring-inset ring-lime-600" : ""}`}
                  >
                    <span className={`w-5 h-5 rounded ${config.bg} flex items-center justify-center`}>
                      <Icon className={`h-3.5 w-3.5 ${config.color}`} />
                    </span>
                    <span>{config.label}</span>
                  </button>
                )
              })}
              {typesChoisis.size > 0 && (
                <Button type="button" variant="outline" size="sm" className="min-h-11 text-xs sm:min-h-8" onClick={() => setTypesChoisis(new Set())}>
                  Tout afficher
                </Button>
              )}
            </div>
            <p role="status" className="mt-1 text-center text-xs text-muted-foreground">
              {typesChoisis.size > 0 && monthOpsCount.total === 0 && `Aucun travail de ce type en ${format(currentMonth, "MMMM yyyy", { locale: fr })}.`}
            </p>

            {/* Mobile Sheet */}
            <Sheet open={daySheetOpen} onOpenChange={setDaySheetOpen}>
              {/* La feuille défile elle-même : plafonnée sans défilement, ses
                  dernières opérations restaient sous le bas de l'écran (D268). */}
              <SheetContent side="bottom" data-masque-bulle className="h-auto max-h-[70dvh] overflow-y-auto overscroll-contain">
                <SheetHeader>
                  <SheetTitle>
                    {selectedDayForMobile &&
                      format(
                        selectedDayForMobile.date,
                        "EEEE d MMMM yyyy",
                        { locale: fr }
                      )}
                  </SheetTitle>
                  <SheetDescription>
                    {operationsDuPanneau.length} opération(s)
                  </SheetDescription>
                </SheetHeader>
                <div className="py-4 space-y-2">
                  {operationsDuPanneau.map((op) => {
                    const config = TYPE_CONFIG[op.type] || TYPE_CONFIG.autre
                    const Icon = config.icon
                    return (
                      <div
                        key={op.id}
                        className={`flex items-center gap-3 p-3 rounded-lg ${config.bg}`}
                      >
                        <button
                          disabled={!peutEcrire}
                          onClick={() => handleToggleFait(op)}
                          aria-pressed={op.fait}
                          aria-label={`Fait : ${nomOperationArbre(op)}`}
                          className={`w-10 h-10 rounded-full bg-white/80 flex items-center justify-center flex-shrink-0`}
                        >
                          {op.fait ? (
                            <Check className="h-5 w-5 text-green-600" />
                          ) : (
                            <Icon className={`h-5 w-5 ${config.color}`} />
                          )}
                        </button>
                        <div className="flex-1 min-w-0">
                          <p
                            className={`font-medium ${
                              op.fait ? "line-through opacity-60" : ""
                            }`}
                          >
                            {cibleDe(op).libelle}
                          </p>
                          <p className="text-sm text-muted-foreground">
                            {config.label}
                            {op.description && (
                              <span> - {op.description}</span>
                            )}
                          </p>
                        </div>
                        {op.fait ? (
                          <Badge className="bg-green-100 text-green-800">
                            Fait
                          </Badge>
                        ) : op.abandonneeLe ? (
                          <Badge variant="secondary">Soldée</Badge>
                        ) : (
                          <Badge variant="outline">À faire</Badge>
                        )}
                      </div>
                    )
                  })}
                </div>
              </SheetContent>
            </Sheet>
          </>
        )}
      </CardContent>
    </Card>
  )
}
