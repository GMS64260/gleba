"use client"

import * as React from "react"
import Link from "next/link"

import { usePeutEcrire } from "@/components/exploitation/ZoneSaisie"
import { cn } from "@/lib/utils"
import { type EtatRegistre } from "./PastilleEtat"

/**
 * Ligne de registre : liseré d'état, libellé (la planche ou l'objet d'abord),
 * métadonnées, pastille d'état et une seule action. Remplace, dans l'accueil
 * v2, les lignes à fond rouge et les badges « Critique ».
 *
 * Palier 1 (2026-10-08) : posée. P4 (2026-10-09) : consommée par l'accueil,
 * la page Tâches et l'onglet Calendrier. Cible tactile de l'action : 44 px
 * minimum.
 */
export interface ActionLigne {
  libelle: string
  /** Navigation : rendue en lien. */
  href?: string
  /** Sinon, bouton qui enregistre : absent en consultation (FB-MEN7W7). */
  onClick?: () => void
  disabled?: boolean
}

export interface LigneRegistreProps extends Omit<React.HTMLAttributes<HTMLDivElement>, "title"> {
  etat: EtatRegistre
  titre: React.ReactNode
  /** Métadonnées courtes, séparées par un point médian à l'affichage. */
  meta?: React.ReactNode[]
  /** Pastille d'état ou tout autre élément à droite du texte. */
  pastille?: React.ReactNode
  /**
   * Geste secondaire discret entre la pastille et l'action (icône de 44 px,
   * « Reporter » par exemple). La ligne garde une seule action principale.
   */
  secondaire?: React.ReactNode
  action?: ActionLigne
}

const LISERES: Record<EtatRegistre, string> = {
  critique: "bg-argile",
  attention: "bg-paille",
  ok: "bg-prairie",
  info: "bg-eau",
  neutre: "bg-lin",
}

const CLASSES_ACTION =
  "inline-flex min-h-11 min-w-11 items-center justify-center whitespace-nowrap rounded-lg border border-lin bg-craie px-3 text-sm font-semibold text-sauge transition-colors duration-fast hover:bg-sauge-doux focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sauge disabled:opacity-50"

function ActionRegistre({ action }: { action: ActionLigne }) {
  if (action.href && !action.disabled) {
    return (
      <Link href={action.href} className={CLASSES_ACTION}>
        {action.libelle}
      </Link>
    )
  }
  return (
    // Le second clic d'un double clic est ignoré : la ligne traitée disparaît et
    // il partait sur la ligne voisine remontée sous le pointeur (D125).
    <button type="button" onClick={(e) => { if (e.detail > 1) return; action.onClick?.() }} disabled={action.disabled} className={CLASSES_ACTION}>
      {action.libelle}
    </button>
  )
}

export function LigneRegistre({ etat, titre, meta, pastille, secondaire, action, className, ...props }: LigneRegistreProps) {
  const peutEcrire = usePeutEcrire()
  if (!peutEcrire && !action?.href) action = undefined
  const metas = (meta ?? []).filter((m) => m !== null && m !== undefined && m !== "")
  return (
    <div
      data-etat={etat}
      className={cn(
        "grid grid-cols-[4px_minmax(0,1fr)_auto] items-center gap-3 border-b border-lin-doux py-3 pl-3 pr-4 text-sm text-encre last:border-b-0",
        className,
      )}
      {...props}
    >
      <i aria-hidden className={cn("block h-9 w-1 rounded-sm transition-colors duration-fast", LISERES[etat])} />
      <div className="min-w-0">
        <div className="font-semibold leading-tight">{titre}</div>
        {metas.length > 0 && (
          <div className="mt-0.5 flex flex-wrap gap-x-2 text-[12.5px] leading-5 text-ardoise">
            {metas.map((m, i) => (
              <span key={i} className="inline-flex items-center gap-1">
                {i > 0 && <span aria-hidden>·</span>}
                {m}
              </span>
            ))}
          </div>
        )}
      </div>
      {(pastille || secondaire || action) && (
        <div className="flex items-center gap-2">
          {pastille}
          {secondaire}
          {action && <ActionRegistre action={action} />}
        </div>
      )}
    </div>
  )
}
