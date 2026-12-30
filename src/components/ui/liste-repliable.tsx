"use client"

import * as React from "react"

import { cn } from "@/lib/utils"

/**
 * Les premiers éléments d'une liste, puis « +3 » qui déplie les autres.
 *
 * Écrit en simple texte, « +3 » annonçait des lignes qu'aucun geste n'ouvrait,
 * ni au doigt ni au clavier (fiche du 2026-12-27).
 */
export function ListeRepliable<T>({ elements, limite, nom, children, separateur, enveloppe, className }: {
  elements: readonly T[]
  limite: number
  /** Ce que compte « +3 », dit au lecteur d'écran : « espèces ». */
  nom: string
  /** Rendu d'un élément, avec sa clé. */
  children: (element: T, rang: number) => React.ReactNode
  /** Entre deux éléments d'une énumération en ligne. */
  separateur?: string
  /** Dans une liste `<ul>`, le bouton a lui aussi besoin de son `<li>`. */
  enveloppe?: (bouton: React.ReactNode) => React.ReactNode
  className?: string
}) {
  const [ouverte, setOuverte] = React.useState(false)
  const caches = elements.length - limite
  // Un seul élément caché prend la place du bouton qui l'annoncerait.
  const repliable = caches > 1
  const visibles = repliable && !ouverte ? elements.slice(0, limite) : elements
  const bouton = repliable && (
    <button
      type="button"
      aria-expanded={ouverte}
      // Dans une ligne de tableau cliquable, déplier n'ouvre pas la fiche.
      onClick={(e) => { e.stopPropagation(); setOuverte(!ouverte) }}
      // Échap passe : il ferme la fiche ou la fenêtre qui porte la liste.
      onKeyDown={(e) => { if (e.key !== "Escape") e.stopPropagation() }}
      className={cn("inline-flex min-h-6 items-center rounded-md border border-slate-300 bg-white px-2 text-xs font-medium text-slate-700 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring max-md:min-h-9 max-md:px-3", className)}
    >
      {ouverte ? "Réduire" : `+${caches}`}
      <span className="sr-only">{ouverte ? ` la liste des ${nom}` : ` ${nom}, tout afficher`}</span>
    </button>
  )
  return (
    <>
      {visibles.map((element, rang) => separateur
        ? <React.Fragment key={rang}>{rang > 0 && separateur}{children(element, rang)}</React.Fragment>
        : children(element, rang))}
      {separateur && bouton && " "}
      {bouton && (enveloppe ? enveloppe(bouton) : bouton)}
    </>
  )
}
