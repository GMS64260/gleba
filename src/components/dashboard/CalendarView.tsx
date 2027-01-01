"use client"

/**
 * Vue Calendrier pour le Dashboard
 * Affiche les semis, plantations et recoltes du mois
 */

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
import { jourCivilStocke, jourLocalISO } from "@/lib/jour-civil"
import { ChevronLeft, ChevronRight, Sprout, Leaf, Package, Droplets, Calendar, CalendarDays, CloudRain } from "lucide-react"

import { libelleIrrigationInutile } from "@/lib/irrigation-meteo-decision"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Skeleton } from "@/components/ui/skeleton"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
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
import { EventDialog } from "./EventDialog"
import { YearView } from "./YearView"
import { useToast } from "@/hooks/use-toast"
import { CULTURE_MODIFIEE_AILLEURS, REPONSE_PERDUE, useVersionsLues, type VersionsLues } from "@/hooks/use-versions-lues"
import { CODE_FICHE_MODIFIEE } from "@/hooks/use-version-fiche"
import { usePeutEcrire } from "@/components/exploitation/ZoneSaisie"
import { useDernierChargeur } from "@/hooks/use-chargement"
import { ErreurChargementPlanification } from "@/components/maraichage/SelecteurAnneePlanification"
import { actionnable, FOCUS_INTERIEUR } from "@/lib/clavier"

interface CalendarEvent {
  id: number
  type: "semis" | "plantation" | "recolte" | "irrigation"
  especeId: string
  especeNom?: string | null
  varieteId: string | null
  varieteNom?: string | null
  plancheName: string | null
  ilot: string | null
  date: string
  fait: boolean
  couleur: string | null
  cultureId?: number // Pour les irrigations, ID de la culture liée
  cultureCount?: number
  pluiePrevue?: number | null
  pluieRecente?: number | null
  probablementInutile?: boolean
  raisonInutile?: "pluie-recente" | "pluie-prevue" | null
  /** Passage manqué de plus d'un cycle : abandonné, plus une action due. */
  perimee?: boolean
  /** Semis, plantation, récolte : version de la culture affichée. */
  version?: number
}

interface CalendarViewProps {
  year: number
  /** Change après une saisie faite hors du calendrier : le mois affiché se relit. */
  version?: number
  /** Une saisie du calendrier a changé une culture : l'écran autour se relit. */
  onModifie?: () => void
  /** Versions des cultures tenues par l'écran autour : une étape cochée à côté ne fait pas refuser la suivante ici. */
  versions?: VersionsLues
}

