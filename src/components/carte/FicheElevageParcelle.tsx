"use client"

/** Une parcelle vue par l'éleveur : qui y est, ce qu'il y a à leur faire, où ils logent. */

import * as React from "react"
import Link from "next/link"
import { Box } from "lucide-react"

import { DeplacerCheptel, type CibleDeplacement } from "@/components/carte/DeplacerCheptel"
import type { ParcelleGeoData } from "@/components/carte/ParcelleLayer"
import { PlacerBetes, type ApresPlacement } from "@/components/carte/PlacerBetes"
import { AjouterBatiment } from "@/components/elevage/AjouterBatiment"
import { EnteteLot, Suivi } from "@/components/elevage/LotsDuBatiment"
import { usePeutEcrire } from "@/components/exploitation/ZoneSaisie"
import { Button } from "@/components/ui/button"
import { ListeRepliable } from "@/components/ui/liste-repliable"
import { EchecChargement } from "@/components/verger/EchecChargement"
import { useSaisieRepliee } from "@/hooks/use-saisie-repliee"
import { direEffectif, lotsAPlacer } from "@/lib/carte/vue-elevage"
import type { ElevageDeLaCarte, LotDeLaCarte } from "@/lib/elevage/batiments"
import { nomAnimal, nomLot } from "@/lib/elevage/cible"
import { mesuresOuvrage } from "@/lib/jardin/ouvrages-plan"
import { lienBatiment3D, lienVue3D } from "@/lib/jardin/url-plan"

const lien = "inline-flex min-h-11 items-center text-sm font-medium text-primary underline underline-offset-2"
const section = "space-y-3 border-t border-lin pt-4"

/** Ce que l'onglet Carte d'Élevage fait lire en plus des parcelles. */
export interface LectureElevage {
  /** `null` tant que rien n'est lu, ou si la lecture a échoué. */
  donnees: ElevageDeLaCarte | null
  echec: boolean
  relire: () => void
  /** Faux pour un atelier sans pâturage (chiens, chats, nouveaux animaux de compagnie). */
  paturage: boolean
}

function Voir3D({ href, nom }: { href: string; nom: string }) {
  return (
    <Button asChild variant="outline" className="min-h-11 shrink-0">
      <Link href={href}><Box className="mr-2 h-4 w-4" aria-hidden />Voir en 3D<span className="sr-only"> : {nom}</span></Link>
    </Button>
  )
}

/** Un lot logé dans un bâtiment d'ici. S'il n'est pas sur cette parcelle, on dit où il est et ce qu'il attend. */
function LotLogeIci({ lot, ici, parcelles }: { lot: LotDeLaCarte; ici: string; parcelles: ReadonlyArray<{ id: string; nom: string }> }) {
  const ailleurs = lot.parcelleGeoId !== null && lot.parcelleGeoId !== ici ? parcelles.find((p) => p.id === lot.parcelleGeoId)?.nom : null
  if (lot.parcelleGeoId === ici) return <li className="text-sm">{lot.nom}<span className="text-muted-foreground"> · {direEffectif(lot.presentes, lot.rucher)}</span></li>
  return (
    <li className="space-y-2">
      <EnteteLot lot={{ ...lot, tetes: lot.presentes }} />
      {ailleurs ? <p className="text-sm text-muted-foreground">En ce moment sur {ailleurs}.</p> : <Suivi soins={lot.soins} attentes={lot.attentes} />}
    </li>
  )
}

