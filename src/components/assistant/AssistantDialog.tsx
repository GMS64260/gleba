"use client"

/**
 * Assistant Maraîcher - Dialog principal
 * Guide pas-à-pas en 5 etapes pour créer une planche et/ou une culture
 *
 * Flow: Emplacement -> Plante -> Planning -> Récapitulatif -> Terminé
 */

import * as React from "react"
import { useSession } from "next-auth/react"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { saisonSuivie } from "@/lib/dashboard-year"
import {
  ChevronLeft,
  ChevronRight,
  X,
  Wand2,
  MapPin,
  Leaf,
  Calendar,
  CheckSquare,
  PartyPopper,
  Check,
  RotateCcw,
} from "lucide-react"

import { AssistantStepEmplacement, type PlancheOption } from "./AssistantStepEmplacement"
import { AssistantStepPlante } from "./AssistantStepPlante"
import { AssistantStepDates } from "./AssistantStepDates"
import { AssistantStepRecap } from "./AssistantStepRecap"
import { AssistantStepSuccess } from "./AssistantStepSuccess"
import { saisieInvalide } from "@/lib/saisie/saisies-invalides"
import { lignesDe, lireListesDeChoix, useListesDeChoix } from "@/hooks/use-listes-de-choix"
import { ListesNonLues } from "@/components/ui/listes-non-lues"

// ---- Types pour l'état de l'assistant ----

export interface PlancheData {
  id?: string
  nom?: string
  largeur?: number
  longueur?: number
  surface?: number
  ilot?: string
  type?: string
  irrigation?: string
  typeSol?: string
  retentionEau?: string
  isNew?: boolean
}

export interface EspeceData {
  id: string
  nom?: string | null
  type?: string
  familleId?: string
  famille?: { id: string; couleur?: string | null }
  nomLatin?: string
  rendement?: number | null
  /** Unité de `rendement` : kg_m2 (défaut) | kg_arbre | biomasse_t_ha. */
  uniteRendement?: string | null
  besoinEau?: number | null
  irrigation?: string | null
  niveau?: string | null
  categorie?: string | null
  /** Semis : mode, dose et son unité (contrôle du stock de semences à Semer). */
  modeSemis?: string | null
  doseSemis?: number | null
  uniteDose?: string | null
  margeSecuritePct?: number | null
  tauxGermination?: number | null
  itps?: ITPData[]
}

export interface ITPData {
  id: string
  nom?: string | null
  // null = catalogue officiel ; renseigné = libellé d'un membre, affiché tel quel.
  userId?: string | null
  especeId?: string
  semaineSemis?: number | null
  semainePlantation?: number | null
  semaineRecolte?: number | null
  dureeRecolte?: number | null
  dureePepiniere?: number | null
  dureeCulture?: number | null
  delaiPremiereRecolteAnnees?: number | null
  nbRangs?: number | null
  espacement?: number | null
  espacementRangs?: number | null
  typePlanche?: string | null
  notes?: string | null
  decalageMax?: number | null
  nbGrainesPlant?: number | null
  /** Dose de semis de cette conduite (g/m²), prioritaire sur celle de l'espèce. */
  doseSemis?: number | null
  /** Fenêtre et opération d'implantation (alerte de saison, 2026-10-25). */
  semaineImplantationDebut?: number | null
  semaineImplantationFin?: number | null
  implantation?: string | null
}

export interface VarieteData {
  id: string
  nom?: string | null
  especeId: string
  fournisseur?: { nom: string } | null
  userStockGraines?: number | null
  userStockPlants?: number | null
  /** Nombre de graines comptées, indépendant du poids. */
  userStockNbGraines?: number | null
  /** Graines par gramme : sans elle, un nombre de graines n'est pas convertible en grammes. */
  nbGrainesG?: number | null
  bio?: boolean
}

export interface CultureData {
  especeId?: string
  espece?: EspeceData
  itpId?: string
  itp?: ITPData
  varieteId?: string | null
  variete?: VarieteData | null
  plancheId?: string
  annee?: number
  dateSemis?: Date | null
  datePlantation?: Date | null
  dateRecolte?: Date | null
  nbRangs?: number
  longueur?: number
  espacement?: number
  decalage?: number
}

export interface AssistantState {
  step: number // 1-5
  mode: 'new-planche' | 'existing-planche' | 'add-culture'
  planche: PlancheData
  selectedPlancheId: string | null
  espece: EspeceData | null
  itp: ITPData | null
  variete: VarieteData | null
  skipVariete: boolean
  culture: CultureData
  cultureId: number | null
  plancheId: string | null
  /** Mode de saisie des dates de l'étape planning, persisté avec l'état. */
  dateMode: 'calculated' | 'manual'
  /** L'année a été changée à la main : la saison du module ne la remplace plus. */
  anneeChoisie?: boolean
}

