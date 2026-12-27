"use client"

/**
 * Correction du coût d'une opération depuis sa ligne (FB-0U5AW9) : la dépense
 * liée suit, sans saisir une seconde opération au coût négatif.
 */

import * as React from "react"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { ChampNombre } from "@/components/ui/champ-decimal"
import { useToast } from "@/hooks/use-toast"
import { AIDE_COUT_TRAVAIL } from "@/lib/interventions/couts"
import { libelleOperationArbre } from "@/lib/verger/operation-label"
import { lireCoutOperation } from "@/lib/verger/cout-operation"
import { cibleDe, type LigneCiblee } from "@/lib/verger/cible"

interface Props {
  /** Opération à corriger ; `null` ferme la fenêtre. */
  operation: { id: number; type: string; cout: number | null } & LigneCiblee | null
  symbole: string
  onClose: () => void
  onSaved: (maj: { id: number; cout: number | null }) => void
}

export function CoutOperationDialog({ operation, symbole, onClose, onSaved }: Props) {
  const { toast } = useToast()
  const [cout, setCout] = React.useState("")
  const [envoi, setEnvoi] = React.useState(false)
  const [erreur, setErreur] = React.useState<string | null>(null)
  // Fenêtre sans déclencheur : au clavier, la place revient au bouton de la ligne.
  const origine = React.useRef<HTMLElement | null>(null)

  React.useEffect(() => {
    setCout(operation?.cout != null ? String(operation.cout) : "")
    setErreur(null)
  }, [operation])

  // Un traitement est un achat ; toute autre opération est du travail.
  const travail = operation !== null && operation.type !== "traitement"

  const enregistrer = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!operation || envoi) return
    const lecture = lireCoutOperation(cout)
    if ("refus" in lecture) {
      setErreur(lecture.refus)
      return
    }
    setEnvoi(true)
    setErreur(null)
    try {
      const res = await fetch(`/api/arbres/operations/${operation.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cout: lecture.cout }),
      })
      const detail = await res.json().catch(() => null)
      if (!res.ok) {
        setErreur(detail?.error || "Enregistrement refusé")
        return
      }
      onSaved({ id: operation.id, cout: lecture.cout ?? null })
      toast({ title: "Coût enregistré" })
      onClose()
    } catch {
      setErreur("Enregistrement impossible, réessayez.")
    } finally {
      setEnvoi(false)
    }
  }

  return (
    <Dialog open={operation !== null} onOpenChange={(ouvert) => !ouvert && onClose()}>
      <DialogContent
        className="max-w-md"
        onOpenAutoFocus={() => { origine.current = document.activeElement as HTMLElement | null }}
        onCloseAutoFocus={(e) => { e.preventDefault(); origine.current?.focus() }}
      >
        <DialogHeader>
          <DialogTitle>Coût de l’opération</DialogTitle>
          <DialogDescription>
            {operation ? `${libelleOperationArbre(operation.type)}, ${cibleDe(operation).libelle} : ` : ""}
            la dépense liée en comptabilité suit ce montant.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={enregistrer} noValidate className="space-y-4">
          <div>
            <Label htmlFor="cout-operation">Coût ({symbole})</Label>
            <ChampNombre
              id="cout-operation"
              className="h-11"
              step="0.01"
              min="0"
              value={cout}
              onChange={(e) => setCout(e.target.value)}
              aria-describedby={[erreur && "cout-operation-erreur", travail && "cout-operation-aide"].filter(Boolean).join(" ") || undefined}
            />
            {travail && <p id="cout-operation-aide" className="mt-1.5 text-xs text-muted-foreground">{AIDE_COUT_TRAVAIL}</p>}
          </div>
          {erreur && <p id="cout-operation-erreur" role="alert" className="text-sm text-destructive">{erreur}</p>}
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" className="h-11" onClick={onClose} disabled={envoi}>
              Annuler
            </Button>
            <Button type="submit" className="h-11" disabled={envoi}>
              Enregistrer
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
