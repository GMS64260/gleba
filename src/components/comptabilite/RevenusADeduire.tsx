import { formatMontantDevise } from '@/lib/format-utils'
import type { TotalDevise } from '@/lib/comptabilite/totaux-devise'

export type CategorieADeduire = { categorie: string; montantParDevise: TotalDevise[] }

/**
 * Catégories négatives de l'exercice (avoir ou annulation sur une vente d'une
 * année passée) : un camembert ne les dessine pas, alors que le total des
 * revenus les déduit.
 */
export function RevenusADeduire({ categories }: { categories?: CategorieADeduire[] }) {
  if (!categories?.length) return null
  return (
    <p className="mt-3 text-xs text-muted-foreground">
      À déduire (avoirs et annulations) :{' '}
      {categories.map((c) => `${c.categorie} ${c.montantParDevise
        .map((t) => (t.monnaie ? formatMontantDevise(t.total, t.monnaie) : 'montant en devise inconnue')).join(' et ')}`).join(' ; ')}.
    </p>
  )
}
