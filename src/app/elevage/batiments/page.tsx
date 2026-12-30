"use client"

/** Bâtiments du plan et lots qui y logent : ce que dit la vue 3D, lisible sans elle et au téléphone. */

import * as React from "react"
import Link from "next/link"
import { ArrowLeft } from "lucide-react"

import { AjouterBatiment } from "@/components/elevage/AjouterBatiment"
import { LotsDuBatiment } from "@/components/elevage/LotsDuBatiment"
import { usePeutEcrire } from "@/components/exploitation/ZoneSaisie"
import { AppHeader } from "@/components/shell/AppHeader"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { ListeRepliable } from "@/components/ui/liste-repliable"
import { Skeleton } from "@/components/ui/skeleton"
import { EchecChargement } from "@/components/verger/EchecChargement"
import { lireJson, useChargement } from "@/hooks/use-chargement"
import { useSaisieRepliee } from "@/hooks/use-saisie-repliee"
import { lienCarteElevage } from "@/lib/carte/vue-elevage"
import { direTetes, type ElevageDesBatiments } from "@/lib/elevage/batiments"
import { lienBatiment3D } from "@/lib/jardin/url-plan"

const lien = "inline-flex min-h-11 items-center text-sm font-medium text-primary underline underline-offset-2"

export default function BatimentsPage() {
  const { donnees, erreur, recharger } = useChargement("elevage-batiments",
    (signal) => lireJson<{ data: ElevageDesBatiments }>("/api/elevage/batiments", signal).then((r) => r.data))
  const peutEcrire = usePeutEcrire()
  const ajout = useSaisieRepliee()
  return (
    <div className="min-h-screen bg-slate-50">
      <AppHeader current="elevage" />
      <main className="mx-auto max-w-6xl space-y-6 p-3 sm:p-6">
        <div>
          <Button asChild variant="ghost" size="sm"><Link href={lienCarteElevage()}><ArrowLeft className="mr-1 h-4 w-4" />Carte</Link></Button>
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
            <h1 className="text-2xl font-bold">Bâtiments</h1>
            {peutEcrire && donnees && !ajout.ouverte && <Button ref={ajout.bouton} variant={donnees.batiments.length === 0 ? "default" : "outline"} className="min-h-11 sm:min-h-9" onClick={ajout.ouvrir}>Ajouter un bâtiment</Button>}
          </div>
          <p className="text-sm text-muted-foreground">Où loge chaque lot, la place par tête, les soins à faire et les délais d’attente.</p>
        </div>
        {!!erreur && <EchecChargement message="Les bâtiments n’ont pas pu être lus." onReessayer={() => void recharger()} />}
        {!donnees && !erreur && <div className="grid gap-4 md:grid-cols-2"><Skeleton className="h-56" /><Skeleton className="h-56" /></div>}
        {donnees && ajout.ouverte && (
          <Card>
            <CardContent className="pt-6">
              <AjouterBatiment parcelles={donnees.parcelles} lots={donnees.sansBatiment.map((l) => ({ id: l.id, nom: l.nom, detail: direTetes(l.tetes) }))}
                onAnnuler={ajout.fermer} onAjoute={async () => { await recharger(); ajout.fermer() }} />
            </CardContent>
          </Card>
        )}
        {donnees && !(ajout.ouverte && donnees.batiments.length === 0) && <Batiments {...donnees} />}
      </main>
    </div>
  )
}

function Batiments({ batiments, sansBatiment, animauxHorsLot }: ElevageDesBatiments) {
  const peutEcrire = usePeutEcrire()
  const habites = batiments.filter((b) => b.lots.length > 0), vides = batiments.filter((b) => b.lots.length === 0)
  if (batiments.length === 0) {
    return (
      <Card>
        <CardContent className="space-y-1 pt-6">
          <h2 className="font-semibold">Aucun bâtiment sur votre plan</h2>
          <p className="max-w-prose text-sm text-muted-foreground">
            {peutEcrire ? "Ajoutez la chèvrerie, le poulailler ou le tunnel avec ses mesures, et dites quels lots y logent." : "Les lots se lisent ici une fois leur bâtiment ajouté."}
          </p>
        </CardContent>
      </Card>
    )
  }
  return (
    <>
      {habites.length > 0 && (
        <div className="grid items-start gap-4 md:grid-cols-2">
          {habites.map((b) => (
            <Card key={b.id}>
              <CardHeader className="flex-row items-center justify-between gap-3 space-y-0 pb-3">
                <CardTitle className="min-w-0 break-words text-lg"><h2>{b.nom}</h2></CardTitle>
                {b.ouvrable && <Link href={lienBatiment3D(b.id)} className={`${lien} shrink-0`}>Voir en 3D<span className="sr-only"> : {b.nom}</span></Link>}
              </CardHeader>
              <CardContent><LotsDuBatiment batiment={b} /></CardContent>
            </Card>
          ))}
        </div>
      )}
      {sansBatiment.length > 0 ? (
        <section aria-labelledby="lots-sans-batiment" className="max-w-xl">
          <h2 id="lots-sans-batiment" className="font-semibold">Lots sans bâtiment</h2>
          {peutEcrire && <p className="text-sm text-muted-foreground">Le bâtiment se choisit sur la fiche du lot.</p>}
          <ul className="mt-1 divide-y">
            {sansBatiment.map((l) => (
              <li key={l.id} className="flex items-center justify-between gap-3">
                <span className="min-w-0 break-words"><Link href={`/elevage/lots/${l.id}`} className={lien}>{l.nom}</Link><span className="text-sm text-muted-foreground"> · {l.espece}</span></span>
                <span className="shrink-0 text-sm tabular-nums">{direTetes(l.tetes)}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : habites.length === 0 && (
        <div>
          <h2 className="font-semibold">Aucun lot à loger</h2>
          <p className="max-w-prose text-sm text-muted-foreground">Les bâtiments accueillent des lots. Regroupez vos animaux dans un lot pour voir ici où ils logent.</p>
          <Link href="/elevage?tab=animaux&sub=lots" className={lien}>Ouvrir les lots</Link>
        </div>
      )}
      {vides.length > 0 && (
        <section aria-labelledby="batiments-vides" className="text-sm">
          <h2 id="batiments-vides" className="text-base font-semibold">Bâtiments sans lot</h2>
          <p className="max-w-prose text-muted-foreground">
            <ListeRepliable elements={vides} limite={8} nom="bâtiments" separateur=", ">{(b) => <span key={b.id}>{b.nom}</span>}</ListeRepliable>
          </p>
        </section>
      )}
      {animauxHorsLot > 0 && (habites.length > 0 || sansBatiment.length > 0) && (
        <p className="max-w-prose text-sm text-muted-foreground">
          {animauxHorsLot > 1 ? `${animauxHorsLot} animaux ne sont dans aucun lot actif : ils ne sont pas comptés ici.` : "Un animal n’est dans aucun lot actif : il n’est pas compté ici."}
        </p>
      )}
    </>
  )
}
