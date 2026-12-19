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
