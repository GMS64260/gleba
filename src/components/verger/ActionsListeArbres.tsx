"use client"

/**
 * Relevé GPS et étiquettes depuis la liste des arbres : on choisit d'abord les
 * arbres (cochés ou affichés), chaque action dit combien elle en prend.
 */

import * as React from "react"
import { MapPin, Printer } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { urlApercu } from "@/lib/apercu-document"
import { arbresDeLaPortee, aUnePosition, libellePortee, planches, type Portee } from "@/lib/verger/portee-action"

interface ArbreListe { id: number; nom: string; gpsLat?: number | null; gpsLng?: number | null }

const pluriel = (n: number, mot: string) => `${n} ${mot}${n > 1 ? "s" : ""}`
const lienPlanche = (arbres: readonly ArbreListe[]) =>
  urlApercu(`/api/verger/etiquettes-planche?ids=${arbres.map((a) => a.id).join(",")}`, `Étiquettes QR : ${pluriel(arbres.length, "arbre")}`)

export function ActionsListeArbres<A extends ArbreListe>({ coches, affiches, enChargement, peutEcrire, onReleve }: {
  /** Dans l'ordre visible, cochés sur une autre page ou masqués par la recherche compris. */
  coches: readonly A[]
  affiches: readonly A[]
  enChargement: boolean
  peutEcrire: boolean
  onReleve: (arbres: A[]) => void
}) {
  const [choix, setChoix] = React.useState<Portee>("coches")
  const portee: Portee = coches.length > 0 ? choix : "affiches"
  const arbres = arbresDeLaPortee(portee, coches, affiches)
  const sansPosition = arbres.filter((a) => !aUnePosition(a))
  const positionnes = arbres.length - sansPosition.length
  const feuilles = planches(arbres)
  const id = React.useId()
  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Relevé GPS et étiquettes">
      {coches.length > 0 && (
        <fieldset className="flex flex-wrap items-center gap-1">
          <legend className="sr-only">Arbres concernés</legend>
          {(["coches", "affiches"] as const).map((valeur) => (
            <label key={valeur} className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-md border px-3 text-sm has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring sm:min-h-9 ${portee === valeur ? "border-sauge bg-sauge-doux font-medium text-encre" : "border-lin bg-craie text-ardoise"}`}>
              <input type="radio" name={`${id}-portee`} className="size-4 accent-sauge" checked={portee === valeur} onChange={() => setChoix(valeur)} />
              {libellePortee(valeur, valeur === "coches" ? coches.length : affiches.length)}
            </label>
          ))}
        </fieldset>
      )}
      <Button variant="outline" size="sm" className="min-h-11 sm:min-h-9" disabled={!peutEcrire || enChargement || sansPosition.length === 0} onClick={() => onReleve([...sansPosition])}>
        <MapPin className="mr-1 h-4 w-4" aria-hidden="true" />
        Relevé GPS en série ({sansPosition.length})
      </Button>
      {feuilles.length > 1 && !enChargement ? (
        <Popover>
          <PopoverTrigger asChild>
            <Button variant="outline" size="sm" className="min-h-11 sm:min-h-9">
              <Printer className="mr-1 h-4 w-4" aria-hidden="true" />
              Étiquettes QR ({arbres.length}, {feuilles.length} planches)
            </Button>
          </PopoverTrigger>
          <PopoverContent align="end" className="w-64 p-1">
            <ul>
              {feuilles.map((f, i) => (
                <li key={f.de}>
                  <a className="flex min-h-11 items-center rounded px-3 text-sm hover:bg-papier focus-visible:outline focus-visible:outline-2 focus-visible:outline-sauge" href={lienPlanche(f.arbres)} target="_blank" rel="noreferrer">
                    Planche {i + 1} : étiquettes {f.de} à {f.a}
                  </a>
                </li>
              ))}
            </ul>
          </PopoverContent>
        </Popover>
      ) : feuilles.length === 1 && !enChargement ? (
        <Button asChild variant="outline" size="sm" className="min-h-11 sm:min-h-9">
          <a href={lienPlanche(feuilles[0].arbres)} target="_blank" rel="noreferrer">
            <Printer className="mr-1 h-4 w-4" aria-hidden="true" />
            Étiquettes QR ({arbres.length})
          </a>
        </Button>
      ) : (
        <Button variant="outline" size="sm" className="min-h-11 sm:min-h-9" disabled>
          <Printer className="mr-1 h-4 w-4" aria-hidden="true" />
          Étiquettes QR
        </Button>
      )}
      {!enChargement && positionnes > 0 && (
        <p className="basis-full text-xs text-muted-foreground">
          {positionnes > 1 ? `${positionnes} arbres ont déjà une position : le relevé les saute.` : "1 arbre a déjà une position : le relevé le saute."}
        </p>
      )}
    </div>
  )
}
