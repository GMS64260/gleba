/**
 * Taux d'une commande, figés comme le fait la vraie commande en ligne. La
 * colonne n'existe que dans l'arbre complet : le dépôt public n'a rien à poser.
 * Sans eux, l'arbre complet voit une commande ancienne, qu'il refuse d'annuler
 * l'année suivante tant que ses taux ne sont pas précisés.
 */
import { Prisma } from '@prisma/client'

type Ligne = { produitId: number; nom: string; unite: string; categorie: string | null; quantite: number; prixUnitaire: number; total: number }

export function tauxFiges(lignes: Ligne[], regimeTva: string, taux: number): object {
  if (!('fiscaliteSnapshot' in Prisma.CommandeBoutiqueScalarFieldEnum)) return {}
  const centiemes = (n: number) => Math.round(n * 100)
  return {
    fiscaliteSnapshot: {
      version: 1, regimeTva, territoire: 'METROPOLE', devise: 'EUR', date: new Date().toISOString(),
      lignes: lignes.map((l) => ({
        produitId: l.produitId, nom: l.nom, unite: l.unite, categorie: l.categorie, statutBio: null,
        quantiteMilli: Math.round(l.quantite * 1000), prixCentimes: centiemes(l.prixUnitaire),
        tauxBp: centiemes(taux), totalCentimes: centiemes(l.total),
      })),
    },
  }
}
