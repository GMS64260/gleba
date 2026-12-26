"use client"

import * as React from "react"
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight, Minus, Pause, Play, Plus, RotateCcw, Sun } from "lucide-react"

import { ecartJoursCivils, rangJourAnnee } from "@/lib/dates/jours-civils"
import { decalageAnnees, decalageMois, decalageRang, decalageSemaines, delaiDit, NOMS_SAISONS, saisonDuJour, semaineISO, type Hemisphere } from "@/lib/jardin/frise"
import { ANNEE_PLAN_MAX, ANNEE_PLAN_MIN } from "@/lib/jardin/url-plan"
import { jourEnLettres, jourLocalISO } from "@/lib/jour-civil"
import { cn } from "@/lib/utils"
import { PisteAnnee, TEINTES } from "./PisteAnnee"

export interface FriseTempsProps {
  date: Date
  aujourdhui: Date
  /** `null` : pas de saisons à montrer (hémisphère non lu, ou ferme entre les tropiques). */
  hemisphere?: Hemisphere | null
  lecture: { active: boolean; enAttente: boolean }
  /** Cultures de l'année affichée. */
  campagne: "prete" | "chargement" | "echec"
  heureSolaire: number
  /** Jour choisi, en jours civils depuis aujourd'hui. */
  onDecalage: (jours: number) => void
  /** Lecture ou pause. */
  onLecture: () => void
  /** Tout geste sur la carte autre que Lecture / Pause, plusieurs fois par geste au besoin : la page met en pause. */
  onInteraction: () => void
  onHeureSolaire: (heure: number) => void
  /** « Prochain événement ». */
  evenement?: React.ReactNode
  /** Montrée ailleurs dans la page, dite avec la date. */
  remarque?: string
  /** « Mois, année et heure » dépliés, sur les cartes où ils se replient. */
  ouvert: boolean
  onOuvrir: (ouvert: boolean) => void
}

/**
 * Trois formats, selon la largeur de la carte et la hauteur de l'écran : étroit
 * (téléphone), large (ordinateur, tout est visible) et bas (téléphone couché, une
 * ligne ; la carte n'y est plus un « conteneur », le format large s'y éteint donc).
 * Un élément change de place, jamais d'ordre.
 */
const FORMATS = cn(
  "grid grid-cols-[auto_minmax(0,1fr)_auto] items-center p-1 [--cible:44px] [--curseur:28px] [--mois:44px] [--piste:40px]",
  "[@container(min-width:32rem)]:grid-cols-[minmax(0,1fr)_auto_auto_auto] [@container(min-width:32rem)]:gap-x-1.5 [@container(min-width:32rem)]:px-3 [@container(min-width:32rem)]:py-1.5 [@container(min-width:46rem)]:gap-x-4",
  "[@media(pointer:fine)]:[@container(min-width:32rem)]:[--cible:36px] [@media(pointer:fine)]:[@container(min-width:32rem)]:[--curseur:20px] [@media(pointer:fine)]:[@container(min-width:32rem)]:[--mois:24px] [@media(pointer:fine)]:[@container(min-width:32rem)]:[--piste:24px]",
  "[@media(max-height:500px)]:flex [@media(max-height:500px)]:flex-wrap [@media(max-height:500px)]:gap-x-1 [@media(max-height:500px)]:[--piste:28px]",
  // Texte agrandi sur un petit écran : la carte défile au lieu de couvrir « Plan 2D » ou d'écraser la fiche (--place-haut).
  "max-h-[calc(100dvh-var(--app-header-h,0px)-var(--navigation-basse-h,0px)-0.5rem-var(--place-haut,3.75rem))] overflow-y-auto overscroll-contain [@media(max-height:500px)]:[--place-haut:0px]",
)

const BOUTON = "inline-flex min-h-[var(--cible)] min-w-[var(--cible)] items-center justify-center rounded-lg text-emerald-900 hover:bg-emerald-50 focus-visible:[outline:2px_solid_var(--encre)] focus-visible:-outline-offset-2 aria-disabled:cursor-default aria-disabled:text-gray-500 aria-disabled:hover:bg-transparent forced-colors:aria-disabled:text-[GrayText]"

/** Passer d'un bouton à l'autre au clavier n'est pas agir sur la frise. */
const TOUCHES_NEUTRES = new Set(["Tab", "Shift", "Control", "Alt", "Meta"])

/**
 * `aria-disabled` plutôt que `disabled` : un bouton éteint par son propre appui
 * garderait mal le focus. L'info-bulle suffit à nommer une icône ; un
 * `aria-label` identique la ferait lire deux fois.
 */
