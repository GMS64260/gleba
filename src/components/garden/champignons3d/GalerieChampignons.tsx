"use client"

import * as React from "react"
import Link from "next/link"
import { useSearchParams } from "next/navigation"
import { ArrowLeft } from "lucide-react"

import { PageToolbar } from "@/components/shell/AppHeader"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { stades, type Collection } from "./catalogue"
import { ecrireAdresse, lireAdresse, lotRegle, passerA, PLACES, regler, stadesDe, VUES, type Choix, type Vue } from "./choix"
import { CHAMPIGNONS, miniature, useCollection } from "./dossier"
import { MettreEnCulture } from "./MettreEnCulture"
import { SceneChampignon } from "./SceneChampignon"

/** Noms raccourcis sous les vignettes ; le nom entier reste celui qu'on entend et qu'on lit sur la scène. */
const COURTS: Record<string, string> = {
  "pleurote-panicaut": "Panicaut", "pholiote-peuplier": "Pholiote", "hydne-herisson": "Hydne",
  "support-caissette": "Caissette", "support-bloc": "Bloc", "support-sac": "Sac", "support-paille": "Paille",
}
/** Les places telles qu'on les voit : l'étage du haut d'abord. */
const ETAGES = [4, 5, 2, 3, 0, 1]

const HAUTEUR = "lg:h-[calc(100dvh-var(--app-header-h,0px)-5.375rem)] lg:min-h-[36rem]"
const choisie = "peer-checked:border-foret peer-checked:bg-sauge-doux peer-checked:font-semibold peer-focus-visible:ring-2 peer-focus-visible:ring-foret peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-craie"

