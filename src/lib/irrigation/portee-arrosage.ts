import { createHash } from 'node:crypto'

/**
 * Portée opaque (personne, ferme, planche) sous laquelle l'écran garde la clé
 * d'un arrosage envoyé avec ses litres, le temps d'en recevoir la réponse : ni
 * identifiant ni quantité ne restent dans le navigateur. Réponse perdue, page
 * rechargée, mêmes 50 L ressaisis : la clé retrouvée fait reconnaître le
 * premier envoi (fiche du 2026-12-31).
 *
 * Par planche, comme la quantité (« une quantité se note planche par planche ») :
 * ressaisie sur la ligne d'une autre culture de la même planche, ou depuis
 * Tâches plutôt qu'Irriguer, la même eau n'est pas comptée deux fois.
 * `cle` : `planche:<id>`, ou `culture:<id>` sans planche (`ArrosageDuJour.cle`).
 */
export const porteeArrosage = (acteurId: string, userId: string, cle: string): string =>
  createHash('sha256').update(JSON.stringify(['arrosage', acteurId, userId, cle])).digest('hex')

export const clePlancheArrosee = (plancheId: string | null | undefined, cultureId: number): string =>
  plancheId ? `planche:${plancheId}` : `culture:${cultureId}`
