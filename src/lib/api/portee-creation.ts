/**
 * Portée opaque (geste, personne, ferme) sous laquelle l'écran garde la clé d'une création envoyée, le temps
 * d'en recevoir la réponse : ni identifiant ni quantité ne restent dans le navigateur. Servie par la lecture
 * de la liste, elle permet à une saisie dont la réponse s'est perdue d'être reconnue même après rechargement
 * (`garderSousPortee`, `src/lib/creation-cliente.ts`).
 */
import { createHash } from 'node:crypto'
import { ENTETE_PORTEES_CREATION } from '@/lib/creation-cliente'
import { getActeurId } from '@/lib/exploitation/garde-session'

export const porteeDeCreation = (geste: string, session: Parameters<typeof getActeurId>[0] & { user: { id: string } }): string =>
  createHash('sha256').update(JSON.stringify([geste, getActeurId(session), session.user.id])).digest('hex')

/**
 * Pose sur une lecture les portées des créations que ses écrans envoient ensuite (`adresses` : adresse de
 * création → geste). L'écran les relève sans rien recopier (`ENTETE_PORTEES_CREATION`). À ne poser que pour
 * une création dont la réponse porte son identifiant (voir `creation-cliente.ts`) et dont la route sait dire
 * si l'enregistrement existe encore (`encoreLa`).
 */
export function avecPortees<R extends Response>(reponse: R, session: Parameters<typeof porteeDeCreation>[1], adresses: Record<string, string>): R {
  reponse.headers.set(ENTETE_PORTEES_CREATION, Object.entries(adresses).map(([adresse, geste]) => `${adresse}=${porteeDeCreation(geste, session)}`).join(';'))
  return reponse
}

