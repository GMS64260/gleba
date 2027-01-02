/**
 * Valeurs qu'un écran montrait quand on a modifié une planche. Elle n'a pas de
 * numéro de version : chaque champ changé part avec la valeur lue (`lu`), et
 * seul un champ corrigé ailleurs entre-temps est refusé. Deux personnes qui
 * complètent des colonnes différentes ne se gênent pas.
 *
 * La grille du téléphone remplaçait « Argileux » et « Élevée », relevés au
 * bureau, par les valeurs préparées avant eux (fiche du 2027-01-02).
 */
export const LIBELLES_PLANCHE: Record<string, string> = {
  nom: 'Nom', type: 'Type', typeSol: 'Sol', retentionEau: 'Rétention', ilot: 'Îlot', rotationId: 'Rotation',
  largeur: 'Largeur', longueur: 'Longueur', surface: 'Surface', irrigation: 'Irrigation', annee: 'Année', notes: 'Notes',
  argile: 'Argile', limon: 'Limon', sable: 'Sable', phSol: 'pH', carboneOrg: 'Carbone organique', parcelleGeoId: 'Parcelle',
}

export interface EcartPlanche { champ: string; valeur: string | number | null }

/** Vide, absent et `null` disent la même chose. */
const lisible = (v: unknown): string | number | null => (typeof v === 'number' || (typeof v === 'string' && v !== '') ? v : null)

/** Les champs lus par l'écran, tels qu'envoyés ; objet vide si rien d'exploitable (ancien écran). */
export function lireValeursLues(corps: unknown): Record<string, unknown> {
  const lu = corps && typeof corps === 'object' ? (corps as { lu?: unknown }).lu : null
  return lu && typeof lu === 'object' && !Array.isArray(lu) ? (lu as Record<string, unknown>) : {}
}

/** Champs à écrire dont la valeur en base n'est plus celle que l'écran montrait. PUR. */
export function ecartsPlanche(enBase: object, propose: object, lu: Record<string, unknown>): EcartPlanche[] {
  const base = enBase as Record<string, unknown>, ecrit = propose as Record<string, unknown>
  return Object.keys(LIBELLES_PLANCHE).flatMap((champ) => {
    if (!(champ in lu) || ecrit[champ] === undefined) return []
    const valeur = lisible(base[champ])
    // Déjà la valeur demandée : une réponse perdue se renvoie sans question.
    return valeur === lisible(lu[champ]) || valeur === lisible(ecrit[champ]) ? [] : [{ champ, valeur }]
  })
}

export const phraseEcarts = (ecarts: readonly EcartPlanche[]) =>
  ecarts.map(({ champ, valeur }) => `${LIBELLES_PLANCHE[champ] ?? champ} : ${valeur === null ? 'vide' : typeof valeur === 'number' ? String(valeur).replace('.', ',') : `« ${valeur} »`}`).join(', ')
