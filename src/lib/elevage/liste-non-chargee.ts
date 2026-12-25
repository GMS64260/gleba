/** Affiché à la place de « Aucune vente enregistrée » quand la lecture a échoué. */
export const LISTE_NON_CHARGEE = "La liste n’a pas pu être chargée. Rechargez la page."

/** Une réponse en erreur ne doit pas passer pour une liste vide. */
export function exigerReponse(reponse: Response): void {
  if (!reponse.ok) throw new Error(`Lecture refusée (${reponse.status})`)
}
