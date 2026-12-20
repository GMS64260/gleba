"use client"

/**
 * Vue 3D du jardin (vue seule). Réutilise le pipeline de données de l'éditeur
 * 2D : /api/jardin, /api/objets-jardin, /api/arbres, et le moteur pur
 * `plan-croissance` pour la taille des cultures/arbres à la date affichée
 * (barre de temps). Fond de plan partagé avec la 2D (useFondPlan). L'édition
 * reste dans /jardin.
 */

import * as React from "react"
import Link from "next/link"
import { getISOWeek } from "date-fns"
import { useSearchParams } from "next/navigation"
import { ArrowLeft, CalendarClock, ChevronsRight, ExternalLink, RotateCcw, RotateCw, Tags, X } from "lucide-react"

import { envergureArbreADate } from "@/lib/plan-croissance"
import { Garden3DView, type Culture3D, type Garden3DData, type Garden3DFond, type Planche3D } from "@/components/garden/garden3d"
import { PluviometriePlanche } from "@/components/meteo/PluviometriePlanche"
import { budgetPlants } from "@/components/garden/garden3d/implantation"
import { projeterPlanche, premierContact } from "@/components/garden/garden3d/projection"
import { cultureSelectionnee } from "@/components/garden/garden3d/detail"
import { useChargementPlanification } from "@/hooks/use-annee-planification"
import { useFondPlan } from "@/hooks/use-fond-plan"
import { projeterGpsSurPlan } from "@/lib/gps-plan-utils"
import { urlPlanJardin } from "@/lib/jardin/url-plan"
import { jourCivilStocke, jourLocalISO, libelleJourCivil } from "@/lib/jour-civil"
import { decalageUnAnPlusTard, decalerJoursCivils, ecartJoursCivils, rangJourAnnee } from "@/lib/dates/jours-civils"

function formatDate(value?: string | null) {
  return libelleJourCivil(value, { day: "numeric", month: "long", year: "numeric" }) ?? "Non renseignée"
}

const etapes = [
  ["dateSemis", "Semis"],
  ["datePlantation", "Plantation"],
  ["dateRecolte", "Récolte prévue"],
] as const

