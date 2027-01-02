"use client"

import * as React from "react"
import Link from "next/link"

import { LotsDuBatiment } from "@/components/elevage/LotsDuBatiment"
import { occupation, type BatimentElevage } from "@/lib/elevage/batiments"
import { jourEnLettres } from "@/lib/jour-civil"
import { CadreFiche } from "./CadreFiche"

interface FicheBatimentProps {
  batiment: BatimentElevage
  /** Bêtes que la scène dessine ; absent tant qu'elle n'en montre aucune. */
  dessinees?: number
  titreRef: React.RefObject<HTMLHeadingElement | null>
  /** Jour montré par la frise quand ce n'est pas aujourd'hui : les lots, eux, sont ceux d'aujourd'hui. */
  autreJour: string | null
  effacee: boolean
  onFermer: () => void
}

/** Les animaux du bâtiment ouvert en coupe. On y lit ; la saisie reste sur les fiches. */
export function FicheBatiment({ batiment, dessinees, titreRef, autreJour, effacee, onFermer }: FicheBatimentProps) {
  const [replie, setReplie] = React.useState(false)
  const { tetes } = occupation(batiment)
  return (
    <CadreFiche
      id="detail-batiment-3d" label="Animaux du bâtiment" titre={batiment.nom} titreRef={titreRef}
      fermer="Refermer le bâtiment" effacee={effacee} replie={replie} onReplier={setReplie} onFermer={onFermer}
    >
      {autreJour && (
        <p className="rounded-lg bg-gray-50 p-3 text-sm text-gray-700">Les animaux sont ceux d’aujourd’hui, pas ceux du {jourEnLettres(autreJour)}.</p>
      )}
      {dessinees !== undefined && dessinees < tetes && (
        <p className="text-sm text-gray-700">La vue 3D dessine {dessinees} des {tetes} animaux.</p>
      )}
      <LotsDuBatiment batiment={batiment} />
      <Link href="/elevage/batiments" className="inline-flex min-h-11 items-center text-sm font-medium text-emerald-800 underline">Tous les bâtiments</Link>
    </CadreFiche>
  )
}
