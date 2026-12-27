import type { Prisma, PrismaClient } from '@prisma/client'
import type { ReferenceArticleStock } from '@/lib/commercial/stock-types'
import { categorieFecLibelle, categorieFecLienStock, type ContexteCategorieFec, type ProduitBoutiqueFec } from './categorie-fec'
import type { ModuleCompta } from './modules'
import { atelierLienStock } from './ventes-en-ligne'

type Lecteur = Prisma.TransactionClient | PrismaClient

const INT4_MAX = 2_147_483_647

/** Identifiant d'un article lié (`articleStockId`), ou `null` s'il ne désigne pas une ligne de table. */
function idEntier(id: string | null | undefined): number | null {
  if (id == null || !/^[1-9]\d*$/.test(id)) return null
  const n = Number(id)
  return Number.isSafeInteger(n) && n <= INT4_MAX ? n : null
}

/** Articles dont la fiche classe la ligne, et peut changer après la vente. */
async function lireArticlesLies(db: Lecteur, userId: string, lignes: ReadonlyArray<ReferenceArticleStock>): Promise<Pick<ContexteCategorieFec, 'qualitesBois' | 'produitsBoutique'>> {
  const idsLies = (type: string) => [...new Set(lignes
    .filter((l) => l.articleStockType === type)
    .map((l) => idEntier(l.articleStockId))
    .filter((id): id is number => id != null))]
  const idsBois = idsLies('bois')
  const idsBoutique = idsLies('boutique')
  const [lotsBois, produits] = await Promise.all([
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
  return {
    qualitesBois: new Map(lotsBois.map((b) => [String(b.id), b.qualiteBois])),
    produitsBoutique: new Map(produits.map((p) => [String(p.id), {
      categorie: p.categorie, recolteId: p.recolteId, stockLieType: p.stockLieType, laitCruLitres: p.laitCruLitres,
    }])),
  }
}

/**
 * Atelier, compte et récolte d'origine de lignes prises dans les stocks, au jour
 * de la vente et dans l'ordre reçu ; `null` pour une ligne sans stock. Sans
 * `categorie`, la fiche du produit ne dit rien. Même règle qu'une commande en
 * ligne (`atelierProduitBoutique`, `categorieProduitBoutique`).
 */
export async function classerLignesStock(
  db: Lecteur, userId: string, lignes: ReadonlyArray<ReferenceArticleStock>,
): Promise<Array<{ atelier: ModuleCompta; categorie: string | null; recolteId: number | null } | null>> {
  const articles = await lireArticlesLies(db, userId, lignes)
  return lignes.map((l) => {
    const atelier = atelierLienStock(l, articles.produitsBoutique)
    if (!atelier) return null
    const recolteId = l.articleStockType === 'recolte' ? idEntier(l.articleStockId)
      : l.articleStockType === 'boutique' ? articles.produitsBoutique.get(l.articleStockId ?? '')?.recolteId ?? null : null
    return { atelier, categorie: categorieFecLienStock(l, articles), recolteId }
  })
}

/**
 * Compte et atelier à garder sur chaque ligne d'une facture qui s'émet, dans
 * l'ordre reçu ; `null` : rien à garder. Seuls un produit de la boutique et un
 * lot de bois en ont besoin : leur compte dépend d'une fiche modifiable. Changer
 * la catégorie du produit faisait passer une facture déjà émise d'un compte
 * (FB-BLXR5Y) ou d'un atelier (FB-UT1F3P) à l'autre. Une fiche qui ne dit rien
 * laisse le libellé décider, comme au FEC : ce compte-là se garde aussi.
 */
export async function classementsAGarder(
  db: Lecteur, userId: string, lignes: ReadonlyArray<ReferenceArticleStock & { description: string }>,
): Promise<Array<{ categorieComptable: string; atelier: ModuleCompta | null } | null>> {
  const classements = await classerLignesStock(db, userId, lignes)
  return lignes.map((l, i) => {
    const classement = classements[i], boutique = l.articleStockType === 'boutique'
    if (!classement || !(boutique || l.articleStockType === 'bois')) return null
    // Le bois vient toujours du verger : seul l'atelier d'un produit de la boutique peut changer.
    return { categorieComptable: classement.categorie ?? categorieFecLibelle(l.description), atelier: boutique ? classement.atelier : null }
  })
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
  const [recoltes, articles] = await Promise.all([
    idsFactures.length
      ? db.recolte.findMany({ where: { userId, factureId: { in: idsFactures } }, select: { factureId: true } })
      : Promise.resolve([] as Array<{ factureId: number | null }>),
    lireArticlesLies(db, userId, factures.flatMap((f) => f.lignes)),
  ])

  const recoltesParFacture = new Map<number, number>()
  for (const r of recoltes) {
    if (r.factureId != null) recoltesParFacture.set(r.factureId, (recoltesParFacture.get(r.factureId) ?? 0) + 1)
  }
  return { recoltesParFacture, ...articles }
}
