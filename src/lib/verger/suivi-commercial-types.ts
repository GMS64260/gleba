/** Marché dont la clôture a sorti un lot (don, perte, usage, transformation). */
export interface MarcheDeCloture { nom: string; href: string }

export interface VenteCommercialeVerger {
  cle: string
  date: string
  quantiteLivree: number
  quantiteRetournee: number
  quantiteNette: number
  unite: string
  devise: string
  montantLivre: number
  /** Null si un avoir ne peut pas être attribué à ce lot sans supposition. */
  revenuTTC: number | null
  montantAvoirs: number
  documents: Array<{ id: string; numero: string }>
  facture: { id: number; numero: string; statut: string } | null
  /** Commande de la boutique en ligne servie sur ce lot : ni bon ni facture commerciale. */
  boutique?: { numero: string }
  /** Ticket de la caisse de marché : sa recette est déjà en comptabilité, elle n'est que lue ici. */
  caisse?: { ticket: string; marche: string; href: string }
  clientNom: string
}
