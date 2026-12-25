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
 * les lignes de la commande, au prorata de leur total. L'annulation d'une
 * commande retire à chaque atelier et à chaque culture ce que sa vente leur
 * avait donné, à sa propre date (`vente-commande.ts`).
 */
import type { Prisma, PrismaClient } from '@prisma/client'
import { repartirAuProrata } from './categorie-fec'
import { commandeDeLEcriture } from './cle-reglement'
import { MODULES_COMPTA, type ModuleCompta } from './modules'
import type { PartAtelier, VenteAVentiler } from './ventilation-revenus'

type Lecteur = Prisma.TransactionClient | PrismaClient

/** Ce qu'il faut lire d'une vente pour retrouver la commande qui la porte. */
export const SELECT_VENTE_EN_LIGNE = { id: true, montant: true, categorie: true, auto: true, sourceType: true, sourceId: true, sourceRef: true } as const
export type VenteEnLigne = { id: number; montant: number; categorie: string | null; auto: boolean; sourceType: string | null; sourceId: number | null; sourceRef: string | null }

/** Part d'une ligne de commande dans sa vente ; négative pour une annulation, la quantité aussi. */
export interface PartLigneEnLigne { module: ModuleCompta; montant: number; recolteId: number | null; quantite: number; unite: string }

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

/** Parts des lignes de commande, par identifiant de vente ; rien pour une vente d'un autre canal ou une commande offerte. */
export async function chargerPartsVentesEnLigne(db: Lecteur, userId: string, ventes: readonly VenteEnLigne[]): Promise<Map<number, PartLigneEnLigne[]>> {
  const commandeDe = new Map(ventes.flatMap((v) => {
    const commande = v.auto ? commandeDeLEcriture(v) : null
    return commande == null ? [] : [[v.id, commande] as const]
  }))
  const parts = new Map<number, PartLigneEnLigne[]>()
  if (!commandeDe.size) return parts
  const commandes = await db.commandeBoutique.findMany({
    where: { userId, id: { in: [...new Set(commandeDe.values())] } },
    select: { id: true, lignes: {
      select: { total: true, quantite: true, unite: true, stockLieType: true, laitCruLitres: true, produit: { select: { categorie: true, recolteId: true } } },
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

/** Les mêmes ventes, celles de la boutique portant en plus la part de chaque atelier. */
export async function repartirVentesEnLigne<V extends VenteEnLigne>(db: Lecteur, userId: string, ventes: readonly V[]): Promise<Array<V & Pick<VenteAVentiler, 'ateliers'>>> {
  const parts = await chargerPartsVentesEnLigne(db, userId, ventes)
  return ventes.map((v) => {
    const lignes = parts.get(v.id)
    return lignes ? { ...v, ateliers: regrouperParAtelier(lignes) } : v
  })
}
