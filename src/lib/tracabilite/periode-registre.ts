/**
 * Période couverte par un registre de culture : la première et la dernière date de toutes ses chronologies.
 *
 * Le registre prenait la première date de sa première fiche et la dernière de sa dernière, alors que ses
 * fiches sont rangées par espèce puis par semis : une carotte semée le 5 janvier, rangée après une anémone
 * semée le 15 mars, laissait annoncer un début au 15 mars, et quatre événements sur vingt-quatre tombaient
 * hors de la période dite (fiche du 2026-12-31). Les chronologies vides ne comptent pas.
 */
export function periodeDesChronologies(
  fiches: ReadonlyArray<{ chronologie: ReadonlyArray<{ date: string | null | undefined }> }>,
): { debut: string | null; fin: string | null } {
  let debut: string | null = null
  let fin: string | null = null
  for (const fiche of fiches) {
    for (const { date } of fiche.chronologie) {
      if (!date) continue
      if (debut === null || date < debut) debut = date
      if (fin === null || date > fin) fin = date
    }
  }
  return { debut, fin }
}
