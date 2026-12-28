/**
 * Tables du compte dont une partie des lignes n'appartient à personne : un catalogue
 * commun, posé par migration avec les mêmes identifiants sur chaque instance. La
 * sauvegarde n'emporte que les lignes du compte ; la restauration retrouve les autres
 * sur place. Sans cela, une seule qualification « CAEV » faisait refuser toute la
 * ferme (QA cmy7qy3ll, 2026-12-28). `catalogue-commun.test.ts` refuse un oubli.
 */
export const CATALOGUES_COMMUNS: ReadonlySet<string> = new Set(['MaladieElevage'])

/** Rattache à elles-mêmes les lignes communes présentes sur cette instance. */
export async function rattacherCatalogueCommun(
  modele: { name: string; pkField: string | null },
  lire: (args: { where: Record<string, unknown>; select: Record<string, unknown> }) => Promise<Record<string, unknown>[]>,
  correspondances: Map<unknown, unknown>,
): Promise<void> {
  if (!CATALOGUES_COMMUNS.has(modele.name) || !modele.pkField) return
  for (const ligne of await lire({ where: { userId: null }, select: { [modele.pkField]: true } })) {
    correspondances.set(ligne[modele.pkField], ligne[modele.pkField])
  }
}
