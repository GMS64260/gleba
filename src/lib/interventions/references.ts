import type { Prisma } from '@prisma/client'
import { resoudreIdPlanche } from '@/lib/planches/resolution'

/** Une référence fournie à l'écriture appartient à l'exploitation courante. */
export async function verifierReferencesIntervention(
  db: Prisma.TransactionClient,
  userId: string,
  refs: { cultureId?: number | null; arbreId?: number | null; plancheId?: string | null },
): Promise<{ ok: true; plancheId: string | null | undefined } | { ok: false; champ: string; error: string }> {
  if (refs.cultureId != null && !await db.culture.findFirst({
    where: { id: refs.cultureId, userId }, select: { id: true },
  })) return { ok: false, champ: 'cultureId', error: 'Culture introuvable pour votre exploitation.' }
  if (refs.arbreId != null && !await db.arbre.findFirst({
    where: { id: refs.arbreId, userId }, select: { id: true },
  })) return { ok: false, champ: 'arbreId', error: 'Arbre introuvable pour votre exploitation.' }
  const plancheId = refs.plancheId ? await resoudreIdPlanche(db, refs.plancheId, userId) : refs.plancheId
  if (refs.plancheId && !plancheId) return { ok: false, champ: 'plancheId', error: 'Planche introuvable pour votre exploitation.' }
  return { ok: true, plancheId }
}

/**
 * Une culture et une planche nommées ensemble vont ensemble. Le bilan de fumure suit la planche, les coûts et le
 * cahier suivent la culture : un même apport comptait 75 g d'azote aux artichauts et 3,50 € aux radis (fiche du
 * 2027-01-01). `null` : rien à redire, ou rien à comparer (culture sans planche, planche supprimée).
 */
export async function refusPlancheDUneAutreCulture(
  db: Prisma.TransactionClient,
  userId: string,
  { cultureId, plancheId }: { cultureId?: number | null; plancheId?: string | null },
): Promise<{ champ: string; error: string } | null> {
  if (cultureId == null || !plancheId) return null
  const culture = await db.culture.findFirst({ where: { id: cultureId, userId }, select: { plancheId: true, planche: { select: { nom: true } } } })
  if (!culture?.plancheId || culture.plancheId === plancheId) return null
  const choisie = await db.planche.findFirst({ where: { id: plancheId, userId }, select: { nom: true } })
  if (!choisie) return null
  const sienne = culture.planche?.nom ? `la planche « ${culture.planche.nom} »` : 'une autre planche'
  return { champ: 'plancheId', error: `Cette culture est sur ${sienne}, pas sur « ${choisie.nom} ». Choisissez sa planche, ou videz la culture si le travail concerne toute la planche « ${choisie.nom} ».` }
}
