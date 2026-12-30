"use client"

import * as React from "react"
import { ChevronDown, X } from "lucide-react"

import { GardeFocus } from "./GardeFocus"

interface CadreFicheProps {
  /** Identifiant du contenu, que « Détails » replie au téléphone. */
  id: string
  /** Nom de la fiche pour un lecteur d'écran. */
  label: string
  titre: string
  titreRef: React.RefObject<HTMLHeadingElement | null>
  /** Lignes au-dessus et au-dessous du titre. */
  avant?: React.ReactNode
  apres?: React.ReactNode
  /** Nom du bouton de fermeture. */
  fermer: string
  /** Sur un petit écran, laisse sa place aux réglages dépliés de la frise. */
  effacee: boolean
  /** Au téléphone, réduite à son titre. */
  replie: boolean
  onReplier: (replie: boolean) => void
  onFermer: () => void
  children: React.ReactNode
}

/**
 * Cadre des fiches posées sur la scène : sous la main au téléphone, à droite
 * sur grand écran et sur un écran bas, où il s'arrête au-dessus de la frise.
 */
export function CadreFiche({ id, label, titre, titreRef, avant, apres, fermer, effacee, replie, onReplier, onFermer, children }: CadreFicheProps) {
  const cadre = React.useRef<HTMLElement>(null)
  return (
    <aside
      ref={cadre} data-panneau="" aria-label={label} onKeyDown={event => {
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
          {avant}
          <h2 ref={titreRef} tabIndex={-1} className="-mx-1 truncate rounded px-1 font-bold text-gray-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-700 md:text-lg">{titre}</h2>
          {apres}
        </div>
        <button type="button" aria-expanded={!replie} aria-controls={id}
          onClick={() => onReplier(!replie)} className="inline-flex min-h-11 items-center gap-1 px-2 text-sm font-medium text-emerald-800 md:hidden [@media(max-height:500px)]:hidden">
          Détails <ChevronDown aria-hidden="true" className={`h-4 w-4 ${replie ? "" : "rotate-180"}`} />
        </button>
        <button type="button" onClick={onFermer} aria-label={fermer} className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-full text-gray-600 hover:bg-gray-100">
          <X className="h-5 w-5" />
        </button>
      </div>

      <div id={id} className={`space-y-3 px-3 py-3 md:space-y-5 md:px-5 md:py-5 [@media(max-height:500px)]:space-y-3 [@media(max-height:500px)]:px-3 [@media(max-height:500px)]:py-2 ${replie ? "hidden md:block [@media(max-height:500px)]:block" : ""}`}>
        {children}
      </div>
      <GardeFocus zone={cadre} rendre={() => titreRef.current?.focus({ preventScroll: true })} />
    </aside>
  )
}
