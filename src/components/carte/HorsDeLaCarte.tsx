"use client"

/** Sous la liste des parcelles : les bêtes et les bâtiments que la carte ne montre pas, et les vues détaillées. */

import * as React from "react"
import Link from "next/link"

import type { LectureElevage } from "@/components/carte/FicheElevageParcelle"
import { Suivi } from "@/components/elevage/LotsDuBatiment"
import { usePeutEcrire } from "@/components/exploitation/ZoneSaisie"
import { ListeRepliable } from "@/components/ui/liste-repliable"
import { direEffectif, lotsSansParcelle } from "@/lib/carte/vue-elevage"
import { lienBatiment3D } from "@/lib/jardin/url-plan"

const lien = "inline-flex min-h-11 items-center text-sm font-medium text-primary underline underline-offset-2"
const enveloppe = (bouton: React.ReactNode) => <li className="pt-1">{bouton}</li>

export function HorsDeLaCarte({ lecture: { donnees, paturage } }: { lecture: LectureElevage }) {
  const peutEcrire = usePeutEcrire()
  const lots = donnees ? lotsSansParcelle(donnees) : [], isoles = donnees?.animauxSansParcelle ?? 0
  const aSuivre = donnees?.betes.filter((b) => b.sansParcelle) ?? []
  const batiments = donnees?.batiments.filter((b) => b.parcelleGeoId === null) ?? []
  return (
    <div className="space-y-5 border-t border-lin p-4 pb-20">
      {lots.length > 0 && (
        <section aria-labelledby="lots-sans-parcelle">
          <h3 id="lots-sans-parcelle" className="font-medium">Lots sans parcelle</h3>
          {peutEcrire && <p className="text-sm text-muted-foreground">Ouvrez un lot pour choisir sa parcelle.</p>}
          <ul>
            <ListeRepliable elements={lots} limite={6} nom="lots" enveloppe={enveloppe}>
              {(l) => {
                const batiment = donnees!.batiments.find((b) => b.id === l.batimentId)?.nom
                return (
                  <li key={l.id} className="pb-2">
                    <div className="flex items-baseline justify-between gap-3">
                    {/* La parcelle se choisit dans le formulaire du lot, que ce lien ouvre ; en consultation, sa fiche. */}
                    <Link href={peutEcrire ? `/elevage?tab=animaux&sub=lots&editLot=${l.id}` : `/elevage/lots/${l.id}`} className={`${lien} min-w-0 break-words`}>{l.nom}</Link>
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
      {isoles > 0 && (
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
