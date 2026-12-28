"use client"

/** Tâche « Récolte » cochée : le travail est noté, le poids reste à saisir, à relier ou à laisser. */

import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { RecoltesDuTravail, type TravailDeRecolte } from "@/components/verger/RecoltesDuTravail"
import { cibleDe, type LigneCiblee } from "@/lib/verger/cible"

export function ApresRecolteDialog({ operation, onClose, onChange }: {
  operation: (TravailDeRecolte & LigneCiblee) | null
  onClose: () => void
  onChange?: (recoltes: { id: number; quantite: number }[]) => void
}) {
  return (
    <Dialog open={operation !== null} onOpenChange={(ouvert) => !ouvert && onClose()}>
      <DialogContent className="max-w-md">
        {operation && (
          <>
            <DialogHeader>
              <DialogTitle>Travail de récolte noté</DialogTitle>
              <DialogDescription>
                {cibleDe(operation).libelle}. Rien n’est entré en stock : saisissez le poids, reliez une récolte déjà notée, ou gardez le travail seul.
              </DialogDescription>
            </DialogHeader>
            <RecoltesDuTravail key={operation.id} operation={operation} onChange={onChange} />
            <DialogFooter>
              <Button type="button" variant="outline" className="h-11" onClick={onClose}>Travail seul, ou terminé</Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
