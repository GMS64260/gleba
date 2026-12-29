import { arrondiEuros, prixUnitaireDuMontant } from '@/lib/comptabilite/arrondi'

/** Même montant effectif pour le miroir, les listes, les marges, la TVA et le FEC. */
export function montantVenteFruit(lot: { prixTotal?: number | null; prixKg?: number | null; quantite: number }) {
  const montant = lot.prixTotal ?? lot.quantite * (lot.prixKg ?? 0)
  return Number.isFinite(montant) && montant >= 0 ? arrondiEuros(montant) : 0
}

/**
 * Tarif au kilo à garder avec un total : le tarif connu s'il donne ce total au
 * centime (1,51 €/kg reste 1,51 pour 3,78 €, FB-3G3DKR), sinon celui du total.
 */
export function tarifVenteFruit(quantite: number, total: number, tarif: number | null | undefined, devise: string | null = 'EUR') {
  return prixUnitaireDuMontant(quantite, total, tarif, devise)
}

export function periodeVenteVerger(debut: Date, fin: Date) {
  const periode = { gte: debut, lte: fin }
  return { OR: [{ dateVente: periode }, { dateVente: null, date: periode }] }
}
