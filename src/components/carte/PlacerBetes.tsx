"use client"

/** Dit sur quelle parcelle sont des lots et des animaux : plusieurs à la fois, sans ouvrir leurs fiches. */

import * as React from "react"

import { ChoixCheptel } from "@/components/elevage/ChoixCheptel"
import { usePeutEcrire } from "@/components/exploitation/ZoneSaisie"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { SelectNatif } from "@/components/ui/select-natif"
import { useSignalerSaisie } from "@/hooks/use-suivi-des-saisies"
import { direEffectif, direLotsEtAnimaux, lotsAPlacer } from "@/lib/carte/vue-elevage"
import type { ElevageDeLaCarte } from "@/lib/elevage/batiments"
import { envoyerPlacement } from "@/lib/elevage/envoyer-placement"
import { PLACEMENT_MAX } from "@/lib/elevage/placement-max"

/** `parcelleId` nul : les bêtes ont quitté la carte. `titre` : ce qui vient d'être fait. */
export type ApresPlacement = (parcelleId: string | null, titre: string) => void | Promise<void>

export function PlacerBetes({ elevage, parcelles, ici = null, onPlace, onAnnuler }: {
  elevage: ElevageDeLaCarte
  parcelles: ReadonlyArray<{ id: string; nom: string }>
  /** Parcelle d'arrivée, quand on part de sa fiche. Sinon elle se choisit, et seules les bêtes sans parcelle se proposent. */
  ici?: string | null
  onPlace: ApresPlacement
  onAnnuler: () => void
}) {
  const peutEcrire = usePeutEcrire()
  const id = React.useId()
  const formulaire = React.useRef<HTMLFormElement>(null)
  const nomDe = (parcelleId: string) => parcelles.find((p) => p.id === parcelleId)?.nom ?? "une autre parcelle"
  const lots = lotsAPlacer(elevage, ici), animaux = elevage.animauxSansParcelle
  // Une seule parcelle, ou une seule bête à placer : tout est coché, il reste à confirmer.
  const evident = ici === null || parcelles.length === 1 || lots.length + animaux.length === 1
  const [lotsCoches, setLotsCoches] = React.useState(() => new Set(evident ? lots.filter((l) => l.parcelleGeoId === null).map((l) => l.id) : []))
  const [animauxCoches, setAnimauxCoches] = React.useState(() => new Set(evident ? animaux.slice(0, PLACEMENT_MAX).map((a) => a.id) : []))
  const [parcelleId, setParcelleId] = React.useState(ici ?? (parcelles.length === 1 ? parcelles[0].id : ""))
  const [modifiee, setModifiee] = React.useState(false)
  useSignalerSaisie(modifiee)
  const [erreur, setErreur] = React.useState("")
  const [envoi, setEnvoi] = React.useState(false)
  React.useEffect(() => {
    formulaire.current?.scrollIntoView?.({ block: "start" })
    formulaire.current?.focus({ preventScroll: true })
  }, [])

  // Relue pendant la saisie, la carte peut avoir perdu une bête cochée : seules celles encore proposées partent.
  const lotsChoisis = lots.filter((l) => lotsCoches.has(l.id)), animauxChoisis = animaux.filter((a) => animauxCoches.has(a.id))
  const choix = direLotsEtAnimaux(lotsChoisis.length, animauxChoisis.length)

  const placer = async (ev: React.FormEvent) => {
    ev.preventDefault()
    if (envoi) return
    if (!parcelleId) return setErreur("Choisissez la parcelle où elles sont.")
    if (!choix) return setErreur("Cochez au moins un lot ou un animal.")
    if (Math.max(lotsChoisis.length, animauxChoisis.length) > PLACEMENT_MAX) return setErreur(`${PLACEMENT_MAX} lots ou animaux au plus en une fois : placez le reste ensuite.`)
    setEnvoi(true)
    setErreur("")
    try {
      await envoyerPlacement({
        parcelleId,
        lots: lotsChoisis.map((l) => ({ id: l.id, depuis: l.parcelleGeoId })),
        animaux: animauxChoisis.map((a) => ({ id: a.id, depuis: null })),
      })
    } catch (e) {
      setErreur((e as Error).message)
      setEnvoi(false)
      return
    }
    await onPlace(parcelleId, `Sur ${nomDe(parcelleId)} : ${choix}`)
  }

  const changer = () => { setErreur(""); setModifiee(true) }
  if (!peutEcrire) return null
  return (
    <form ref={formulaire} tabIndex={-1} aria-labelledby={`${id}-titre`} onSubmit={placer} onChange={changer} className={`${ici ? "scroll-mt-20" : "scroll-mt-4"} space-y-4 outline-none`}>
      <h3 id={`${id}-titre`} className="font-medium">{ici ? `Placer des bêtes sur ${nomDe(ici)}` : "Où sont ces bêtes ?"}</h3>
      {!ici && (parcelles.length === 1 ? (
        <p className="text-sm">Sur votre parcelle <span className="font-medium">{parcelles[0].nom}</span>.</p>
      ) : (
        <div>
          <Label htmlFor={`${id}-parcelle`}>Parcelle</Label>
          <SelectNatif id={`${id}-parcelle`} className="h-11 text-base sm:text-sm" value={parcelleId} disabled={envoi} onChange={(e) => setParcelleId(e.target.value)}>
            <option value="" disabled>Choisir une parcelle</option>
            {parcelles.map((p) => <option key={p.id} value={p.id}>{p.nom}</option>)}
          </SelectNatif>
        </div>
      ))}
      <ChoixCheptel titre="Lots" coches={lotsCoches} onCoches={(c) => { changer(); setLotsCoches(c) }} disabled={envoi}
        lignes={lots.map((l) => ({ id: l.id, nom: l.nom, detail: direEffectif(l.presentes, l.rucher) + (l.parcelleGeoId ? `, sur ${nomDe(l.parcelleGeoId)}` : "") }))} />
      <ChoixCheptel titre="Animaux sans lot" coches={animauxCoches} onCoches={(c) => { changer(); setAnimauxCoches(c) }} disabled={envoi}
        lignes={animaux.map((a) => ({ id: a.id, nom: a.nom, detail: a.espece }))} />
      <p className="text-sm text-muted-foreground">Notés sur cette parcelle à partir d’aujourd’hui.</p>
      {erreur && <p role="alert" className="text-sm text-destructive">{erreur}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" className="min-h-11" disabled={envoi}>{envoi ? "Enregistrement…" : choix ? `Placer ${choix}` : "Placer"}</Button>
        <Button type="button" variant="outline" className="min-h-11" disabled={envoi} onClick={onAnnuler}>Annuler</Button>
      </div>
    </form>
  )
}
