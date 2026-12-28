import type { Prisma } from '@prisma/client'
import { normalizeReferentielKey } from '@/lib/normalize'
import { filtreArbresVivants } from './arbres-vivants'
import { ErreurVerger } from './erreur'
import { LOT_EN_PLACE } from './lot-clos'

/** « Pêcher », « pecher » et « Pêcher  » désignent la même espèce (fiche du 2026-12-27). */
const memeEspece = (especes: (string | null)[]) => {
  const cles = new Set(especes.flatMap((e) => (e?.trim() ? [normalizeReferentielKey(e)] : [])))
  return (espece: string | null) => !!espece?.trim() && cles.has(normalizeReferentielKey(espece))
}

/** Un couple parcelle / espèce ne doit avoir qu’un mode de suivi.
 * À appeler dans la transaction d’écriture, sous le verrou commercial. */
export async function verifierSuiviIndividuel(
  tx: Prisma.TransactionClient,
  userId: string,
  parcelleGeoId: string | null,
  especes: string[],
  /** Lot dont l'arbre est issu : passé en fiche, il côtoie sans double compte ce qui reste du lot. */
  lotOrigineId?: number | null,
  /** Arbre déjà sur la parcelle : seuls les lots créés après lui le compteraient une seconde fois. */
  lotsDepuis?: Date,
) {
  if (!parcelleGeoId || especes.length === 0) return
  const lots = await tx.lotArbres.findMany({ where: { userId, ...LOT_EN_PLACE, parcelleGeoId, ...(lotOrigineId ? { id: { not: lotOrigineId } } : {}), ...(lotsDepuis ? { createdAt: { gt: lotsDepuis } } : {}) }, select: { espece: true } })
  const concernee = memeEspece(especes)
  if (lots.some((lot) => concernee(lot.espece))) throw new ErreurVerger('Cette espèce est déjà suivie en lot agrégé sur la parcelle ; choisissez un seul mode de suivi', 409)
}

/** L'inverse : des arbres de cette espèce ont déjà leur fiche sur la parcelle.
 * Un arbre archivé comme mort garde sa fiche, mais ne gêne plus une replantation en lot ;
 * ceux qui viennent du lot lui-même (`lotId`) en sont déjà déduits, et ceux d'avant
 * `depuis` le côtoyaient déjà (« Replanter ici »). */
export async function suiviIndividuelExiste(tx: Prisma.TransactionClient, userId: string, parcelleGeoId: string, espece: string, lotId?: number, depuis?: Date): Promise<{ nom: string; espece: string } | null> {
  const horsDuLot = lotId ? { AND: [{ OR: [{ lotOrigineId: null }, { lotOrigineId: { not: lotId } }] }] } : {}
  const arbres = await tx.arbre.findMany({ where: { ...filtreArbresVivants(userId), parcelleGeoId, ...horsDuLot, ...(depuis ? { createdAt: { gt: depuis } } : {}) }, select: { nom: true, espece: true }, distinct: ['espece'] })
  const concernee = memeEspece([espece])
  const arbre = arbres.find((a) => concernee(a.espece))
  return arbre ? { nom: arbre.nom?.trim() || 'sans nom', espece: arbre.espece! } : null
}
