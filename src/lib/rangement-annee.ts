/**
 * Une saisie datée d'une autre année que la liste affichée est enregistrée,
 * mais on ne l'y voit pas. Le dire évite de la ressaisir : c'est courant en
 * janvier, quand on complète décembre.
 *
 * `jour` : la date du formulaire, « AAAA-MM-JJ » (une heure peut suivre).
 */
export function rangeeAilleurs(jour: string | null | undefined, anneeAffichee: number): string | null {
  const annee = /^(\d{4})-\d{2}-\d{2}/.exec(jour ?? "")?.[1]
  return annee && Number(annee) !== anneeAffichee
    ? `Rangée en ${annee} : choisissez cette année pour la voir.`
    : null
}
