"use client"

import * as React from "react"
import Link from "next/link"
import { ChevronDown, ExternalLink, X } from "lucide-react"

import { PluviometriePlanche } from "@/components/meteo/PluviometriePlanche"
import { useAccesService } from "@/hooks/use-acces-service"
import { evenementsDeLaCampagne, ligneEvenement } from "@/lib/jardin/evenements-plan"
import { culturesIncertaines, direIncertaines, direSansCulture } from "@/lib/jardin/occupation-planche"
import { jourCivilStocke, jourEnLettres, jourLocalISO } from "@/lib/jour-civil"
import { cultureSelectionnee, nomCulture } from "./detail"
import { GardeFocus } from "./GardeFocus"
import type { premierContact } from "./projection"
import type { Culture3D, Planche3D } from "./types"

/** Dates d'une culture. Le dernier jour en place n'est connu que d'une culture terminée, pas d'une vivace restée en terre. */
function datesDe(c: Culture3D) {
  const [faite, prevue] = c.espece?.type === "engrais_vert" ? ["Fauche", "Fauche prévue"] : ["Début de récolte", "Récolte prévue"]
  const dates: { titre: string; date: string | null; estimee?: boolean }[] = [
    { titre: "Semis", date: jourCivilStocke(c.dateSemis) },
    { titre: "Plantation", date: jourCivilStocke(c.datePlantation) },
    { titre: c.recolteFaite ? faite : prevue, date: jourCivilStocke(c.dateRecolte) },
  ]
  if (c.sortie && !c.vivaceContinue) dates.push({ titre: "Dernier jour en place", date: c.sortie, estimee: c.sortieEstimee })
  return dates
}

function Case({ titre, children }: { titre: string; children: React.ReactNode }) {
  return (
    <div className="rounded-lg bg-gray-50 p-3">
      <dt className="text-gray-600">{titre}</dt>
      <dd className="mt-1 flex min-h-10 items-center font-medium text-gray-800">{children}</dd>
    </div>
  )
}

export interface FichePlancheProps {
  /** Planche telle que la scène la montre ce jour-là. */
  planche: Planche3D
  /** La même, avec les cultures de toute la campagne. */
  source: Planche3D
  /** Cultures de `annee` : tant qu'elles ne sont pas là, la fiche n'en dit rien. */
  campagne: "prete" | "chargement" | "echec"
  annee: number
  date: Date
  aujourdhui: Date
  contact: ReturnType<typeof premierContact>
  /** Fiche « Arrosage », en tête quand le calque est allumé. */
  arrosage: React.ReactNode
  sansCumul7j: boolean
  /** Sur un petit écran, laisse sa place aux réglages dépliés de la frise. */
  effacee: boolean
  /** Au téléphone, s'ouvre sur son seul titre : les planches repérées restent visibles. */
  reduite: boolean
  titreRef: React.RefObject<HTMLHeadingElement | null>
  onDate: (jour: string) => void
  onFermer: () => void
}

/**
 * Fiche de la planche choisie : sous la main au téléphone, à droite de la scène
 * sur grand écran et sur un écran bas, où elle s'arrête au-dessus de la frise.
 */
