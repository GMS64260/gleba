import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { POSTES_COUT, type CoutsParPoste } from "@/lib/comptabilite/postes-couts"

/**
 * « Répartition des coûts » : un poste par nature de coût, dont la somme est le
 * total de l'écran (FB-4JHEVT). Des barres et leurs montants plutôt qu'un
 * disque : sept parts s'y confondent, et leurs montants restaient cachés dans
 * une infobulle.
 */
export function RepartitionCouts({ totaux, formatMontant }: {
  totaux: Partial<CoutsParPoste> & { coutTotal: number }
  formatMontant: (montant: number) => string
}) {
  const postes = POSTES_COUT
    .map((p) => ({ ...p, montant: totaux[p.cle] ?? 0 }))
    .filter((p) => p.montant !== 0)
    .sort((a, b) => b.montant - a.montant)
  const pourcent = (montant: number) => (totaux.coutTotal > 0 ? (montant / totaux.coutTotal) * 100 : 0)

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Répartition des coûts</CardTitle>
        <CardDescription>Verger et élevage comptent tous leurs coûts, travail compris.</CardDescription>
      </CardHeader>
      <CardContent>
        {postes.length > 0 ? (
          <>
            <ul className="space-y-3">
              {postes.map((p) => {
                const part = pourcent(p.montant)
                return (
                  <li key={p.cle} className="text-sm">
                    <div className="flex items-baseline justify-between gap-3">
                      <span>{p.libelle}</span>
                      <span className="whitespace-nowrap tabular-nums">
                        <span className="font-medium">{formatMontant(p.montant)}</span>
                        <span className="ml-2 inline-block w-12 text-right text-xs text-muted-foreground">
                          {part.toLocaleString("fr-FR", { maximumFractionDigits: Math.abs(part) < 1 ? 1 : 0 })} %
                        </span>
                      </span>
                    </div>
                    <div aria-hidden="true" className="mt-1 h-2 bg-teal-50">
                      <div className="h-2 min-w-0.5 rounded-r bg-teal-600" style={{ width: `${Math.min(100, Math.max(0, part))}%` }} />
                    </div>
                  </li>
                )
              })}
            </ul>
            <p className="mt-4 flex items-baseline justify-between gap-3 border-t pt-3 text-sm font-semibold">
              <span>Total</span>
              <span className="pr-14 tabular-nums">{formatMontant(totaux.coutTotal)}</span>
            </p>
          </>
        ) : (
          <p className="py-12 text-center text-muted-foreground">Aucun coût enregistré</p>
        )}
      </CardContent>
    </Card>
  )
}
