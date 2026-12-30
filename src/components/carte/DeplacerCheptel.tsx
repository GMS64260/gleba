"use client"

/** Envoie un lot ou un animal sur une autre parcelle, ou le retire de la carte, depuis la fiche de celle où il est. */

import * as React from "react"
import { Loader2, MoveRight } from "lucide-react"

import type { ApresPlacement } from "@/components/carte/PlacerBetes"
import { usePeutEcrire } from "@/components/exploitation/ZoneSaisie"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { SelectNatif } from "@/components/ui/select-natif"
import { envoyerPlacement } from "@/lib/elevage/envoyer-placement"

/** `duLot` : animal d'un lot en cours, placé à part. Sans parcelle à lui, il se compte avec son lot. */
export type CibleDeplacement = { type: "lot" | "animal"; id: number; nom: string; duLot?: boolean }

/** Le placer ici par erreur, avec une seule parcelle, n'avait pas de retour. */
const RETIRER = "retirer"

export function DeplacerCheptel({ cible, parcelleId, parcelles, onDeplace, court = false }: {
  cible: CibleDeplacement
  parcelleId: string
  parcelles: ReadonlyArray<{ id: string; nom: string }>
  onDeplace: ApresPlacement
  /** « Déplacer » seul : là où aucun autre bouton « Déplacer » ne se voit. */
  court?: boolean
}) {
  const peutEcrire = usePeutEcrire()
  const champ = React.useId()
  const [ouvert, setOuvert] = React.useState(false)
  const [destinationId, setDestinationId] = React.useState("")
  const [enCours, setEnCours] = React.useState(false)
  const [erreur, setErreur] = React.useState("")
  const destinations = parcelles.filter((p) => p.id !== parcelleId)
  const lot = cible.type === "lot"
  const sortie = cible.duLot
    ? { choix: "Avec son lot", effet: "Cet animal sera de nouveau compté avec son lot.", geste: "Remettre au lot", fait: "Animal remis avec son lot" }
    : { choix: "Aucune parcelle", effet: `${lot ? "Ce lot" : "Cet animal"} ne sera plus sur la carte.`, geste: `Retirer ${lot ? "le lot" : "l’animal"}`, fait: `${lot ? "Lot" : "Animal"} retiré de la parcelle` }
  // Avec une seule parcelle, il n'y a pas d'ailleurs.
  const intitule = destinations.length > 0 ? "vers une autre parcelle" : "ou retirer de la parcelle"

  if (!peutEcrire) return null

  const fermer = () => { setOuvert(false); setDestinationId(""); setErreur("") }
  const deplacer = async () => {
    if (!destinationId || enCours) return
    setEnCours(true)
    setErreur("")
    try {
      const arrivee = destinationId === RETIRER ? null : destinationId
      await envoyerPlacement({ parcelleId: arrivee, [lot ? "lots" : "animaux"]: [{ id: cible.id, depuis: parcelleId }] })
      fermer()
      await onDeplace(arrivee, arrivee ? `${lot ? "Lot" : "Animal"} déplacé` : sortie.fait)
    } catch (e) {
      setErreur(e instanceof Error ? e.message : `Impossible de déplacer ${lot ? "ce lot" : "cet animal"}`)
    } finally {
      setEnCours(false)
    }
  }

  if (!ouvert) {
    return (
      <Button type="button" variant="outline" className={`min-h-11 ${court ? "shrink-0" : "w-full"}`} onClick={() => setOuvert(true)}>
        <MoveRight className="mr-2 h-4 w-4" aria-hidden />
        <span>Déplacer<span className="sr-only"> {cible.nom}{court && ` ${intitule}`}</span>{!court && ` ${intitule}`}</span>
      </Button>
    )
  }
  return (
    <div className="basis-full space-y-2">
      <Label htmlFor={champ}>Parcelle de destination</Label>
      <SelectNatif id={champ} className="h-11 text-base sm:text-sm" value={destinationId} onChange={(e) => setDestinationId(e.target.value)} disabled={enCours}>
        <option value="" disabled>Choisir une parcelle</option>
        {destinations.map((p) => <option key={p.id} value={p.id}>{p.nom}</option>)}
        <option value={RETIRER}>{sortie.choix}</option>
      </SelectNatif>
      <p className="text-xs text-muted-foreground">
        {destinationId === RETIRER ? sortie.effet
          : destinations.length === 0 ? "Pour changer de parcelle, dessinez d’abord celle d’arrivée."
          : lot ? "Tout le lot y sera noté à partir d’aujourd’hui." : "Cet animal y sera noté à partir d’aujourd’hui."}
      </p>
      {erreur && <p role="alert" className="text-sm text-red-700">{erreur}</p>}
      <div className="grid grid-cols-2 gap-2">
        <Button type="button" variant="outline" className="min-h-11" disabled={enCours} onClick={fermer}>Annuler</Button>
        <Button type="button" className="min-h-11" disabled={!destinationId || enCours} onClick={() => void deplacer()}>
          {enCours ? <Loader2 className="h-4 w-4 animate-spin" aria-label="Déplacement en cours" /> : destinationId === RETIRER ? sortie.geste : `Déplacer ${lot ? "le lot" : "l’animal"}`}
        </Button>
      </div>
    </div>
  )
}
