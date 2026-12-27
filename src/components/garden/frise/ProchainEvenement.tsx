"use client"

import * as React from "react"
import { ArrowRight } from "lucide-react"

import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { veille } from "@/lib/dates/jours-civils"
import { ligneEvenement, phraseDuJour, prochainJour, type JourPlan } from "@/lib/jardin/evenements-plan"
import { jourEnLettres } from "@/lib/jour-civil"
import { cn } from "@/lib/utils"

export interface ProchainEvenementProps {
  /** `null` : cultures de l'année en cours de lecture, ou non lues. */
  jours: readonly JourPlan[] | null
  /** Les cultures de l'année n'ont pas pu être lues. */
  echec?: boolean
  annee: number
  /** Jour montré par le plan, AAAA-MM-JJ. */
  jour: string
  aujourdhui: string
  /** Chercher dans cette planche ; sinon dans tout le plan. */
  planche: { id: string; nom: string } | null
  /** Jour dont les planches sont repérées sur le plan. */
  repere: JourPlan | null
  /** Rejoindre ce jour et repérer ses planches. */
  onAller: (jour: JourPlan) => void
  /** `null` : dernière année du plan. */
  onAnneeSuivante: (() => void) | null
  onChoisirPlanche: (id: string) => void
  onEffacer: () => void
}

const BOUTON = "rounded-lg px-2 text-left text-xs text-emerald-800 hover:bg-emerald-50 focus-visible:[outline:2px_solid_var(--encre)] focus-visible:outline-offset-1"

/** « 12 mai », jamais coupé en fin de ligne. */
const dire = (jour: string) => (jourEnLettres(jour, { day: "numeric", month: "long" }) ?? jour).replace(" ", "\u00a0")

/** Une étape seule se nomme : « 1 plantation prévue (Tomate, B7) ». */
function resumer(jour: JourPlan, avecPlanche: boolean): string {
  const [seule, ...autres] = jour.evenements
  return phraseDuJour(jour) + (autres.length ? "" : ` (${seule.nom}${avecPlanche ? `, ${seule.plancheNom}` : ""})`)
}

/**
 * Rejoint, sur appui seulement, la prochaine date connue du plan, puis montre
 * les planches concernées. Un seul bouton sert du premier jour à l'année
 * suivante : il garde sa place et le focus.
 */
