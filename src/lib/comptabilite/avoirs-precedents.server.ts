import type { Prisma, PrismaClient } from '@prisma/client'

export interface AvoirPrecedent {
  totalTTC: number
  lignes: Array<{ tauxTVA: number; montantHT: number; montantTVA: number; montantTTC: number }>
}
export interface AvoirEmis extends AvoirPrecedent { id: number; date: Date }

type Db = Pick<Prisma.TransactionClient | PrismaClient, 'facture'>

/** Avoirs émis sur chacune de ces factures, du plus ancien au plus récent, quel que soit leur exercice. */
export async function chargerAvoirsParOrigine(db: Db, userId: string, origines: readonly number[]): Promise<Map<number, AvoirEmis[]>> {
  const parOrigine = new Map<number, AvoirEmis[]>()
  if (!origines.length) return parOrigine
  const avoirs = await db.facture.findMany({
    where: { userId, type: 'avoir', factureOrigineId: { in: [...new Set(origines)] }, statut: { notIn: ['annulee', 'brouillon'] } },
    orderBy: [{ date: 'asc' }, { id: 'asc' }],
    select: { id: true, date: true, factureOrigineId: true, totalTTC: true, lignes: { select: { tauxTVA: true, montantHT: true, montantTVA: true, montantTTC: true } } },
  })
  for (const a of avoirs) parOrigine.set(a.factureOrigineId!, [...(parOrigine.get(a.factureOrigineId!) ?? []), a])
  return parOrigine
}

/**
 * Avoirs émis avant chacun de ceux donnés sur la même facture, du plus ancien
 * au plus récent, quel que soit leur exercice (`repartirAvoirSurOrigine`,
 * `lignesFacturePourFec`).
 */
export async function chargerAvoirsPrecedents(
  db: Db,
  userId: string,
  factures: ReadonlyArray<{ type: string; factureOrigineId: number | null }>,
): Promise<(avoirId: number) => AvoirPrecedent[]> {
  const origines = factures.flatMap((f) => (f.type === 'avoir' && f.factureOrigineId != null ? [f.factureOrigineId] : []))
  const parAvoir = new Map<number, AvoirPrecedent[]>()
  for (const avoirs of (await chargerAvoirsParOrigine(db, userId, origines)).values()) avoirs.forEach((a, i) => parAvoir.set(a.id, avoirs.slice(0, i)))
  return (id) => parAvoir.get(id) ?? []
}
