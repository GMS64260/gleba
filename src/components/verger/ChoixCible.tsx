"use client"

/**
 * Choix de la cible d'un travail ou d'une récolte : un arbre suivi un par un,
 * ou un lot d'arbres suivi en une ligne. Mêmes listes, mêmes mots et même champ
 * d'effectif dans les deux formulaires.
 */

import * as React from "react"
import Link from "next/link"
import { Label } from "@/components/ui/label"
import { ChampNombre } from "@/components/ui/champ-decimal"
import { cibleDe, nombreArbres, valeurCible, type LigneCiblee, type LotCible } from "@/lib/verger/cible"
import type { PeriodeRecolteVariete } from "@/lib/verger/saison-recolte-arbre"

export interface LotArbresChoix extends LotCible {
  parcelleGeo: { id: string; nom: string }
  datePlantation?: string | null
  /** Période de récolte de la variété (référentiel), servie par GET /api/arbres/lots. */
  periodeRecolteVariete?: PeriodeRecolteVariete | null
}

export const varieteDe = (l: { espece?: string | null; variete?: string | null }) => [l.espece, l.variete].filter(Boolean).join(" ")
export const valeurLot = (lot: { id: number }) => valeurCible({ arbreId: null, lotArbresId: lot.id })
export const lotChoisi = (lots: readonly LotArbresChoix[], valeur: string) => lots.find((l) => valeurLot(l) === valeur)

/** GET /api/arbres/lots : `null` si la lecture a échoué. */
export async function lireLotsArbres(res: Response): Promise<LotArbresChoix[] | null> {
  if (!res.ok) return null
  const lots = await res.json()
  return Array.isArray(lots) ? lots : []
}

/** Options d'un <select> natif : les lots d'abord, chacun avec son effectif et sa parcelle. */
export function OptionsCibles({ arbres, lots }: { arbres: readonly { id: number; nom: string }[]; lots: readonly LotArbresChoix[] }) {
  const options = arbres.map((a) => (
    <option key={a.id} value={String(a.id)}>
      {a.nom}
    </option>
  ))
  if (lots.length === 0) return <>{options}</>
  return (
    <>
      <optgroup label="Lots d’arbres">
        {lots.map((l) => (
          <option key={l.id} value={valeurLot(l)}>
            {`${l.nom} : ${nombreArbres(l.effectif)}, ${varieteDe(l)}, ${l.parcelleGeo.nom}`}
          </option>
        ))}
      </optgroup>
      {options.length > 0 && <optgroup label="Arbres suivis un par un">{options}</optgroup>}
    </>
  )
}

/** Lot choisi : ce qu'il est, et combien de ses arbres sont concernés ce jour-là. */
export function PrecisionLot({ lot, valeur, onChange, aide }: {
  lot: LotArbresChoix
  /** `null` : rien de saisi, tout le lot. */
  valeur: string | null
  onChange: (valeur: string) => void
  /** Dit ce qui se note une seule fois pour l'ensemble. */
  aide: string
}) {
  const id = React.useId()
  return (
    <div>
      <Label htmlFor={id}>Arbres concernés</Label>
      <div className="mt-1.5 flex items-center gap-3">
        <ChampNombre entier id={id} name="effectifConcerne" required min="1" max={String(lot.effectif)} step="1" className="w-24" value={valeur ?? String(lot.effectif)} onChange={(e) => onChange(e.target.value)} aria-describedby={`${id}-aide`} />
        <span className="min-w-0 text-sm">
          sur {nombreArbres(lot.effectif)}, {varieteDe(lot)}, {lot.parcelleGeo.nom}
        </span>
      </div>
      <p id={`${id}-aide`} className="mt-1.5 text-xs text-muted-foreground">{aide}</p>
    </div>
  )
}

/** Un arbre mène à sa fiche ; un lot n'en a pas, il mène à sa carte dans l'onglet Arbres. */
export function LienCible({ ligne, className }: { ligne: LigneCiblee; className?: string }) {
  const cible = cibleDe(ligne)
  return (
    <Link
      href={cible.href}
      className={className}
      onClick={(e) => {
        if (cible.genre !== "lot" || window.location.pathname !== "/verger" || e.metaKey || e.ctrlKey || e.shiftKey) return
        // Même page, seule la requête change : une navigation du routeur serait
        // dédupliquée (cf. dashboard-navigation.ts).
        e.preventDefault()
        window.history.pushState(null, "", cible.href)
      }}
    >
      {cible.libelle}
    </Link>
  )
}

/** Nom d'une cible dans un tableau ; un lot précise dessous sa variété et sa parcelle. */
export function NomCible({ ligne }: { ligne: LigneCiblee }) {
  const cible = cibleDe(ligne)
  return (
    <>
      {cible.libelle}
      {cible.genre === "lot" && (
        <span className="block text-xs font-normal text-muted-foreground">{[varieteDe(cible), cible.parcelle].filter(Boolean).join(", ")}</span>
      )}
    </>
  )
}
