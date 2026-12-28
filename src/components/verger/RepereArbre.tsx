/**
 * Repère de terrain en tête de fiche (parcelle, rang, place) et ce qui est
 * arrivé à cette place : l'arbre d'avant, son remplaçant, ou la replantation.
 */

import Link from "next/link"
import { Button } from "@/components/ui/button"
import { jourAffiche } from "@/lib/jour-civil"
import { repereCourt } from "@/lib/verger/repere"

export interface ArbreALaPlace {
  id: number
  nom: string
  espece: string | null
  variete: string | null
  etat: string | null
  datePlantation: string | null
  dateSuppression: string | null
}

const retire = (a: { etat?: string | null; dateSuppression?: string | null }) => a.etat === "mort" || Boolean(a.dateSuppression)

export function RepereArbre({ arbre, peutEcrire }: {
  arbre: { id: number; rang?: string | null; place?: number | null; etat: string | null; dateSuppression?: string | null; parcelleGeo?: { nom: string } | null; memePlace?: ArbreALaPlace[] }
  peutEcrire: boolean
}) {
  const repere = repereCourt(arbre)
  const autres = arbre.memePlace ?? []
  const vivants = autres.filter((a) => !retire(a)), anciens = autres.filter(retire)
  const lien = (a: ArbreALaPlace) => (
    <Link key={a.id} href={`/verger/${a.id}`} className="font-medium underline">
      {a.nom}{a.datePlantation ? ` (planté le ${jourAffiche(a.datePlantation)})` : ""}
    </Link>
  )
  if (!repere && autres.length === 0) return null
  return (
    <div className="mb-4 space-y-2 text-sm">
      {repere && <p><span className="font-medium">{repere}</span>{arbre.parcelleGeo ? `, ${arbre.parcelleGeo.nom}` : ""}</p>}
      {retire(arbre) && vivants.length > 0 && <p className="flex flex-wrap gap-x-2">Remplacé à cette place par {vivants.map(lien)}</p>}
      {!retire(arbre) && vivants.length > 0 && (
        <p className="flex flex-wrap gap-x-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-amber-900">Un autre arbre vivant porte ce repère : {vivants.map(lien)}</p>
      )}
      {!retire(arbre) && anciens.length > 0 && <p className="flex flex-wrap gap-x-2 text-muted-foreground">Avant lui à cette place : {anciens.map(lien)}</p>}
      {retire(arbre) && arbre.place && vivants.length === 0 && peutEcrire && (
        <Button asChild variant="outline" className="h-11"><Link href={`/verger?tab=arbres&replanter=${arbre.id}`}>Replanter à cette place</Link></Button>
      )}
    </div>
  )
}
