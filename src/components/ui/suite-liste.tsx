import { Button } from "@/components/ui/button"
import { PAS_LISTE, PLAFOND_LISTE } from "@/lib/api/plafond-liste"

/**
 * Pied d'une liste que le serveur n'a pas envoyée en entier. Sans lui, une vente
 * de février disparaissait derrière les 500 plus récentes alors que le total la
 * comptait : introuvable, elle se ressaisissait (revue du 2026-12-27).
 */
export function SuiteListe({ affichees, total, nom, charge, onSuite }: {
  affichees: number
  total: number
  /** Nom pluriel des lignes : « ventes », « abattages »… */
  nom: string
  charge?: boolean
  onSuite: () => void
}) {
  if (total <= affichees) return null
  const auPlafond = affichees >= PLAFOND_LISTE
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-t px-4 py-3 text-sm">
      <p className="text-muted-foreground" aria-live="polite">
        {affichees.toLocaleString("fr-FR")} {nom} sur {total.toLocaleString("fr-FR")}, les plus récentes d’abord.
        {auPlafond ? " Choisissez un exercice pour voir les autres." : ""}
      </p>
      {!auPlafond && (
        <Button type="button" variant="outline" className="min-h-11 sm:min-h-9" disabled={charge} onClick={onSuite}>
          {charge ? "Lecture…" : `Afficher ${Math.min(PAS_LISTE, total - affichees).toLocaleString("fr-FR")} de plus`}
        </Button>
      )}
    </div>
  )
}
