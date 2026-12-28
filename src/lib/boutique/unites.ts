/** Règle commune au panier public et à la validation des commandes. */
export function uniteEntiereBoutique(unite: string): boolean {
  return ['pièce', 'piece', 'tige', 'botte', 'barquette', 'bocal', 'panier', 'douzaine', 'boîte', 'boite'].includes(unite.trim().toLowerCase())
}

/** Ce qu'un client peut acheter dans ce stock : un demi-bocal n'en fait aucun. */
export function quantiteVendableBoutique(stock: number, unite: string): number {
  return uniteEntiereBoutique(unite) ? Math.floor(stock + 1e-9) : stock
}

/** Motif de refus d'un stock compté dans une unité indivisible, sinon `null`. */
export function motifFractionBoutique(stock: number | null, unite: string): string | null {
  return stock !== null && uniteEntiereBoutique(unite) && !Number.isInteger(stock)
    ? `Stock : « ${unite} » se compte en unités entières. Renseignez un nombre entier.` : null
}