export function ProchainEvenement({
  jours, echec = false, annee, jour, aujourdhui, planche, repere,
  onAller, onAnneeSuivante, onChoisirPlanche, onEffacer,
}: ProchainEvenementProps) {
  const montre = repere?.jour === jour ? repere : null
  /** Jour rejoint par ce bouton : appuyer encore mène au suivant. */
  const [rejoint, setRejoint] = React.useState(montre?.jour)
  /** Jour dont la liste est ouverte : changer de date la referme. */
  const [jourListe, setJourListe] = React.useState<string | null>(null)
  const principal = React.useRef<HTMLButtonElement>(null)
  const voir = React.useRef<HTMLButtonElement>(null)

  // La fiche ouverte montre déjà la planche choisie.
  const aVoir = !!montre && montre.plancheIds.some(id => id !== planche?.id)

  // Le jour affiché compte, tant que ses planches n'ont pas été montrées.
  const apres = rejoint === jour ? jour : veille(jour)
  const ici = jours && prochainJour(jours, apres, planche?.id)
  const prochain = ici ?? (jours && planche && prochainJour(jours, apres))

  function aller(vers: JourPlan) {
    setRejoint(vers.jour)
    onAller(vers)
  }

  let avant: React.ReactNode
  let titre: React.ReactNode = "Prochain événement"
  let detail: string
  let agir: (() => void) | null = null
  if (!jours) detail = echec ? `Cultures de ${annee} non lues` : "Lecture des cultures…"
  else if (prochain) {
    const nom = planche && <span className="inline-block max-w-[4.5rem] truncate align-bottom [@container(min-width:32rem)]:max-w-[7rem]">{planche.nom}</span>
    if (!ici) avant = <>Rien d&apos;autre en {nom}. </>
    titre = (
      <>
        {ici ? <>Prochain<span className={cn((aVoir || planche) && "sr-only")}> événement</span>{nom && <> dans {nom}</>}</> : "Ailleurs"}
        {" : "}{prochain.jour === aujourdhui ? "aujourd'hui" : prochain.jour === jour ? "ce jour" : dire(prochain.jour)}
      </>
    )
    detail = resumer(prochain, !planche || !ici)
    agir = () => aller(prochain)
  } else {
    if (onAnneeSuivante) titre = `Aller à ${annee + 1}`
    detail = `${jours.length ? "Plus aucune" : "Aucune"} date en ${annee}`
    agir = onAnneeSuivante
  }

  return (
    <Popover open={aVoir && jourListe === jour} onOpenChange={ouvre => setJourListe(ouvre ? jour : null)}>
      <PopoverAnchor className="flex flex-wrap gap-1">
        {/* Toujours la place de trois lignes, quatre si une planche est nommée : la carte ne saute pas d'un événement à l'autre. */}
        <button ref={principal} type="button" aria-disabled={agir ? undefined : true} onClick={agir ?? undefined}
          className={cn(BOUTON, "flex min-w-0 flex-1 basis-40 items-center gap-2 bg-emerald-100 py-1 hover:bg-emerald-200 aria-disabled:cursor-default aria-disabled:bg-emerald-50 [@container(min-width:32rem)]:min-h-12 [@container(min-width:32rem)]:py-0", planche ? "min-h-[4.5rem] [@media(max-height:500px)]:min-h-14" : "min-h-14")}>
          <span className="min-w-0 flex-1 text-gray-700 [overflow-wrap:anywhere]">
            {avant}<span className="font-semibold text-emerald-800">{titre}</span>
            <span className="sr-only"> · </span>
            <span className="line-clamp-2">{detail}</span>
          </span>
          {agir && <ArrowRight aria-hidden="true" className="hidden h-4 w-4 shrink-0 [@container(min-width:32rem)]:block" />}
        </button>
        {aVoir && (
          <PopoverTrigger ref={voir} className={cn(BOUTON, "min-h-11 w-min px-1 font-semibold data-[state=open]:bg-emerald-50 [@container(max-width:16.5rem)]:w-full [@container(min-width:32rem)]:px-2")}>
            <span className="[@container(min-width:32rem)]:whitespace-nowrap">
              {montre.plancheIds.length > 1 ? <>Voir les <span className="whitespace-nowrap">{montre.plancheIds.length} planches</span></> : "Voir la planche"}
            </span>
            {montre.plancheIds.length > 1 ? " repérées" : " repérée"}
          </PopoverTrigger>
        )}
      </PopoverAnchor>

      {montre && (
        <PopoverContent side="top" align="start" collisionPadding={8} aria-label={`Planches du ${dire(jour)}`}
          onKeyDown={event => { if (event.key === "Escape") event.stopPropagation() }}
          onCloseAutoFocus={event => {
            event.preventDefault()
            // La fiche de la planche choisie a pu le prendre entre-temps.
            if (document.activeElement === document.body) (voir.current ?? principal.current)?.focus()
          }}
          className="max-h-[min(14.5rem,var(--radix-popover-content-available-height))] w-[var(--radix-popover-trigger-width)] overflow-y-auto overscroll-contain rounded-xl p-0 text-xs text-gray-700 motion-reduce:!animate-none">
          <p className="px-2 py-1.5"><span className="font-semibold text-gray-900">{dire(jour)}</span> · {phraseDuJour(montre)}</p>
          <ul>
            {montre.plancheIds.map(id => {
              const etapes = montre.evenements.filter(e => e.plancheId === id)
              return (
                <li key={id} className="border-t border-lin">
                  <button type="button" aria-current={id === planche?.id || undefined}
                    onClick={() => { setJourListe(null); onChoisirPlanche(id) }}
                    className={cn(BOUTON, "flex min-h-11 w-full flex-wrap items-center gap-x-3 rounded-none py-1 focus-visible:-outline-offset-2 aria-[current]:bg-emerald-50")}>
                    <span className="min-w-28 max-w-full truncate text-sm font-medium text-gray-900">{etapes[0].plancheNom}</span>{" "}
                    <span className="min-w-48 flex-1 text-gray-700">
                      {etapes.map(e => <span key={`${e.cultureId}-${e.type}`} className="block">{ligneEvenement(e)}</span>)}
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
          {/* Toujours visible, la liste défile dessous. */}
          <button type="button" onClick={onEffacer} className={cn(BOUTON, "sticky bottom-0 min-h-11 w-full rounded-none border-t border-lin bg-popover font-medium focus-visible:-outline-offset-2")}>
            Effacer les repères du plan
          </button>
        </PopoverContent>
      )}

      {/* Le nouveau jour remplace l'ancien : lu même si la phrase est la même. */}
      <p role="status" className="sr-only">
        {montre && (
          <span key={jour}>
            {resumer(montre, true)}. {montre.plancheIds.length > 1 ? `${montre.plancheIds.length} planches repérées` : "Planche repérée"} sur le plan.
          </span>
        )}
      </p>
    </Popover>
  )
}
