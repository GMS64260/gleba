/**
 * Date d'un filtre « du… au… », ou "" tant que l'année n'est pas complète.
 *
 * Au clavier, « 2026 » passe par les années 2, 20 et 202 : chaque étape
 * demandait tout l'historique, et une de ces réponses, plus lente, remplaçait
 * la bonne liste (suites de FB-VCOODJ, 2026-12-26). `BORNES_FILTRE` limite
 * aussi l'année du champ à quatre chiffres.
 */
export const BORNES_FILTRE = { min: "1900-01-01", max: "2199-12-31" } as const

export function jourDeFiltre(valeur: string): string {
  return /^(19|20|21)\d{2}-\d{2}-\d{2}$/.test(valeur) ? valeur : ""
}
