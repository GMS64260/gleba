/**
 * « Fait » coché avant la date prévue : une greffe planifiée pour mars, touchée
 * du doigt en décembre, devenait réalisée le jour même, dépense comprise. La
 * liste, le calendrier et la validation groupée posent la même question que le
 * formulaire (fiche du 2026-12-27).
 */
import { confirmDialog } from "@/lib/global-dialog"
import { prevuePlusTard, type OperationArbreStatutInput } from "@/lib/operation-arbre-statut"
import { jourCivilStocke } from "@/lib/jour-civil"

type OperationAValider = OperationArbreStatutInput & { cout?: number | null }

const jourLisible = (date: Date | string | null | undefined) => {
  const jour = date ? jourCivilStocke(date) : null
  return jour ? new Date(`${jour}T00:00:00`).toLocaleDateString("fr-FR") : ""
}

/** `true` : rien à demander, ou l'utilisateur confirme que c'est fait. */
export async function confirmerAvantEcheance(operations: readonly OperationAValider[]): Promise<boolean> {
  const plusTard = operations.filter((o) => prevuePlusTard(o))
  if (plusTard.length === 0) return true
  const quoi = operations.length === 1
    ? `Cette opération est prévue le ${jourLisible(plusTard[0].datePrevue)}.`
    : `${plusTard.length} des ${operations.length} opérations ${plusTard.length > 1 ? "sont prévues" : "est prévue"} plus tard.`
  const plusieurs = operations.length > 1
  const depense = plusTard.some((o) => (o.cout ?? 0) > 0) ? " Le coût prévu deviendra une dépense." : ""
  return confirmDialog(`${quoi} ${plusieurs ? "Elles seront notées comme faites" : "Elle sera notée comme faite"} aujourd’hui.${depense}`, {
    title: `${plusieurs ? "Déjà faites" : "Déjà faite"}, avant la date prévue\u00a0?`,
    confirmLabel: plusieurs ? "Oui, elles sont faites" : "Oui, elle est faite",
    variant: "warning",
  })
}
