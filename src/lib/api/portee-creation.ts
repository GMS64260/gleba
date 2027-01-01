/**
 * Portée opaque (geste, personne, ferme) sous laquelle l'écran garde la clé d'une création envoyée, le temps
 * d'en recevoir la réponse : ni identifiant ni quantité ne restent dans le navigateur. Servie par la lecture
 * de la liste, elle permet à une saisie dont la réponse s'est perdue d'être reconnue même après rechargement
 * (`garderSousPortee`, `src/lib/creation-cliente.ts`).
 */
import { createHash } from 'node:crypto'
import { ENTETE_PORTEES_CREATION, GESTES_PAR_ADRESSE, type AdresseAPortee } from '@/lib/creation-cliente'
import { getActeurId } from '@/lib/exploitation/garde-session'

/** L'avoir part à l'adresse des factures : sa portée est donnée à l'envoi, facture par facture. */
type Geste = (typeof GESTES_PAR_ADRESSE)[AdresseAPortee] | 'avoir'

export const porteeDeCreation = (geste: Geste, session: Parameters<typeof getActeurId>[0] & { user: { id: string } }): string =>
  createHash('sha256').update(JSON.stringify([geste, getActeurId(session), session.user.id])).digest('hex')

/**
 * Pose sur une lecture les portées des créations que ses écrans envoient ensuite. L'écran les relève sans
 * rien recopier (`ENTETE_PORTEES_CREATION`). N'inscrire dans `GESTES_PAR_ADRESSE` qu'une création dont la
 * réponse porte son identifiant (voir `creation-cliente.ts`) et dont la route sait dire si l'enregistrement
 * existe encore (`encoreLa`).
 */
export function avecPortees<R extends Response>(reponse: R, session: Parameters<typeof porteeDeCreation>[1], adresses: readonly AdresseAPortee[]): R {
  reponse.headers.set(ENTETE_PORTEES_CREATION, adresses.map((adresse) => `${adresse}=${porteeDeCreation(GESTES_PAR_ADRESSE[adresse], session)}`).join(';'))
  return reponse
}

