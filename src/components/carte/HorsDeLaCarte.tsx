"use client"

/** Sous la liste des parcelles : les bêtes et les bâtiments que la carte ne montre pas, et les vues détaillées. */

import * as React from "react"
import Link from "next/link"

import type { LectureElevage } from "@/components/carte/FicheElevageParcelle"
import { PlacerBetes, type ApresPlacement } from "@/components/carte/PlacerBetes"
import { Suivi } from "@/components/elevage/LotsDuBatiment"
import { usePeutEcrire } from "@/components/exploitation/ZoneSaisie"
import { Button } from "@/components/ui/button"
import { ListeRepliable } from "@/components/ui/liste-repliable"
import { direEffectif, lotsSansParcelle } from "@/lib/carte/vue-elevage"
import { lienBatiment3D } from "@/lib/jardin/url-plan"

const lien = "inline-flex min-h-11 items-center text-sm font-medium text-primary underline underline-offset-2"
const enveloppe = (bouton: React.ReactNode) => <li className="pt-1">{bouton}</li>

export function HorsDeLaCarte({ lecture: { donnees, paturage }, parcelles, place, onPlacer, onPlace }: {
  lecture: LectureElevage
  parcelles: ReadonlyArray<{ id: string; nom: string }>
  /** La saisie « Où sont ces bêtes ? » est ouverte : la page l'ouvre aussi depuis son résumé. */
  place: boolean
  onPlacer: (ouverte: boolean) => void
  onPlace: ApresPlacement
}) {
  const peutEcrire = usePeutEcrire()
  const bouton = React.useRef<HTMLButtonElement>(null)
  // Le formulaire refermé emporte le focus : il revient au bouton qui l'a ouvert.
  const annuler = () => {
    onPlacer(false)
    requestAnimationFrame(() => bouton.current?.focus())
  }
  const lots = donnees ? lotsSansParcelle(donnees) : [], isoles = donnees?.animauxSansParcelle.length ?? 0
  const aSuivre = donnees?.betes.filter((b) => b.sansParcelle) ?? []
  const batiments = donnees?.batiments.filter((b) => b.parcelleGeoId === null) ?? []
  const aPlacer = peutEcrire && lots.length + isoles > 0, saisit = aPlacer && place && parcelles.length > 0
  return (
    <div className="space-y-5 border-t border-lin p-4 pb-20">
      {saisit && <PlacerBetes elevage={donnees!} parcelles={parcelles} onAnnuler={annuler}
        onPlace={async (...fait) => { await onPlace(...fait); onPlacer(false) }} />}
      {aPlacer && !saisit && (parcelles.length > 0
        ? <Button ref={bouton} type="button" className="min-h-11 w-full" onClick={() => onPlacer(true)}>Placer sur une parcelle</Button>
        : <p className="text-sm">Dessinez une parcelle, ou importez-la du cadastre : vous pourrez y placer vos bêtes.</p>)}
      {lots.length > 0 && !saisit && (
        <section aria-labelledby="lots-sans-parcelle">
          <h3 id="lots-sans-parcelle" className="font-medium">Lots sans parcelle</h3>
          <ul>
            <ListeRepliable elements={lots} limite={6} nom="lots" enveloppe={enveloppe}>
              {(l) => {
                const batiment = donnees!.batiments.find((b) => b.id === l.batimentId)?.nom
                return (
                  <li key={l.id} className="pb-2">
                    <div className="flex items-baseline justify-between gap-3">
                    <Link href={`/elevage/lots/${l.id}`} className={`${lien} min-w-0 break-words`}>{l.nom}</Link>
                    <span className="shrink-0 text-right text-sm text-muted-foreground">{direEffectif(l.presentes, l.rucher)}{batiment && <span className="block">{batiment}</span>}</span>
                    </div>
                    <Suivi soins={l.soins} attentes={l.attentes} />
                  </li>
                )
              }}
            </ListeRepliable>
          </ul>
        </section>
      )}
      {isoles > 0 && !saisit && (
        <section aria-label="Animaux sans parcelle">
        <p className="text-sm text-muted-foreground">
          {isoles > 1 ? `${isoles} animaux ne sont ni dans un lot, ni sur une parcelle.` : "Un animal n’est ni dans un lot, ni sur une parcelle."}{" "}
          <Link href="/elevage?tab=animaux" className={lien}>Voir les animaux</Link>
        </p>
        {aSuivre.length > 0 && (
          <ul className="space-y-2">
            {aSuivre.map((b) => (
              <li key={b.id}>
                <Link href={`/elevage/animaux/${b.id}`} className={`${lien} break-words`}>{b.nom}</Link>
                <Suivi soins={b.soins} attentes={b.attentes} />
              </li>
            ))}
          </ul>
        )}
        </section>
      )}
      {batiments.length > 0 && (
        <section aria-labelledby="batiments-sans-parcelle">
          <h3 id="batiments-sans-parcelle" className="font-medium">Bâtiments sans parcelle</h3>
          <ul>
            <ListeRepliable elements={batiments} limite={6} nom="bâtiments" enveloppe={enveloppe}>
              {(b) => (
                <li key={b.id} className="flex min-h-11 items-center justify-between gap-3 text-sm">
                  <span className="min-w-0 break-words">{b.nom}</span>
                  {b.ouvrable && <Link href={lienBatiment3D(b.id)} className={`${lien} shrink-0`}>Voir en 3D<span className="sr-only"> : {b.nom}</span></Link>}
                </li>
              )}
            </ListeRepliable>
          </ul>
        </section>
      )}
      <nav aria-label="Vues détaillées" className="flex flex-col">
        <Link href="/elevage/batiments" className={lien}>Tous les bâtiments</Link>
        {paturage && <Link href="/elevage/paturage" className={lien}>Pâturage : chargement, eau, clôture</Link>}
        <Link href="/parcelles" className={lien}>Tableau des parcelles</Link>
      </nav>
    </div>
  )
}
