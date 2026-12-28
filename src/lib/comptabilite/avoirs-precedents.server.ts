import type { Prisma, PrismaClient } from '@prisma/client'

export interface AvoirPrecedent {
  totalTTC: number
  lignes: Array<{ tauxTVA: number; montantHT: number; montantTVA: number; montantTTC: number }>
}

/**
 * Avoirs émis avant chacun de ceux donnés sur la même facture, du plus ancien
 * au plus récent, quel que soit leur exercice (`repartirAvoirSurOrigine`,
 * `lignesFacturePourFec`).
 */
export async function chargerAvoirsPrecedents(
  db: Pick<Prisma.TransactionClient | PrismaClient, 'facture'>,
  userId: string,
  factures: ReadonlyArray<{ type: string; factureOrigineId: number | null }>,
): Promise<(avoirId: number) => AvoirPrecedent[]> {
  const origines = [...new Set(factures.flatMap((f) => (f.type === 'avoir' && f.factureOrigineId != null ? [f.factureOrigineId] : [])))]
  const parAvoir = new Map<number, AvoirPrecedent[]>()
  if (origines.length) {
    const avoirs = await db.facture.findMany({
      where: { userId, type: 'avoir', factureOrigineId: { in: origines }, statut: { notIn: ['annulee', 'brouillon'] } },
      orderBy: [{ date: 'asc' }, { id: 'asc' }],
      select: { id: true, factureOrigineId: true, totalTTC: true, lignes: { select: { tauxTVA: true, montantHT: true, montantTVA: true, montantTTC: true } } },
    })
    const parOrigine = new Map<number, AvoirPrecedent[]>()
    for (const a of avoirs) {
      const avant = parOrigine.get(a.factureOrigineId!) ?? []
      parAvoir.set(a.id, avant)
      parOrigine.set(a.factureOrigineId!, [...avant, a])
    }
  }
  return (id) => parAvoir.get(id) ?? []
}