export function CalendarView({ year, version = 0, onModifie, versions: versionsPartagees }: CalendarViewProps) {
  const versionsPropres = useVersionsLues()
  const versions = versionsPartagees ?? versionsPropres
  const { toast } = useToast()
  const peutEcrire = usePeutEcrire()
  const [viewMode, setViewMode] = React.useState<'month' | 'year'>('month')
  const [currentMonth, setCurrentMonth] = React.useState(() => {
    const now = new Date()
    return new Date(year, now.getMonth(), 1)
  })
  const [events, setEvents] = React.useState<CalendarEvent[]>([])
  const [yearEvents, setYearEvents] = React.useState<CalendarEvent[]>([])
  const [isLoading, setIsLoading] = React.useState(true)
  const [echec, setEchec] = React.useState(false)
  const [selectedEvent, setSelectedEvent] = React.useState<CalendarEvent | null>(null)
  const [eventDialogOpen, setEventDialogOpen] = React.useState(false)
  const [draggedEvent, setDraggedEvent] = React.useState<CalendarEvent | null>(null)
  const [draggedOverDay, setDraggedOverDay] = React.useState<string | null>(null)
  // Desktop: popover state for day events
  const [openPopoverDay, setOpenPopoverDay] = React.useState<string | null>(null)
  // Mobile: day sheet state
  const [selectedDayForMobile, setSelectedDayForMobile] = React.useState<{ date: Date; events: CalendarEvent[] } | null>(null)
  const [daySheetOpen, setDaySheetOpen] = React.useState(false)

  // Mettre à jour le mois quand l'annee change
  React.useEffect(() => {
    setCurrentMonth(prev => prev.getFullYear() === year ? prev : new Date(year, prev.getMonth(), 1))
  }, [year])

  // Charger les événements (mois ou année). Une lecture en échec se dit : elle
  // laissait un mois vide, ou les événements du mois quitté.
  const chargerEvenements = React.useCallback(async (estActuelle: () => boolean) => {
    // La grille du mois montre aussi les jours voisins (28 décembre au-dessus du
    // 1er janvier) : leurs événements sont lus avec.
    const enSemaine = { weekStartsOn: 1 } as const
    const [start, end] = viewMode === 'month'
      ? [startOfWeek(startOfMonth(currentMonth), enSemaine), endOfWeek(endOfMonth(currentMonth), enSemaine)]
      : [new Date(year, 0, 1), new Date(year, 11, 31, 23, 59, 59)]
    const ranger = viewMode === 'month' ? setEvents : setYearEvents
    try {
      const response = await fetch(
        `/api/calendrier?start=${jourLocalISO(start)}&end=${jourLocalISO(end)}`
      )
      if (!response.ok) throw new Error(`Lecture impossible (${response.status})`)
      const data = await response.json()
      if (!estActuelle()) return
      versions.retenir(data.events)
      ranger(data.events || [])
      setEchec(false)
    } catch (error) {
      console.error("Erreur chargement calendrier:", error)
      if (!estActuelle()) return
      ranger([])
      setEchec(true)
    } finally {
      if (estActuelle()) setIsLoading(false)
    }
  }, [currentMonth, viewMode, year, versions])
  const refreshEvents = useDernierChargeur(chargerEvenements)
  const relire = () => {
    setIsLoading(true)
    void refreshEvents()
  }

  React.useEffect(() => {
    setIsLoading(true)
    void refreshEvents()
  }, [refreshEvents, chargerEvenements])
  const versionLue = React.useRef(version)
  React.useEffect(() => {
    if (versionLue.current === version) return
    versionLue.current = version
    void refreshEvents()
  }, [version, refreshEvents])

  // Navigation
  const prevMonth = () => setCurrentMonth(subMonths(currentMonth, 1))
  const nextMonth = () => setCurrentMonth(addMonths(currentMonth, 1))
  const goToToday = () => setCurrentMonth(startOfMonth(new Date()))

  // Gestion du drag & drop
  const handleDragStart = (event: CalendarEvent, e: React.DragEvent) => {
    setDraggedEvent(event)
    setOpenPopoverDay(null) // Fermer le popover pour voir les cellules cibles
    e.dataTransfer.effectAllowed = "move"
  }

  const handleDragOver = (dateKey: string, e: React.DragEvent) => {
    e.preventDefault()
    e.dataTransfer.dropEffect = "move"
    setDraggedOverDay(dateKey)
  }

  const handleDragLeave = () => {
    setDraggedOverDay(null)
  }

  const handleDrop = async (dateKey: string, e: React.DragEvent) => {
    e.preventDefault()
    setDraggedOverDay(null)

    const deplace = draggedEvent
    setDraggedEvent(null)
    // Un arrosage noté ne se déplace pas (plus de passage planifié depuis la
    // refonte du 2026-10-10) : seuls semis, plantations et récoltes se glissent.
    if (!deplace || deplace.type === "irrigation") return
    const field = { semis: "dateSemis", plantation: "datePlantation", recolte: "dateRecolte" }[deplace.type]
    const newDate = new Date(dateKey)

    // Un geste à la fois par culture : le semis puis la plantation déplacés sans attendre ne se refusent pas l'un l'autre.
    await versions.enFile(deplace.id, async () => {
      try {
        const lue = versions.joindre(deplace.id, deplace.version)
        const response = await fetch(`/api/cultures/${deplace.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            [field]: newDate.toISOString(),
            ...lue,
          }),
        })

        if (!response.ok) {
          const error = await response.json().catch(() => null)
          throw new Error(error?.code === CODE_FICHE_MODIFIEE ? CULTURE_MODIFIEE_AILLEURS : error?.error || "Erreur")
        }
        versions.adopter(deplace.id, (await response.json().catch(() => null))?.version, lue.versionLue)

        // Mettre à jour localement
        setEvents(prev =>
          prev.map(ev =>
            ev.id === deplace.id && ev.type === deplace.type
              ? { ...ev, date: newDate.toISOString() }
              : ev
          )
        )

        // Rafraîchir depuis l'API
        refreshEvents()
        onModifie?.()
      } catch (error) {
        // Audit #86 : le déplacement échouait en silence (console.error seul).
        console.error("Erreur déplacement:", error)
        // Réponse perdue : le déplacement a pu être enregistré, la version affichée n'est plus sûre.
        if (error instanceof TypeError) versions.oublier(deplace.id)
        toast({ variant: "destructive", title: error instanceof TypeError ? "Réponse perdue" : "Déplacement impossible", description: error instanceof TypeError ? REPONSE_PERDUE : error instanceof Error ? error.message : "Réessayez." })
        refreshEvents() // remet l'événement à sa place
      }
    })
  }

  const handleDragEnd = () => {
    setDraggedEvent(null)
    setDraggedOverDay(null)
  }

  // Générer les jours du calendrier
  const monthStart = startOfMonth(currentMonth)
  const monthEnd = endOfMonth(currentMonth)
  const calendarStart = startOfWeek(monthStart, { weekStartsOn: 1 })
  const calendarEnd = endOfWeek(monthEnd, { weekStartsOn: 1 })

  const days: Date[] = []
  let day = calendarStart
  while (day <= calendarEnd) {
    days.push(day)
    day = addDays(day, 1)
  }

  // Grouper les événements par jour
  const eventsByDay = React.useMemo(() => {
    const map = new Map<string, CalendarEvent[]>()
    events.forEach(event => {
      const dateKey = jourCivilStocke(event.date)
      if (!dateKey) return
      if (!map.has(dateKey)) {
        map.set(dateKey, [])
      }
      map.get(dateKey)!.push(event)
    })
    return map
  }, [events])

  // Icônes par type
  const typeIcons = {
    semis: { icon: Sprout, color: "text-orange-500", bg: "bg-orange-100" },
    plantation: { icon: Leaf, color: "text-green-500", bg: "bg-green-100" },
    recolte: { icon: Package, color: "text-purple-500", bg: "bg-purple-100" },
    irrigation: { icon: Droplets, color: "text-cyan-500", bg: "bg-cyan-100" },
  }

  // Jours de la semaine
  const weekDays = ["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"]

  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <CardTitle className="text-lg flex items-center gap-2">
            Calendrier des cultures
          </CardTitle>

          <div className="flex items-center gap-2 flex-wrap">
            {/* Toggle Vue Mois/Année */}
            <Tabs value={viewMode} onValueChange={(v) => setViewMode(v as 'month' | 'year')}>
              <TabsList className="h-8">
                <TabsTrigger value="month" className="text-xs h-7 px-2">
                  <Calendar className="h-3 w-3 mr-1" />
                  Mois
                </TabsTrigger>
                <TabsTrigger value="year" className="text-xs h-7 px-2">
                  <CalendarDays className="h-3 w-3 mr-1" />
                  Année
                </TabsTrigger>
              </TabsList>
            </Tabs>

            {/* Navigation (seulement en vue mois) */}
            {viewMode === 'month' && (
              <div className="flex items-center gap-1">
                <Button variant="ghost" size="sm" onClick={prevMonth} aria-label="Mois précédent" className="h-8 w-8 p-0">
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
            <Button variant="ghost" size="sm" onClick={nextMonth} aria-label="Mois suivant" className="h-8 w-8 p-0">
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
            )}
          </div>
        </div>
        {viewMode === 'month' && (
          <p className="text-sm text-muted-foreground capitalize">
            {format(currentMonth, "MMMM yyyy", { locale: fr })}
          </p>
        )}
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <Skeleton className="h-[300px] w-full" />
        ) : echec ? (
          <ErreurChargementPlanification
            message={`Le calendrier de ${viewMode === 'month' ? format(currentMonth, "MMMM yyyy", { locale: fr }) : year} n’a pas pu être chargé.`}
            onReessayer={relire}
          />
        ) : viewMode === 'year' ? (
          <YearView
            year={year}
            events={yearEvents}
            onMonthClick={(month) => {
              setCurrentMonth(new Date(year, month, 1))
              setViewMode('month')
            }}
          />
        ) : (
          <>
            <div className="grid grid-cols-7 gap-px bg-muted rounded-lg overflow-hidden">
              {/* En-têtes des jours */}
              {weekDays.map(d => (
                <div
                  key={d}
                  className="bg-muted py-2 text-center text-xs font-medium text-muted-foreground"
                >
                  {d}
                </div>
              ))}

              {/* Jours du calendrier */}
              {days.map((dayDate, idx) => {
                const dateKey = format(dayDate, "yyyy-MM-dd")
                const dayEvents = eventsByDay.get(dateKey) || []
                const isCurrentMonth = isSameMonth(dayDate, currentMonth)
                const isCurrentDay = isToday(dayDate)

                // Compter par type et statut
                const semisEvents = dayEvents.filter(e => e.type === "semis")
                const plantationEvents = dayEvents.filter(e => e.type === "plantation")
                const recolteEvents = dayEvents.filter(e => e.type === "recolte")
                const irrigationEvents = dayEvents.filter(e => e.type === "irrigation")
                // Un passage abandonné ne réclame plus rien : il est traité
                // comme un passage annulé par la pluie pour ne pas laisser une
                // pastille d'action sur une journée définitivement passée.
                const allIrrigationsInutiles = irrigationEvents.length > 0
                  && irrigationEvents.every(e => e.probablementInutile || e.perimee)

                const counts = {
                  semis: semisEvents.length,
                  plantation: plantationEvents.length,
                  recolte: recolteEvents.length,
                  irrigation: irrigationEvents.length,
                }

                // Indicateurs de complétion (tous faits)
                const allDone = {
                  semis: semisEvents.length > 0 && semisEvents.every(e => e.fait),
                  plantation: plantationEvents.length > 0 && plantationEvents.every(e => e.fait),
                  recolte: recolteEvents.length > 0 && recolteEvents.every(e => e.fait),
                  irrigation: irrigationEvents.length > 0 && irrigationEvents.every(e => e.fait || e.perimee),
                }

                // Nom du jour pour un lecteur d'écran : « 12 mars : 2 semis, 1 récolte ».
                const nomJour = `${format(dayDate, "d MMMM", { locale: fr })} : ${[
                  [counts.semis, "semis", "semis"],
                  [counts.plantation, "plantation", "plantations"],
                  [counts.recolte, "récolte", "récoltes"],
                  [counts.irrigation, "arrosage", "arrosages"],
                ].filter(([n]) => Number(n) > 0).map(([n, un, des]) => `${n} ${Number(n) > 1 ? des : un}`).join(", ")}`

                return (
                  <div
                    key={idx}
                    className={`
                      bg-background min-h-[60px] p-1 relative transition-colors
                      ${!isCurrentMonth ? "opacity-40" : ""}
                      ${isCurrentDay ? "ring-2 ring-inset ring-green-500" : ""}
                      ${draggedOverDay === dateKey ? "ring-2 ring-inset ring-blue-500 bg-blue-50" : ""}
                    `}
                    onDragOver={(e) => handleDragOver(dateKey, e)}
                    onDragLeave={handleDragLeave}
                    onDrop={peutEcrire ? (e) => handleDrop(dateKey, e) : undefined}
                  >
                    {/* Numéro du jour */}
                    <span
                      className={`
                        text-xs font-medium
                        ${isCurrentDay ? "text-green-600" : "text-muted-foreground"}
                      `}
                    >
                      {format(dayDate, "d")}
                    </span>

                    {/* Indicateurs d'événements */}
                    {dayEvents.length > 0 && (
                      <>
                        {/* Desktop: Popover au clic */}
                        <div className="hidden sm:block">
                          <Popover open={openPopoverDay === dateKey} onOpenChange={(open) => setOpenPopoverDay(open ? dateKey : null)}>
                            <PopoverTrigger asChild>
                              {/* Un vrai bouton : posé sur un `<div>`, le jour ne s'ouvrait qu'à la souris. */}
                              <button type="button" aria-label={nomJour} className={`absolute bottom-1 left-1 right-1 flex gap-1 flex-wrap cursor-pointer rounded ${FOCUS_INTERIEUR}`}>
                                {counts.semis > 0 && (
                                  <div className={`relative flex items-center justify-center w-8 h-8 rounded ${
                                    allDone.semis ? 'bg-green-200 ring-1 ring-green-500' : typeIcons.semis.bg
                                  }`}>
                                    <Sprout className={`h-5 w-5 ${allDone.semis ? 'text-green-700' : typeIcons.semis.color}`} />
                                    {allDone.semis && (
                                      <span className="absolute -top-1 -right-1 text-green-600 text-xs">✓</span>
                                    )}
                                    {counts.semis > 1 && !allDone.semis && (
                                      <span className="text-[10px] font-bold ml-px">{counts.semis}</span>
                                    )}
                                  </div>
                                )}
                                {counts.plantation > 0 && (
                                  <div className={`relative flex items-center justify-center w-8 h-8 rounded ${
                                    allDone.plantation ? 'bg-green-200 ring-1 ring-green-500' : typeIcons.plantation.bg
                                  }`}>
                                    <Leaf className={`h-5 w-5 ${allDone.plantation ? 'text-green-700' : typeIcons.plantation.color}`} />
                                    {allDone.plantation && (
                                      <span className="absolute -top-1 -right-1 text-green-600 text-xs">✓</span>
                                    )}
                                    {counts.plantation > 1 && !allDone.plantation && (
                                      <span className="text-[10px] font-bold ml-px">{counts.plantation}</span>
                                    )}
                                  </div>
                                )}
                                {counts.recolte > 0 && (
                                  <div className={`relative flex items-center justify-center w-8 h-8 rounded ${
                                    allDone.recolte ? 'bg-green-200 ring-1 ring-green-500' : typeIcons.recolte.bg
                                  }`}>
                                    <Package className={`h-5 w-5 ${allDone.recolte ? 'text-green-700' : typeIcons.recolte.color}`} />
                                    {allDone.recolte && (
                                      <span className="absolute -top-1 -right-1 text-green-600 text-xs">✓</span>
                                    )}
                                    {counts.recolte > 1 && !allDone.recolte && (
                                      <span className="text-[10px] font-bold ml-px">{counts.recolte}</span>
                                    )}
                                  </div>
                                )}
                                {counts.irrigation > 0 && (
                                  <div className={`relative flex items-center justify-center w-8 h-8 rounded ${
                                    allDone.irrigation ? 'bg-green-200 ring-1 ring-green-500'
                                    : allIrrigationsInutiles ? 'bg-blue-100/60 opacity-60'
                                    : typeIcons.irrigation.bg
                                  }`}>
                                    {allIrrigationsInutiles && !allDone.irrigation ? (
                                      <CloudRain className="h-5 w-5 text-blue-400" />
                                    ) : (
                                      <Droplets className={`h-5 w-5 ${allDone.irrigation ? 'text-green-700' : typeIcons.irrigation.color}`} />
                                    )}
                                    {allDone.irrigation && (
                                      <span className="absolute -top-1 -right-1 text-green-600 text-xs">✓</span>
                                    )}
                                    {counts.irrigation > 1 && !allDone.irrigation && (
                                      <span className="text-[10px] font-bold ml-px">{counts.irrigation}</span>
                                    )}
                                  </div>
                                )}
                              </button>
                            </PopoverTrigger>
                            <PopoverContent side="bottom" className="w-auto max-w-[320px] p-2">
                              <div className="space-y-1">
                                <p className="font-medium text-xs capitalize px-1">
                                  {format(dayDate, "EEEE d MMMM", { locale: fr })}
                                </p>
                                {dayEvents.map(event => {
                                  const abandonne = event.type === "irrigation" && !!event.perimee && !event.fait
                                  const pluie = event.type === "irrigation" && !!event.probablementInutile && !event.fait && !abandonne
                                  const inutile = pluie || abandonne
                                  const { icon: Icon, color } = typeIcons[event.type]
                                  const EventIcon = pluie ? CloudRain : Icon
                                  const iconColor = abandonne ? "text-muted-foreground" : pluie ? "text-blue-400" : color
                                  return (
                                    <div
                                      key={`${event.id}-${event.type}`}
                                      // Un arrosage affiché est un arrosage NOTÉ (refonte du
                                      // 2026-10-10) : il ne se déplace pas dans le temps.
                                      draggable={peutEcrire && event.type !== "irrigation"}
                                      onDragStart={(e) => handleDragStart(event, e)}
                                      onDragEnd={handleDragEnd}
                                      {...actionnable(() => {
                                        setOpenPopoverDay(null)
                                        setSelectedEvent(event)
                                        setEventDialogOpen(true)
                                      })}
                                      className={`flex ${FOCUS_INTERIEUR} items-center gap-1.5 text-xs hover:bg-accent rounded px-1.5 py-1 w-full ${peutEcrire ? "cursor-grab active:cursor-grabbing" : "cursor-pointer"} transition-colors ${inutile ? "opacity-60" : ""}`}
                                      title={abandonne
                                        ? "Passage manqué depuis plus d'un cycle : abandonné, il ne sera pas rattrapé"
                                        : pluie
                                          ? libelleIrrigationInutile(event)
                                          : event.type === "irrigation"
                                            ? "Arrosage noté, cliquer pour détails"
                                            : peutEcrire ? "Glisser pour déplacer, cliquer pour détails" : "Cliquer pour détails"}
                                    >
                                      <EventIcon className={`h-4 w-4 ${iconColor} flex-shrink-0`} />
                                      <span className={`truncate ${event.fait ? "line-through opacity-60" : ""} ${inutile ? "line-through text-muted-foreground" : ""}`}>
                                        {event.especeNom ?? event.especeId}
                                        {event.varieteId && <span className="text-muted-foreground"> ({event.varieteNom ?? event.varieteId})</span>}
                                      </span>
                                      {event.plancheName && (
                                        <span className="text-muted-foreground flex-shrink-0">→ {event.plancheName}</span>
                                      )}
                                      {pluie && (
                                        <span className="text-blue-500 ml-auto flex-shrink-0 text-[10px]">
                                          {(() => {
                                            // QA cmswu3260 — afficher la grandeur qui motive la
                                            // décision, sans jamais arrondir à « 0mm ».
                                            const v = event.raisonInutile === "pluie-recente"
                                              ? event.pluieRecente
                                              : event.pluiePrevue
                                            return v != null ? `${String(Math.round(v * 10) / 10).replace(".", ",")}mm` : "pluie"
                                          })()}
                                        </span>
                                      )}
                                      {abandonne && (
                                        <span className="text-muted-foreground ml-auto flex-shrink-0 text-[10px]">abandonné</span>
                                      )}
                                      {event.fait && <span className="text-green-600 ml-auto flex-shrink-0">✓</span>}
                                    </div>
                                  )
                                })}
                              </div>
                            </PopoverContent>
                          </Popover>
                        </div>

                        {/* Mobile: Clic direct ouvre le Sheet */}
                        <div
                          className={`sm:hidden absolute bottom-1 left-1 right-1 flex gap-0.5 flex-wrap cursor-pointer ${FOCUS_INTERIEUR}`}
                          aria-label={nomJour}
                          {...actionnable(() => {
                            setSelectedDayForMobile({ date: dayDate, events: dayEvents })
                            setDaySheetOpen(true)
                          })}
                        >
                          {counts.semis > 0 && (
                            <div className={`relative flex items-center justify-center w-6 h-6 rounded ${
                              allDone.semis ? 'bg-green-200' : typeIcons.semis.bg
                            }`}>
                              <Sprout className={`h-4 w-4 ${allDone.semis ? 'text-green-700' : typeIcons.semis.color}`} />
                              {counts.semis > 1 && (
                                <span className="absolute -top-0.5 -right-0.5 bg-orange-500 text-white text-[8px] w-3 h-3 rounded-full flex items-center justify-center">{counts.semis}</span>
                              )}
                            </div>
                          )}
                          {counts.plantation > 0 && (
                            <div className={`relative flex items-center justify-center w-6 h-6 rounded ${
                              allDone.plantation ? 'bg-green-200' : typeIcons.plantation.bg
                            }`}>
                              <Leaf className={`h-4 w-4 ${allDone.plantation ? 'text-green-700' : typeIcons.plantation.color}`} />
                              {counts.plantation > 1 && (
                                <span className="absolute -top-0.5 -right-0.5 bg-green-500 text-white text-[8px] w-3 h-3 rounded-full flex items-center justify-center">{counts.plantation}</span>
                              )}
                            </div>
                          )}
                          {counts.recolte > 0 && (
                            <div className={`relative flex items-center justify-center w-6 h-6 rounded ${
                              allDone.recolte ? 'bg-green-200' : typeIcons.recolte.bg
                            }`}>
                              <Package className={`h-4 w-4 ${allDone.recolte ? 'text-green-700' : typeIcons.recolte.color}`} />
                              {counts.recolte > 1 && (
                                <span className="absolute -top-0.5 -right-0.5 bg-purple-500 text-white text-[8px] w-3 h-3 rounded-full flex items-center justify-center">{counts.recolte}</span>
                              )}
                            </div>
                          )}
                          {counts.irrigation > 0 && (
                            <div className={`relative flex items-center justify-center w-6 h-6 rounded ${
                              allDone.irrigation ? 'bg-green-200'
                              : allIrrigationsInutiles ? 'bg-blue-100/60 opacity-60'
                              : typeIcons.irrigation.bg
                            }`}>
                              {allIrrigationsInutiles && !allDone.irrigation ? (
                                <CloudRain className="h-4 w-4 text-blue-400" />
                              ) : (
                                <Droplets className={`h-4 w-4 ${allDone.irrigation ? 'text-green-700' : typeIcons.irrigation.color}`} />
                              )}
                              {counts.irrigation > 1 && (
                                <span className={`absolute -top-0.5 -right-0.5 ${allIrrigationsInutiles ? 'bg-blue-400' : 'bg-cyan-500'} text-white text-[8px] w-3 h-3 rounded-full flex items-center justify-center`}>{counts.irrigation}</span>
                              )}
                            </div>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                )
              })}
            </div>

            {/* Légende */}
            <div className="flex items-center justify-center gap-4 mt-3 text-xs text-muted-foreground flex-wrap">
              <div className="flex items-center gap-1">
                <div className={`w-5 h-5 rounded ${typeIcons.semis.bg} flex items-center justify-center`}>
                  <Sprout className={`h-3.5 w-3.5 ${typeIcons.semis.color}`} />
                </div>
                <span>Semis</span>
              </div>
              <div className="flex items-center gap-1">
                <div className={`w-5 h-5 rounded ${typeIcons.plantation.bg} flex items-center justify-center`}>
                  <Leaf className={`h-3.5 w-3.5 ${typeIcons.plantation.color}`} />
                </div>
                <span>Plantation</span>
              </div>
              <div className="flex items-center gap-1">
                <div className={`w-5 h-5 rounded ${typeIcons.recolte.bg} flex items-center justify-center`}>
                  <Package className={`h-3.5 w-3.5 ${typeIcons.recolte.color}`} />
                </div>
                <span>Récolte</span>
              </div>
              <div className="flex items-center gap-1">
                <div className={`w-5 h-5 rounded ${typeIcons.irrigation.bg} flex items-center justify-center`}>
                  <Droplets className={`h-3.5 w-3.5 ${typeIcons.irrigation.color}`} />
                </div>
                <span>Irrigation</span>
              </div>
              <div className="hidden sm:flex items-center gap-1 ml-2 text-[10px] text-blue-600">
                <span>💡 Cliquez sur un jour, puis glissez un événement pour le déplacer</span>
              </div>
              <div className="sm:hidden flex items-center gap-1 ml-2 text-[10px] text-blue-600">
                <span>💡 Cliquez sur un jour pour voir les détails</span>
              </div>
            </div>

            {/* Lien vers tâches — TICKET cmsoeqjmv : transmettre l'année du
                dashboard, sinon /taches retombe sur l'année courante et
                affiche d'autres tâches que celles promises par le lien. */}
            <div className="mt-3 text-center">
              <Link href={`/taches?year=${year}`}>
                <Button variant="outline" size="sm">
                  Voir les tâches de la semaine
                </Button>
              </Link>
            </div>

            {/* Dialog pour gérer les événements */}
            <EventDialog
              event={selectedEvent}
              open={eventDialogOpen}
              onOpenChange={setEventDialogOpen}
              onUpdate={() => { void refreshEvents(); onModifie?.() }}
              versions={versions}
            />

            {/* Sheet mobile pour les événements du jour */}
            <Sheet open={daySheetOpen} onOpenChange={setDaySheetOpen}>
              <SheetContent side="bottom" className="h-auto max-h-[70dvh] overflow-y-auto overscroll-contain">
                <SheetHeader>
                  <SheetTitle>
                    {selectedDayForMobile && format(selectedDayForMobile.date, "EEEE d MMMM yyyy", { locale: fr })}
                  </SheetTitle>
                  <SheetDescription>
                    {selectedDayForMobile?.events.length} événement(s)
                  </SheetDescription>
                </SheetHeader>
                <div className="py-4 space-y-2 overflow-y-auto">
                  {selectedDayForMobile?.events.map(event => {
                    const abandonne = event.type === "irrigation" && !!event.perimee && !event.fait
                    const pluie = event.type === "irrigation" && !!event.probablementInutile && !event.fait && !abandonne
                    const inutile = pluie || abandonne
                    const { icon: Icon, color, bg } = typeIcons[event.type]
                    const EventIcon = pluie ? CloudRain : Icon
                    const iconColor = abandonne ? "text-muted-foreground" : pluie ? "text-blue-400" : color
                    const bgColor = abandonne ? "bg-muted/50" : pluie ? "bg-blue-50/60" : bg
                    const typeLabel = {
                      semis: "Semis",
                      plantation: "Plantation",
                      recolte: "Récolte",
                      irrigation: "Irrigation",
                    }
                    return (
                      <div
                        key={`${event.id}-${event.type}`}
                        {...actionnable(() => {
                          setSelectedEvent(event)
                          setDaySheetOpen(false)
                          setEventDialogOpen(true)
                        })}
                        className={`flex ${FOCUS_INTERIEUR} items-center gap-3 p-3 rounded-lg ${bgColor} cursor-pointer active:opacity-70 transition-opacity ${inutile ? "opacity-70" : ""}`}
                      >
                        <div className={`w-10 h-10 rounded-full bg-white/80 flex items-center justify-center`}>
                          <EventIcon className={`h-5 w-5 ${iconColor}`} />
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className={`font-medium ${event.fait ? "line-through opacity-60" : ""} ${inutile ? "line-through text-muted-foreground" : ""}`}>
                            {event.especeNom ?? event.especeId}
                            {event.varieteId && <span className="font-normal text-muted-foreground"> ({event.varieteNom ?? event.varieteId})</span>}
                          </p>
                          <p className="text-sm text-muted-foreground">
                            {typeLabel[event.type]}
                            {event.plancheName && <span> · {event.plancheName}</span>}
                          </p>
                          {pluie && (
                            <p className="text-xs text-blue-500 mt-0.5">
                              {libelleIrrigationInutile(event)}
                            </p>
                          )}
                          {abandonne && (
                            <p className="text-xs text-muted-foreground mt-0.5">
                              Manqué depuis plus d&apos;un cycle : un arrosage ne se rattrape pas.
                            </p>
                          )}
                        </div>
                        {event.fait ? (
                          <Badge className="bg-green-100 text-green-800">Fait</Badge>
                        ) : abandonne ? (
                          <Badge variant="secondary" className="text-muted-foreground">Abandonné</Badge>
                        ) : pluie ? (
                          <Badge className="bg-blue-100 text-blue-600">Pluie</Badge>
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
