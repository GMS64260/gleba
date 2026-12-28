/**
 * Ce que vend chaque facture (et ce que vendait celle qu'un avoir corrige) :
 * `recolte`, `fruit`, `bois`, ou le type de la vente d'élevage. Le graphique des
 * revenus par catégorie range ainsi les pièces mêmes du total : lu dans les
 * tables des ateliers, il comptait une vente de décembre facturée en janvier
 * dans le mauvais exercice et perdait la viande facturée (revue du 2026-12-27).
 */
import prisma from '@/lib/prisma'

export async function chargerCategoriesVendues(
  userId: string,
  factures: ReadonlyArray<{ id: number; type: string; factureOrigineId: number | null }>,
): Promise<Map<number, string>> {
  const ids = [...new Set(factures.flatMap((f) => { const id = f.type === 'avoir' ? f.factureOrigineId : f.id; return id == null ? [] : [id] }))]
  if (ids.length === 0) return new Map()
  const where = { userId, factureId: { in: ids } }, select = { factureId: true } as const
  const [elevage, abattages, fruits, recoltes, bois] = await Promise.all([
    prisma.venteProduit.findMany({ where, select: { factureId: true, type: true } }),
    prisma.abattage.findMany({ where, select }),
    prisma.recolteArbre.findMany({ where, select }),
    prisma.recolte.findMany({ where, select }),
    prisma.productionBois.findMany({ where, select }),
  ])
  // Une facture naît d'une seule vente : une catégorie par facture suffit.
  return new Map<number, string>([
    ...recoltes.map((r) => [r.factureId!, 'recolte'] as const),
    ...fruits.map((r) => [r.factureId!, 'fruit'] as const),
    ...bois.map((b) => [b.factureId!, 'bois'] as const),
    ...abattages.map((a) => [a.factureId!, 'viande'] as const),
    ...elevage.map((v) => [v.factureId!, v.type] as const),
  ])
}
