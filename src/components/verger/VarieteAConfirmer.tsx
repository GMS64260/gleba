import { Button } from "@/components/ui/button"

/** L'espèce vient de changer : la variété choisie avant est à garder ou à retirer. */
export function VarieteAConfirmer({ variete, choisiePour, espece, onGarder, onRetirer }: {
  variete: string
  choisiePour: string
  espece: string
  onGarder: () => void
  onRetirer: () => void
}) {
  return (
    <div role="status" className="mt-1.5 rounded-md border border-amber-200 bg-amber-50 p-2 text-xs text-amber-900">
      <p>« {variete} » a été choisie pour {choisiePour}. La garder pour {espece} ?</p>
      <div className="mt-1.5 flex flex-wrap gap-2">
        <Button type="button" size="sm" variant="outline" className="min-h-9 bg-white" onClick={onRetirer}>Retirer</Button>
        <Button type="button" size="sm" variant="outline" className="min-h-9 bg-white" onClick={onGarder}>Garder</Button>
      </div>
    </div>
  )
}
