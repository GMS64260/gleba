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
/** Bon établi avant un changement de TVA (régime de la ferme, exonération du client) : facturé aux montants recalculés. */
export const CODE_FISCALITE_CHANGEE = 'FISCALITE_CHANGEE'
/** Lot mis de côté pour la commande d'un autre client, que ce bon ou cette facture entame : `confirmerMisDeCote`. */
export const CODE_STOCK_MIS_DE_COTE = 'STOCK_MIS_DE_COTE'
/**
 * Commande payée, servie sur un lot bloqué depuis : `confirmerLotRemplace`
 * rend ce lot au stock et la sert sur un autre.
 */
export const CODE_LOT_BLOQUE_A_REMPLACER = 'LOT_BLOQUE_A_REMPLACER'
