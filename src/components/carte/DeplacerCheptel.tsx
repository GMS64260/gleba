"use client"

/** Envoie un lot ou un animal sur une autre parcelle, depuis la fiche de celle où il est. */

import * as React from "react"
import { Loader2, MoveRight } from "lucide-react"

import { usePeutEcrire } from "@/components/exploitation/ZoneSaisie"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { SelectNatif } from "@/components/ui/select-natif"
import { jourLocalISO } from "@/lib/jour-civil"

export type CibleDeplacement = { type: "lot" | "animal"; id: number; nom: string }

export function DeplacerCheptel({ cible, parcelleId, parcelles, onDeplace, court = false }: {
  cible: CibleDeplacement
  parcelleId: string
  parcelles: ReadonlyArray<{ id: string; nom: string }>
  onDeplace: (destinationId: string, type: CibleDeplacement["type"]) => void | Promise<void>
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

  if (!peutEcrire) return null
  if (destinations.length === 0) {
    return <p className="basis-full text-xs text-muted-foreground">Pour {lot ? "déplacer ce lot" : "déplacer cet animal"}, dessinez d’abord la parcelle d’arrivée.</p>
  }

  const fermer = () => { setOuvert(false); setDestinationId(""); setErreur("") }
  const deplacer = async () => {
    if (!destinationId || enCours) return
    setEnCours(true)
    setErreur("")
    try {
      const reponse = await fetch("/api/elevage/mouvements-cheptel", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          [lot ? "lotId" : "animalId"]: cible.id,
          parcelleAvantId: parcelleId,
          parcelleApresId: destinationId,
          date: jourLocalISO(new Date()),
          motif: "Changement de parcelle depuis la cartographie",
        }),
      })
      if (!reponse.ok) {
        const corps = await reponse.json().catch(() => null)
        throw new Error(corps?.error || `Impossible de déplacer ${lot ? "ce lot" : "cet animal"}`)
      }
      fermer()
      await onDeplace(destinationId, cible.type)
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
        <span>Déplacer<span className="sr-only"> {cible.nom}{court && " vers une autre parcelle"}</span>{!court && " vers une autre parcelle"}</span>
      </Button>
    )
  }
  return (
    <div className="basis-full space-y-2">
      <Label htmlFor={champ}>Parcelle de destination</Label>
      <SelectNatif id={champ} className="h-11 text-base sm:text-sm" value={destinationId} onChange={(e) => setDestinationId(e.target.value)} disabled={enCours}>
        <option value="" disabled>Choisir une parcelle</option>
        {destinations.map((p) => <option key={p.id} value={p.id}>{p.nom}</option>)}
      </SelectNatif>
      <p className="text-xs text-muted-foreground">
        {lot ? "Tout le lot y sera noté à partir d’aujourd’hui." : "Cet animal y sera noté à partir d’aujourd’hui."}
      </p>
      {erreur && <p role="alert" className="text-sm text-red-700">{erreur}</p>}
      <div className="grid grid-cols-2 gap-2">
        <Button type="button" variant="outline" className="min-h-11" disabled={enCours} onClick={fermer}>Annuler</Button>
        <Button type="button" className="min-h-11" disabled={!destinationId || enCours} onClick={() => void deplacer()}>
          {enCours ? <Loader2 className="h-4 w-4 animate-spin" aria-label="Déplacement en cours" /> : lot ? "Déplacer le lot" : "Déplacer l’animal"}
        </Button>
      </div>
    </div>
  )
}
