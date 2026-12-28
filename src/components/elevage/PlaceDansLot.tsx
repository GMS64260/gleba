"use client"

/** Une fiche mise dans un lot nomme-t-elle une tête déjà comptée, ou vient-elle s'y ajouter ? */

import * as React from "react"
import { formatNombre } from "@/lib/format-utils"

export function PlaceDansLot({ nombre, sansFiche, enPlus, onChange }: { nombre: number; /** Têtes du lot qui n'ont pas de fiche. */ sansFiche: number; enPlus: boolean | null; onChange: (enPlus: boolean) => void }) {
  const nom = React.useId()
  const un = nombre === 1
  const choix = [
    { valeur: false, libelle: un ? "Il en fait partie, l’effectif ne change pas" : "Ils en font partie, l’effectif ne change pas" },
    { valeur: true, libelle: un ? "Il vient en plus, le lot gagne 1 tête" : `Ils viennent en plus, le lot gagne ${formatNombre(nombre)} têtes` },
  ]
  return (
    <fieldset className="text-sm">
      <legend>Le lot compte déjà {formatNombre(sansFiche)} tête{sansFiche > 1 ? "s" : ""} sans fiche.</legend>
      {choix.map((c) => (
        <label key={String(c.valeur)} className="flex min-h-11 items-center gap-2 sm:min-h-8">
          <input type="radio" name={nom} checked={enPlus === c.valeur} onChange={() => onChange(c.valeur)} />{c.libelle}
        </label>
      ))}
    </fieldset>
  )
}
