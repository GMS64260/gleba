/**
 * Ventes en ligne par atelier et par culture (revue du 2026-12-24).
 *
 * La boutique est un canal de vente, pas un atelier : une commande n'a qu'une
 * écriture (`VenteManuelle`), mais ses lignes viennent du maraîchage, du verger
 * ou de l'élevage. Deux lectures l'ignoraient :
 * - FB-K0MBA3 : 7 € de pommes vendues en ligne restaient en « Autre », la carte
 *   Verger à 0 €, alors que leur stock est rangé au verger ;
 * - la vente en ligne d'une récolte publiée n'entrait pas dans les revenus de
 *   sa culture (0 € et 0 kg vendus, marge sous-estimée).
 *
 * L'écriture reste la seule recette : son montant se répartit au centime sur
 * ses lignes. Le détail gardé à la vente fait foi (`detail-vente.ts`), pour une
 * commande comme pour une vente au marché. Une vente plus ancienne, sans
 * détail, se lit encore sur les lignes de sa commande et le catalogue actuel.
 * L'annulation d'une commande retire à chaque atelier et à chaque culture ce
 * que sa vente leur avait donné, à sa propre date (`vente-commande.ts`).
 */
import type { Prisma, PrismaClient } from '@prisma/client'
import type { ReferenceArticleStock, TypeStockCommercial } from '@/lib/commercial/stock-types'
import { arrondiCentimes, lignesAuCentime } from './arrondi'
import { categorieProduitBoutique, repartirAuProrata } from './categorie-fec'
import { commandeDeLEcriture } from './cle-reglement'
import { LIGNES_DETAIL, montantsDepuisTtc, type LigneDetail } from './detail-vente'
import { bucketModuleCompta, MODULES_COMPTA, type ModuleCompta } from './modules'
import type { PartAtelier, VenteAVentiler } from './ventilation-revenus'
import { taxeComprise } from './ventilation-ttc'

type Lecteur = Prisma.TransactionClient | PrismaClient

/** Ce qu'il faut lire d'une vente pour la répartir : son détail, sinon la commande qui la porte. */
export const SELECT_VENTE_EN_LIGNE = { id: true, montant: true, categorie: true, auto: true, sourceType: true, sourceId: true, sourceRef: true, lignes: LIGNES_DETAIL } as const
export type VenteEnLigne = { id: number; montant: number; categorie: string | null; auto: boolean; sourceType: string | null; sourceId: number | null; sourceRef: string | null; lignes: readonly LigneDetail[] }

/** Part d'une ligne vendue dans sa vente ; négative pour une annulation, la quantité aussi. */
export interface PartLigneEnLigne { module: ModuleCompta; montant: number; recolteId: number | null; quantite: number; unite: string; libelle?: string; categorie?: string | null }

/**
 * Atelier d'un produit de la boutique, le même au stock et aux revenus : son
 * lien technique d'abord (récolte publiée, stock de l'élevage, lait cru
 * déclaré), sa catégorie sinon. Une fraise publiée depuis le maraîchage y
 * reste, même rangée en « Fruits ». Sans l'un ni l'autre : « Autre ».
 */
export function atelierProduitBoutique(p: { recolteId?: number | null; stockLieType?: string | null; laitCruLitres?: number | null; categorie?: string | null }): ModuleCompta {
  if (p.recolteId != null) return 'potager'
  if (p.stockLieType === 'fruit') return 'verger'
  if (p.stockLieType || (p.laitCruLitres ?? 0) > 0) return 'elevage'
  switch (p.categorie) {
    case 'legumes': case 'fleurs': return 'potager'
    case 'fruits': return 'verger'
    case 'viande': case 'oeufs': case 'miel': return 'elevage'
    default: return 'autre'
  }
}

/** Atelier d'où sort chaque type de stock ; celui de la boutique dépend du produit. */
const ATELIER_PAR_TYPE_STOCK = {
  recolte: 'potager', fruit: 'verger', bois: 'verger', transforme: 'verger',
  oeufs: 'elevage', ruche: 'elevage', fromage: 'elevage', boutique: null,
} as const satisfies Record<TypeStockCommercial, ModuleCompta | null>