function Bouton({ nom, inactif = false, onAgir, className, ...reste }: {
  nom: string
  inactif?: boolean
  onAgir: () => void
} & React.ComponentPropsWithoutRef<"button">) {
  return (
    <button type="button" title={nom} aria-disabled={inactif || undefined}
      onClick={() => { if (!inactif) onAgir() }} className={cn(BOUTON, className)} {...reste} />
  )
}

/** Un geste pendant la lecture met d'abord en pause : attendre qu'il ait aussi changé la date. */
export const DELAI_ANNONCE_MS = 300

/**
 * Dite à la pause et après une action, jamais à chaque étape de la lecture. Le
 * curseur et le champ de date lisent déjà leur valeur (`dejaLue`) : reste la
 * remarque, dite quand elle change.
 */
function useAnnonce(date: string, remarque: string, enLecture: boolean) {
  const [annonce, setAnnonce] = React.useState("")
  const dejaLue = React.useRef(false)
  const entendu = React.useRef({ date, remarque: "" })
  React.useEffect(() => {
    if (dejaLue.current || enLecture) entendu.current.date = enLecture ? "" : date
    dejaLue.current = false
    setAnnonce("")
    if (enLecture) return
    const minuteur = setTimeout(() => {
      const avant = entendu.current
      entendu.current = { date, remarque }
      setAnnonce([avant.date !== date && date, avant.remarque !== remarque && remarque].filter(Boolean).join(". "))
    }, DELAI_ANNONCE_MS)
    return () => clearTimeout(minuteur)
  }, [date, remarque, enLecture])
  return { annonce, dejaLue }
}

