/**
 * Alerte « plus de lait sorti que collecté » : constantes partagées entre
 * l'API (`bilan-lait.ts`) et les formulaires, sans dépendance serveur.
 */

/** Code de la réponse 422 qu'un formulaire peut confirmer. */
export const CODE_LAIT_INDISPONIBLE = 'LAIT_INDISPONIBLE'

/**
 * Code de la réponse 422 d'une vente de fromage dont le lot contient du lait
 * écarté (temps d'attente d'un soin enregistré après la fabrication, ou
 * écartement manuel). Confirmable, comme `LAIT_INDISPONIBLE`.
 */
export const CODE_FROMAGE_LAIT_ECARTE = 'FROMAGE_LAIT_ECARTE'

/**
 * Code de la réponse 409 d'une sortie de fromage dont la date limite de
 * consommation est dépassée : la vente est refusée, sans confirmation.
 */
export const CODE_FROMAGE_DLC_DEPASSEE = 'FROMAGE_DLC_DEPASSEE'

/**
 * Code de la réponse 422 d'une livraison de commande quand l'estimation des
 * pièces ENTIÈRES d'un lot sorti en partie au poids ne suffit plus, alors que
 * le compte de pièces suffit. Confirmable : l'éleveur a la pièce en main.
 */
export const CODE_FROMAGE_PIECES_ENTIERES = 'FROMAGE_PIECES_ENTIERES'

/**
 * Code de la réponse 422 d'un bon de livraison ou d'une facture qui prendrait
 * un stock promis à des commandes en cours de la boutique (`stock-promis.ts`).
 * Confirmable : l'éleveur décide qui servir.
 */
export const CODE_STOCK_PROMIS_BOUTIQUE = 'STOCK_PROMIS_BOUTIQUE'
/** Bon de livraison qui livre moins que la commande du client qu'il va clore (revue du 2026-12-27). */
export const CODE_COMMANDE_PARTIELLE = 'COMMANDE_PARTIELLE'
/** Bon établi avant un changement de TVA (régime de la ferme, exonération du client) : facturé aux montants recalculés. */
export const CODE_FISCALITE_CHANGEE = 'FISCALITE_CHANGEE'
