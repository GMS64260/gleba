import { finJourLivraison } from '@/lib/commercial/dates-stock'

/**
 * Bornes d'une période de TVA, un trimestre ou l'année entière (`null`), à
 * l'heure de Paris et jusqu'à son dernier instant inclus. Arrêtées à
 * 23:59:59,000, elles perdaient une dépense de la dernière seconde (FB-ZBE3R7).
 */
export function bornesPeriodeTva(annee: number, trimestre: number | null): { debut: Date; fin: Date } {
  const [mois, duree] = trimestre === null ? [0, 12] : [(trimestre - 1) * 3, 3]
  // Le jour 0 d'un mois est le dernier du mois précédent : la période commence à l'instant qui le suit.
  const finDuMoisAvant = (m: number) => finJourLivraison(new Date(Date.UTC(annee, m, 0, 12)))
  return { debut: new Date(finDuMoisAvant(mois).getTime() + 1), fin: finDuMoisAvant(mois + duree) }
}