function CulturePanel({ planche, culturesCampagne, contact, jour, voirJour, onClose }: {
  planche: Planche3D
  contact: ReturnType<typeof premierContact>
  culturesCampagne: Culture3D[]
  jour: string
  voirJour: (jour: string) => void
  onClose: () => void
}) {
  const [replie, setReplie] = React.useState(false)
  const [cultureId, setCultureId] = React.useState<number | null>(planche.cultures[0]?.id ?? null)
  const culture: Culture3D | undefined = cultureSelectionnee(planche, cultureId)
  const parcelleNom = planche.parcelleGeo?.nom || "Parcelle non renseignée"

  // La projection ne contient que les cultures présentes à la date affichée.
  // Chercher les étapes suivantes dans la campagne entière de cette planche.
  const calendrier = React.useMemo(() => culturesCampagne.flatMap(c =>
    etapes.flatMap(([champ, titre]) => {
      const date = jourCivilStocke(c[champ])
      return date ? [{ date, titre, id: c.id, nom: c.espece?.nom || "Culture" }] : []
    })
  ).sort((a, b) => a.date.localeCompare(b.date)), [culturesCampagne])
  const prochaines = calendrier.filter(e => e.date > jour)
  const reperes = prochaines.length || culture ? prochaines : calendrier.slice(-3)

  function afficher(date: string, id: number) {
    setCultureId(id)
    voirJour(date)
    setReplie(true)
  }

  return (
    <aside className="pointer-events-auto mx-3 min-h-0 max-h-[40%] overflow-y-auto overflow-x-hidden rounded-2xl bg-white shadow-2xl md:absolute md:inset-y-0 md:right-0 md:mx-0 md:max-h-none md:w-[24rem] md:rounded-none md:border-l">
      <div className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b bg-white/95 px-3 py-1 backdrop-blur md:px-5 md:py-4">
        <div className="min-w-0 flex-1">
          <p className="hidden text-xs font-semibold uppercase tracking-wide text-emerald-700 md:block">Détail de la planche</p>
          <h2 className="truncate font-bold text-gray-900 md:text-lg">{planche.nom || "Planche"}</h2>
          <p className="hidden truncate text-sm text-gray-500 md:block">Parcelle : {parcelleNom}</p>
        </div>
        <button type="button" aria-expanded={!replie} aria-controls="detail-planche-3d"
          onClick={() => setReplie(v => !v)} className="min-h-10 px-2 text-sm font-medium text-emerald-800 md:hidden">
          {replie ? "Détails" : "Réduire"}
        </button>
        <button type="button" onClick={onClose} aria-label="Fermer le détail" className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full text-gray-600 hover:bg-gray-100">
          <X className="h-5 w-5" />
        </button>
      </div>

      <div id="detail-planche-3d" className={`space-y-3 px-3 py-3 md:space-y-5 md:px-5 md:py-5 ${replie ? "hidden md:block" : ""}`}>
        {contact && (
          <button type="button" className="w-full rounded-lg bg-amber-50 p-3 text-left text-sm text-amber-900 hover:bg-amber-100"
            onClick={() => afficher(contact.date, contact.id)}>
            <span className="block font-semibold">{contact.noms}</span>
            <span className="underline">Premier contact estimé le {formatDate(contact.date)}</span>
          </button>
        )}
        {reperes.length > 0 && (
          <section aria-label="Calendrier de la planche">
            <h3 className="text-sm font-semibold text-gray-800">{prochaines.length ? "Prochaines étapes" : "Dernières étapes"}</h3>
            <ul className="max-h-32 divide-y overflow-y-auto">
              {reperes.map(e => (
                <li key={`${e.id}-${e.titre}`}>
                  <button type="button" onClick={() => afficher(e.date, e.id)}
                    className="flex min-h-10 w-full items-center justify-between gap-2 text-left text-sm text-emerald-800 hover:bg-emerald-50">
                    <span>{e.titre} · {e.nom}</span>
                    <span className="shrink-0 font-medium underline">{libelleJourCivil(e.date, { day: "numeric", month: "short", year: "numeric" })}</span>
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
              {planche.cultures.map((item) => <option key={item.id} value={item.id}>{item.espece?.nom || "Culture"}</option>)}
            </select>
            <p className="mt-2 text-sm text-amber-900">Les hachures orange indiquent où les feuillages risquent de se toucher.</p>
          </div>
        )}

        {culture ? (
          <section className="space-y-3" aria-label="Culture sélectionnée">
            <div className="flex items-center gap-3">
              <span className="h-3 w-3 rounded-full" style={{ background: culture.espece?.couleur || "#5c9134" }} />
              <div>
                <h3 className="font-semibold text-gray-900">{culture.espece?.nom || "Culture"}</h3>
                <p className="text-sm font-medium text-emerald-700">Croissance : {Math.round(culture.croissance * 100)} %</p>
              </div>
            </div>
            <dl className="grid grid-cols-2 gap-2 text-sm">
              {etapes.map(([champ, titre]) => {
                const date = jourCivilStocke(culture[champ])
                return (
                  <div key={champ} className="rounded-lg bg-gray-50 p-3">
                    <dt className="text-gray-500">{titre}</dt>
                    <dd className="mt-1 font-medium text-gray-800">
                      {date ? (
                        <button type="button" onClick={() => afficher(date, culture.id)}
                          className="min-h-10 text-left text-emerald-800 underline hover:text-emerald-950">
                          {formatDate(date)}
                        </button>
                      ) : "Non renseignée"}
                    </dd>
                  </div>
                )
              })}
              <div className="rounded-lg bg-gray-50 p-3"><dt className="text-gray-500">Rangs</dt><dd className="mt-1 font-medium text-gray-800">{culture.nbRangs ?? "Non renseigné"}</dd></div>
            </dl>
            <Link href={`/maraichage/cultures/${culture.id}`} className="inline-flex min-h-10 items-center gap-2 rounded-lg border px-3 py-2 text-sm font-semibold text-emerald-700 hover:bg-emerald-50">
              Ouvrir la fiche culture <ExternalLink className="h-4 w-4" />
            </Link>
          </section>
        ) : <p className="rounded-lg bg-gray-50 p-3 text-sm italic text-gray-500">Aucune culture en cours sur cette planche.</p>}

        <section className="border-t pt-5" aria-label="Pluviométrie de la parcelle">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">Pluviométrie de la parcelle · mm</p>
          <p className="mb-3 text-sm text-gray-700">{parcelleNom}</p>
          <PluviometriePlanche plancheId={planche.id} typePlanche={planche.type} />
        </section>
      </div>
    </aside>
  )
}

export default function Jardin3DPage() {
  return (
    <React.Suspense fallback={<div className="flex min-h-0 items-center justify-center" style={{ height: "calc(100dvh - var(--app-header-h, 0px) - var(--navigation-basse-h, 0px))" }}>Chargement…</div>}>
      <Jardin3DContent />
    </React.Suspense>
  )
}

function Jardin3DContent() {
  const searchParams = useSearchParams()
  const parcelleId = searchParams.get("parcelle") || null
  return <PlanDate key={parcelleId} parcelleId={parcelleId} />
}

function PlanDate({ parcelleId }: { parcelleId: string | null }) {
  const [raw, setRaw] = React.useState<{
    objets: Record<string, unknown>[]
    arbres: Record<string, unknown>[]
    geometryParcelle: string | null
  } | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [autoRotate, setAutoRotate] = React.useState(false)
  const [showLabels, setShowLabels] = React.useState(false)
  const [heureSolaire, setHeureSolaire] = React.useState(14)
  const [offsetDays, setOffsetDays] = React.useState(0)
  const [selectedPlancheId, setSelectedPlancheId] = React.useState<string | null>(null)

  const { fond, loading: fondLoading } = useFondPlan(parcelleId)
  const [fond3D, setFond3D] = React.useState<Garden3DFond | null>(null)

  // Date d'ancrage stable (aujourd'hui) + date affichée (barre de temps)
  const today = React.useMemo(() => {
    const jour = new Date()
    jour.setHours(12, 0, 0, 0)
    return jour
  }, [])
  const dateAffichee = React.useMemo(
    () => decalerJoursCivils(today, offsetDays),
    [today, offsetDays]
  )
  const estAujourdhui = offsetDays === 0
  const annee = dateAffichee.getFullYear()
  const saison = ["Hiver", "Printemps", "Été", "Automne"][Math.floor(((dateAffichee.getMonth() + 1) % 12) / 3)]
  const libelleDate = dateAffichee.toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" })
  const campagne = useChargementPlanification<Planche3D[]>(urlPlanJardin(annee, parcelleId), null)

  // En changeant d'année, conserver le cadrage et les planches nues pendant
  // la requête. Seule la réponse correspondant à l'année choisie est visible.
  const [planchesNues, setPlanchesNues] = React.useState<Planche3D[] | null>(null)
  React.useEffect(() => {
    if (Array.isArray(campagne.resultat)) {
      setPlanchesNues(campagne.resultat.map(p => ({ ...p, cultures: [] })))
    }
  }, [campagne.resultat])
  const planchesAnnee = Array.isArray(campagne.resultat) ? campagne.resultat : planchesNues
  const echecAnnee = !campagne.chargement && !Array.isArray(campagne.resultat)

  React.useEffect(() => {
    if (!fond) {
      setFond3D(null)
      return
    }
    let active = true
    const image = new Image()
    image.onload = () => {
      if (active) setFond3D({ ...fond, imageWidth: image.naturalWidth, imageHeight: image.naturalHeight })
    }
    image.onerror = () => active && setFond3D(null)
    image.src = fond.image
    return () => {
      active = false
    }
  }, [fond])

  // Les objets, arbres et contours ne dépendent pas de la campagne.
  React.useEffect(() => {
    let cancelled = false
    async function load() {
      try {
        const suffix = parcelleId ? `?parcelle=${encodeURIComponent(parcelleId)}` : "?parcelle=all"
        const [ro, ra, rc] = await Promise.all([
          fetch(`/api/objets-jardin${suffix}`),
          fetch(`/api/arbres${suffix}`),
          fetch("/api/carte"),
        ])
        if (cancelled) return
        if (ro.status === 401 || ra.status === 401 || rc.status === 401) {
          setError("Session expirée — reconnectez-vous.")
          return
        }
        const [objets, arbres, parcelles] = await Promise.all([
          ro.ok ? ro.json() : [],
          ra.ok ? ra.json() : [],
          rc.ok ? rc.json() : [],
        ])
        if (cancelled) return
        const parcelle = (Array.isArray(parcelles) ? parcelles : []).find(
          (item: { id?: unknown }) => item.id === parcelleId
        ) as { geometry?: unknown } | undefined
        setRaw({
          objets: Array.isArray(objets) ? objets : [],
          arbres: Array.isArray(arbres) ? arbres : [],
          geometryParcelle:
            typeof parcelle?.geometry === "string" ? parcelle.geometry : null,
        })
      } catch {
        if (!cancelled) setError("Impossible de charger le plan du jardin.")
      }
    }
    load()
    return () => {
      cancelled = true
    }
  }, [parcelleId])

  // Données dérivées à la date affichée (croissance des cultures + envergure des arbres)
  const data: Garden3DData | null = React.useMemo(() => {
    if (!raw) return null
    const planches = (planchesAnnee ?? []).map(p => projeterPlanche(p, dateAffichee))
    const arbres = raw.arbres.map((a) => {
      const arbre = a as {
        gpsLat?: unknown
        gpsLng?: unknown
        posX?: unknown
        posY?: unknown
      }
      const position =
        raw.geometryParcelle &&
        fond &&
        fond3D &&
        fond.source === "parcelle" &&
        fond.parcelleKey === parcelleId &&
        fond.contour &&
        typeof arbre.gpsLat === "number" &&
        typeof arbre.gpsLng === "number"
          ? projeterGpsSurPlan({
              gpsLat: arbre.gpsLat,
              gpsLng: arbre.gpsLng,
              geometryGeoJson: raw.geometryParcelle,
              contour: fond.contour,
              fond,
              imageWidth: fond3D.imageWidth,
              imageHeight: fond3D.imageHeight,
            })
          : null
      return {
        ...(a as object),
        posX: position?.x ?? arbre.posX,
        posY: position?.y ?? arbre.posY,
        envergure: envergureArbreADate(a as never, dateAffichee, today),
      }
    })
      // D369 — avant sa plantation l'arbre n'existe pas : la scène lui gardait
      // un modèle à sa taille minimale. Même seuil que le plan 2D.
      .filter((a) => {
        if (a.envergure > 0.05) return true
        const plantation = (a as { datePlantation?: string | Date | null }).datePlantation
        return !(plantation && new Date(plantation).getTime() > dateAffichee.getTime())
      })
    return { jourAnnee: rangJourAnnee(dateAffichee) + 1, semaine: getISOWeek(dateAffichee), planches, objets: raw.objets as never, arbres: arbres as never }
  }, [raw, planchesAnnee, dateAffichee, today, fond, fond3D, parcelleId])

  // Conserver seulement l'identifiant : la planche sélectionnée doit toujours
  // provenir des données recalculées par la barre temporelle.
  const selectedPlanche = React.useMemo(
    () => campagne.chargement || echecAnnee ? null : data?.planches.find((planche) => planche.id === selectedPlancheId) ?? null,
    [data, selectedPlancheId, campagne.chargement, echecAnnee]
  )

  const budget = data ? budgetPlants(data.planches) : 0
  const contact = React.useMemo(() => {
    const p = planchesAnnee?.find(p => p.id === selectedPlancheId)
    return p && budget ? premierContact(p, annee, budget) : null
  }, [planchesAnnee, selectedPlancheId, annee, budget])

  // Vide = rien dans le jardin, à aucune date. Un jardin dont le seul arbre
  // n'est pas encore planté à la date choisie garde sa scène et sa barre de
  // temps : sans elle, impossible de revenir à aujourd'hui sans recharger.
  const isEmpty =
    !campagne.chargement && !echecAnnee && data && raw && data.planches.length === 0 && data.objets.length === 0 && raw.arbres.length === 0 && !fond3D
  const rienACetteDate =
    !campagne.chargement && !echecAnnee && !isEmpty && !!data && data.planches.length === 0 && data.objets.length === 0 && data.arbres.length === 0 && !fond3D

  const btn = "inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2 py-2 text-xs font-medium shadow-sm sm:px-3 sm:text-sm backdrop-blur transition"

  return (
    <div className="relative flex min-h-0 min-w-0 w-full flex-col overflow-hidden bg-gradient-to-b from-sky-100 to-emerald-50 [&:fullscreen]:!h-[100dvh]" style={{ height: "calc(100dvh - var(--app-header-h, 0px) - var(--navigation-basse-h, 0px))" }}>
      {/* Barre flottante haute */}
      <div className="pointer-events-none absolute inset-x-3 top-3 z-10 flex flex-wrap items-center justify-between gap-2">
        <div className="pointer-events-auto flex flex-wrap items-center gap-2">
          <Link href={{ pathname: "/jardin", query: { annee, parcelle: parcelleId ?? "all" } }} className={`${btn} bg-white/90 text-gray-700 hover:bg-white`}>
            <ArrowLeft className="h-4 w-4" />
            Plan 2D
          </Link>
          <span className="hidden rounded-lg bg-emerald-600/90 sm:inline-flex px-3 py-2 text-sm font-semibold text-white shadow-sm backdrop-blur">
            Vue 3D
          </span>
        </div>
        <div className="pointer-events-auto ml-auto flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => setShowLabels((v) => !v)}
            aria-pressed={showLabels}
            className={`${btn} ${showLabels ? "bg-emerald-600 text-white" : "bg-white/90 text-gray-700 hover:bg-white"}`}
          >
            <Tags className="h-4 w-4" />
            Étiquettes
          </button>
          <button
            type="button"
            onClick={() => setAutoRotate((v) => !v)}
            aria-pressed={autoRotate}
            className={`${btn} ${autoRotate ? "bg-emerald-600 text-white" : "bg-white/90 text-gray-700 hover:bg-white"}`}
          >
            <RotateCw className={`h-4 w-4 ${autoRotate ? "animate-spin" : ""}`} />
            Rotation
          </button>
        </div>
      </div>

      {/* Contenu */}
      {error ? (
        <div className="flex h-full items-center justify-center">
          <div className="rounded-xl bg-white/90 px-6 py-4 text-center shadow">
            <p className="text-sm font-medium text-gray-700">{error}</p>
            <Link href="/login" className="mt-2 inline-block text-sm text-emerald-700 underline">
              Se connecter
            </Link>
          </div>
        </div>
      ) : !data || fondLoading || (fond && !fond3D) ? (
        <div className="flex h-full items-center justify-center">
          <div className="flex flex-col items-center gap-3 text-emerald-700">
            <div className="h-8 w-8 animate-spin rounded-full border-2 border-emerald-300 border-t-emerald-600" />
            <p className="text-sm font-medium">Chargement du jardin…</p>
          </div>
        </div>
      ) : isEmpty ? (
        <div className="flex h-full items-center justify-center">
          <div className="rounded-xl bg-white/90 px-6 py-4 text-center shadow">
            <p className="text-sm font-medium text-gray-700">Aucune planche, aucun objet ni arbre à afficher.</p>
            <Link href="/jardin" className="mt-2 inline-block text-sm text-emerald-700 underline">
              Composer le plan en 2D
            </Link>
          </div>
        </div>
      ) : (
        <>
          {planchesAnnee && (
            <Garden3DView
              data={data} fond={fond3D} autoRotate={autoRotate} showLabels={showLabels}
              heureSolaire={heureSolaire} voirContacts={(selectedPlanche?.cultures.length ?? 0) > 1}
              selectedPlancheId={selectedPlancheId} onSelectPlanche={(planche) => setSelectedPlancheId(planche.id)}
            />
          )}
          {(campagne.chargement || echecAnnee) && (
            <div className="absolute inset-x-0 top-1/3 z-10 flex justify-center px-3" role="status">
              <div className="rounded-xl bg-white/95 px-4 py-2 text-sm font-medium text-gray-800 shadow">
                {echecAnnee ? (
                  <>
                    Impossible de charger les cultures de {annee}.
                    <button type="button" className="ml-2 min-h-10 text-emerald-800 underline" onClick={campagne.recharger}>Réessayer</button>
                  </>
                ) : `Chargement des cultures de ${annee}…`}
              </div>
            </div>
          )}

          {rienACetteDate && (
            <div className="pointer-events-none absolute inset-x-0 top-1/3 z-10 flex justify-center px-3">
              <p className="rounded-xl bg-white/90 px-6 py-4 text-center text-sm font-medium text-gray-700 shadow">
                Rien n&apos;est encore planté à cette date.
              </p>
            </div>
          )}

          {/* Sur mobile, laisser à droite la place de la bulle d'assistance. */}
          <div className="pointer-events-none absolute inset-0 z-20 flex flex-col-reverse gap-2 pb-3">
            <div className={`pointer-events-none flex shrink-0 justify-center px-3 pr-20 sm:pr-3 ${selectedPlanche ? "md:mr-[24rem]" : ""}`}>
              <div className="pointer-events-auto w-full max-w-xl rounded-2xl bg-white/95 px-2 py-1.5 shadow-lg backdrop-blur sm:px-4">
                <div className="flex flex-wrap items-center justify-between gap-x-0.5 sm:gap-x-2">
                  <label className="relative flex min-h-11 cursor-pointer items-center gap-2 rounded-md focus-within:ring-2 focus-within:ring-emerald-700">
                    <CalendarClock className={`hidden h-5 w-5 sm:block ${estAujourdhui ? "text-emerald-700" : "text-amber-700"}`} />
                    <span className="flex flex-col">
                      <span className="text-xs font-semibold text-emerald-800 max-[350px]:text-[11px] sm:text-sm underline decoration-emerald-700/40 underline-offset-2">{libelleDate}</span>
                      <span className="text-xs text-gray-600">{saison} · semaine {data.semaine}</span>
                    </span>
                    <input
                      type="date"
                      aria-label="Choisir la date du plan"
                      min="2000-01-01"
                      max="2200-12-31"
                      value={jourLocalISO(dateAffichee)}
                      className="absolute inset-0 h-full w-full cursor-pointer opacity-0 focus-visible:bg-white focus-visible:opacity-100 [&::-webkit-calendar-picker-indicator]:absolute [&::-webkit-calendar-picker-indicator]:inset-0 [&::-webkit-calendar-picker-indicator]:h-full [&::-webkit-calendar-picker-indicator]:w-full"
                      onChange={event => {
                        if (event.target.value && event.target.validity.valid) {
                          setOffsetDays(ecartJoursCivils(today, new Date(event.target.value + "T12:00:00")))
                        }
                      }}
                    />
                  </label>
                  <div className="flex items-center gap-0 sm:gap-1">
                    <button type="button" disabled={annee >= 2200}
                      onClick={() => setOffsetDays(d => decalageUnAnPlusTard(today, d))}
                      className="inline-flex min-h-10 min-w-10 items-center justify-center gap-1 rounded-lg px-1 text-xs font-semibold text-emerald-800 hover:bg-emerald-50 disabled:opacity-50 sm:px-2"
                      title="Avancer d'un an">
                      <ChevronsRight className="hidden h-4 w-4 sm:block" />
                      +1 an
                    </button>
                    <button type="button" disabled={estAujourdhui} onClick={() => setOffsetDays(0)}
                      className="inline-flex min-h-10 min-w-10 items-center justify-center gap-1 rounded-lg px-1 text-xs font-semibold text-emerald-800 hover:bg-emerald-50 disabled:text-gray-500 sm:px-2"
                      title="Revenir à aujourd'hui">
                      <RotateCcw aria-hidden="true" className="h-4 w-4" />
                      <span className="sr-only sm:not-sr-only">Aujourd&apos;hui</span>
                    </button>
                  </div>
                </div>
                <input
                  type="range"
                  min={0}
                  max={rangJourAnnee(new Date(annee, 11, 31))}
                  step={1}
                  value={rangJourAnnee(dateAffichee)}
                  onChange={e => setOffsetDays(ecartJoursCivils(today, new Date(annee, 0, Number(e.target.value) + 1)))}
                  aria-label="Faire défiler le temps"
                  aria-valuetext={libelleDate}
                  className="block h-7 w-full cursor-pointer accent-emerald-700"
                />
                <div aria-hidden="true" className="flex justify-between px-1 text-[11px] leading-3 text-gray-600">
                  {["Janv.", "Avr.", "Juil.", "Oct.", "Déc."].map(mois => <span key={mois}>{mois}</span>)}
                </div>
                <label className="mt-1 flex items-center gap-2 text-xs font-medium text-gray-800">
                  <span>Heure solaire</span>
                  <input type="range" min={9} max={15} step={1} value={heureSolaire}
                    aria-label="Heure solaire" aria-valuetext={`${heureSolaire} heures`}
                    onChange={e => setHeureSolaire(Number(e.target.value))}
                    className="h-8 min-w-0 flex-1 cursor-pointer accent-amber-700" />
                  <span className="w-9 shrink-0 whitespace-nowrap text-right font-semibold tabular-nums">{heureSolaire} h</span>
                </label>
                <p className="text-[11px] leading-4 text-gray-600"><span className="hidden min-[380px]:inline">Heure solaire </span><span className="max-[379px]:capitalize">indicative</span> · 46,5° N · nord en haut</p>
              </div>
            </div>
            {selectedPlanche && (
              <CulturePanel
                key={selectedPlanche.id} planche={selectedPlanche}
                contact={contact}
                culturesCampagne={planchesAnnee?.find(p => p.id === selectedPlanche.id)?.cultures ?? []}
                jour={jourLocalISO(dateAffichee)}
                voirJour={date => setOffsetDays(ecartJoursCivils(today, new Date(date + "T12:00:00")))}
                onClose={() => setSelectedPlancheId(null)}
              />
            )}
          </div>
        </>
      )}
    </div>
  )
}
