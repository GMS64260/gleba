"use client"

/** Bloquer un lot suspect, ou lever son blocage : une date, un motif, et le geste reste au journal. */

import * as React from "react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { useToast } from "@/hooks/use-toast"
import type { RefLot } from "@/lib/blocage/blocage"
import { todayLocalISO } from "@/lib/format-utils"

export type Geste = { genre: "bloquer"; lot: RefLot; derivable: boolean } | { genre: "lever"; blocageId: string; depuis: string; supprime?: boolean }

export function GesteBlocage({ geste, nom, onClose, onFait }: { geste: Geste; nom: string; onClose: () => void; onFait: () => void }) {
  const { toast } = useToast()
  const id = React.useId()
  const bloquer = geste.genre === "bloquer", supprime = geste.genre === "lever" && geste.supprime === true
  const [date, setDate] = React.useState(() => todayLocalISO())
  const [motif, setMotif] = React.useState("")
  const [avecDerives, setAvecDerives] = React.useState(true)
  const [erreur, setErreur] = React.useState<string | null>(null)
  const [envoi, setEnvoi] = React.useState(false)
  const enCours = React.useRef(false)

  const enregistrer = async (ev: React.FormEvent) => {
    ev.preventDefault()
    if (enCours.current) return
    if (motif.trim().length < 3) return setErreur(bloquer ? "Indiquez ce qui rend ce lot suspect." : supprime ? "Indiquez pourquoi ce blocage n’a plus lieu d’être." : "Indiquez pourquoi le lot peut repartir.")
    enCours.current = true
    setEnvoi(true)
    setErreur(null)
    try {
      const res = await fetch(geste.genre === "bloquer" ? "/api/tracabilite/blocages" : `/api/tracabilite/blocages/${geste.blocageId}`, {
        method: geste.genre === "bloquer" ? "POST" : "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ date, motif, ...(geste.genre === "bloquer" && { ...geste.lot, avecDerives: geste.derivable && avecDerives }) }),
      })
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error || "L’enregistrement a été refusé.")
      const reduites: unknown = (await res.json().catch(() => null))?.caissesReduites
      // Commande réduite, ou livrée en partie, pendant le blocage : sa caisse ne reprend que ce qu'il reste à livrer.
      toast(Array.isArray(reduites) && reduites.length
        ? { title: "Blocage levé, caisses à revoir", description: `${nom}. ${reduites.join(", ")} : la commande en demande moins qu’avant le blocage, la caisse ne garde que ce qu’il reste à livrer. Vérifiez-la dans « Préparer les livraisons ».`, duration: 20_000 }
        : { title: bloquer ? "Lot bloqué" : "Blocage levé", description: nom })
      onFait()
      onClose()
    } catch (err) {
      setErreur(err instanceof TypeError ? "Pas de connexion. Votre saisie est toujours là, réessayez." : err instanceof Error ? err.message : "L’enregistrement a été refusé.")
    } finally {
      enCours.current = false
      setEnvoi(false)
    }
  }

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !enCours.current) onClose() }}>
      <DialogContent className="max-w-md">
        <form onChange={() => setErreur(null)} onSubmit={enregistrer} className="space-y-4">
          <DialogHeader>
            <DialogTitle>{bloquer ? "Bloquer ce lot" : supprime ? "Clore ce blocage" : "Lever le blocage"}</DialogTitle>
            <DialogDescription>
              {bloquer
                ? "Il sort de la boutique, de la caisse, des bons et des factures. Il reste en stock : ce n’est ni une perte ni une destruction. Aucun client n’est prévenu par Gleba."
                : supprime ? "Ce lot n’existe plus dans Gleba. Son blocage passe dans les blocages levés, avec sa date et son motif."
                  : "Le lot redevient disponible à la vente. Les ventes déjà faites et le journal ne changent pas."}
            </DialogDescription>
          </DialogHeader>
          <p className="text-sm font-medium">{nom}</p>
          <div className="w-44"><Label htmlFor={`${id}-date`}>Date *</Label><Input id={`${id}-date`} type="date" required min={geste.genre === "lever" ? geste.depuis : undefined} max={todayLocalISO()} value={date} onChange={(e) => setDate(e.target.value)} /></div>
          <div><Label htmlFor={`${id}-motif`}>{bloquer ? "Ce qui rend ce lot suspect *" : supprime ? "Motif *" : "Pourquoi il peut repartir *"}</Label><Textarea id={`${id}-motif`} required rows={3} maxLength={500} value={motif} onChange={(e) => setMotif(e.target.value)} /></div>
          {geste.genre === "bloquer" && geste.derivable && (
            <label className="flex min-h-11 items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={avecDerives} onChange={(e) => setAvecDerives(e.target.checked)} />Bloquer aussi les produits fabriqués avec ce lot</label>
          )}
          {erreur && <p role="alert" className="text-sm text-destructive">{erreur}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={envoi}>Annuler</Button>
            <Button type="submit" variant={bloquer ? "destructive" : "default"} disabled={envoi}>{envoi ? "Enregistrement…" : bloquer ? "Bloquer le lot" : supprime ? "Clore le blocage" : "Lever le blocage"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
