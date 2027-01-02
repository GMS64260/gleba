"use client"

import * as React from "react"
import { ArrowLineDown, ArrowLineUp, Minus, Pause, Plus, RotateCcw, RotateCw } from "lucide-react"

import { cn } from "@/lib/utils"
import { webglDisponible } from "../garden3d/webgl"
import type { Collection } from "./catalogue"
import { graduer, monter, type Choix } from "./choix"
import type { Studio } from "./studio"

/** Pertes de la carte graphique après lesquelles on cesse de refaire la scène. */
const PERTES_MAX = 2
/** Place (px) laissée à la règle graduée. */
const REGLE = 84

interface SceneChampignonProps {
  collection: Collection
  choix: Choix
  /** Ce que la scène montre, en toutes lettres. */
  description: string
  /** Vignette montrée quand l'appareil ne sait pas dessiner en 3D. */
  vignette: string
  onPlace: (place: number) => void
  /** Titres et réglages posés sur la scène. */
  children?: React.ReactNode
}

const outil = "inline-flex h-11 w-10 touch-manipulation items-center justify-center rounded-full text-encre transition-colors hover:bg-lin-doux focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foret min-[400px]:w-11"

/** Le spécimen en 3D, ses commandes de caméra et sa règle graduée. */
export function SceneChampignon({ collection, choix, description, vignette, onPlace, children }: SceneChampignonProps) {
  const hote = React.useRef<HTMLDivElement>(null), libre = React.useRef<HTMLDivElement>(null)
  const trait = React.useRef<HTMLSpanElement>(null), mesure = React.useRef<HTMLSpanElement>(null)
  const [studio, setStudio] = React.useState<Studio | null>(null)
  const [etat, setEtat] = React.useState<"attente" | "pret" | "panne" | "sans3d">("attente")
  const [essai, setEssai] = React.useState(0)
  const [lent, setLent] = React.useState(false)
  const [tourne, setTourne] = React.useState(false)
  const pertes = React.useRef(0), epargner = React.useRef(false)
  const aide = React.useId()

  React.useEffect(() => {
    if (!webglDisponible()) { setEtat("sans3d"); return }
    let vivant = true, ouvert: Studio | undefined
    import("./studio").then(({ Studio, petitAppareil }) => {
      if (!vivant) return
      epargner.current = petitAppareil()
      ouvert = new Studio(hote.current!, {
        onEchelle: metresParPixel => {
          const { pixels, libelle } = graduer(metresParPixel, REGLE)
          if (trait.current) trait.current.style.width = `${pixels}px`
          if (mesure.current) mesure.current.textContent = libelle
        },
        onPerte: () => {
          if (pertes.current++ < PERTES_MAX) setEssai(n => n + 1)
          // Un studio mort répondrait encore « prêt » au choix suivant, sur une scène vide.
          else { setStudio(null); setEtat("panne") }
        },
        onArret: () => setTourne(false),
      })
      setStudio(ouvert)
    }).catch(() => { if (vivant) setEtat("panne") })
    return () => {
      vivant = false
      ouvert?.liberer()
      setStudio(null)
      setTourne(false)
    }
  }, [essai])

  // Le cadre suit la place que laissent les titres et les commandes, d'un écran et d'une vue à l'autre.
  React.useLayoutEffect(() => {
    const canevas = hote.current, zone = libre.current
    if (!studio || !canevas || !zone) return
    const mesurer = () => studio.dimensionner(canevas.clientWidth, canevas.clientHeight, { x: zone.offsetLeft, y: zone.offsetTop, w: zone.clientWidth, h: zone.clientHeight })
    mesurer()
    const veille = new ResizeObserver(mesurer)
    veille.observe(canevas)
    veille.observe(zone)
    return () => veille.disconnect()
  }, [studio])

  React.useEffect(() => {
    if (!studio) return
    let actuel = true
    const minuterie = setTimeout(() => { if (actuel) setLent(true) }, 500)
    studio.montrer(monter(collection, choix, epargner.current)).catch(() => "panne" as const).then(issue => {
      if (!actuel || issue === "remplace") return
      clearTimeout(minuterie)
      setLent(false)
      setEtat(issue === "panne" ? "panne" : "pret")
    })
    return () => { actuel = false; clearTimeout(minuterie) }
  }, [studio, collection, choix])

  React.useEffect(() => studio?.pivoter(tourne), [studio, tourne])
  React.useEffect(() => {
    const cacher = () => { if (document.hidden) setTourne(false) }
    document.addEventListener("visibilitychange", cacher)
    return () => document.removeEventListener("visibilitychange", cacher)
  }, [])

  const agir = (geste: (s: Studio) => void) => () => {
    setTourne(false)
    if (studio) geste(studio)
  }
  const touches: Record<string, () => void> = {
    ArrowLeft: agir(s => s.tourner(-12)), ArrowRight: agir(s => s.tourner(12)),
    ArrowUp: agir(s => s.tourner(0, 10)), ArrowDown: agir(s => s.tourner(0, -10)),
    "+": agir(s => s.zoomer(1.25)), "=": agir(s => s.zoomer(1.25)), "-": agir(s => s.zoomer(0.8)), Home: agir(s => s.cadrer()),
  }
  const appui = React.useRef<[number, number] | null>(null)
  const enPanne = etat === "panne" || etat === "sans3d"

  return (
    <div className="relative h-full min-h-0 overflow-hidden" style={{ background: "radial-gradient(ellipse at 50% 42%, var(--craie), var(--papier) 45%, var(--lin-doux))" }}>
      <div
        ref={hote} role="application" aria-label={description} aria-describedby={aide} tabIndex={enPanne ? -1 : 0} hidden={enPanne}
        className="absolute inset-0 cursor-grab focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-foret active:cursor-grabbing"
        onKeyDown={e => {
          const geste = e.altKey || e.ctrlKey || e.metaKey ? undefined : touches[e.key]
          if (!geste) return
          e.preventDefault()
          geste()
        }}
        onPointerDown={e => { appui.current = e.isPrimary && e.button === 0 ? [e.clientX, e.clientY] : null }}
        onPointerUp={e => {
          const debut = appui.current
          appui.current = null
          // Un glissé tourne la vue ; seul un vrai clic désigne un lot de l'étagère.
          if (!debut || !studio || choix.vue !== "etagere" || Math.hypot(e.clientX - debut[0], e.clientY - debut[1]) > 5) return
          const place = studio.viser(e.clientX, e.clientY)
          if (place !== undefined) onPlace(place)
        }}
      />
      <p id={aide} className="sr-only">Flèches pour tourner, plus et moins pour rapprocher ou éloigner, Début pour recadrer.</p>
      <div ref={libre} aria-hidden="true" className={cn("pointer-events-none absolute bottom-16 right-4 top-20 lg:bottom-16 lg:right-20 lg:top-28", choix.vue === "etagere" ? "left-[7.5rem] lg:left-40" : "left-4 lg:left-20")} />

      {children}

      {enPanne && (
        <div className="absolute inset-x-4 bottom-4 top-20 flex flex-col items-center justify-center gap-3 text-center">
          {/* eslint-disable-next-line @next/next/no-img-element -- vignette servie avec les modèles, déjà à sa taille */}
          <img src={vignette} alt="" width={212} height={182} className="h-auto max-h-[45%] w-auto" />
          <p role="alert" className="max-w-sm text-sm text-encre">
            {etat === "sans3d" ? "Cet appareil ne peut pas afficher la 3D. Activez WebGL dans le navigateur, ou ouvrez cette page sur un autre appareil." : "Le modèle 3D n’a pas pu être chargé. Vérifiez la connexion, puis réessayez."}
          </p>
          {etat === "panne" && (
            <button type="button" className="min-h-11 rounded-md px-4 text-sm font-medium text-foret underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foret"
              onClick={() => { pertes.current = 0; setEtat("attente"); setEssai(n => n + 1) }}>Réessayer</button>
          )}
        </div>
      )}

      {!enPanne && <>
        <p role="status" className="pointer-events-none absolute inset-x-0 top-1/2 flex justify-center">
          {(etat === "attente" || lent) && <span className="rounded-full bg-craie/90 px-4 py-2 text-sm text-encre shadow-fiche">Chargement du modèle…</span>}
        </p>
        {/* La règle se lit sur la scène : la vue est sans perspective. */}
        <div className={cn("pointer-events-none absolute bottom-4 left-4 flex flex-col gap-1 lg:left-6", etat !== "pret" && "invisible")}>
          <span ref={mesure} className="text-xs tabular-nums text-encre" />
          <span ref={trait} aria-hidden="true" className="h-1.5 border-x border-b border-encre" />
        </div>
        <div role="group" aria-label="Point de vue" className="absolute bottom-3 right-3 flex items-center rounded-full bg-craie/90 p-0.5 shadow-fiche lg:bottom-auto lg:right-5 lg:top-1/2 lg:-translate-y-1/2 lg:flex-col lg:p-1">
          <button type="button" className={cn(outil, "motion-reduce:hidden")} aria-pressed={tourne} aria-label="Faire tourner" title="Faire tourner" onClick={() => setTourne(t => !t)}>
            {tourne ? <Pause className="h-5 w-5" aria-hidden="true" /> : <RotateCw className="h-5 w-5" aria-hidden="true" />}
          </button>
          <button type="button" className={outil} aria-label="Vue de dessus" title="Vue de dessus" onClick={agir(s => s.cadrer([0, 86]))}><ArrowLineDown className="h-5 w-5" aria-hidden="true" /></button>
          <button type="button" className={outil} aria-label="Vue de dessous" title="Vue de dessous" onClick={agir(s => s.cadrer([24, -32]))}><ArrowLineUp className="h-5 w-5" aria-hidden="true" /></button>
          <button type="button" className={outil} aria-label="Rapprocher" title="Rapprocher" onClick={agir(s => s.zoomer(1.25))}><Plus className="h-5 w-5" aria-hidden="true" /></button>
          <button type="button" className={outil} aria-label="Éloigner" title="Éloigner" onClick={agir(s => s.zoomer(0.8))}><Minus className="h-5 w-5" aria-hidden="true" /></button>
          <button type="button" className={outil} aria-label="Recadrer" title="Recadrer" onClick={agir(s => s.cadrer())}><RotateCcw className="h-5 w-5" aria-hidden="true" /></button>
        </div>
      </>}
    </div>
  )
}
