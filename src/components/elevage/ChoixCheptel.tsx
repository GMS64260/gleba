"use client"

/** Des lots ou des animaux à cocher, un par ligne. */

import * as React from "react"

import { ListeRepliable } from "@/components/ui/liste-repliable"

export interface LigneCheptel { id: number; nom: string; detail: string }

/** Au-delà, un seul geste coche ou décoche tout. */
const TOUT_COCHER_DES = 4

export function ChoixCheptel({ titre, lignes, coches, onCoches, disabled }: {
  titre: string
  lignes: readonly LigneCheptel[]
  coches: ReadonlySet<number>
  onCoches: (coches: Set<number>) => void
  disabled?: boolean
}) {
  const id = React.useId()
  const toutes = lignes.every((l) => coches.has(l.id))
  if (lignes.length === 0) return null
  return (
    <fieldset disabled={disabled} className="min-w-0">
      <legend className="text-sm font-medium">{titre}</legend>
      {lignes.length >= TOUT_COCHER_DES && (
        <button type="button" className="inline-flex min-h-11 items-center text-sm font-medium text-primary underline underline-offset-2 sm:min-h-8"
          onClick={() => onCoches(new Set(toutes ? [] : lignes.map((l) => l.id)))}>
          {toutes ? "Tout décocher" : "Tout cocher"}
        </button>
      )}
      <ul>
        <ListeRepliable elements={lignes} limite={4} nom={titre.toLowerCase()} enveloppe={(bouton) => <li className="py-1">{bouton}</li>}>
          {(l) => (
            <li key={l.id} className="flex items-center gap-3">
              <input type="checkbox" id={`${id}-${l.id}`} className="h-5 w-5 shrink-0 accent-primary" checked={coches.has(l.id)}
                onChange={(ev) => { const suite = new Set(coches); if (ev.target.checked) suite.add(l.id); else suite.delete(l.id); onCoches(suite) }} />
              <label htmlFor={`${id}-${l.id}`} className="flex min-h-11 min-w-0 flex-1 cursor-pointer flex-col justify-center text-sm leading-snug">
                <span className="break-words">{l.nom}</span>
                <span className="text-muted-foreground">{l.detail}</span>
              </label>
            </li>
          )}
        </ListeRepliable>
      </ul>
    </fieldset>
  )
}