/** Atelier d'une ligne : celui gardé à l'émission de la facture, sinon celui de son stock ; `null` sans l'un ni l'autre. */
export function atelierLienStock(
  ligne: ReferenceArticleStock & { atelier?: string | null },
  produits: ReadonlyMap<string, Parameters<typeof atelierProduitBoutique>[0]>,
): ModuleCompta | null {
  if (ligne.atelier) return bucketModuleCompta(ligne.atelier)
  if (!ligne.articleStockType) return null
  if (ligne.articleStockType === 'boutique') return atelierProduitBoutique(produits.get(ligne.articleStockId ?? '') ?? {})
  return ATELIER_PAR_TYPE_STOCK[ligne.articleStockType as TypeStockCommercial] ?? 'autre'
}

/** Ligne d'une commande au moment de sa vente : ce que la commande a figé, et la fiche du produit si elle existe encore. */
interface LigneCommandee {
  id: number
  produitId: number | null
  nom: string
  quantite: number
  unite: string
  total: number
  stockLieType: string | null
  laitCruLitres: number | null
  produit: { categorie: string | null; recolteId: number | null } | null
}

/**
 * Détail de la vente d'une commande : une ligne par produit vendu, classée au
 * jour de la vente. Vide quand les lignes ne refont pas le montant de la vente
 * (commande offerte, ancienne commande incohérente) : elle se lit comme avant.
 *
 * `figees` : taux et catégorie que la commande avait gardés pour chaque ligne ;
 * sans eux, le taux de la vente et la fiche actuelle. `gardees` : détail déjà
 * écrit d'une vente dont seuls les taux changent, son classement reste.
 */
export function detailVenteCommande(
  vente: { montant: number; tauxTVA: number; categorie: string },
  lignes: readonly LigneCommandee[],
  figees: ReadonlyArray<{ ligneId?: number; produitId: number | null; categorie: string | null; tauxBp: number }> = [],
  gardees: readonly LigneDetail[] = [],
  /** Date à laquelle ces taux ont été figés : elle dit comment leur taxe s'arrondit. */
  figeesLe?: string,
): LigneDetail[] {
  const vendues = lignes.filter((l) => l.total > 0).sort((a, b) => a.id - b.id)
  const totaux = vendues.map((l) => arrondiCentimes(l.total))
  if (totaux.reduce((s, t) => s + t, 0) !== arrondiCentimes(vente.montant)) return []
  return vendues.map((l, ordre) => {
    const figee = figees.find((f) => (f.ligneId !== undefined ? f.ligneId === l.id : f.produitId === l.produitId))
    const fiche = { stockLieType: l.stockLieType, laitCruLitres: l.laitCruLitres, recolteId: l.produit?.recolteId ?? null, categorie: figee?.categorie ?? l.produit?.categorie ?? null }
    // Produit supprimé depuis la commande : reste la catégorie de la vente.
    const repli = l.produit ? null : vente.categorie
    const { atelier, categorie, recolteId } = gardees.length === vendues.length ? gardees[ordre] : {
      atelier: atelierProduitBoutique({ ...fiche, categorie: fiche.categorie ?? repli }),
      categorie: categorieProduitBoutique(fiche) ?? repli ?? 'autre',
      recolteId: fiche.recolteId,
    }
    return {
      ordre, libelle: l.nom, atelier, categorie, recolteId, quantite: l.quantite, unite: l.unite,
      ...(figee ? montantsDepuisTtc(totaux[ordre], figee.tauxBp / 100, taxeComprise(totaux[ordre], figee.tauxBp, figeesLe)) : montantsDepuisTtc(totaux[ordre], vente.tauxTVA)),
    }
  })
}