function Vignettes({ legende, nom, cles, valeur, noms, colonnes, onChoix }: {
  legende: string; nom: string; cles: string[]; valeur: string; noms: (cle: string) => string; colonnes: string; onChoix: (cle: string) => void
}) {
  const bandeau = React.useRef<HTMLDivElement>(null)
  // Au téléphone, le bandeau amène la vignette choisie sous les yeux sans faire défiler la page.
  React.useEffect(() => {
    const b = bandeau.current, v = b?.querySelector<HTMLElement>("input:checked")?.parentElement
    if (b && v && b.scrollWidth > b.clientWidth) b.scrollTo({ left: v.offsetLeft - (b.clientWidth - v.offsetWidth) / 2 })
  }, [valeur])
  return (
    <fieldset className="min-w-0">
      <legend className="mb-2 px-4 text-sm font-semibold text-encre lg:px-0">{legende}</legend>
      <div ref={bandeau} className={cn("relative flex gap-2 overflow-x-auto px-4 pb-2 pt-1 lg:grid lg:overflow-visible lg:px-0 lg:pb-0", colonnes)}>
        {cles.map(cle => (
          <label key={cle} className="relative w-[4.75rem] shrink-0 cursor-pointer lg:w-auto">
            <input type="radio" name={nom} value={cle} checked={cle === valeur} onChange={() => onChoix(cle)} aria-label={noms(cle)} className="peer absolute inset-0 h-full w-full cursor-pointer opacity-0" />
            <span aria-hidden="true" className={cn("flex h-full flex-col items-center gap-1 rounded-lg border border-transparent bg-papier px-1 pb-1.5 pt-1 text-center text-xs leading-tight text-encre transition-colors hover:border-lin", choisie)}>
              {/* eslint-disable-next-line @next/next/no-img-element -- vignette servie avec les modèles, déjà à sa taille */}
              <img src={miniature(cle)} alt="" width={212} height={182} loading="lazy" draggable={false} className="h-12 w-full object-contain" />
              <span className="flex min-h-[2.5em] items-center">{COURTS[cle] ?? noms(cle)}</span>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}

/** Les états d'une culture, dans l'ordre où ils se suivent. */
function Frise({ vue, stade, onStade }: { vue: Vue; stade: string; onStade: (s: keyof typeof stades) => void }) {
  const liste = stadesDe(vue), rang = liste.findIndex(s => s === stade)
  return (
    <fieldset className="border-y border-lin bg-craie px-2 pb-2 pt-3 lg:border-b-0 lg:px-6 lg:pb-3">
      <legend className="sr-only">Stade</legend>
      <div className="mx-auto flex max-w-3xl">
        {liste.map((s, i) => (
          <label key={s} className="relative min-h-11 flex-1 cursor-pointer pb-1 sm:min-h-0">
            <input type="radio" name="stade" value={s} checked={s === stade} onChange={() => onStade(s)} aria-label={stades[s]} className="peer absolute inset-0 h-full w-full cursor-pointer opacity-0" />
            {i > 0 && <span aria-hidden="true" className={cn("absolute right-1/2 top-[13px] h-0.5 w-full", i <= rang ? "bg-foret" : "bg-lin")} />}
            <span aria-hidden="true" className={cn("pointer-events-none relative z-10 mx-auto flex h-7 w-7 items-center justify-center rounded-full peer-focus-visible:ring-2 peer-focus-visible:ring-foret")}>
              <span className={cn("rounded-full border-2 transition-[width,height] duration-fast motion-reduce:transition-none", i === rang ? "h-5 w-5 border-foret bg-foret ring-2 ring-inset ring-craie" : i < rang ? "h-3 w-3 border-foret bg-foret" : "h-3 w-3 border-ardoise bg-craie")} />
            </span>
            <span aria-hidden="true" className={cn("mt-1 hidden text-center text-sm sm:block", i === rang ? "font-semibold text-encre" : "text-ardoise")}>{stades[s]}</span>
          </label>
        ))}
      </div>
      <p aria-hidden="true" className="text-center text-sm font-semibold text-encre sm:hidden">{stades[liste[rang]]}</p>
    </fieldset>
  )
}

/** Plan de l'étagère : la place dont on règle le lot. */
function PlanEtagere({ collection, choix, onPlace }: { collection: Collection; choix: Choix; onPlace: (i: number) => void }) {
  return (
    <fieldset className="absolute left-3 top-1/2 -translate-y-1/2 lg:left-6">
      <legend className="sr-only">Place sur l’étagère</legend>
      <div className="grid w-[6.25rem] grid-cols-2 gap-x-1 gap-y-2 lg:w-28">
        {ETAGES.map(i => {
          const { espece, stade } = choix.etagere[i]
          return (
            <label key={i} className="relative cursor-pointer" title={PLACES[i]}>
              <input type="radio" name="place" checked={i === choix.place} onChange={() => onPlace(i)} aria-label={`${PLACES[i]} : ${collection.formes.get(espece)!.nom}, ${stades[stade].toLowerCase()}`} className="peer absolute inset-0 h-full w-full cursor-pointer opacity-0" />
              <span aria-hidden="true" className={cn("flex h-12 items-center rounded-md border border-lin border-b-2 border-b-terre bg-craie/90 p-1", choisie)}>
                {/* eslint-disable-next-line @next/next/no-img-element -- vignette servie avec les modèles, déjà à sa taille */}
                <img src={miniature(espece)} alt="" width={212} height={182} draggable={false} className="h-full w-full object-contain" />
              </span>
            </label>
          )
        })}
      </div>
    </fieldset>
  )
}

function Galerie({ collection }: { collection: Collection }) {
  const params = useSearchParams()
  const [choix, setChoix] = React.useState(() => lireAdresse(collection, params))
  // L'adresse suit l'affichage : un rechargement ou un lien copié retrouve la même vue.
  React.useEffect(() => { window.history.replaceState(null, "", ecrireAdresse(choix)) }, [choix])

  const lot = lotRegle(choix), forme = collection.formes.get(lot.espece)!, support = collection.supports.get(lot.support)!
  const changer = (change: Partial<typeof lot>) => setChoix(c => regler(collection, c, change))
  const allerA = React.useCallback((place: number) => setChoix(c => c.place === place ? c : { ...c, place }), [])
  const avecSupport = choix.vue !== "bouquet"
  const description = [forme.nom, avecSupport && support.nom, stades[lot.stade], choix.vue === "etagere" && PLACES[choix.place]].filter(Boolean).join(", ")

  return (
    <div className={cn("grid grid-cols-[minmax(0,1fr)] bg-craie lg:grid-cols-[minmax(0,1fr)_23rem]", HAUTEUR)}>
      <div className="flex min-h-0 min-w-0 flex-col">
        <div role="group" aria-label="Affichage" className="flex border-b border-lin px-2 lg:px-6">
          {(Object.keys(VUES) as Vue[]).map(v => (
            <button key={v} type="button" aria-pressed={v === choix.vue} onClick={() => setChoix(c => passerA(c, v))}
              className={cn("min-h-11 flex-1 border-b-2 px-4 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-foret lg:flex-none", v === choix.vue ? "border-foret font-semibold text-encre" : "border-transparent text-ardoise hover:text-encre")}>
              {VUES[v]}
            </button>
          ))}
        </div>
        {/* Téléphone couché : des marges, pour faire défiler la page sans tourner le modèle. */}
        <div className="h-[44dvh] min-h-[19rem] max-lg:landscape:px-14 lg:h-auto lg:min-h-0 lg:flex-1">
          <SceneChampignon collection={collection} choix={choix} description={description} vignette={miniature(forme.espece)} onPlace={allerA}>
            <div className="pointer-events-none absolute left-4 right-4 top-3 lg:left-6 lg:top-5">
              <h2 className="font-display text-2xl leading-tight text-encre lg:text-5xl">{forme.nom}</h2>
              <p className="text-sm text-ardoise lg:mt-1 lg:text-lg"><i lang="la">{forme.taxon}</i>{choix.vue === "etagere" && `, ${PLACES[choix.place].toLowerCase()}`}</p>
            </div>
            {choix.vue === "etagere" && <PlanEtagere collection={collection} choix={choix} onPlace={allerA} />}
          </SceneChampignon>
        </div>
        <Frise vue={choix.vue} stade={lot.stade} onStade={stade => changer({ stade })} />
      </div>

      <div className="flex min-h-0 flex-col gap-4 py-4 lg:gap-6 lg:overflow-y-auto lg:border-l lg:border-lin lg:px-5 lg:pb-3 lg:pt-5">
        <Vignettes legende="Champignon" nom="forme" cles={[...collection.formes.keys()]} valeur={lot.espece} noms={cle => collection.formes.get(cle)!.nom}
          colonnes="lg:grid-cols-4" onChoix={espece => changer({ espece })} />
        {avecSupport && (
          <Vignettes legende="Support" nom="support" cles={forme.supports.map(s => `support-${s}`)} valeur={`support-${lot.support}`} noms={cle => collection.supports.get(cle.slice(8))!.nom}
            colonnes="lg:grid-cols-3" onChoix={cle => changer({ support: cle.slice(8) })} />
        )}
        <p className="max-w-prose px-4 text-sm leading-relaxed text-encre lg:px-0">{forme.description}</p>
        {/* Toujours à portée à l'ordinateur, où le panneau défile. */}
        <MettreEnCulture collection={collection} forme={forme} support={lot.support} className="px-4 lg:sticky lg:bottom-0 lg:-mx-5 lg:border-t lg:border-lin lg:bg-craie lg:px-5 lg:py-3" />
        <div className="space-y-2 px-4 text-xs leading-relaxed text-ardoise lg:mt-auto lg:px-0">
          {choix.vue === "etagere" && <p>Étagère d’exemple, à composer librement. Elle n’est pas liée à vos cultures.</p>}
          <p>Ces modèles montrent des champignons cultivés. Ne vous en servez pas pour identifier une récolte sauvage.</p>
          <p>
            Modèles 3D de Gleba, <a href={`${CHAMPIGNONS}LICENCE.txt`} className="underline hover:text-encre">licence CC BY 4.0</a>
          </p>
        </div>
      </div>
    </div>
  )
}

/** Galerie 3D des champignons cultivés : seize formes, leurs supports et leurs stades, lus dans le catalogue des modèles. */
export function GalerieChampignons() {
  const [essai, setEssai] = React.useState(0)
  return (
    <>
      <PageToolbar>
        <div className="flex items-center gap-3">
          <Button asChild variant="ghost" size="sm"><Link href="/maraichage/especes"><ArrowLeft className="mr-2 h-4 w-4" aria-hidden="true" />Espèces</Link></Button>
          <h1 className="text-xl font-bold">Champignons en 3D</h1>
        </div>
      </PageToolbar>
      <Contenu key={essai} onReessayer={() => setEssai(n => n + 1)} />
    </>
  )
}

function Contenu({ onReessayer }: { onReessayer: () => void }) {
  const collection = useCollection()
  if (collection?.formes.size) return <main><Galerie collection={collection} /></main>
  return (
    <main className={cn("flex min-h-[60dvh] flex-col items-center justify-center gap-2 bg-craie px-4 text-center", HAUTEUR)}>
      {collection ? (
        <>
          <p role="alert" className="max-w-sm text-sm text-encre">La galerie n’a pas pu être chargée. Vérifiez la connexion, puis réessayez.</p>
          <button type="button" onClick={onReessayer} className="min-h-11 rounded-md px-4 text-sm font-medium text-foret underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foret">Réessayer</button>
        </>
      ) : <p role="status" className="text-sm text-ardoise">Chargement de la galerie…</p>}
    </main>
  )
}
