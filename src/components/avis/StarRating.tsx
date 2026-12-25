"use client"

/**
 * Notation par étoiles, réutilisable.
 * - Mode lecture (sans onChange) : supporte les valeurs fractionnaires (moyennes)
 *   via un remplissage partiel.
 * - Mode saisie (avec onChange) : 5 étoiles cliquables (entiers) ; re-cliquer la
 *   même étoile efface la note.
 *
 * `lucide-react` est redirigé vers Phosphor (tsconfig.json) : l'étoile y est un
 * chemin rempli, sans trait. Une classe `fill-*` l'efface ou la déforme : la
 * forme se choisit par `weight` (contour ou pleine), la couleur par `text-*`.
 */

import * as React from "react"
import { Star } from "lucide-react"
import { cn } from "@/lib/utils"

interface StarRatingProps {
  value?: number | null
  onChange?: (v: number | null) => void
  size?: number
  className?: string
  label?: string
}

const STARS = [1, 2, 3, 4, 5]

// Contraste d'au moins 3:1 sur les fonds clairs de l'application.
const COULEUR_NOTEE = "text-amber-600"
const COULEUR_VIDE = "text-slate-500"

export function StarRating({ value, onChange, size = 18, className, label }: StarRatingProps) {
  const [hover, setHover] = React.useState<number | null>(null)
  const interactive = typeof onChange === "function"
  const v = value ?? 0

  if (interactive) {
    const shown = hover ?? v
    return (
      <div className={cn("flex items-center", className)} role="group" aria-label={label}>
        {STARS.map((n) => (
          <button
            key={n}
            type="button"
            className="inline-flex h-11 w-11 items-center justify-center rounded-md touch-manipulation transition-transform motion-safe:hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onMouseEnter={() => setHover(n)}
            onMouseLeave={() => setHover(null)}
            onClick={() => {
              // Au tactile, le survol émulé resterait affiché après l'appui.
              setHover(null)
              onChange!(value === n ? null : n)
            }}
            aria-label={`${n} sur 5`}
            aria-pressed={v === n}
          >
            <Star
              aria-hidden="true"
              weight={n <= shown ? "fill" : "regular"}
              style={{ width: size, height: size }}
              className={cn("transition-colors", n <= shown ? COULEUR_NOTEE : COULEUR_VIDE)}
            />
          </button>
        ))}
      </div>
    )
  }

  const pct = Math.max(0, Math.min(100, (v / 5) * 100))
  const nom = label ?? `Note : ${v.toLocaleString("fr-FR", { maximumFractionDigits: 1 })} sur 5`
  return (
    <div className={cn("relative inline-flex shrink-0", className)} role="img" title={label} aria-label={nom}>
      <div className="flex">
        {STARS.map((n) => (
          <Star key={n} aria-hidden="true" weight="regular" style={{ width: size, height: size }} className={COULEUR_VIDE} />
        ))}
      </div>
      <div className="absolute inset-0 flex overflow-hidden" style={{ width: `${pct}%` }}>
        {STARS.map((n) => (
          <Star
            key={n}
            aria-hidden="true"
            weight="fill"
            style={{ width: size, height: size, minWidth: size }}
            className={COULEUR_NOTEE}
          />
        ))}
      </div>
    </div>
  )
}
