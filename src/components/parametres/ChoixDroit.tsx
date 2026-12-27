"use client"

import * as React from "react"

const DROITS = [
  { saisie: false, titre: "Lecture seule", detail: "Consulter la ferme, sans rien modifier." },
  { saisie: true, titre: "Lecture et saisie", detail: "Noter aussi : récoltes, soins, dépenses… Une suppression ou un changement en masse demande toujours votre accord." },
] as const

/** Droit donné à une application. Un seul texte pour la page d'accord et pour le jeton personnel. */
export function ChoixDroit({ question, saisie, onChange }: { question: string; saisie: boolean; onChange: (saisie: boolean) => void }) {
  const groupe = React.useId()
  return (
    <fieldset className="space-y-2 text-sm leading-5">
      <legend className="font-medium text-encre">{question}</legend>
      {DROITS.map((droit) => {
        const choisi = droit.saisie === saisie
        return (
          <label key={droit.titre} className={`flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border px-3 py-2 ${choisi ? "border-sauge bg-sauge-doux" : "border-lin bg-craie hover:bg-papier"}`}>
            <input type="radio" name={groupe} checked={choisi} onChange={() => onChange(droit.saisie)} className="mt-0.5 size-4 shrink-0 accent-sauge" />
            <span>
              <span className="block font-medium text-encre">{droit.titre}</span>
              <span className="block text-ardoise">{droit.detail}</span>
            </span>
          </label>
        )
      })}
    </fieldset>
  )
}
