/**
 * Refus d'une restauration sur un compte qui a déjà des données de ferme.
 *
 * « Supprimer mes données de culture » n'enlève que les cinq premiers
 * modèles. Le conseiller à un compte qui a aussi une vente ou une dépense
 * (créée d'office par la vente d'une récolte ou le prix d'achat d'un arbre)
 * lui faisait tout effacer pour retrouver le même refus.
 */
const EFFACES_AVEC_LES_CULTURES = new Set(['planche', 'culture', 'recolte', 'arbre', 'lotArbres'])

const LIBELLES: Readonly<Record<string, string>> = {
  animal: 'des animaux',
  lotAnimaux: "des lots d'animaux",
  facture: 'des factures',
  venteManuelle: 'des ventes',
  depenseManuelle: 'des dépenses',
  client: 'des clients',
  immobilisation: 'des biens durables',
  emprunt: 'des prêts',
  inventaireStock: 'des inventaires de stock',
  clotureExercice: 'des exercices clos',
}

export function messageCompteDejaRempli(existants: Readonly<Record<string, number>>): string {
  const debut = "Ce compte contient déjà des données de ferme : la restauration est annulée et rien n'a été modifié. "
  const autres = Object.keys(existants).filter((modele) => !EFFACES_AVEC_LES_CULTURES.has(modele)).map((modele) => LIBELLES[modele] ?? modele)
  if (autres.length === 0) {
    return `${debut}Restaurez la sauvegarde sur un compte vierge, ou supprimez d'abord les données de culture de ce compte (Paramètres, rubrique Compte et sécurité).`
  }
  const liste = autres.length === 1 ? autres[0] : `${autres.slice(0, -1).join(', ')} et ${autres[autres.length - 1]}`
  return `${debut}Restaurez la sauvegarde sur un compte vierge : celui-ci contient ${liste}, que « Supprimer mes données de culture » n'enlève pas.`
}
