/** Ces flux déplacent la trésorerie et ne règlent pas une pièce commerciale. */
export const FAMILLES_VIREMENT: readonly string[] = [
  'payout',
  'payout_cancel',
  'payout_failure',
  'transfer',
  'transfer_cancel',
  'especes',
]
/** Dépôt ou retrait d'espèces : la banque et la caisse bougent, aucune vente ni dépense n'est créée. */
export const FAMILLE_ESPECES = 'especes'
export function estFamilleVirement(famille: string): boolean {
  return FAMILLES_VIREMENT.includes(famille)
}
