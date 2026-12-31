import type { Prisma } from '@prisma/client'
import { normalizeReferentielKey } from '@/lib/normalize'

type Tx = Pick<Prisma.TransactionClient, 'recolteArbre'>
type Identite = { espece?: string | null; variete?: string | null }

const cle = (v?: string | null) => normalizeReferentielKey(v ?? '')
/** Un champ renseigné dont la valeur change. Compléter un champ vide, ou n'en changer que la casse ou les accents, n'en est pas un. */
const corrige = (avant?: string | null, apres?: string | null) => !!cle(avant) && cle(avant) !== cle(apres)

/**
 * La fiche d'un arbre ou d'un rang change d'espèce ou de variété : ses récoltes
 * sans rien de noté à la pesée (lots d'avant le suivi du 2026-12-31) gardent
 * ce que la fiche disait jusque-là. Elles suivaient sinon encore la fiche :
 * l'étiquette, la facture et l'écriture d'un ancien lot de Golden devenaient
 * Gala à la première correction de l'arbre.
 *
 * Seule une CORRECTION fige : un champ renseigné qui change de valeur.
 * Compléter une fiche (l'espèce manquait, on la renseigne) profite aux
 * anciennes récoltes, et un champ complété dans le même geste qu'un autre est
 * corrigé est noté avec sa valeur complétée. « Pecher » réécrit « Pêcher » par
 * le référentiel n'est pas une correction.
 */
export async function figerIdentiteDesRecoltes(tx: Tx, userId: string, cible: { arbreId: number } | { lotArbresId: number }, avant: Identite, apres: Identite): Promise<void> {
  if (!corrige(avant.espece, apres.espece) && !corrige(avant.variete, apres.variete)) return
  await tx.recolteArbre.updateMany({
    where: { userId, ...cible, especeSnapshot: null, varieteSnapshot: null },
    data: { especeSnapshot: (cle(avant.espece) ? avant.espece : apres.espece) ?? null, varieteSnapshot: (cle(avant.variete) ? avant.variete : apres.variete) ?? null },
  })
}
