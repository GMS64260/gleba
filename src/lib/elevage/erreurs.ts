/** Refus métier : une transaction le propage pour annuler toutes ses écritures. */
export class ErreurElevage extends Error {
  constructor(message: string, readonly status = 409, readonly code?: string, readonly details?: unknown) {
    super(message)
    this.name = 'ErreurElevage'
  }
}

/** Vente réglée puis remboursée en entier : l'écran demande si l'animal, ou la marchandise, est revenu. */
export const CODE_RETOUR_A_CONFIRMER = 'RETOUR_A_CONFIRMER'