const INITIAL_STATE: AssistantState = {
  step: 1,
  mode: 'new-planche',
  planche: {},
  selectedPlancheId: null,
  espece: null,
  itp: null,
  variete: null,
  skipVariete: false,
  // L'année vient à l'ouverture (`avecSaison`).
  culture: { decalage: 0 },
  cultureId: null,
  plancheId: null,
  dateMode: 'calculated',
}

/** Tant que l'étape Planning ne l'a pas montrée, l'année suit la saison du module (FB-019PAN). */
const avecSaison = (etat: AssistantState): AssistantState =>
  etat.step > 2 || etat.anneeChoisie ? etat : { ...etat, culture: { ...etat.culture, annee: saisonSuivie() } }

/**
 * Planning sans ce que l'itinéraire abandonné y avait posé : la plante suivante,
 * sans itinéraire, partait sinon avec les dates et les rangs de la première. Une
 * saisie manuelle reste.
 */
const sansValeursItp = ({ itp, culture, dateMode }: AssistantState): CultureData => {
  if (!itp) return culture
  return {
    ...culture,
    ...(dateMode === 'manual' ? {} : { dateSemis: undefined, datePlantation: undefined, dateRecolte: undefined }),
    nbRangs: culture.nbRangs === itp.nbRangs ? undefined : culture.nbRangs,
    espacement: itp.espacement && culture.espacement === Math.round(itp.espacement) ? undefined : culture.espacement,
  }
}

/** Un brouillon par compte : la planche commencée dans la démo n'existe pas chez le suivant. */
const cleBrouillon = (compte: string) => `gleba-assistant-state:${compte}`
const effacerBrouillon = (compte: string | undefined) => {
  if (compte) localStorage.removeItem(cleBrouillon(compte))
}

// ---- Steps definition ----

const STEPS = [
  { label: 'Emplacement', icon: MapPin },
  { label: 'Plante', icon: Leaf },
  { label: 'Planning', icon: Calendar },
  { label: 'Récapitulatif', icon: CheckSquare },
  { label: 'Terminé', icon: PartyPopper },
] as const

// ---- Props ----

interface AssistantDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /**
   * Une culture (et parfois sa planche) vient d'être créée : l'écran resté
   * derrière la fenêtre relit ses données. Sinon la culture n'y paraissait
   * qu'après actualisation, et se saisissait deux fois (même cause que FB-21SQQS).
   */
  onCreation?: () => void
}

// ---- Serialisation helpers ----
// Dates are serialised as ISO strings by JSON.stringify; we need to
// revive them when restoring from localStorage.

function reviveDates(raw: unknown): AssistantState {
  const dateFields: (keyof CultureData)[] = ['dateSemis', 'datePlantation', 'dateRecolte']
  const state = raw as AssistantState
  // Lecture brute du localStorage : les dates y sont des chaînes ISO.
  const culture = state.culture as unknown as Record<string, unknown> | undefined
  if (culture) {
    for (const field of dateFields) {
      const valeur = culture[field]
      if (typeof valeur === 'string') {
        culture[field] = new Date(valeur)
      }
    }
  }
  return state
}

// ---- Component ----

