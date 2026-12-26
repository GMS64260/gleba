/** Affiché à la place de « Aucune vente enregistrée » quand la lecture a échoué. */
export const LISTE_NON_CHARGEE = "La liste n’a pas pu être chargée. Rechargez la page."

/** « Aucun soin enregistré » sur une liste filtrée faisait croire le registre vide (FB-1SJ7DV) : dire ce qui a été lu. */
export function listeVide(rien: string, { annee, selection }: { annee?: number | false | null; selection?: boolean }): string {
  if (selection) return `${rien} pour cette sélection`
  return annee ? `${rien} en ${annee}` : rien
}

/** Une réponse en erreur ne doit pas passer pour une liste vide. */
export function exigerReponse(reponse: Response): void {
  if (!reponse.ok) throw new Error(`Lecture refusée (${reponse.status})`)
}
