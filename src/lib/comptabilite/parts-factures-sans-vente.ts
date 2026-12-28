/**
 * Parts du graphique Revenus par catégorie : les mêmes pièces que le total.
 *
 * Le graphique lisait les ventes des ateliers à leur date et leur ajoutait les
 * factures « sans vente » : une vente de bois annulée y restait, une viande
 * facturée en sortait, une vente de décembre facturée en janvier changeait
 * d'exercice (revue du 2026-12-27). Chaque facture et chaque écriture de vente y
 * entre maintenant une fois, un avoir en négatif, dans la catégorie de ce
 * qu'elle vend ; une facture dont rien ne dit ce qu'elle vend a sa propre part
 * (D395).
 */
export const CATEGORIE_FACTURES_SANS_VENTE = 'Factures sans vente liée'

interface Rangement { categorie: string; couleur: string }

/** Ce qu'une pièce vend : type de stock, vente d'atelier ou type de vente d'élevage. */
const PAR_TYPE_VENDU: Record<string, Rangement> = {
  recolte: { categorie: 'Légumes (récoltes)', couleur: 'legumes' },
  fruit: { categorie: 'Fruits', couleur: 'fruits' },
  recolte_arbre: { categorie: 'Fruits', couleur: 'fruits' },
  bois: { categorie: 'Bois', couleur: 'bois' },
  production_bois: { categorie: 'Bois', couleur: 'bois' },
  oeufs: { categorie: 'Oeufs', couleur: 'oeufs' },
  viande: { categorie: 'Viande', couleur: 'viande' },
  abattage: { categorie: 'Viande', couleur: 'viande' },
  animal_vivant: { categorie: 'Animaux', couleur: 'animal_vivant' },
  lait: { categorie: 'Lait', couleur: 'lait' },
  miel: { categorie: 'Miel', couleur: 'miel' },
  cire: { categorie: 'Cire', couleur: 'cire' },
  propolis: { categorie: 'Propolis', couleur: 'propolis' },
  pollen: { categorie: 'Pollen', couleur: 'pollen' },
  gelee_royale: { categorie: 'Gelée royale', couleur: 'gelee_royale' },
  autre_ruche: { categorie: 'Autre produit de la ruche', couleur: 'autre_ruche' },
  ruche: { categorie: 'Produits de la ruche', couleur: 'produits_ruche' },
  fromage: { categorie: 'Fromages', couleur: 'autre' },
  transforme: { categorie: 'Produits transformés', couleur: 'autre' },
}

/** Libellé d'une catégorie de vente saisie, de la boutique ou gardée sur une facture. */
export function libelleCategorieVente(categorie: string): string {
  switch (categorie) {
    case 'legumes': return 'Légumes'
    case 'animal_vivant': case 'animaux_vivants': return 'Animaux'
    case 'service': return 'Services'
    case 'indemnite': return 'Indemnités'
    case 'cession_materiel': return 'Vente d’un matériel'
    case 'produits_ruche': return 'Produits de la ruche'
    case 'fromage': return 'Fromages'
    // Clés de la boutique et du détail des ventes : une seule part avec les ventes saisies à la main.
    case 'transformations': case 'transformation': case 'produits_transformes': return 'Transformation'
    default: return categorie.startsWith('bois_') ? 'Bois' : categorie.charAt(0).toUpperCase() + categorie.slice(1)
  }
}

/** Part d'une écriture de vente d'atelier : la même que la vente facturée. `typeVente` : type de la vente d'élevage. */
export function rangementEcriture(v: { auto?: boolean | null; sourceType?: string | null; categorie: string }, typeVente?: string): Rangement {
  const type = v.auto ? (v.sourceType === 'vente_produit' ? typeVente : v.sourceType) : null
  return (type && Object.hasOwn(PAR_TYPE_VENDU, type) ? PAR_TYPE_VENDU[type] : null) ?? { categorie: libelleCategorieVente(v.categorie), couleur: v.categorie }
}

type FactureRevenu = {
  id: number
  type: string
  factureOrigineId: number | null
  totalTTC: number
  /** Type de stock d'une facture à ligne de stock sans vente portée (`mixte` s'il y en a plusieurs). */
  stockSansVente?: string | null
  /** Catégorie gardée à l'émission, la même sur toutes les lignes. */
  categorieGardee?: string | null
}

export function partsFactures<F extends FactureRevenu, M>(
  factures: readonly F[],
  /** Ce que vend chaque facture (`chargerCategoriesVendues`) ; un avoir suit son origine. */
  vendues: ReadonlyMap<number, string>,
  monnaie: (facture: F) => M,
  /** Couleur d'une clé de la palette du graphique (`service`, `legumes`…). */
  couleur: (cle: string) => string,
): { categorie: string; montant: number; couleur: string; monnaie: M }[] {
  return factures.map((f) => {
    const type = vendues.get((f.type === 'avoir' ? f.factureOrigineId : f.id) ?? -1) ?? f.stockSansVente ?? ''
    const rangement = (Object.hasOwn(PAR_TYPE_VENDU, type) ? PAR_TYPE_VENDU[type] : null)
      ?? (f.categorieGardee ? { categorie: libelleCategorieVente(f.categorieGardee), couleur: f.categorieGardee } : { categorie: CATEGORIE_FACTURES_SANS_VENTE, couleur: 'service' })
    return {
      categorie: rangement.categorie,
      montant: (f.type === 'avoir' ? -1 : 1) * (Number(f.totalTTC) || 0),
      couleur: couleur(rangement.couleur),
      monnaie: monnaie(f),
    }
  }).filter((p) => p.montant !== 0)
}