/** Carte du bas de la vue 3D : la date, la lecture par semaine, l'année et ses saisons. */
export function FriseTemps({
  date, aujourdhui, hemisphere = "nord", lecture, campagne, heureSolaire,
  onDecalage, onLecture, onInteraction, onHeureSolaire, evenement, remarque = "", ouvert, onOuvrir,
}: FriseTempsProps) {
  const id = React.useId()
  /** Date encore incomplète dans le champ : sans elle, chaque chiffre de l'année s'effacerait aussitôt tapé. */
  const [saisie, setSaisie] = React.useState<string | null>(null)
  const boutonLecture = React.useRef<HTMLButtonElement>(null)
  const boutonReglages = React.useRef<HTMLButtonElement>(null)

  const annee = date.getFullYear()
  const decalage = ecartJoursCivils(aujourdhui, date)
  const estAujourdhui = decalage === 0
  const saison = hemisphere && saisonDuJour(date, hemisphere)
  const { semaine } = semaineISO(date)
  const jour = jourLocalISO(date)
  const libelle = jourEnLettres(jour)!
  const { annonce, dejaLue } = useAnnonce(libelle + (saison ? `, ${NOMS_SAISONS[saison].toLowerCase()}` : ""), remarque, lecture.active)

  const semaineAvant = decalageSemaines(aujourdhui, decalage, -1)
  const semaineApres = decalageSemaines(aujourdhui, decalage, 1)
  const anneeAvant = decalageAnnees(aujourdhui, decalage, -1)
  const anneeApres = decalageAnnees(aujourdhui, decalage, 1)

  const lectureImpossible = !lecture.active && (campagne === "echec" || semaineApres === null)
  const aideLecture = campagne === "echec" ? `Les cultures de ${annee} ne sont pas chargées`
    : !lecture.active ? "Lire l'année, une semaine par étape"
    : campagne === "chargement" ? `En attente des cultures de ${annee}` : "Mettre en pause"

  function aller(cible: number | null, luParLeChamp = false) {
    if (cible === null) return
    dejaLue.current = luParLeChamp && cible !== decalage
    onDecalage(cible)
  }
  function replier() {
    onOuvrir(false)
    boutonReglages.current?.focus()
  }
  // Dès l'appui : une étape de lecture avant le relâchement changerait le jour visé.
  function toucher(event: React.SyntheticEvent) {
    if (!boutonLecture.current?.contains(event.target as Node)) onInteraction()
  }

  // Carte étroite dépliée : l'année, les mois et l'heure prennent la place de la piste et de l'événement.
  const enDetail = !ouvert && "hidden [@container(min-width:32rem)]:flex [@media(max-height:500px)]:hidden"
  const enBref = ouvert ? "hidden [@container(min-width:32rem)]:block [@media(max-height:500px)]:block" : "[@media(max-height:500px)]:hidden"

  return (
    <section
      aria-label="Frise de l'année"
      onPointerDownCapture={toucher} onClickCapture={toucher} onChangeCapture={toucher}
      onKeyDownCapture={event => { if (!TOUCHES_NEUTRES.has(event.key)) toucher(event) }}
      onKeyDown={event => {
        if (event.key !== "Escape" || !ouvert) return
        event.stopPropagation()
        replier()
      }}
      className="pointer-events-auto w-full max-w-[49rem] touch-manipulation rounded-2xl bg-white/95 text-encre shadow-lg [container-type:inline-size] [@media(max-height:500px)]:[container-type:normal]"
    >
      <div className={FORMATS}>
        <label className="relative col-span-2 flex min-h-[var(--cible)] min-w-0 cursor-pointer flex-col justify-center rounded-lg pl-1 focus-within:bg-white focus-within:[outline:2px_solid_var(--encre)] [@container(min-width:32rem)]:col-span-1 [@media(max-height:500px)]:flex-1 [@media(max-height:500px)]:basis-52">
          <span className="flex items-center gap-1.5 text-[0.9375rem] font-semibold leading-tight text-emerald-900 [@container(min-width:32rem)]:text-base [@container(min-width:32rem)]:leading-tight">
            <span className="tabular-nums underline decoration-emerald-700/40 underline-offset-2">{libelle}</span>
            <CalendarDays aria-hidden="true" className={cn("h-4 w-4 shrink-0 [@container(max-width:16.5rem)]:hidden", estAujourdhui ? "text-emerald-700" : "text-amber-700")} />
          </span>
          <span className="mt-0.5 flex flex-wrap items-center gap-x-1 text-[0.6875rem] leading-[1.125rem] text-gray-700 [@container(min-width:46rem)]:gap-x-2 [@container(min-width:46rem)]:text-xs [@container(min-width:46rem)]:leading-[1.125rem]">
            {saison && <span className="rounded-full px-1.5 font-semibold" style={{ background: TEINTES[saison].fond, color: TEINTES[saison].texte }}>{NOMS_SAISONS[saison]}</span>}
            <span className="tabular-nums"><span className="[@container(min-width:46rem)]:hidden">sem.</span><span className="hidden [@container(min-width:46rem)]:inline">semaine</span> {semaine}</span>
            <span className={cn("ml-0.5 [@container(max-width:16.5rem)]:basis-full", estAujourdhui ? "text-emerald-800" : "text-amber-800")}>{delaiDit(decalage)}</span>
          </span>
          {/* Invisible sur toute l'étiquette pour l'appui ; au focus, il prend la place de la date seule. */}
          <input
            type="date" aria-label="Choisir la date du plan"
            min={`${ANNEE_PLAN_MIN}-01-01`} max={`${ANNEE_PLAN_MAX}-12-31`}
            value={saisie ?? jour}
            onChange={event => {
              const { value, validity } = event.target
              const lisible = value !== "" && validity.valid
              setSaisie(lisible ? null : value)
              if (lisible) aller(ecartJoursCivils(aujourdhui, new Date(`${value}T12:00:00`)), true)
            }}
            onBlur={() => setSaisie(null)}
            className="absolute inset-0 h-full w-full cursor-pointer rounded-lg px-1 text-[0.9375rem] font-semibold text-emerald-900 opacity-0 focus-visible:h-[1.375rem] focus-visible:bg-white focus-visible:opacity-100 focus-visible:outline-none [@container(min-width:32rem)]:text-base [&::-webkit-calendar-picker-indicator]:absolute [&::-webkit-calendar-picker-indicator]:inset-0 [&::-webkit-calendar-picker-indicator]:h-full [&::-webkit-calendar-picker-indicator]:w-full [&::-webkit-calendar-picker-indicator]:opacity-0"
          />
        </label>

        <Bouton nom="Revenir à aujourd'hui" aria-label="Aujourd'hui" inactif={estAujourdhui} onAgir={() => aller(0)}
          className="gap-1.5 text-xs font-semibold [@container(min-width:36rem)]:px-2">
          <RotateCcw aria-hidden="true" className="h-4 w-4" />
          <span className="hidden [@container(min-width:36rem)]:inline">Aujourd&apos;hui</span>
        </Bouton>

        <div role="group" aria-label="Lecture par semaine" className="flex items-center justify-between">
          <Bouton nom="Semaine précédente" inactif={semaineAvant === null} onAgir={() => aller(semaineAvant)}>
            <ChevronLeft aria-hidden="true" className="h-5 w-5" />
          </Bouton>
          <button
            ref={boutonLecture} type="button" aria-label={lecture.active ? "Pause" : "Lecture"} title={aideLecture}
            aria-disabled={lectureImpossible || undefined}
            onClick={() => { if (!lectureImpossible) onLecture() }}
            className="inline-flex h-[var(--cible)] min-w-[var(--cible)] items-center justify-center gap-1 rounded-full bg-emerald-700 text-xs font-semibold text-white hover:bg-emerald-800 focus-visible:[outline:2px_solid_var(--encre)] focus-visible:outline-offset-1 aria-disabled:cursor-default aria-disabled:bg-gray-200 aria-disabled:text-gray-600 forced-colors:aria-disabled:text-[GrayText] [@container(min-width:46rem)]:min-w-[6.25rem]"
          >
            <span className="relative flex h-[28px] w-[28px] items-center justify-center">
              {lecture.active ? <Pause aria-hidden="true" weight="fill" size={16} /> : <Play aria-hidden="true" weight="fill" size={16} />}
              {lecture.enAttente && <span aria-hidden="true" className="absolute inset-0 rounded-full border-2 border-white/40 border-t-white motion-safe:animate-spin" />}
            </span>
            <span className="hidden [@container(min-width:46rem)]:inline">{lecture.active ? "Pause" : "Lecture"}</span>
          </button>
          <Bouton nom="Semaine suivante" inactif={semaineApres === null} onAgir={() => aller(semaineApres)}>
            <ChevronRight aria-hidden="true" className="h-5 w-5" />
          </Bouton>
        </div>

        <button
          ref={boutonReglages} type="button"
          aria-expanded={ouvert} aria-controls={`${id}-annee ${id}-mois ${id}-heure`}
          onClick={() => onOuvrir(!ouvert)}
          className={cn(BOUTON, "col-span-2 justify-between gap-1 px-2 text-left text-xs font-semibold leading-tight [@container(max-width:16.5rem)]:px-1 [@container(min-width:32rem)]:hidden", ouvert && "bg-emerald-50")}
        >
          <span>Mois, année <br />et heure</span>
          <ChevronDown aria-hidden="true" className={cn("h-4 w-4 shrink-0 [@container(max-width:16.5rem)]:hidden", ouvert && "rotate-180")} />
        </button>

        <div id={`${id}-annee`} role="group" aria-label="Année" className={cn("col-span-3 flex items-center justify-between [@container(min-width:32rem)]:col-span-1", enDetail)}>
          <Bouton nom="Année précédente" inactif={anneeAvant === null} onAgir={() => aller(anneeAvant)}>
            <Minus aria-hidden="true" className="h-4 w-4" />
          </Bouton>
          <span className="text-sm font-semibold tabular-nums [@container(min-width:46rem)]:px-1">{annee}</span>
          <Bouton nom="Année suivante" inactif={anneeApres === null} onAgir={() => aller(anneeApres)}>
            <Plus aria-hidden="true" className="h-4 w-4" />
          </Bouton>
        </div>

        <PisteAnnee
          annee={annee} rang={rangJourAnnee(date)} libelle={libelle} hemisphere={hemisphere}
          rangAujourdhui={aujourdhui.getFullYear() === annee ? rangJourAnnee(aujourdhui) : null}
          onRang={rang => aller(decalageRang(aujourdhui, annee, rang), true)}
          onMois={mois => {
            aller(decalageMois(aujourdhui, annee, mois))
            if (ouvert) replier()
          }}
          idMois={`${id}-mois`} classePiste={enBref} classeMois={enDetail}
          className="col-span-3 px-1 [@container(min-width:32rem)]:col-span-4 [@container(min-width:32rem)]:px-0 [@media(max-height:500px)]:contents"
        />

        {evenement && (
          <div className={cn("col-span-3 mt-0.5 min-w-0 [@container(min-width:32rem)]:col-span-4 [@container(min-width:46rem)]:col-span-2 [@media(max-height:500px)]:flex-1 [@media(max-height:500px)]:basis-64", enBref)}>
            {evenement}
          </div>
        )}

        <div id={`${id}-heure`} className={cn("col-span-3 flex w-0 min-w-full flex-wrap items-center gap-x-2 px-1 [@container(min-width:32rem)]:col-span-4 [@container(min-width:32rem)]:mt-1 [@container(min-width:46rem)]:col-span-2 [@media(max-height:500px)]:min-w-0 [@media(max-height:500px)]:flex-1 [@media(max-height:500px)]:basis-60", enDetail)}>
          <Sun aria-hidden="true" className="h-4 w-4 shrink-0 text-amber-700" />
          <input type="range" min={9} max={15} step={1} value={heureSolaire}
            aria-label="Heure solaire" aria-valuetext={`${heureSolaire} heures`}
            onChange={event => onHeureSolaire(Number(event.target.value))}
            className="-my-0.5 h-11 min-w-0 flex-1 basis-28 cursor-pointer accent-amber-700 [@media(pointer:fine)]:[@container(min-width:32rem)]:h-6" />
          <span className="whitespace-nowrap text-xs font-semibold tabular-nums">{heureSolaire} h</span>
          <p className="pointer-events-none text-[0.6875rem] leading-[0.875rem] text-gray-600">Heure solaire indicative · 46,5° N · nord en haut</p>
        </div>
      </div>
      <p role="status" className="sr-only">{annonce}</p>
    </section>
  )
}