export function FichePlanche({
  planche, source, campagne, annee, date, aujourdhui, contact, arrosage, sansCumul7j, effacee, reduite, titreRef, onDate, onFermer,
}: FichePlancheProps) {
  const { acces } = useAccesService()
  const cadre = React.useRef<HTMLElement>(null)
  const [replie, setReplie] = React.useState(reduite)
  const [cultureId, setCultureId] = React.useState<number | null>(planche.cultures[0]?.id ?? null)
  const culture: Culture3D | undefined = cultureSelectionnee(planche, cultureId)
  const parcelleNom = planche.parcelleGeo?.nom || "Parcelle non renseignée"
  const jour = jourLocalISO(date)

  // La projection ne contient que les cultures présentes à la date affichée.
  // Chercher les étapes suivantes dans la campagne entière de cette planche.
  const etapes = React.useMemo(
    () => evenementsDeLaCampagne([source], null, jourLocalISO(aujourdhui)).flatMap(j => j.evenements), [source, aujourdhui])
  const prochaines = etapes.filter(e => e.jour > jour)
  const reperes = prochaines.length || culture ? prochaines : etapes.slice(-3)

  const incertaines = culturesIncertaines(source, date, aujourdhui)

  function afficher(jour: string, id: number) {
    setCultureId(id)
    onDate(jour)
    setReplie(true)
    // Le bouton de la date rejointe disparaît souvent avec elle.
    titreRef.current?.focus()
  }

  return (
    <aside
      ref={cadre} data-panneau="" aria-label="Fiche de la planche" onKeyDown={event => {
        if (event.key !== "Escape") return
        // Cette touche ferme la fiche, pas en plus ce qui est ouvert derrière.
        event.preventDefault()
        onFermer()
      }}
      className={`${effacee ? "hidden sm:block [@media(max-height:500px)]:hidden" : ""} pointer-events-auto mx-3 min-h-0 max-h-[38%] overflow-y-auto overflow-x-hidden overscroll-contain rounded-2xl bg-white shadow-2xl md:absolute md:inset-y-0 md:right-0 md:mx-0 md:max-h-none md:w-[min(24rem,50%)] md:scroll-pt-14 md:rounded-none md:border-l [@media(max-height:500px)]:static [@media(max-height:500px)]:ml-auto [@media(max-height:500px)]:mr-1 [@media(max-height:500px)]:mt-1 [@media(max-height:500px)]:max-h-none [@media(max-height:500px)]:w-[min(24rem,50%)] [@media(max-height:500px)]:flex-1 [@media(max-height:500px)]:rounded-xl [@media(max-height:500px)]:border-0 [@media(max-width:479px)_and_(max-height:300px)]:!ml-1 [@media(max-width:479px)_and_(max-height:300px)]:!w-auto`}
    >
      {/* `scroll-pt` de la fiche : une marge sur chaque bouton cacherait à moitié les étapes, dont la liste défile à part. */}
      <div className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b bg-white/95 px-3 py-1 backdrop-blur md:px-5 md:py-4 [@media(max-height:500px)]:px-3 [@media(max-height:500px)]:py-0">
        <div className="min-w-0 flex-1">
          <p className="hidden text-xs font-semibold uppercase tracking-wide text-emerald-700 md:block [@media(max-height:500px)]:hidden">Détail de la planche</p>
          <h2 ref={titreRef} tabIndex={-1} className="truncate rounded font-bold text-gray-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-700 md:text-lg">{planche.nom || "Planche"}</h2>
          <p className="hidden truncate text-sm text-gray-600 md:block [@media(max-height:500px)]:hidden">Parcelle : {parcelleNom}</p>
        </div>
        <button type="button" aria-expanded={!replie} aria-controls="detail-planche-3d"
          onClick={() => setReplie(v => !v)} className="inline-flex min-h-11 items-center gap-1 px-2 text-sm font-medium text-emerald-800 md:hidden [@media(max-height:500px)]:hidden">
          Détails <ChevronDown aria-hidden="true" className={`h-4 w-4 ${replie ? "" : "rotate-180"}`} />
        </button>
        <button type="button" onClick={onFermer} aria-label="Fermer le détail" className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-full text-gray-600 hover:bg-gray-100">
          <X className="h-5 w-5" />
        </button>
      </div>

      <div id="detail-planche-3d" className={`space-y-3 px-3 py-3 md:space-y-5 md:px-5 md:py-5 [@media(max-height:500px)]:space-y-3 [@media(max-height:500px)]:px-3 [@media(max-height:500px)]:py-2 ${replie ? "hidden md:block [@media(max-height:500px)]:block" : ""}`}>
        {arrosage}
        {campagne !== "prete" ? (
          <p className="rounded-lg bg-gray-50 p-3 text-sm text-gray-700">
            {campagne === "echec" ? `Les cultures de ${annee} n'ont pas pu être lues.` : `Chargement des cultures de ${annee}…`}
          </p>
        ) : (incertaines.length > 0 || planche.cultures.length === 0) && (
          <p className="rounded-lg bg-gray-50 p-3 text-sm text-gray-700">
            {incertaines.length > 0 ? direIncertaines(incertaines, date, aujourdhui) : `${direSansCulture(date, aujourdhui)}.`}
          </p>
        )}
        {contact && (
          <button type="button" className="w-full rounded-lg bg-amber-50 p-3 text-left text-sm text-amber-900 hover:bg-amber-100"
            onClick={() => afficher(contact.date, contact.id)}>
            <span className="block font-semibold">{contact.noms}</span>
            <span className="underline">Premier contact estimé le {jourEnLettres(contact.date)}</span>
          </button>
        )}
        {reperes.length > 0 && (
          <section aria-label="Calendrier de la planche">
            <h3 className="text-sm font-semibold text-gray-800">{prochaines.length ? "Prochaines étapes" : "Dernières étapes"}</h3>
            <ul className="max-h-32 divide-y overflow-y-auto [@media(max-height:500px)]:max-h-none">
              {reperes.map(e => (
                <li key={`${e.cultureId}-${e.type}`}>
                  <button type="button" onClick={() => afficher(e.jour, e.cultureId)}
                    className="flex min-h-10 w-full items-center justify-between gap-2 text-left text-sm text-emerald-800 hover:bg-emerald-50">
                    <span>{ligneEvenement(e)}</span>
                    <span className="shrink-0 font-medium underline">{jourEnLettres(e.jour, { day: "numeric", month: "short", year: "numeric" })}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
        {planche.cultures.length > 1 && (
          <div>
            <label htmlFor="culture-3d" className="mb-1.5 block text-sm font-medium text-gray-700">Culture affichée</label>
            <select id="culture-3d" value={culture?.id ?? ""} onChange={(event) => setCultureId(Number(event.target.value))} className="min-h-11 w-full rounded-lg border border-gray-300 bg-white px-3 text-sm">
              {planche.cultures.map((item) => <option key={item.id} value={item.id}>{nomCulture(item)}</option>)}
            </select>
            <p className="mt-2 text-sm text-amber-900">Les hachures orange indiquent où les feuillages risquent de se toucher.</p>
          </div>
        )}

        {culture && (
          <section className="space-y-3" aria-label="Culture sélectionnée">
            <div className="flex items-center gap-3">
              <span className="h-3 w-3 rounded-full" style={{ background: culture.espece?.couleur || "#5c9134" }} />
              <div>
                <h3 className="font-semibold text-gray-900">{nomCulture(culture)}</h3>
                <p className="text-sm font-medium text-emerald-700">Croissance : {Math.round(culture.croissance * 100)} %</p>
              </div>
            </div>
            <dl className="grid grid-cols-2 gap-2 text-sm">
              {datesDe(culture).map(({ titre, date, estimee }) => (
                <Case key={titre} titre={titre}>
                  {date ? (
                    <button type="button" onClick={() => afficher(date, culture.id)}
                      className="min-h-10 text-left text-emerald-800 underline hover:text-emerald-950">
                      {jourEnLettres(date)}{estimee && " (estimé)"}
                    </button>
                  ) : "Non renseignée"}
                </Case>
              ))}
              <Case titre="Rangs">{culture.nbRangs ?? "Non renseigné"}</Case>
            </dl>
            <Link href={`/maraichage/cultures/${culture.id}`} className="inline-flex min-h-10 items-center gap-2 rounded-lg border px-3 py-2 text-sm font-semibold text-emerald-700 hover:bg-emerald-50">
              Ouvrir la fiche culture <ExternalLink className="h-4 w-4" />
            </Link>
          </section>
        )}

        {acces?.meteo && (
          <section className="border-t pt-5 [@media(max-height:500px)]:pt-3" aria-label="Pluviométrie de la parcelle">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-600">Pluviométrie de la parcelle · mm</p>
            <p className="mb-3 text-sm text-gray-700">{parcelleNom}</p>
            {/* Relue quand la page change de jour. */}
            <PluviometriePlanche key={jourLocalISO(aujourdhui)} plancheId={planche.id} typePlanche={planche.type} sansCumul7j={sansCumul7j} jour={jour} />
          </section>
        )}
      </div>
      <GardeFocus zone={cadre} rendre={() => titreRef.current?.focus({ preventScroll: true })} />
    </aside>
  )
}
