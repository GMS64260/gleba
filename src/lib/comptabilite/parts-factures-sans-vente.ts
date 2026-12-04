/**
 * Parts du graphique Revenus par catégorie apportées par les factures qui ne
 * portent aucune vente d'atelier.
 *
 * D395 — le graphique additionnait les ventes des ateliers et les ventes
 * manuelles, pas les factures saisies directement : une facture libre de
 * 31,65 € entrait au compte de résultat et laissait le graphique à « Aucun
 * revenu ». Ces factures (et leurs avoirs, en négatif) forment une part à
 * elles.
 *
 * Une facture dont une ligne sort du stock (récolte, œufs, fruits…) a un
 * module, donc n'était pas « sans module », mais sa sortie de stock ne crée
 * aucune vente : elle manquait aussi au graphique. Elle rejoint la catégorie de
 * son produit quand la facture n'en vend qu'un type, sinon la part des
 * factures sans vente liée. Une facture qui porte une vente d'atelier reste
 * hors de ces parts : sa vente est déjà comptée dans sa catégorie.
 */
export const CATEGORIE_FACTURES_SANS_VENTE = 'Factures sans vente liée'

/** Catégorie du graphique et clé de couleur par type d'article de stock. */
const CATEGORIE_PAR_TYPE_STOCK: Record<string, { categorie: string; couleur: string }> = {
  recolte: { categorie: 'Légumes (récoltes)', couleur: 'legumes' },
  fruit: { categorie: 'Fruits', couleur: 'fruits' },
  bois: { categorie: 'Bois', couleur: 'bois' },
  oeufs: { categorie: 'Oeufs', couleur: 'oeufs' },
  ruche: { categorie: 'Produits de la ruche', couleur: 'produits_ruche' },
  fromage: { categorie: 'Fromages', couleur: 'autre' },
  transforme: { categorie: 'Produits transformés', couleur: 'autre' },
}

type FactureRevenu = {
  type: string
  totalTTC: number
  moduleSource: string | null
  /** Type de stock d'une facture à ligne de stock sans vente portée (`mixte` s'il y en a plusieurs). */
  stockSansVente?: string | null
}

export function partsFacturesSansVente<F extends FactureRevenu, M>(
  factures: readonly F[],
  monnaie: (facture: F) => M,
  /** Couleur d'une clé de la palette du graphique (`service`, `legumes`…). */
  couleur: (cle: string) => string,
): { categorie: string; montant: number; couleur: string; monnaie: M }[] {
  return factures
    .filter((f) => f.moduleSource == null || f.stockSansVente != null)
    .map((f) => {
      const rangement = f.stockSansVente ? CATEGORIE_PAR_TYPE_STOCK[f.stockSansVente] : undefined
      return {
        categorie: rangement?.categorie ?? CATEGORIE_FACTURES_SANS_VENTE,
        montant: (f.type === 'avoir' ? -1 : 1) * (Number(f.totalTTC) || 0),
        couleur: couleur(rangement?.couleur ?? 'service'),
        monnaie: monnaie(f),
      }
    })
    .filter((p) => p.montant !== 0)
}
