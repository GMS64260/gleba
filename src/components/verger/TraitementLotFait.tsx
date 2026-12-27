"use client"

/**
 * Traitement prévu sur un lot d'arbres, que l'on vient de faire. Opérations n'a
 * ni n° d'AMM ni surface : coché tel quel, il resterait incomplet au registre. Le
 * formulaire du registre s'ouvre avec ce qui était prévu et remplace la tâche.
 * Opérations, les listes du calendrier et sa grille passent toutes par ici.
 */

import * as React from "react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { confirmerAvantEcheance } from "@/components/verger/confirmer-echeance"
import { useDevise } from "@/hooks/use-devise"
import { updateDashboardSearchParams } from "@/lib/dashboard-navigation"
import { formatMontantDevise, todayLocalISO } from "@/lib/format-utils"
import { cibleDe, type LigneCiblee } from "@/lib/verger/cible"
import { requeteNoterSurLot } from "@/lib/verger/noter-sur-lot"
import { traitementPourRegistre } from "@/lib/verger/planifier-traitement"

type OperationPrevue = LigneCiblee & Parameters<typeof traitementPourRegistre>[0] & Parameters<typeof confirmerAvantEcheance>[0][number] & {
  id: number; type: string; fait: boolean; lotArbresId?: number | null; cout?: number | null
}

export const estTraitementDeLotPrevu = (op: { type: string; fait: boolean; lotArbresId?: number | null }) =>
  !op.fait && op.type === "traitement" && op.lotArbresId != null

/** `demander` ouvre la question ; `onCocher` coche la tâche telle quelle, si c'est le choix fait. */
export function useTraitementLotFait<O extends OperationPrevue>(onCocher: (operation: O) => void): { demander: (operation: O) => void; dialogue: React.ReactNode } {
  const [operation, setOperation] = React.useState<O | null>(null)
  const remplirRegistre = async (op: O) => {
    setOperation(null)
    // Sans le coût : par ce chemin, il ne devient pas une dépense.
    if (op.lotArbresId == null || !(await confirmerAvantEcheance([{ ...op, cout: null }]))) return
    updateDashboardSearchParams(requeteNoterSurLot(window.location.search, "sante", op.lotArbresId, traitementPourRegistre(op, todayLocalISO())), "push")
  }
  return {
    demander: setOperation,
    dialogue: (
      <Dialog open={operation !== null} onOpenChange={(o) => { if (!o) setOperation(null) }}>
        <DialogContent>
          {operation && (
            <>
              <DialogHeader>
                <DialogTitle>Traitement fait sur « {cibleDe(operation).nom} »</DialogTitle>
                <DialogDescription>
                  Le registre phytosanitaire demande aussi le n° d’AMM, la surface et la météo. Son formulaire s’ouvre avec ce qui était prévu ; une fois enregistré, il remplace cette tâche.
                </DialogDescription>
              </DialogHeader>
              {(operation.cout ?? 0) > 0 && <CoutNonRepris cout={operation.cout!} />}
              <DialogFooter className="gap-2">
                <Button type="button" variant="outline" className="h-auto min-h-11 whitespace-normal" onClick={() => { setOperation(null); onCocher(operation) }}>Cocher sans ces mentions</Button>
                <Button type="button" className="h-auto min-h-11 whitespace-normal" onClick={() => void remplirRegistre(operation)}>Remplir le registre</Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    ),
  }
}

function CoutNonRepris({ cout }: { cout: number }) {
  const devise = useDevise()
  return (
    <p className="text-sm text-muted-foreground">
      Le coût prévu{devise ? `, ${formatMontantDevise(cout, devise)},` : ""} n’y est pas repris : s’il est dû, notez-le dans vos dépenses.
    </p>
  )
}
