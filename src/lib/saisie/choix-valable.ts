/**
 * Un choix ne vaut que s'il est encore dans la liste proposée.
 *
 * Quand une liste dépend d'un autre champ (atelier, espèce, femelle), le choix
 * fait avant le changement n'y est plus : le sélecteur affiche « Choisir… »,
 * mais l'identifiant reste en mémoire et part à l'enregistrement (FB-KF9XIR,
 * FB-JTVZP5, FB-6LQ3RO : l'examen d'un cheval enregistré sur une chienne).
 *
 * À lire pour un filtre, ou un formulaire qui ne sert qu'à créer. Dans un
 * formulaire de MODIFICATION, vider le champ quand son parent change, jamais à
 * l'ouverture : une ancienne valeur sortie de la liste doit survivre à une
 * correction qui ne la concerne pas.
 */
export function choixValable(liste: readonly { id: string | number }[], id: string): string {
  return liste.some((x) => String(x.id) === id) ? id : ""
}
