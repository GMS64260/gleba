/**
 * Portée opaque (geste, personne, ferme) sous laquelle l'écran garde la clé d'une création envoyée, le temps
 * d'en recevoir la réponse : ni identifiant ni quantité ne restent dans le navigateur. Servie par la lecture
 * de la liste, elle permet à une saisie dont la réponse s'est perdue d'être reconnue même après rechargement
 * (`garderSousPortee`, `src/lib/creation-cliente.ts`).
 */
import { createHash } from 'node:crypto'
import { getActeurId } from '@/lib/exploitation/garde-session'

export const porteeDeCreation = (geste: string, session: Parameters<typeof getActeurId>[0] & { user: { id: string } }): string =>
  createHash('sha256').update(JSON.stringify([geste, getActeurId(session), session.user.id])).digest('hex')
