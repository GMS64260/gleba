/**
 * Lots mis de côté qui ne peuvent plus partir : bloqués à la main, ou récoltés sous un délai avant récolte.
 *
 * Fiche du 2027-01-02 : 2,375 kg en « Caisse 1 » pour une commande prête, puis le lot bloqué. La feuille de
 * tournée disait encore de porter cette caisse, alors que le même lot était refusé partout ailleurs. La mise de
 * côté reste écrite (c'est elle qui dit chez qui retrouver la caisse), mais elle ne sert plus la commande.
 */
import type { Prisma } from '@prisma/client'
import { repereBlocage } from '@/lib/blocage/blocage'
import { chargerBlocages } from '@/lib/blocage/blocage.server'
import { chargerVerdictsDarLegumes } from '@/lib/recolte/dar'

/** Ce que le verdict demande d'une récolte mise de côté. */
export const SELECT_LOT_JUGE = { id: true, date: true, cultureId: true, culture: { select: { plancheId: true, planche: { select: { parcelleGeoId: true } } } } } as const satisfies Prisma.RecolteSelect
type LotJuge = Prisma.RecolteGetPayload<{ select: typeof SELECT_LOT_JUGE }>
/** Par identifiant de récolte, pourquoi le lot ne part pas. */
export type LotsEcartes = ReadonlyMap<number, string>
export const AUCUN_LOT_ECARTE: LotsEcartes = new Map()

export async function chargerLotsEcartes(db: Prisma.TransactionClient, userId: string, recoltes: readonly LotJuge[]): Promise<LotsEcartes> {
  if (!recoltes.length) return AUCUN_LOT_ECARTE
  const lots = [...new Map(recoltes.map((r) => [r.id, { id: r.id, cultureId: r.cultureId, plancheId: r.culture?.plancheId ?? null, parcelleId: r.culture?.planche?.parcelleGeoId ?? null, date: r.date }])).values()]
  const ecartes = [...await chargerVerdictsDarLegumes(db, userId, lots)].filter(([, v]) => v.niveau === 'bloquant')
  if (!ecartes.length) return AUCUN_LOT_ECARTE
  const blocages = await chargerBlocages(db, userId, 'recolte', ecartes.map(([id]) => id))
  return new Map(ecartes.map(([id]) => {
    const blocage = blocages.get(id)
    return [id, blocage ? repereBlocage(blocage) : 'Récolté avant la fin d’un délai avant récolte'] as const
  }))
}
