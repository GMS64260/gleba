/**
 * Lot corrigé pendant qu'une fenêtre de vente ou de sortie restait ouverte.
 *
 * Fiche du 2027-01-01 : « Radis - 2,5 kg » affiché sur le téléphone, le lot
 * rattaché aux poireaux au bureau, et la confirmation vendait les poireaux au
 * prix des radis. À poids égal, la quantité ne dit rien : l'écran joint la
 * version de la fiche qu'il montre (`versionLue`), la route la compare sous
 * verrou. Changée, rien n'est écrit, et le refus nomme le lot du moment.
 */
export const CODE_LOT_CHANGE = 'LOT_CHANGE'

const SUITES = {
  vendu: 'Rien n’est vendu. Vérifiez le lot, son prix et la quantité',
  sorti: 'Rien n’est sorti du stock. Vérifiez le lot et la quantité',
  transforme: 'Rien n’est transformé. Vérifiez les fruits utilisés et le produit obtenu',
} as const

/** Ce que le lot est devenu, et ce qui reste à faire. */
export const messageLotChange = (lot: string, fait: keyof typeof SUITES) =>
  `Ce lot a été corrigé depuis l’ouverture de cette fenêtre : c’est maintenant ${lot}. ${SUITES[fait]}, puis validez à nouveau.`
