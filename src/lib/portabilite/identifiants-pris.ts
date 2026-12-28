/**
 * Lignes de la sauvegarde dont l'identifiant en texte appartient déjà à quelqu'un : le
 * compte d'origine existe encore sur cette installation. Recopié, l'identifiant faisait
 * écarter la ligne avec un avertissement vide (collectes, qualifications…) ; elle en
 * reçoit un nouveau, et ses liens le suivent (2026-12-28).
 */
type Ligne = Record<string, unknown>
const PAR_LECTURE = 5_000

let compteur = 0
/** Même forme que les identifiants de Prisma (`cuid`) : certaines routes la vérifient. */
function nouvelIdentifiant(): string {
  compteur = (compteur + 1) % 36 ** 4
  const alea = globalThis.crypto.getRandomValues(new Uint8Array(12))
  return 'c' + Date.now().toString(36).padStart(8, '0').slice(-8) + compteur.toString(36).padStart(4, '0') + Array.from(alea, (octet) => (octet % 36).toString(36)).join('')
}

/** Identifiant à écrire pour chaque ligne du fichier : le sien, ou un nouveau s'il est pris. */
export async function identifiantsAEcrire(
  delegue: { findMany(args: { where: Ligne; select: Ligne }): Promise<Ligne[]> },
  pkField: string,
  lignes: readonly Ligne[],
): Promise<(ancien: unknown) => unknown> {
  const ids = [...new Set(lignes.map((ligne) => ligne[pkField]).filter((id) => typeof id === 'string'))]
  const nouveaux = new Map<unknown, string>()
  for (let i = 0; i < ids.length; i += PAR_LECTURE) {
    const pris = await delegue.findMany({ where: { [pkField]: { in: ids.slice(i, i + PAR_LECTURE) } }, select: { [pkField]: true } })
    for (const ligne of pris) nouveaux.set(ligne[pkField], nouvelIdentifiant())
  }
  return (ancien) => nouveaux.get(ancien) ?? ancien
}
