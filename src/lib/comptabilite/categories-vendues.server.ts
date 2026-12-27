/**
 * Ce que vendait la facture corrigée par un avoir : `recolte`, `fruit`, ou le
 * type de la vente d'élevage. Le graphique des revenus par catégorie lit les
 * ventes des ateliers à leur prix d'origine ; sans cette lecture, un avoir de
 * 20 € sur des légumes facturés baissait le total et pas la part « Légumes ».
 *
 * Le bois a sa propre règle (`avoirs-bois.server.ts`), et une facture sans
 * vente d'atelier porte déjà ses avoirs (`parts-factures-sans-vente.ts`) :
 * aucune des deux ne figure ici.
 */
import prisma from '@/lib/prisma'

export async function chargerCategoriesVendues(
  userId: string,
  factures: ReadonlyArray<{ type: string; factureOrigineId: number | null }>,
): Promise<Map<number, string>> {
  const origines = [...new Set(factures.flatMap((f) => (f.type === 'avoir' && f.factureOrigineId != null ? [f.factureOrigineId] : [])))]
  if (origines.length === 0) return new Map()
  const where = { userId, factureId: { in: origines } }
  const [elevage, fruits, recoltes, bois] = await Promise.all([
    prisma.venteProduit.findMany({ where: { ...where, annule: false }, select: { factureId: true, type: true } }),
    prisma.recolteArbre.findMany({ where, select: { factureId: true } }),
    prisma.recolte.findMany({ where, select: { factureId: true } }),
    prisma.productionBois.findMany({ where, select: { factureId: true } }),
  ])
  // Une facture naît d'une seule vente : une catégorie par facture suffit.
  const vendues = new Map<number, string>([
    ...recoltes.map((r) => [r.factureId!, 'recolte'] as const),
    ...fruits.map((r) => [r.factureId!, 'fruit'] as const),
    ...elevage.map((v) => [v.factureId!, v.type] as const),
  ])
  for (const b of bois) vendues.delete(b.factureId!)
  return vendues
}