export function AssistantDialog({ open, onOpenChange, onCreation }: AssistantDialogProps) {
  const compte = useSession().data?.user?.id
  const [state, setState] = React.useState<AssistantState>(INITIAL_STATE)
  const [restored, setRestored] = React.useState(false)

  // Data fetched on mount
  const [especes, setEspeces] = React.useState<EspeceData[]>([])
  const [planches, setPlanches] = React.useState<PlancheOption[]>([])

  // Relue à chaque ouverture : la saison a pu changer depuis la précédente.
  React.useEffect(() => {
    if (open) setState(avecSaison)
  }, [open])

  // ---- Data fetching ----

  const listes = useListesDeChoix(React.useCallback(async (encoreUtile) => open
    ? lireListesDeChoix({
        "espèces": { url: '/api/especes?pageSize=500', recevoir: (json) => setEspeces(lignesDe<EspeceData>(json)) },
        "planches": { url: '/api/planches?pageSize=500', recevoir: (json) => setPlanches(lignesDe<PlancheOption>(json)) },
      }, encoreUtile)
    : [], [open]))

  // ---- localStorage Persistence ----

  // Brouillon lu une fois, au montage : la fenêtre est encore fermée. Lu à
  // l'ouverture, il avait déjà été recouvert par l'état vide enregistré au
  // montage, et l'étape 1 y remettait son nom et ses dimensions par défaut.
  const [brouillonLu, setBrouillonLu] = React.useState(false)
  React.useEffect(() => {
    if (!compte) return
    const saved = localStorage.getItem(cleBrouillon(compte))
    if (saved) {
      try {
        const revived = reviveDates(JSON.parse(saved))
        // Rien de choisi (étape 1) ou culture déjà créée (étape 5) : rien à reprendre.
        if (revived.step > 1 && revived.step < 5) setState(prev => (prev.step > 1 ? prev : avecSaison(revived)))
        else effacerBrouillon(compte)
      } catch {
        effacerBrouillon(compte)
      }
    }
    setBrouillonLu(true)
  }, [compte])

  // Save state on every change (except step 5)
  React.useEffect(() => {
    if (compte && brouillonLu && state.step < 5) {
      localStorage.setItem(cleBrouillon(compte), JSON.stringify(state))
    }
  }, [compte, brouillonLu, state])

  // À l'ouverture, une saisie déjà commencée est signalée, avec « Recommencer ».
  const saisieCommencee = state.step > 1 && state.step < 5
  React.useEffect(() => {
    if (open) setRestored(saisieCommencee)
    // Seule l'ouverture compte : avancer d'une étape n'affiche pas le bandeau.
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps

  // ---- Navigation ----

  const nextStep = () => {
    setState(prev => ({ ...prev, step: Math.min(prev.step + 1, 5) }))
  }

  const prevStep = () => {
    setState(prev => ({ ...prev, step: Math.max(prev.step - 1, 1) }))
  }

  const goToStep = (step: number) => {
    // Only allow going back to completed steps (not forward)
    if (step < state.step) {
      setState(prev => ({ ...prev, step }))
    }
  }

  // ---- State updaters ----

  const handleModeChange = React.useCallback((mode: string) => {
    setState(prev => mode === 'new-planche'
      // Passer à « Nouvelle planche » oublie la planche existante choisie avant (D285).
      ? { ...prev, mode: 'new-planche', selectedPlancheId: null, planche: { ...prev.planche, id: undefined, isNew: true } }
      : { ...prev, mode: mode as AssistantState['mode'] })
  }, [])

  const handlePlancheChange = React.useCallback((data: Partial<PlancheData>) => {
    setState(prev => ({ ...prev, planche: { ...prev.planche, ...data } }))
  }, [])

  const handleSelectedPlancheIdChange = React.useCallback((id: string | null) => {
    setState(prev => ({ ...prev, selectedPlancheId: id }))
  }, [])

  // Planche créée au récapitulatif : elle existe, même si la culture est refusée.
  const handlePlancheCreee = React.useCallback((id: string) => {
    setState(prev => ({
      ...prev,
      mode: 'existing-planche',
      selectedPlancheId: id,
      planche: { ...prev.planche, id, isNew: false },
    }))
  }, [])

  const handleEspeceChange = React.useCallback((espece: EspeceData | null) => {
    setState(prev => ({
      ...prev,
      espece,
      itp: null,
      variete: null,
      culture: {
        ...sansValeursItp(prev),
        especeId: espece?.id,
        espece: espece || undefined,
        itpId: undefined,
        itp: undefined,
        varieteId: undefined,
        variete: undefined,
      },
    }))
  }, [])

  const handleItpChange = React.useCallback((itp: ITPData | null) => {
    setState(prev => {
      const culture = sansValeursItp(prev)
      return {
        ...prev,
        itp,
        culture: {
          ...culture,
          itpId: itp?.id,
          itp: itp || undefined,
          nbRangs: itp?.nbRangs || culture.nbRangs,
          espacement: itp?.espacement ? Math.round(itp.espacement) : culture.espacement,
        },
      }
    })
  }, [])

  const handleVarieteChange = React.useCallback((variete: VarieteData | null) => {
    setState(prev => ({
      ...prev,
      variete,
      culture: {
        ...prev.culture,
        varieteId: variete?.id || null,
        variete: variete || null,
      },
    }))
  }, [])

  const handleSkipVarieteChange = React.useCallback((skip: boolean) => {
    setState(prev => ({ ...prev, skipVariete: skip }))
  }, [])

  const updateCulture = React.useCallback((updates: Partial<CultureData>) => {
    setState(prev => ({
      ...prev,
      culture: { ...prev.culture, ...updates },
      anneeChoisie: prev.anneeChoisie || updates.annee !== undefined,
    }))
  }, [])

  // ---- canContinue logic ----

  const canContinue = (step: number): boolean => {
    switch (step) {
      case 1: {
        if (!state.mode) return false
        if (state.mode === 'existing-planche' || state.mode === 'add-culture') {
          return !!state.selectedPlancheId
        }
        if (state.mode === 'new-planche') {
          return !!(state.planche.nom && state.planche.largeur && state.planche.largeur > 0 && state.planche.longueur && state.planche.longueur > 0)
        }
        return true
      }
      case 2:
        return !!state.espece
      case 3:
        return true // Dates auto-calculated, validation is informational
      case 4:
        return true // Has its own create button
      default:
        return false
    }
  }

  // ---- Reset ----

  const reset = () => {
    effacerBrouillon(compte)
    setState(avecSaison(INITIAL_STATE))
    setRestored(false)
  }

  const handleClose = () => {
    onOpenChange(false)
  }

  const handleReset = () => {
    reset()
    onOpenChange(false)
  }

  const handleClearAndRestart = () => {
    reset()
  }

  // ---- Success handler ----

  const handleSuccess = (plancheId?: string, cultureId?: number) => {
    effacerBrouillon(compte)
    setState(prev => ({
      ...prev,
      step: 5,
      plancheId: plancheId || null,
      cultureId: cultureId ? Number(cultureId) : null,
    }))
    onCreation?.()
  }

  // ---- Close from success ----

  const handleCloseFromSuccess = () => {
    effacerBrouillon(compte)
    reset()
    onOpenChange(false)
  }

  // ---- Progress ----

  const progressPercent = ((state.step - 1) / (STEPS.length - 1)) * 100

  // ---- Title ----

  const getTitle = (): string => {
    switch (state.step) {
      case 1: return "Emplacement"
      case 2: return "Choisir une plante"
      case 3: return "Planning"
      case 4: return "Récapitulatif"
      case 5: return "Culture créée !"
      default: return "Assistant"
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="sm:max-w-[650px] max-h-[90dvh] !flex !flex-col overflow-hidden">
        <DialogHeader className="flex-shrink-0">
          <div className="flex items-center gap-2 mb-2">
            <Wand2 className="h-5 w-5 text-green-600" />
            <DialogTitle>{getTitle()}</DialogTitle>
          </div>
          <DialogDescription className="sr-only">
            Assistant pas-à-pas pour créer une culture
          </DialogDescription>

          {/* Restored session banner */}
          {restored && state.step < 5 && (
            <div className="flex items-center justify-between gap-2 p-2 bg-blue-50 border border-blue-200 rounded-lg text-sm text-blue-700">
              <span>Session précédente restaurée.</span>
              <Button
                variant="ghost"
                size="sm"
                className="h-7 text-blue-700 hover:text-blue-900 hover:bg-blue-100"
                onClick={handleClearAndRestart}
              >
                <RotateCcw className="h-3 w-3 mr-1" />
                Recommencer
              </Button>
            </div>
          )}

          {/* Progress bar - 5 steps */}
          <div className="space-y-2">
            {/* Step indicator bar */}
            <div className="w-full bg-slate-200 rounded-full h-2 overflow-hidden">
              <div
                className="bg-green-500 h-full rounded-full transition-all duration-300 ease-in-out"
                style={{ width: `${progressPercent}%` }}
              />
            </div>

            {/* Step labels */}
            <div className="flex justify-between">
              {STEPS.map((stepDef, index) => {
                const stepNum = index + 1
                const isCurrent = stepNum === state.step
                const isCompleted = stepNum < state.step
                const isClickable = isCompleted

                return (
                  <button
                    key={stepDef.label}
                    type="button"
                    disabled={!isClickable}
                    aria-current={isCurrent ? "step" : undefined}
                    onClick={() => isClickable && goToStep(stepNum)}
                    className={`flex flex-col items-center gap-1 text-xs transition-colors ${
                      isClickable ? 'cursor-pointer' : 'cursor-default'
                    } ${
                      isCurrent
                        ? 'text-green-600 font-medium'
                        : isCompleted
                          ? 'text-green-500 hover:text-green-700'
                          : 'text-muted-foreground'
                    }`}
                  >
                    <div
                      className={`w-6 h-6 rounded-full flex items-center justify-center text-xs border-2 transition-colors ${
                        isCurrent
                          ? 'border-green-500 bg-green-500 text-white'
                          : isCompleted
                            ? 'border-green-500 bg-green-50 text-green-600'
                            : 'border-slate-300 bg-white text-slate-400'
                      }`}
                    >
                      {isCompleted ? (
                        <Check className="h-3 w-3" />
                      ) : (
                        <stepDef.icon className="h-3 w-3" />
                      )}
                    </div>
                    {/* Masqué au téléphone pour la place, mais toujours lu. */}
                    <span className="sr-only sm:not-sr-only">{stepDef.label}</span>
                  </button>
                )
              })}
            </div>
          </div>
        </DialogHeader>

        {/* Content area with scrolling */}
        <div className="flex-1 min-h-0 overflow-y-auto">
          <div className="py-4 pr-4">
            <ListesNonLues listes={listes} suite="" />
            {/* Step 1: Emplacement */}
            {state.step === 1 && (
              <AssistantStepEmplacement
                mode={state.mode}
                planche={state.planche}
                selectedPlancheId={state.selectedPlancheId}
                planches={planches}
                onModeChange={handleModeChange}
                onPlancheChange={handlePlancheChange}
                onSelectedPlancheIdChange={handleSelectedPlancheIdChange}
              />
            )}

            {/* Step 2: Plante */}
            {state.step === 2 && (
              <AssistantStepPlante
                especes={especes}
                espece={state.espece}
                itp={state.itp}
                variete={state.variete}
                skipVariete={state.skipVariete}
                onEspeceChange={handleEspeceChange}
                onItpChange={handleItpChange}
                onVarieteChange={handleVarieteChange}
                onSkipVarieteChange={handleSkipVarieteChange}
                onCultureChange={updateCulture}
              />
            )}

            {/* Step 3: Planning / Dates */}
            {state.step === 3 && (
              <AssistantStepDates
                espece={state.espece}
                itp={state.itp}
                culture={state.culture}
                planche={state.planche}
                selectedPlancheId={state.mode === 'new-planche' ? null : (state.selectedPlancheId || state.planche.id || null)}
                mode={state.mode || ''}
                onCultureChange={updateCulture}
                dateMode={state.dateMode ?? 'calculated'}
                onDateModeChange={(dateMode) => setState((prev) => ({ ...prev, dateMode }))}
              />
            )}

            {/* Step 4: Recap */}
            {state.step === 4 && (
              <AssistantStepRecap
                state={state}
                onPlancheCreee={handlePlancheCreee}
                onSuccess={handleSuccess}
              />
            )}

            {/* Step 5: Success */}
            {state.step === 5 && (
              <AssistantStepSuccess
                cultureId={state.cultureId ?? undefined}
                plancheId={state.plancheId ?? undefined}
                plancheNom={
                  (state.mode === 'new-planche'
                    ? state.planche.nom
                    : planches.find(p => p.id === state.plancheId)?.nom ?? state.planche.nom) || undefined
                }
                onAddAnother={() => {
                  const preservedMode = state.mode
                  const preservedPlanche = state.planche
                  const preservedSelectedPlancheId = state.selectedPlancheId
                  const { anneeChoisie, culture: { annee } } = state
                  reset()
                  setState(prev => ({
                    ...prev,
                    // Une année choisie à la main vaut aussi pour la culture suivante.
                    ...(anneeChoisie ? { anneeChoisie, culture: { ...prev.culture, annee } } : {}),
                    mode: preservedMode,
                    planche: preservedPlanche,
                    selectedPlancheId: preservedSelectedPlancheId,
                  }))
                }}
                onClose={handleCloseFromSuccess}
              />
            )}
          </div>
        </div>

        {/* Footer navigation - hidden on success step */}
        {state.step < 5 && (
          <div className="flex-shrink-0 flex items-center justify-between border-t pt-4">
            <div>
              {state.step > 1 && (
                <Button variant="ghost" onClick={prevStep}>
                  <ChevronLeft className="h-4 w-4 mr-1" />
                  Retour
                </Button>
              )}
            </div>
            <div className="flex items-center gap-2">
              <Button variant="outline" onClick={handleReset} size="sm">
                <X className="h-4 w-4 mr-1" />
                Annuler
              </Button>
              {state.step < 4 && (
                <Button onClick={() => { if (!saisieInvalide()) nextStep() }} disabled={!canContinue(state.step)}>
                  Suivant
                  <ChevronRight className="h-4 w-4 ml-1" />
                </Button>
              )}
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}

// Bouton pour ouvrir l'assistant (a utiliser dans les headers)
export function AssistantButton({ onClick }: { onClick: () => void }) {
  return (
    <Button
      onClick={onClick}
      aria-label="Assistant"
      title="Assistant"
      className="gap-2 bg-gradient-to-r from-green-500 to-emerald-600 hover:from-green-600 hover:to-emerald-700 text-white shadow-md hover:shadow-lg transition-all"
    >
      <Wand2 className="h-4 w-4" aria-hidden="true" />
      <span className="hidden sm:inline">Assistant</span>
    </Button>
  )
}