export function FicheElevageParcelle({ parcelle, parcelles, lecture, onDeplace, onBatimentAjoute }: {
  parcelle: ParcelleGeoData
  parcelles: ReadonlyArray<{ id: string; nom: string }>
  lecture: LectureElevage
  onDeplace: ApresPlacement
  onBatimentAjoute?: () => void | Promise<void>
}) {
  const peutEcrire = usePeutEcrire()
  const placement = useSaisieRepliee(), ajout = useSaisieRepliee()
  const { donnees, echec, relire, paturage } = lecture
  const lots = parcelle.betail?.lots ?? [], suiviDe = new Map(donnees?.betes.map((b) => [b.id, b]))
  // Une bête à soigner ou sous délai d'attente ne se cache pas derrière « +3 ».
  const animaux = [...(parcelle.betail?.animaux ?? [])].sort((a, b) => Number(suiviDe.has(b.id)) - Number(suiviDe.has(a.id)))
  const aMontrer = Math.max(5, animaux.filter((a) => suiviDe.has(a.id)).length)
  const batiments = donnees?.batiments.filter((b) => b.parcelleGeoId === parcelle.id) ?? []
  const { planches = 0, arbres = 0, objetsJardin = 0 } = parcelle._count ?? {}
  const deplacer = (cible: CibleDeplacement) => <DeplacerCheptel cible={cible} parcelleId={parcelle.id} parcelles={parcelles} onDeplace={onDeplace} court />
  const enTrois = planches + arbres + objetsJardin > 0
  const aPlacer = donnees ? lotsAPlacer(donnees, parcelle.id).length + donnees.animauxSansParcelle.length : 0
  const sansBatiment = donnees?.lots.filter((l) => l.parcelleGeoId === parcelle.id && l.batimentId === null && !l.rucher) ?? []

  return (
    <div className="space-y-5 p-4">
      {/* Sans rien sur le plan, la vue 3D n'aurait qu'un sol nu à montrer. */}
      {enTrois && (
        <Button asChild variant="outline" className="min-h-11 w-full">
          <Link href={lienVue3D(parcelle.id, new Date())}><Box className="mr-2 h-4 w-4" aria-hidden />Voir la parcelle en 3D</Link>
        </Button>
      )}

      {!donnees && !echec && <p role="status" className="text-sm text-muted-foreground">Lecture des soins et des délais d’attente…</p>}
      {echec && <EchecChargement message="Les soins, les délais d’attente et les bâtiments n’ont pas pu être lus." onReessayer={relire} />}

      {lots.length + animaux.length === 0 && (
        <div className="text-sm">
          <p>Aucune bête sur cette parcelle.</p>
          {peutEcrire && donnees && aPlacer === 0 && <Link href="/elevage?tab=animaux&sub=lots" className={lien}>Créer un lot</Link>}
        </div>
      )}

      {lots.length > 0 && (
        <ul className="divide-y divide-lin [&>li]:py-4 [&>li:first-child]:pt-0 [&>li:last-child]:pb-0">
          {lots.map((l) => {
            const suivi = donnees?.lots.find((d) => d.id === l.id)
            const nom = suivi?.nom ?? nomLot(l)
            return (
              <li key={l.id} className="space-y-3">
                <EnteteLot
                  lot={{ id: l.id, nom, espece: suivi?.espece ?? l.espece, tetes: l.presentes ?? l.quantiteActuelle }}
                  effectif={direEffectif(l.presentes ?? l.quantiteActuelle, !!l.rucher)}
                />
                {suivi && <Suivi soins={suivi.soins} attentes={suivi.attentes} rien="Rien de noté" />}
                {deplacer({ type: "lot", id: l.id, nom })}
              </li>
            )
          })}
        </ul>
      )}

      {peutEcrire && aPlacer > 0 && (placement.ouverte ? (
        <PlacerBetes elevage={donnees!} parcelles={parcelles} ici={parcelle.id} onAnnuler={placement.fermer}
          onPlace={async (...fait) => { await onDeplace(...fait); placement.fermer() }} />
      ) : (
        <Button ref={placement.bouton} type="button" variant={lots.length + animaux.length === 0 ? "default" : "outline"} className="min-h-11 w-full" onClick={placement.ouvrir}>Placer des bêtes ici</Button>
      ))}

      {batiments.length > 0 && (
        <section aria-labelledby="batiments-parcelle" className={section}>
          <h3 id="batiments-parcelle" className="font-medium">{batiments.length > 1 ? "Bâtiments" : "Bâtiment"}</h3>
          <ul className="space-y-4">
            {batiments.map((b) => {
              const loges = donnees!.lots.filter((l) => l.batimentId === b.id && !l.rucher), mesures = mesuresOuvrage(b)
              return (
                <li key={b.id} className="space-y-2">
                  <div className="flex items-center justify-between gap-3">
                    <p className="min-w-0 break-words text-sm font-medium">{b.nom}{!b.nom.includes(mesures) && <span className="block font-normal text-muted-foreground">{mesures}</span>}</p>
                    {b.ouvrable && <Voir3D href={lienBatiment3D(b.id)} nom={b.nom} />}
                  </div>
                  {loges.length > 0
                    ? <ul className="space-y-2">{loges.map((l) => <LotLogeIci key={l.id} lot={l} ici={parcelle.id} parcelles={parcelles} />)}</ul>
                    : <p className="text-sm text-muted-foreground">Aucun lot n’y loge.</p>}
                </li>
              )
            })}
          </ul>
        </section>
      )}

      {peutEcrire && donnees && (ajout.ouverte ? (
        <div className={section}>
          <AjouterBatiment parcelles={parcelles} ici={parcelle.id} onAnnuler={ajout.fermer}
            lots={sansBatiment.map((l) => ({ id: l.id, nom: l.nom, detail: direEffectif(l.presentes, false) }))}
            onAjoute={async () => { await onBatimentAjoute?.(); ajout.fermer() }} />
        </div>
      ) : (
        <Button ref={ajout.bouton} type="button" variant="outline" className="min-h-11 w-full" onClick={ajout.ouvrir}>Ajouter un bâtiment</Button>
      ))}

      {animaux.length > 0 && (
        <section aria-labelledby="animaux-parcelle" className={section}>
          <h3 id="animaux-parcelle" className="font-medium">{animaux.length > 1 ? "Animaux placés seuls" : "Animal placé seul"}</h3>
          <ul className="space-y-3">
            <ListeRepliable elements={animaux} limite={aMontrer} nom="animaux" enveloppe={(bouton) => <li>{bouton}</li>}>
              {(a) => {
                const suivi = suiviDe.get(a.id), nom = nomAnimal(a)
                return (
                  <li key={a.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
                    <h4 className="min-w-0 flex-1 break-words text-sm font-medium">
                      <Link href={`/elevage/animaux/${a.id}`} className="inline-flex min-h-6 items-center text-primary underline underline-offset-2 max-md:min-h-11">{nom}</Link>
                      <span className="block font-normal text-muted-foreground">{a.espece}</span>
                    </h4>
                    {deplacer({ type: "animal", id: a.id, nom, duLot: a.duLot })}
                    {suivi && <div className="basis-full"><Suivi soins={suivi.soins} attentes={suivi.attentes} /></div>}
                  </li>
                )
              }}
            </ListeRepliable>
          </ul>
        </section>
      )}

      {paturage && (
        <div className="border-t border-lin pt-2">
          <Link href="/elevage/paturage" className={lien}>Pâturage : chargement, eau, clôture</Link>
        </div>
      )}
    </div>
  )
}
