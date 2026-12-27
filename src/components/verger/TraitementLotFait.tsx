"use client"

/**
 * Traitement prévu sur un lot d'arbres, que l'on vient de faire. Opérations n'a
 * ni n° d'AMM ni surface : coché ici, il resterait incomplet au registre. Le
 * formulaire du registre s'ouvre avec ce qui était prévu et solde la tâche.
 */

import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { cibleDe, type LigneCiblee } from "@/lib/verger/cible"

export function TraitementLotFait<O extends LigneCiblee & { cout: number | null }>({ operation, formatMontant, onFermer, onRegistre, onCocher }: {
  operation: O | null
  formatMontant: (montant: number) => string
  onFermer: () => void
  onRegistre: (operation: O) => void
  onCocher: (operation: O) => void
}) {
  return (
    <Dialog open={operation !== null} onOpenChange={(o) => { if (!o) onFermer() }}>
      <DialogContent>
        {operation && (
          <>
            <DialogHeader>
              <DialogTitle>Traitement fait sur « {cibleDe(operation).nom} »</DialogTitle>
              <DialogDescription>
                Le registre phytosanitaire demande aussi le n° d’AMM, la surface et la météo. Son formulaire s’ouvre avec ce qui était prévu ; une fois enregistré, ce travail sort des tâches.
              </DialogDescription>
            </DialogHeader>
            {(operation.cout ?? 0) > 0 && (
              <p className="text-sm text-muted-foreground">
                Le coût prévu, {formatMontant(operation.cout!)}, n’y est pas repris : s’il est dû, notez-le dans vos dépenses.
              </p>
            )}
            <DialogFooter className="gap-2">
              <Button type="button" variant="outline" className="h-auto min-h-11 whitespace-normal" onClick={() => onCocher(operation)}>Cocher sans ces mentions</Button>
              <Button type="button" className="h-auto min-h-11 whitespace-normal" onClick={() => onRegistre(operation)}>Remplir le registre</Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
