import type { Prisma } from '@prisma/client'
import { lireEffectifConcerne, type RefCible } from './cible'
import { ErreurVerger } from './erreur'
import { exigerCibleEnPlace, exigerLotEnPlace, SELECT_ARBRE_RETIRABLE } from './lot-clos'

/**
 * Cible d'une observation, d'un traitement ou d'une production, relue dans le
 * compte : elle existe, l'arbre ou le lot est encore en place à cette date (`date` omise :
 * peu importe) et l'effectif tient dans le lot. Rend l'effectif à enregistrer,
 * `null` pour un arbre. À appeler sous le verrou commercial.
 */
export async function chargerCibleObservee(
  tx: Prisma.TransactionClient, userId: string, cible: RefCible | { arbreId: number | null; lotArbresId: number | null },
  effectif: unknown, date: Date | null, dejaNote?: number | null,
): Promise<number | null> {
  if (cible.lotArbresId == null) {
    const arbre = await tx.arbre.findFirst({ where: { id: cible.arbreId!, userId }, select: SELECT_ARBRE_RETIRABLE })
    if (!arbre) throw new ErreurVerger('Arbre non trouvé', 404, 'arbreId')
    if (date) exigerCibleEnPlace({ arbre }, date)
    return null
  }
  const lot = await tx.lotArbres.findFirst({ where: { id: cible.lotArbresId, userId }, select: { nom: true, closLe: true, effectif: true } })
  if (!lot) throw new ErreurVerger('Lot d’arbres introuvable', 404, 'lotArbresId')
  if (date) exigerLotEnPlace(lot, date)
  return lireEffectifConcerne(effectif, lot.effectif, dejaNote)
}