/** Parts d'une vente d'après son détail, `null` sans détail. Des lignes qui ne la referaient plus se répartissent son montant au prorata : le total de la ferme ne bouge pas. */
export function partsDuDetail(v: Pick<VenteEnLigne, 'montant'> & { lignes?: readonly LigneDetail[] }): Array<PartLigneEnLigne & { categorie: string }> | null {
  if (!v.lignes?.some((l) => l.montantTTC !== 0)) return null
  const exact = v.lignes.reduce((s, l) => s + arrondiCentimes(l.montantTTC), 0) === arrondiCentimes(v.montant)
  const signe = v.montant < 0 ? -1 : 1
  const montants = exact ? v.lignes.map((l) => l.montantTTC)
    : repartirAuProrata(Math.abs(v.montant), v.lignes.map((l) => Math.abs(l.montantTTC))).map((part) => signe * part)
  return v.lignes.map((l, i) => ({ module: bucketModuleCompta(l.atelier), categorie: l.categorie, libelle: l.libelle, montant: montants[i], recolteId: l.recolteId, quantite: l.quantite, unite: l.unite }))
}

/** Parts des lignes vendues, par identifiant de vente ; rien pour une vente d'un autre canal ou une commande offerte. */
export async function chargerPartsVentesEnLigne(db: Lecteur, userId: string, ventes: readonly VenteEnLigne[]): Promise<Map<number, PartLigneEnLigne[]>> {
  const parts = new Map<number, PartLigneEnLigne[]>()
  for (const v of ventes) {
    const detail = partsDuDetail(v)
    if (detail) parts.set(v.id, detail)
  }
  const commandeDe = new Map(ventes.flatMap((v) => {
    const commande = v.auto && !parts.has(v.id) ? commandeDeLEcriture(v) : null
    return commande == null ? [] : [[v.id, commande] as const]
  }))
  if (!commandeDe.size) return parts
  const commandes = await db.commandeBoutique.findMany({
    where: { userId, id: { in: [...new Set(commandeDe.values())] } },
    select: { id: true, lignes: {
      select: { nom: true, total: true, quantite: true, unite: true, stockLieType: true, laitCruLitres: true, produit: { select: { categorie: true, recolteId: true } } },
      orderBy: { id: 'asc' },
    } },
  })
  const lignesDe = new Map(commandes.map((c) => [c.id, c.lignes]))
  for (const v of ventes) {
    const lignes = (lignesDe.get(commandeDe.get(v.id) ?? -1) ?? []).filter((l) => l.total > 0)
    if (!lignes.length) continue
    const signe = v.montant < 0 ? -1 : 1
    const montants = repartirAuProrata(Math.abs(v.montant), lignes.map((l) => l.total))
    parts.set(v.id, lignes.map((l, i) => ({
      // Produit supprimé depuis : reste la catégorie figée sur l'écriture.
      module: atelierProduitBoutique({ stockLieType: l.stockLieType, laitCruLitres: l.laitCruLitres, recolteId: l.produit?.recolteId, categorie: l.produit ? l.produit.categorie : v.categorie }),
      montant: signe * montants[i], recolteId: l.produit?.recolteId ?? null, quantite: signe * l.quantite, unite: l.unite,
      libelle: l.nom, categorie: categorieProduitBoutique({ stockLieType: l.stockLieType, laitCruLitres: l.laitCruLitres, recolteId: l.produit?.recolteId, categorie: l.produit ? l.produit.categorie : v.categorie }),
    })))
  }
  return parts
}

/** Une part par atelier, dans l'ordre des modules. */
export function regrouperParAtelier(parts: readonly PartAtelier[]): PartAtelier[] {
  return MODULES_COMPTA.flatMap((module) => {
    const montant = Math.round(parts.filter((p) => p.module === module).reduce((s, p) => s + p.montant, 0) * 100) / 100
    return montant ? [{ module, montant }] : []
  })
}

/** Les mêmes ventes au centime, celles de la boutique portant en plus la part de chaque atelier. */
export async function repartirVentesEnLigne<V extends VenteEnLigne>(db: Lecteur, userId: string, ventes: readonly V[]): Promise<Array<V & Pick<VenteAVentiler, 'ateliers'>>> {
  const parts = await chargerPartsVentesEnLigne(db, userId, ventes)
  return lignesAuCentime(ventes, 'montant').map((v) => {
    const lignes = parts.get(v.id)
    return lignes ? { ...v, ateliers: regrouperParAtelier(lignes) } : v
  })
}
