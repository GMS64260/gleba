"use client"

/**
 * Liste de cartes à choisir, au clavier comme à la souris.
 *
 * FB-37MBXB : les plantes, les itinéraires et les variétés de Semer étaient des
 * cartes `<div onClick>`, que Tab saute ; sans souris, le parcours s'arrêtait là.
 *
 * Motif « listbox » : la liste entière est UNE étape de tabulation (il y a
 * plusieurs centaines d'espèces avant « Suivant »), les flèches la parcourent,
 * Entrée ou Espace choisit. Parcourir ne choisit rien : choisir une plante charge
 * ses itinéraires et fait défiler la page.
 */

import * as React from "react"

import { Card } from "@/components/ui/card"
import { FOCUS_INTERIEUR, surActivation } from "@/lib/clavier"
import { cn } from "@/lib/utils"

const DEPLACEMENTS: Record<string, (position: number, derniere: number) => number> = {
  ArrowDown: (position, derniere) => Math.min(position + 1, derniere),
  ArrowRight: (position, derniere) => Math.min(position + 1, derniere),
  ArrowUp: (position) => Math.max(position - 1, 0),
  ArrowLeft: (position) => Math.max(position - 1, 0),
  Home: () => 0,
  End: (_position, derniere) => derniere,
}

interface ListeCartesProps<T> {
  /** Nom de la liste, lu par un lecteur d'écran (« Plantes »). */
  nom: string
  elements: readonly T[]
  cle: (element: T) => string
  /** Clé de l'élément choisi, `null` si aucun. */
  choisi: string | null
  onChoisir: (element: T) => void
  className?: string
  /** Classes d'une carte selon qu'elle est choisie ou non. */
  classeCarte?: (element: T, choisie: boolean) => string
  children: (element: T, choisie: boolean) => React.ReactNode
}

const classeParDefaut = (_element: unknown, choisie: boolean) =>
  cn("hover:shadow-md", choisie && "bg-green-50 ring-2 ring-green-500")

export function ListeCartes<T>({
  nom,
  elements,
  cle,
  choisi,
  onChoisir,
  className,
  classeCarte = classeParDefaut,
  children,
}: ListeCartesProps<T>) {
  // Carte atteinte en dernier : celle où Tab revient. Sinon la carte choisie, sinon la première.
  const [atteinte, setAtteinte] = React.useState<string | null>(null)
  const cles = elements.map(cle)
  const etape = [atteinte, choisi].find((c) => c !== null && cles.includes(c)) ?? cles[0]

  const parcourir = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const deplacer = DEPLACEMENTS[e.key]
    const cartes = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('[role="option"]'))
    const position = cartes.findIndex((carte) => carte === e.target)
    if (!deplacer || position < 0) return
    e.preventDefault()
    cartes[deplacer(position, cartes.length - 1)]?.focus()
  }

  return (
    <div role="listbox" aria-label={nom} className={className} onKeyDown={parcourir}>
      {elements.map((element, i) => {
        const choisie = cles[i] === choisi
        return (
          <Card
            key={cles[i]}
            role="option"
            aria-selected={choisie}
            tabIndex={cles[i] === etape ? 0 : -1}
            onFocus={() => setAtteinte(cles[i])}
            onClick={() => onChoisir(element)}
            onKeyDown={surActivation(() => onChoisir(element))}
            className={cn("cursor-pointer transition-all", FOCUS_INTERIEUR, classeCarte(element, choisie))}
          >
            {children(element, choisie)}
          </Card>
        )
      })}
    </div>
  )
}
