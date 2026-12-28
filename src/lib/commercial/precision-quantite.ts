/**
 * Précision d'une quantité facturée : quatre décimales, celles du PDF et de la
 * facture structurée (EN 16931). Une cinquième s'enregistrait, s'imprimait
 * arrondie (le total ne se retrouvait plus) et bloquait l'export (revue du
 * 2026-12-27).
 */
export const DECIMALES_QUANTITE = 4
export const REFUS_PRECISION_QUANTITE = 'Quantité : quatre décimales au plus'

/** Quantité à la précision d'une pièce. Une trace infime reste telle quelle : à zéro, la ligne n'aurait plus de prix. */
export const quantiteDePiece = (n: number) => Number(n.toFixed(DECIMALES_QUANTITE)) || n

/** La saisie tient dans cette précision. Illisible, elle est refusée par un autre contrôle. */
export const quantitePrecise = (n: number) => !Number.isFinite(n) || Number(n.toFixed(DECIMALES_QUANTITE)) === n
