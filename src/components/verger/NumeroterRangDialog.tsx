"use client"

/** Numéroter un rang en une fois : les arbres cochés, dans l'ordre de la liste. */

import * as React from "react"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { ChampNombre } from "@/components/ui/champ-decimal"
import { SelectNatif } from "@/components/ui/select-natif"
import { useToast } from "@/hooks/use-toast"
import { placesEnSerie, RANG_MAX, refusSerie, repereCourt } from "@/lib/verger/repere"

interface ArbreANumeroter { id: number; nom: string }

export function NumeroterRangDialog({ arbres, onClose, onFait }: {
  /** Arbres dans l'ordre de passage ; `null` ferme la fenêtre. */
  arbres: ArbreANumeroter[] | null
  onClose: () => void
  onFait: () => void
}) {
  return (
    <Dialog open={arbres !== null} onOpenChange={(ouvert) => !ouvert && onClose()}>
      <DialogContent className="max-w-md">{arbres && <Formulaire arbres={arbres} onClose={onClose} onFait={onFait} />}</DialogContent>
    </Dialog>
  )
}

function Formulaire({ arbres, onClose, onFait }: { arbres: ArbreANumeroter[]; onClose: () => void; onFait: () => void }) {
  const { toast } = useToast()
  const [rang, setRang] = React.useState("")
  const [depart, setDepart] = React.useState("1")
  const [sens, setSens] = React.useState<1 | -1>(1)
  const [envoi, setEnvoi] = React.useState(false)
  const [erreur, setErreur] = React.useState<string | null>(null)
  const id = React.useId()
  const refus = refusSerie(arbres.length, Number(depart), sens)
  const places = refus ? [] : placesEnSerie(arbres.length, Number(depart), sens)
  const nomPlace = (i: number) => repereCourt({ rang: rang.trim() || null, place: places[i] })

  const numeroter = async (e: React.FormEvent) => {
    e.preventDefault()
    if (envoi) return
    if (refus) {
      setErreur(refus)
      return
    }
    setEnvoi(true)
    setErreur(null)
    try {
      const res = await fetch("/api/arbres/reperes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ arbreIds: arbres.map((a) => a.id), rang: rang.trim(), placeDepart: Number(depart), sens }),
      })
      const lu = await res.json().catch(() => null)
      if (!res.ok) {
        setErreur(lu?.error || "Numérotation refusée. Réessayez.")
        return
      }
      const doublons = (lu.doublons ?? []) as { place: string; arbres: string[] }[]
      toast({
        title: `${lu.numerotes} arbres numérotés, de ${lu.premiere} à ${lu.derniere}`,
        description: doublons.length ? `Place partagée : ${doublons.map((d) => `${d.place} (${d.arbres.join(", ")})`).join(" ; ")}.` : undefined,
        variant: doublons.length ? "destructive" : "default",
      })
      onFait()
      onClose()
    } catch {
      setErreur("Numérotation impossible. Vérifiez votre connexion, puis réessayez.")
    } finally {
      setEnvoi(false)
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>Numéroter {arbres.length > 1 ? `${arbres.length} arbres` : "un arbre"}</DialogTitle>
        <DialogDescription>Les places suivent l’ordre de la liste. Un repère déjà donné à ces arbres est remplacé.</DialogDescription>
      </DialogHeader>
      <form onChange={() => setErreur(null)} onSubmit={numeroter} className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <Label htmlFor={`${id}-rang`}>Rang</Label>
            <Input id={`${id}-rang`} className="h-11" maxLength={RANG_MAX} value={rang} onChange={(e) => setRang(e.target.value)} placeholder="B" />
          </div>
          <div>
            <Label htmlFor={`${id}-place`}>Première place *</Label>
            <ChampNombre id={`${id}-place`} entier required min="1" className="h-11" value={depart} onChange={(e) => setDepart(e.target.value)} />
          </div>
        </div>
        <div>
          <Label htmlFor={`${id}-sens`}>Sens</Label>
          <SelectNatif id={`${id}-sens`} value={String(sens)} onChange={(e) => setSens(e.target.value === "-1" ? -1 : 1)}>
            <option value="1">En montant (1, 2, 3…)</option>
            <option value="-1">En descendant (12, 11, 10…)</option>
          </SelectNatif>
        </div>
        {places.length > 0 && (
          <p className="break-words rounded-md bg-papier px-3 py-2 text-sm">
            {arbres[0].nom} : {nomPlace(0)}
            {arbres.length > 1 && <><br />{arbres[arbres.length - 1].nom} : {nomPlace(arbres.length - 1)}</>}
          </p>
        )}
        {erreur && <p role="alert" className="text-sm text-destructive">{erreur}</p>}
        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" className="h-11" disabled={envoi} onClick={onClose}>Annuler</Button>
          <Button type="submit" className="h-11" disabled={envoi}>{envoi ? "Enregistrement…" : "Numéroter"}</Button>
        </DialogFooter>
      </form>
    </>
  )
}
