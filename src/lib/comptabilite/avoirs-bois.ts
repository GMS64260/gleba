/**
 * Part d'un avoir qui corrige une vente de bois facturée.
 *
 * Une vente de bois facturée n'a plus de miroir comptable : sa correction
 * passe par un avoir. Le total et le module Verger le déduisaient, pas la
 * part « Bois » du graphique par catégorie (signalement FB-8Y5FFX).
 *
 * Règle, la même que le suivi commercial du verger : les lignes de l'avoir
 * liées à du bois comptent toujours ; les lignes libres, ou un avoir sans
 * ligne, ne comptent que si la facture d'origine ne porte que du bois (sinon
 * rien ne dit quelle vente elles corrigent).
 */
export interface AvoirSurBois {
  totalTTC: number
  lignes: ReadonlyArray<{ montantTTC: number; articleStockType: string | null }>
  /** La facture d'origine ne porte que des ventes de bois. */
  origineToutBois: boolean
}

/** Ventes directes du verger corrigées par avoir : le bois et les fruits. */
export type NatureVenteVerger = 'bois' | 'fruit'

/**
 * Même règle pour les fruits (revue du 2026-12-31 : la carte « Vendu / livré »
 * gardait 105,50 € après deux avoirs qui ramenaient la facture à zéro).
 * `origineToutBois` se lit alors « la facture d'origine ne porte que cette nature ».
 */
export function montantBoisAvoir(avoir: AvoirSurBois, nature: NatureVenteVerger = 'bois'): number {
  const somme = (lignes: AvoirSurBois['lignes']) => lignes.reduce((s, l) => s + (Number(l.montantTTC) || 0), 0)
  const liees = somme(avoir.lignes.filter((l) => l.articleStockType === nature))
  if (!avoir.origineToutBois) return liees
  if (avoir.lignes.length === 0) return Number(avoir.totalTTC) || 0
  return liees + somme(avoir.lignes.filter((l) => !l.articleStockType))
}

/**
 * Avoirs répartis entre les lots d'une même facture, au prorata de leur prix
 * de vente (au premier lot si aucun n'a de prix). Rend le montant à déduire par lot.
 */
export function repartirAvoirsParLot(
  avoirs: ReadonlyArray<{ factureOrigineId: number | null; montant: number }>,
  lots: ReadonlyArray<{ id: number; factureId: number | null; montant: number }>,
): Map<number, number> {
  const parLot = new Map<number, number>()
  for (const avoir of avoirs) {
    const concernes = lots.filter((l) => l.factureId != null && l.factureId === avoir.factureOrigineId)
    const total = concernes.reduce((s, l) => s + (l.montant || 0), 0)
    concernes.forEach((l, i) => {
      const part = total > 0 ? avoir.montant * (l.montant || 0) / total : i === 0 ? avoir.montant : 0
      parLot.set(l.id, (parLot.get(l.id) ?? 0) + part)
    })
  }
  return parLot
}
