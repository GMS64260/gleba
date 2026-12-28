"use client"

/**
 * Étape 6 : Dates et quantités
 * - Mode calculé (depuis ITP) ou saisie manuelle des dates
 * - Validation temps réel de l'occupation de la planche
 * - Estimation du rendement
 */

import * as React from "react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Slider } from "@/components/ui/slider"
import { Badge } from "@/components/ui/badge"
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Skeleton } from "@/components/ui/skeleton"
import {
  AlertTriangle,
  Calendar,
  Check,
  HelpCircle,
  Ruler,
  Sprout,
  TrendingUp,
  CalendarDays,
  ToggleLeft,
} from "lucide-react"
import { format, getISOWeek } from "date-fns"
import { fr } from "date-fns/locale"
import {
  calculerDatesCulture,
  estimerRendement,
  formatSemaine,
} from "@/lib/assistant-helpers"
import { evaluerOccupationPlanche, type VerdictOccupation } from "@/lib/planche-validation"
import { nbPlantsCulture } from "@/lib/cultures/quantite-plants"
import type { CultureData, PlancheData, EspeceData, ITPData } from "./AssistantDialog"
import { formatQuantiteParUnite } from "@/lib/recolte/quantites"
import { jourEnvoye } from "./corps-culture-semer"
import { alerteSaisonCulture } from "@/lib/cultures/saison-culture"
import { ChampNombre } from "@/components/ui/champ-decimal"
import { formatNombre } from "@/lib/format-utils"

/**
 * Le catalogue va de 2 cm (phacélie, roquette) à 3 m (ricin) : une borne plus
 * étroite refusait la valeur que l'assistant venait de reprendre (revue du 2026-12-28).
 */
export const BORNES_ESPACEMENT_CM = { min: 1, max: 1000 }

type DateMode = "calculated" | "manual"

const ANNEE_MIN = 2020
const ANNEE_MAX = 2100

interface PlancheValidation {
  possible: boolean
  largeurDisponible: number
  largeurNecessaire: number
  largeurOccupee: number
  largeurPlanche: number
  longueurOk: boolean
  message?: string
  suggestions?: string[]
  /** Espacement entre rangs inconnu : la création ne vérifiera pas non plus. */
  nonVerifie?: boolean
  loading: boolean
  error?: string
}

interface AssistantStepDatesProps {
  espece: EspeceData | null
  itp: ITPData | null
  culture: CultureData
  planche: PlancheData
  selectedPlancheId: string | null
  mode: string
  onCultureChange: (updates: Partial<CultureData>) => void
  /**
   * QA 2026-07-30 — Le mode de saisie était un état local. Ce composant étant
   * démonté à chaque sortie de l'étape, tout retour sur le planning repartait
   * en « calculé » et écrasait les dates saisies. Il est désormais porté par
   * l'état de l'assistant, donc persisté.
   */
  dateMode?: DateMode
  onDateModeChange?: (mode: DateMode) => void
}

