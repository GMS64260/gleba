import { Badge } from "@/components/ui/badge"
import type { VarieteRecherchable } from "@/lib/especes/recherche-varietes"

/** Dit pourquoi « marmande » a trouvé la tomate : la variété qui a répondu à la recherche. */
export function MentionVariete({ variete }: { variete: VarieteRecherchable | null | undefined }) {
  if (!variete) return null
  return (
    <Badge variant="outline" className="text-xs font-normal">
      variété : {variete.nom ?? variete.id}
    </Badge>
  )
}
