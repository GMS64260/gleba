/**
 * Une suppression porte sur la fiche que la question montrait.
 *
 * Fiche du 2027-01-01 : le téléphone demandait « supprimer ces 2,5 kg de foin ? », le bureau corrigeait à
 * 6,5 kg, et la réponse effaçait les 6,5 kg en les remettant en stock. L'écran joint l'empreinte de la fiche
 * affichée (`avecEtatVu`, `vueVersion`), la route la compare à la fiche relue sous son verrou. Sans
 * empreinte (assistant, script, onglet ouvert avant la mise en service), comme avant.
 */
import { NextResponse } from 'next/server'
import { CODE_FICHE_CHANGEE, etatVuPerime, messageFicheChangee, vueVersion } from './etat-vu'

/** La fiche n'est plus celle que la question montrait : à lever dans la transaction, avant toute écriture. */
export class FicheChangee extends Error {
  constructor(sujet: string, fait: 'supprimé' | 'annulé' = 'supprimé') {
    super(messageFicheChangee(sujet, fait))
  }
  reponse(): NextResponse {
    return NextResponse.json({ error: this.message, code: CODE_FICHE_CHANGEE }, { status: 409 })
  }
}

/** À appeler sous le verrou de la fiche, avec son empreinte relue. */
export function exigerVue(request: { url: string }, actuelle: string, sujet: string, fait?: 'supprimé' | 'annulé'): void {
  if (etatVuPerime(request, actuelle)) throw new FicheChangee(sujet, fait)
}

/** Le même contrôle quand la version suffit à dire que la fiche a changé. */
export const exigerFicheVue = (request: { url: string }, fiche: { version: number }, sujet: string, fait?: 'supprimé' | 'annulé'): void =>
  exigerVue(request, vueVersion(fiche), sujet, fait)