export function AssistantStepDates({
  espece,
  itp: itpProp,
  dateMode: dateModeProp,
  onDateModeChange,
  culture,
  planche,
  selectedPlancheId,
  onCultureChange,
}: AssistantStepDatesProps) {
  const annee = culture.annee || new Date().getFullYear()
  const itp = itpProp || culture.itp

  // --- Local state ---
  const [dateModeLocal, setDateModeLocal] = React.useState<DateMode>("calculated")
  const dateMode = dateModeProp ?? dateModeLocal
  const setDateMode = (next: DateMode) => {
    setDateModeLocal(next)
    onDateModeChange?.(next)
  }
  const [nbRangsModifie, setNbRangsModifie] = React.useState(false)
  const [espacementModifie, setEspacementModifie] = React.useState(false)

  // Manual date strings (yyyy-MM-dd format for <input type="date">)
  const [manualSemis, setManualSemis] = React.useState("")
  const [manualPlantation, setManualPlantation] = React.useState("")
  const [manualRecolte, setManualRecolte] = React.useState("")

  // Planche validation state
  const [plancheValidation, setPlancheValidation] = React.useState<PlancheValidation | null>(null)

  // --- Pre-fill nbRangs and espacement from ITP ---
  React.useEffect(() => {
    if (!itp) return
    const updates: Partial<CultureData> = {}
    if (!culture.nbRangs && itp.nbRangs) {
      updates.nbRangs = itp.nbRangs
    }
    if (!culture.espacement && itp.espacement) {
      updates.espacement = Math.round(itp.espacement)
    }
    if (Object.keys(updates).length > 0) {
      onCultureChange(updates)
    }
  }, [itp]) // eslint-disable-line react-hooks/exhaustive-deps

  // Determine if current values match ITP values
  const nbRangsDepuisITP = !nbRangsModifie && !!itp?.nbRangs && culture.nbRangs === itp.nbRangs
  const espacementDepuisITP = !espacementModifie && !!itp?.espacement && culture.espacement === Math.round(itp.espacement)

  // --- Calculated dates from ITP ---
  const datesCalculees = React.useMemo(() => {
    if (!itp) return { dateSemis: null, datePlantation: null, dateRecolte: null }
    return calculerDatesCulture(itp, annee, culture.decalage || 0)
  }, [itp, annee, culture.decalage])

  // Push calculated dates to parent when in calculated mode
  //
  // QA 2026-07-30 — Sans ITP sélectionné, `datesCalculees` vaut {null,null,null}
  // et cet effet écrasait les trois dates saisies à la main. Comme `dateMode`
  // est un état local et que ce composant est démonté à chaque sortie de
  // l'étape, un simple retour sur le planning repartait en mode « calculé » et
  // vidait la saisie sans aucun signe. On n'écrase donc jamais depuis un ITP
  // absent.
  React.useEffect(() => {
    if (dateMode !== "calculated" || !itp) return
    onCultureChange({
      dateSemis: datesCalculees.dateSemis,
      datePlantation: datesCalculees.datePlantation,
      dateRecolte: datesCalculees.dateRecolte,
    })
  }, [datesCalculees, dateMode, itp]) // eslint-disable-line react-hooks/exhaustive-deps

  // Date d'implantation hors de la fenêtre de l'ITP (2026-10-25) : même règle
  // que la route, dite dans un encart, sans bloquer la suite.
  const alerteSaison = React.useMemo(
    () => alerteSaisonCulture({ itp, dateSemis: culture.dateSemis, datePlantation: culture.datePlantation }),
    [itp, culture.dateSemis, culture.datePlantation]
  )

  // Champ vidé ou saisie en cours (« 20 ») : l'année d'avant reste. Vider le
  // champ d'une saison 2027 pour taper 2028 y remettait l'année courante.
  const changerAnnee = (saisie: string) => {
    const lue = parseInt(saisie, 10)
    if (lue >= ANNEE_MIN && lue <= ANNEE_MAX) onCultureChange({ annee: lue })
  }

  // --- Date mode toggle ---
  const handleDateModeChange = (newMode: DateMode) => {
    if (newMode === dateMode) return

    if (newMode === "manual") {
      // Switching to manual: pre-fill manual fields from current dates
      setManualSemis(culture.dateSemis ? format(culture.dateSemis, "yyyy-MM-dd") : "")
      setManualPlantation(culture.datePlantation ? format(culture.datePlantation, "yyyy-MM-dd") : "")
      setManualRecolte(culture.dateRecolte ? format(culture.dateRecolte, "yyyy-MM-dd") : "")
    } else if (itp) {
      // Switching to calculated: recalculate from ITP. Sans ITP il n'y a rien à
      // recalculer — on conserve les dates déjà saisies plutôt que de les vider.
      onCultureChange({
        dateSemis: datesCalculees.dateSemis,
        datePlantation: datesCalculees.datePlantation,
        dateRecolte: datesCalculees.dateRecolte,
      })
    }

    setDateMode(newMode)
  }

  // --- Manual date handlers ---
  const handleManualDateChange = (field: "dateSemis" | "datePlantation" | "dateRecolte", value: string) => {
    switch (field) {
      case "dateSemis":
        setManualSemis(value)
        break
      case "datePlantation":
        setManualPlantation(value)
        break
      case "dateRecolte":
        setManualRecolte(value)
        break
    }
    // Minuit LOCAL du jour saisi, comme les dates calculées depuis l'ITP
    // (`semaineVersDate`). Le midi UTC du 2026-07-30 compensait un envoi par
    // `toISOString()` (05/08 parti au 04/08T22:00Z à Paris) ; l'envoi passe
    // désormais par le jour local (`jourEnvoye`, ticket cmvnulry1), juste dans
    // tout fuseau pour un minuit local, alors qu'un midi UTC tombe le
    // lendemain à UTC+12 (Wallis-et-Futuna).
    const [annee, mois, jour] = value.split("-").map(Number)
    const date = value ? new Date(annee, mois - 1, jour) : null
    onCultureChange({ [field]: date })
  }

  // --- Surface and yield calculations ---
  const surface = React.useMemo(() => {
    if (culture.longueur && planche.largeur) {
      return culture.longueur * planche.largeur
    }
    if (planche.surface) {
      return planche.surface
    }
    return 0
  }, [culture.longueur, planche.largeur, planche.surface])

  // Mêmes valeurs et même règle que le récapitulatif, qui envoie ce nombre à
  // la création (ticket cmvnpkkhp) : pas de rang ni d'espacement supposés.
  const nbPlants = React.useMemo(() => {
    return nbPlantsCulture(
      culture.longueur || planche.longueur || null,
      culture.nbRangs || null,
      culture.espacement || null
    )
  }, [culture.longueur, planche.longueur, culture.nbRangs, culture.espacement])

  // L'unité voyage avec le rendement : sans elle, un fruitier en kg/ARBRE
  // était projeté au m² (kiwi 25 → 750 kg sur 30 m²).
  const rendement = React.useMemo(() => {
    return estimerRendement(
      espece?.rendement ?? culture.espece?.rendement,
      surface,
      espece?.uniteRendement ?? culture.espece?.uniteRendement,
    )
  }, [
    espece?.rendement,
    espece?.uniteRendement,
    culture.espece?.rendement,
    culture.espece?.uniteRendement,
    surface,
  ])

  // Décalage max from ITP
  const decalageMax = itp?.decalageMax || 4

  // --- Real-time planche validation ---
  const plancheId = selectedPlancheId || planche.id
  const hasPlancheDimensions = !!(planche.largeur && planche.longueur)

  React.useEffect(() => {
    let cancelled = false

    async function validatePlanche() {
      // Need either an existing planche ID or new-planche dimensions
      if (!plancheId && !hasPlancheDimensions) {
        setPlancheValidation(null)
        return
      }

      if (!culture.nbRangs) {
        setPlancheValidation(null)
        return
      }

      setPlancheValidation(prev => prev ? { ...prev, loading: true, error: undefined } : {
        possible: true,
        largeurDisponible: 0,
        largeurNecessaire: 0,
        largeurOccupee: 0,
        largeurPlanche: 0,
        longueurOk: true,
        loading: true,
      })

      try {
        // QA cmv2r1v63 — même règle que la création (evaluerOccupationPlanche) :
        // l'aperçu ne contredit plus le refus du serveur. Une planche existante
        // est lue par son identifiant et vérifiée par le serveur, sur les
        // cultures qui chevauchent la période ; une planche en cours de
        // création n'a encore aucune culture.
        // Même sérialisation que l'enregistrement (`corpsCultureSemer`) : le
        // verdict porte sur les jours qui seront enregistrés (cmvnulry1).
        const enJour = (d: Date | string | null | undefined) => jourEnvoye(d) ?? ""
        let verdict: VerdictOccupation | null = null
        if (plancheId) {
          const params = new URLSearchParams({
            plancheId,
            itpId: itp?.id ?? "",
            nbRangs: String(culture.nbRangs),
            longueur: culture.longueur ? String(culture.longueur) : "",
            dateSemis: enJour(culture.dateSemis),
            datePlantation: enJour(culture.datePlantation),
            dateRecolte: enJour(culture.dateRecolte),
            // Ne sert qu'à un itinéraire sans espèce : une vivace est évaluée
            // vivace, comme à la création (revue-adv-183).
            especeId: espece?.id ?? culture.especeId ?? "",
          })
          const res = await fetch(`/api/cultures/occupation?${params.toString()}`)
          if (cancelled) return
          if (res.ok) verdict = await res.json()
          else if (res.status !== 404) throw new Error("Erreur lors de la vérification de la planche")
        }
        if (!verdict) {
          verdict = evaluerOccupationPlanche({
            planche: { largeur: planche.largeur ?? null, longueur: planche.longueur ?? null },
            culturesEnPlace: [],
            espacementRangs: itp?.espacementRangs ?? null,
            nbRangs: culture.nbRangs,
            longueur: culture.longueur,
            debut: null,
            fin: null,
          })
        }

        if (cancelled) return

        setPlancheValidation(
          verdict.verifie
            ? {
                possible: verdict.possible,
                largeurDisponible: verdict.largeurDisponible,
                largeurNecessaire: verdict.largeurNecessaire,
                largeurOccupee: verdict.largeurOccupee,
                largeurPlanche: verdict.largeurPlanche,
                longueurOk: !culture.longueur || !planche.longueur || culture.longueur <= planche.longueur,
                message: verdict.message,
                suggestions: verdict.ajustements.map((a) => a.message),
                loading: false,
              }
            : verdict.longueurExcedentaire
              ? {
                  // Largeur non vérifiable, mais la culture dépasse la planche.
                  possible: false,
                  largeurDisponible: 0,
                  largeurNecessaire: 0,
                  largeurOccupee: 0,
                  largeurPlanche: verdict.largeurPlanche,
                  longueurOk: false,
                  message: `${verdict.longueurExcedentaire}. ${verdict.avertissement}`,
                  loading: false,
                }
              : {
                  possible: true,
                  largeurDisponible: 0,
                  largeurNecessaire: 0,
                  largeurOccupee: 0,
                  largeurPlanche: verdict.largeurPlanche,
                  longueurOk: true,
                  message: verdict.avertissement,
                  nonVerifie: true,
                  loading: false,
                }
        )
      } catch (err) {
        if (cancelled) return
        setPlancheValidation({
          possible: false,
          largeurDisponible: 0,
          largeurNecessaire: 0,
          largeurOccupee: 0,
          largeurPlanche: 0,
          longueurOk: true,
          loading: false,
          error: err instanceof Error ? err.message : "Erreur de validation",
        })
      }
    }

    validatePlanche()
    return () => { cancelled = true }
  }, [
    plancheId,
    hasPlancheDimensions,
    planche.largeur,
    planche.longueur,
    culture.nbRangs,
    culture.longueur,
    culture.dateSemis,
    culture.datePlantation,
    culture.dateRecolte,
    itp?.id,
    itp?.espacementRangs,
    espece?.id,
    culture.especeId,
  ])

  // --- Helpers for validation display ---
  const getUsagePercent = () => {
    if (!plancheValidation || plancheValidation.loading) return 0
    const total = plancheValidation.largeurPlanche - 0.2 // minus margin
    if (total <= 0) return 100
    const used = plancheValidation.largeurOccupee + plancheValidation.largeurNecessaire
    return Math.min(100, (used / total) * 100)
  }

  const getUsageColor = () => {
    if (!plancheValidation) return "bg-slate-200"
    if (!plancheValidation.possible) return "bg-red-500"
    const pct = getUsagePercent()
    if (pct > 80) return "bg-orange-500"
    return "bg-green-500"
  }

  const getUsageStatus = (): { label: string; variant: "success" | "warning" | "error" } | null => {
    if (!plancheValidation || plancheValidation.loading) return null
    if (plancheValidation.error) return { label: "Erreur de validation", variant: "error" }
    if (!plancheValidation.possible) return { label: "Espace insuffisant", variant: "error" }
    if (plancheValidation.nonVerifie) return { label: "Occupation non vérifiée", variant: "warning" }
    const pct = getUsagePercent()
    if (pct > 80) return { label: "Espace limité", variant: "warning" }
    return { label: "L'espace est suffisant", variant: "success" }
  }

  return (
    <TooltipProvider>
      <div className="space-y-4">
        {/* ====== SECTION 1: DATES ====== */}

        {/* Date Mode Toggle */}
        <div className="flex items-center gap-2 p-1 bg-muted rounded-lg">
          <button
            type="button"
            onClick={() => handleDateModeChange("calculated")}
            className={`flex-1 text-sm py-1.5 px-3 rounded-md transition-colors font-medium ${
              dateMode === "calculated"
                ? "bg-background text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <CalendarDays className="h-3.5 w-3.5 inline-block mr-1.5 -mt-0.5" />
            Calculer depuis l&apos;ITP
          </button>
          <button
            type="button"
            onClick={() => handleDateModeChange("manual")}
            className={`flex-1 text-sm py-1.5 px-3 rounded-md transition-colors font-medium ${
              dateMode === "manual"
                ? "bg-background text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <ToggleLeft className="h-3.5 w-3.5 inline-block mr-1.5 -mt-0.5" />
            Saisir manuellement
          </button>
        </div>

        {/* Calculated Mode Controls */}
        {dateMode === "calculated" && (
          <>
            {/* Année */}
            <div className="space-y-2">
              <Label htmlFor="annee-culture">Année de culture</Label>
              <div className="flex items-center gap-2">
                <ChampNombre entier
                  id="annee-culture"
                  value={annee}
                  onChange={(e) => changerAnnee(e.target.value)}
                  className="w-24"
                  min={ANNEE_MIN}
                  max={ANNEE_MAX}
                />
                <span className="text-sm text-muted-foreground">
                  Semaine actuelle: S{getISOWeek(new Date())}
                </span>
              </div>
            </div>

            {/* Décalage */}
            {itp && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Label>Décalage par rapport à l&apos;ITP</Label>
                    <Tooltip>
                      <TooltipTrigger type="button" aria-label="Aide : Décalage par rapport à l'ITP">
                        <HelpCircle className="h-4 w-4 text-muted-foreground" />
                      </TooltipTrigger>
                      <TooltipContent>
                        <p className="max-w-xs text-xs">
                          Décalez les dates de quelques semaines si nécessaire
                          (étalement des récoltes, conditions météo...)
                        </p>
                      </TooltipContent>
                    </Tooltip>
                  </div>
                  <Badge variant="outline">
                    {(culture.decalage || 0) > 0 ? '+' : ''}{culture.decalage || 0} semaine(s)
                  </Badge>
                </div>
                <Slider
                  aria-label="Décalage par rapport à l'ITP"
                  aria-valuetext={`${culture.decalage || 0} semaine(s)`}
                  value={[culture.decalage || 0]}
                  onValueChange={([v]) => onCultureChange({ decalage: v })}
                  min={-decalageMax}
                  max={decalageMax}
                  step={1}
                  className="py-2"
                />
                <div className="flex justify-between text-xs text-muted-foreground">
                  <span>-{decalageMax}s (précoce)</span>
                  <span>+{decalageMax}s (tardif)</span>
                </div>
              </div>
            )}

            {/* Dates calculées display */}
            {!itp ? (
              <Card className="bg-muted/50 border-dashed">
                <CardContent className="py-6 text-center text-sm text-muted-foreground">
                  Sélectionnez un ITP pour calculer les dates automatiquement,
                  ou passez en mode « Saisir manuellement ».
                </CardContent>
              </Card>
            ) : (
              <Card className="bg-blue-50 border-blue-200">
                <CardHeader className="py-3">
                  <CardTitle className="text-sm flex items-center gap-2">
                    <Calendar className="h-4 w-4 text-blue-600" />
                    Dates calculées
                  </CardTitle>
                </CardHeader>
                <CardContent className="py-2">
                  <div className="grid grid-cols-3 gap-3">
                    <div className="text-center p-2 bg-white rounded-lg">
                      <div className="text-xs text-muted-foreground mb-1">Semis</div>
                      <div className="font-medium text-orange-700">
                        {datesCalculees.dateSemis
                          ? format(datesCalculees.dateSemis, "dd/MM", { locale: fr })
                          : '-'}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {formatSemaine(itp?.semaineSemis ? itp.semaineSemis + (culture.decalage || 0) : null)}
                      </div>
                    </div>
                    <div className="text-center p-2 bg-white rounded-lg">
                      <div className="text-xs text-muted-foreground mb-1">Plantation</div>
                      <div className="font-medium text-green-700">
                        {datesCalculees.datePlantation
                          ? format(datesCalculees.datePlantation, "dd/MM", { locale: fr })
                          : '-'}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {formatSemaine(itp?.semainePlantation ? itp.semainePlantation + (culture.decalage || 0) : null)}
                      </div>
                    </div>
                    <div className="text-center p-2 bg-white rounded-lg">
                      <div className="text-xs text-muted-foreground mb-1">Récolte</div>
                      <div className="font-medium text-amber-700">
                        {datesCalculees.dateRecolte
                          ? format(datesCalculees.dateRecolte, "dd/MM", { locale: fr })
                          : '-'}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {formatSemaine(itp?.semaineRecolte ? itp.semaineRecolte + (culture.decalage || 0) : null)}
                      </div>
                    </div>
                  </div>
                </CardContent>
              </Card>
            )}
          </>
        )}

        {/* Manual Mode Controls */}
        {dateMode === "manual" && (
          <>
            {/* Année (also shown in manual for context) */}
            <div className="space-y-2">
              <Label htmlFor="annee-culture">Année de culture</Label>
              <div className="flex items-center gap-2">
                <ChampNombre entier
                  id="annee-culture"
                  value={annee}
                  onChange={(e) => changerAnnee(e.target.value)}
                  className="w-24"
                  min={ANNEE_MIN}
                  max={ANNEE_MAX}
                />
                <span className="text-sm text-muted-foreground">
                  Semaine actuelle: S{getISOWeek(new Date())}
                </span>
              </div>
            </div>

            <Card className="bg-blue-50 border-blue-200">
              <CardHeader className="py-3">
                <CardTitle className="text-sm flex items-center gap-2">
                  <Calendar className="h-4 w-4 text-blue-600" />
                  Dates manuelles
                </CardTitle>
              </CardHeader>
              <CardContent className="py-2 space-y-3">
                <div className="grid grid-cols-3 gap-3">
                  <div className="space-y-1">
                    <Label htmlFor="manual-semis" className="text-xs text-muted-foreground">
                      Semis
                    </Label>
                    <Input
                      id="manual-semis"
                      type="date"
                      value={manualSemis}
                      onChange={(e) => handleManualDateChange("dateSemis", e.target.value)}
                      className="text-sm"
                    />
                    {manualSemis && (
                      <p className="text-xs text-muted-foreground text-center">
                        {formatSemaine(getISOWeek(new Date(manualSemis + "T00:00:00")))}
                      </p>
                    )}
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="manual-plantation" className="text-xs text-muted-foreground">
                      Plantation
                    </Label>
                    <Input
                      id="manual-plantation"
                      type="date"
                      value={manualPlantation}
                      onChange={(e) => handleManualDateChange("datePlantation", e.target.value)}
                      className="text-sm"
                    />
                    {manualPlantation && (
                      <p className="text-xs text-muted-foreground text-center">
                        {formatSemaine(getISOWeek(new Date(manualPlantation + "T00:00:00")))}
                      </p>
                    )}
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="manual-recolte" className="text-xs text-muted-foreground">
                      Récolte
                    </Label>
                    <Input
                      id="manual-recolte"
                      type="date"
                      value={manualRecolte}
                      onChange={(e) => handleManualDateChange("dateRecolte", e.target.value)}
                      className="text-sm"
                    />
                    {manualRecolte && (
                      <p className="text-xs text-muted-foreground text-center">
                        {formatSemaine(getISOWeek(new Date(manualRecolte + "T00:00:00")))}
                      </p>
                    )}
                  </div>
                </div>
              </CardContent>
            </Card>
          </>
        )}

        {alerteSaison && (
          <Alert className="border-amber-300 bg-amber-50 text-amber-900">
            <AlertTriangle className="h-4 w-4 text-amber-600" />
            <AlertTitle>Hors saison pour cet itinéraire</AlertTitle>
            <AlertDescription>
              {alerteSaison.message} Vous pouvez continuer : décalez les dates ou
              changez d&apos;année si ce n&apos;est pas voulu.
            </AlertDescription>
          </Alert>
        )}

        {/* ====== SECTION 2: QUANTITÉS ====== */}
        <div className="grid grid-cols-2 gap-4">
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <Label htmlFor="nbRangs" className="flex items-center gap-1">
                Nombre de rangs
                <span className="text-red-500">*</span>
              </Label>
              <Tooltip>
                <TooltipTrigger type="button" aria-label="Aide : Nombre de rangs">
                  <HelpCircle className="h-4 w-4 text-muted-foreground" />
                </TooltipTrigger>
                <TooltipContent>
                  <p className="max-w-xs text-xs">
                    Nombre de lignes de plants sur la planche
                  </p>
                </TooltipContent>
              </Tooltip>
            </div>
            <ChampNombre entier
              id="nbRangs"
              min={1}
              max={20}
              value={culture.nbRangs || ''}
              onChange={(e) => {
                setNbRangsModifie(true)
                onCultureChange({ nbRangs: parseInt(e.target.value) || undefined })
              }}
              placeholder={itp?.nbRangs?.toString() || '1'}
              className={!culture.nbRangs && !itp?.nbRangs ? 'border-red-300 focus:border-red-500' : ''}
            />
            {nbRangsDepuisITP && (
              <p className="text-xs text-blue-600">depuis l&apos;ITP</p>
            )}
          </div>
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <Label htmlFor="longueur" className="flex items-center gap-1">
                Longueur cultivée (m)
                <span className="text-red-500">*</span>
              </Label>
              <Tooltip>
                <TooltipTrigger type="button" aria-label="Aide : Longueur cultivée (m)">
                  <HelpCircle className="h-4 w-4 text-muted-foreground" />
                </TooltipTrigger>
                <TooltipContent>
                  <p className="max-w-xs text-xs">
                    Longueur de planche utilisée pour cette culture
                  </p>
                </TooltipContent>
              </Tooltip>
            </div>
            <ChampNombre
              id="longueur"
              step="any"
              min={0.5}
              value={culture.longueur || ''}
              onChange={(e) => onCultureChange({ longueur: parseFloat(e.target.value) || undefined })}
              placeholder={planche.longueur?.toString() || '10'}
              className={!culture.longueur ? 'border-red-300 focus:border-red-500' : ''}
            />
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <Label htmlFor="espacement" className="flex items-center gap-1">
              Espacement entre plants (cm)
              <span className="text-red-500">*</span>
            </Label>
            <Tooltip>
              <TooltipTrigger type="button" aria-label="Aide : Espacement entre plants (cm)">
                <HelpCircle className="h-4 w-4 text-muted-foreground" />
              </TooltipTrigger>
              <TooltipContent>
                <p className="max-w-xs text-xs">
                  Distance entre chaque plant sur le rang
                </p>
              </TooltipContent>
            </Tooltip>
          </div>
          <ChampNombre entier
            id="espacement"
            {...BORNES_ESPACEMENT_CM}
            value={culture.espacement || ''}
            onChange={(e) => {
              setEspacementModifie(true)
              onCultureChange({ espacement: parseInt(e.target.value) || undefined })
            }}
            placeholder={itp?.espacement?.toString() || '30'}
            className={!culture.espacement && !itp?.espacement ? 'border-red-300 focus:border-red-500' : ''}
          />
          {espacementDepuisITP && (
            <p className="text-xs text-blue-600">depuis l&apos;ITP</p>
          )}
        </div>

        {/* ====== SECTION 3: PLANCHE VALIDATION INDICATOR ====== */}
        {(plancheId || hasPlancheDimensions) && culture.nbRangs && (
          <PlancheValidationIndicator
            validation={plancheValidation}
            usageColor={getUsageColor()}
            status={getUsageStatus()}
          />
        )}

        {/* ====== SECTION 4: ESTIMATIONS ====== */}
        <Card className="bg-green-50 border-green-200">
          <CardHeader className="py-3">
            <CardTitle className="text-sm flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-green-600" />
              Estimations
            </CardTitle>
          </CardHeader>
          <CardContent className="py-2">
            <div className="grid grid-cols-3 gap-3 text-center">
              <div>
                <div className="flex items-center justify-center gap-1 text-muted-foreground text-xs mb-1">
                  <Ruler className="h-3 w-3" />
                  Surface
                </div>
                <div className="font-medium">{formatNombre(surface, 1)} m²</div>
              </div>
              <div>
                <div className="flex items-center justify-center gap-1 text-muted-foreground text-xs mb-1">
                  <Sprout className="h-3 w-3" />
                  Plants
                </div>
                <div className="font-medium">{nbPlants ?? "—"}</div>
              </div>
              <div>
                <div className="flex items-center justify-center gap-1 text-muted-foreground text-xs mb-1">
                  <TrendingUp className="h-3 w-3" />
                  Rendement
                </div>
                <div className="font-medium">
                  {rendement.quantite > 0 ? `~${formatQuantiteParUnite({ [rendement.unite]: rendement.quantite })}` : '-'}
                </div>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    </TooltipProvider>
  )
}

// --- Sub-component: Planche Validation Indicator ---

function PlancheValidationIndicator({
  validation,
  usageColor,
  status,
}: {
  validation: PlancheValidation | null
  usageColor: string
  status: { label: string; variant: "success" | "warning" | "error" } | null
}) {
  if (!validation) return null

  // Loading state
  if (validation.loading) {
    return (
      <div className="space-y-2 p-3 border rounded-lg bg-muted/30">
        <div className="flex items-center gap-2">
          <Skeleton className="h-4 w-4 rounded-full" />
          <Skeleton className="h-4 w-40" />
        </div>
        <Skeleton className="h-2 w-full rounded-full" />
        <Skeleton className="h-3 w-32" />
      </div>
    )
  }

  // Espacement entre rangs inconnu : la création ne vérifiera rien non plus.
  if (validation.nonVerifie) {
    return (
      <div className="flex items-start gap-2 rounded-lg border border-orange-200 bg-orange-50 p-3 text-xs text-orange-700">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-orange-600" />
        <span>{validation.message}</span>
      </div>
    )
  }

  // Error state
  if (validation.error) {
    return (
      <Alert variant="destructive">
        <AlertTriangle className="h-4 w-4" />
        <AlertTitle>Erreur de validation</AlertTitle>
        <AlertDescription className="text-xs">
          {validation.error}
        </AlertDescription>
      </Alert>
    )
  }

  const statusColorMap = {
    success: {
      border: "border-green-200",
      bg: "bg-green-50",
      icon: "text-green-600",
      text: "text-green-700",
    },
    warning: {
      border: "border-orange-200",
      bg: "bg-orange-50",
      icon: "text-orange-600",
      text: "text-orange-700",
    },
    error: {
      border: "border-red-200",
      bg: "bg-red-50",
      icon: "text-red-600",
      text: "text-red-700",
    },
  }

  const colors = status ? statusColorMap[status.variant] : statusColorMap.success

  const totalUsable = validation.largeurPlanche - 0.2
  const usedByExisting = validation.largeurOccupee
  const usedByNew = validation.largeurNecessaire
  const existingPct = totalUsable > 0 ? Math.min(100, (usedByExisting / totalUsable) * 100) : 0
  const newPct = totalUsable > 0 ? Math.min(100 - existingPct, (usedByNew / totalUsable) * 100) : 0

  return (
    <div className={`space-y-2 p-3 border rounded-lg ${colors.border} ${colors.bg}`}>
      {/* Status header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          {status?.variant === "success" && <Check className={`h-4 w-4 ${colors.icon}`} />}
          {status?.variant === "warning" && <AlertTriangle className={`h-4 w-4 ${colors.icon}`} />}
          {status?.variant === "error" && <AlertTriangle className={`h-4 w-4 ${colors.icon}`} />}
          <span className={`text-sm font-medium ${colors.text}`}>
            {status?.label || "Validation planche"}
          </span>
        </div>
        <span className="text-xs text-muted-foreground">
          {formatNombre(usedByExisting + usedByNew, 2)} m / {formatNombre(totalUsable, 2)} m utilisés
        </span>
      </div>

      {/* Progress bar */}
      <div className="h-2 bg-slate-200 rounded-full overflow-hidden flex">
        {usedByExisting > 0 && (
          <div
            className="h-full bg-slate-400 transition-all duration-300"
            style={{ width: `${existingPct}%` }}
            title={`Cultures existantes : ${formatNombre(usedByExisting, 2)} m`}
          />
        )}
        <div
          className={`h-full ${usageColor} transition-all duration-300`}
          style={{ width: `${newPct}%` }}
          title={`Cette culture : ${formatNombre(usedByNew, 2)} m`}
        />
      </div>

      {/* Legend */}
      <div className="flex gap-3 text-xs text-muted-foreground">
        {usedByExisting > 0 && (
          <div className="flex items-center gap-1">
            <div className="w-2.5 h-2.5 rounded-sm bg-slate-400" />
            Existant ({formatNombre(usedByExisting, 2)} m)
          </div>
        )}
        <div className="flex items-center gap-1">
          <div className={`w-2.5 h-2.5 rounded-sm ${usageColor}`} />
          Cette culture ({formatNombre(usedByNew, 2)} m)
        </div>
      </div>

      {/* Suggestions if not possible */}
      {!validation.possible && validation.suggestions && validation.suggestions.length > 0 && (
        <div className="mt-2 pt-2 border-t border-red-200">
          <p className="text-xs font-medium text-red-700 mb-1">Suggestions :</p>
          <ul className="list-disc list-inside text-xs text-red-600 space-y-0.5">
            {validation.suggestions.map((s, i) => (
              <li key={i}>{s}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Warning message for non-length-related issues */}
      {validation.message && !validation.possible && (
        <p className="text-xs text-red-600 mt-1">{validation.message}</p>
      )}
    </div>
  )
}
