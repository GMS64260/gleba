import type { Prisma, PrismaClient } from '@prisma/client'
import type { ReferenceArticleStock } from '@/lib/commercial/stock-types'
import type { ContexteCategorieFec, ProduitBoutiqueFec } from './categorie-fec'

type Lecteur = Prisma.TransactionClient | PrismaClient

const INT4_MAX = 2_147_483_647

/** Identifiant d'un article lié (`articleStockId`), ou `null` s'il ne désigne pas une ligne de table. */
function idEntier(id: string | null | undefined): number | null {
  if (id == null || !/^[1-9]\d*$/.test(id)) return null
  const n = Number(id)
  return Number.isSafeInteger(n) && n <= INT4_MAX ? n : null
}

/**
 * Lit, pour les factures exportées au FEC, ce qui classe leurs lignes : les
 * récoltes du potager qui portent chaque facture, la qualité des lots de bois
 * liés et les produits de la boutique liés. Tout est borné au compte : une
 * référence d'un autre compte n'est pas lue, et la ligne retombe sur la vente
 * portée par la facture puis sur son libellé.
 */
export async function chargerContexteCategorieFec(
  db: Lecteur,
  userId: string,
  factures: ReadonlyArray<{ id: number; lignes: ReadonlyArray<ReferenceArticleStock> }>,
): Promise<ContexteCategorieFec> {
  const idsFactures = [...new Set(factures.map((f) => f.id))]
  const idsLies = (type: string) => [...new Set(factures.flatMap((f) => f.lignes
    .filter((l) => l.articleStockType === type)
    .map((l) => idEntier(l.articleStockId))
    .filter((id): id is number => id != null)))]
  const idsBois = idsLies('bois')
  const idsBoutique = idsLies('boutique')

  const [recoltes, lotsBois, produits] = await Promise.all([
    idsFactures.length
      ? db.recolte.findMany({ where: { userId, factureId: { in: idsFactures } }, select: { factureId: true } })
      : Promise.resolve([] as Array<{ factureId: number | null }>),
    idsBois.length
      ? db.productionBois.findMany({ where: { userId, id: { in: idsBois } }, select: { id: true, qualiteBois: true } })
      : Promise.resolve([] as Array<{ id: number; qualiteBois: string | null }>),
    idsBoutique.length
      ? db.produitBoutique.findMany({
          where: { userId, id: { in: idsBoutique } },
          select: { id: true, categorie: true, recolteId: true, stockLieType: true, laitCruLitres: true },
        })
      : Promise.resolve([] as Array<{ id: number } & ProduitBoutiqueFec>),
  ])

  const recoltesParFacture = new Map<number, number>()
  for (const r of recoltes) {
    if (r.factureId != null) recoltesParFacture.set(r.factureId, (recoltesParFacture.get(r.factureId) ?? 0) + 1)
  }
  return {
    recoltesParFacture,
    qualitesBois: new Map(lotsBois.map((b) => [String(b.id), b.qualiteBois])),
    produitsBoutique: new Map(produits.map((p) => [String(p.id), {
      categorie: p.categorie, recolteId: p.recolteId, stockLieType: p.stockLieType, laitCruLitres: p.laitCruLitres,
    }])),
  }
}
