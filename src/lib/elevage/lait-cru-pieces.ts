import type { Prisma } from '@prisma/client'
import { litresLaitCruLigne } from '@/lib/boutique/lait-cru'
import { monnaieFacture } from '@/lib/comptabilite/devise-reglement'
import type { Devise } from '@/lib/territoires'
import { MOTIF_DEVISE, MOTIF_ORIGINE_ECARTEE, type PieceEcarteeFromage } from './economie-lait-ventes'

/**
 * Lait cru de l'exploitation vendu par bon de livraison ou facture : article
 * de la boutique déclaré en litres (`lait-cru.ts`). Revue du 2026-12-19 :
 * seules les commandes payées en ligne entraient dans le bilan du lait et
 * dans Économie du lait.
 *
 * Une seule règle, sur le seul fait commun au bon et à la facture, la sortie
 * de stock : les litres comptent au jour où elle a lieu, moins ce qui est
 * rendu ; le montant compte à la date de la facture, moins ses avoirs.
 * Facturer un bon ne crée pas de seconde sortie : rien n'est compté deux fois.
 * Lecture seule : aucune vente ni recette n'est créée.
 *
 * Une commande en ligne est déjà comptée par sa propre ligne : exclue ici.
 */
const SORTIE_LAIT = {
  laitCruLitres: { not: null }, nature: 'livraison', quantite: { gt: 0 }, origineRetourId: null, commandeBoutiqueId: null,
} satisfies Prisma.MouvementStockCommercialWhereInput

export const MOTIF_AVOIR_LAIT = 'Avoir partiel sur une facture qui ne contient pas que du lait cru : la part du lait n’est pas connue.'

/** Litres sortis par bon ou facture, au jour de la sortie, retours déduits. */
export async function sortiesLaitCruPieces(
  db: Pick<Prisma.TransactionClient, 'mouvementStockCommercial'>,
  userId: string,
  plage: { gte: Date; lte: Date },
): Promise<Array<{ id: string; date: Date; litres: number }>> {
  const sorties = await db.mouvementStockCommercial.findMany({
    where: { ...SORTIE_LAIT, userId, date: plage, OR: [{ documentId: { not: null } }, { factureId: { not: null } }] },
    select: { id: true, date: true, quantite: true, laitCruLitres: true, retour: { select: { quantite: true } } },
  })
  return sorties
    // Un retour porte une quantité négative.
    .map((m) => ({ id: m.id, date: m.date, litres: litresLaitCruLigne({ quantite: m.quantite + (m.retour?.quantite ?? 0), laitCruLitres: m.laitCruLitres }) }))
    .filter((m) => m.litres > 0)
}

type PieceLait = { id: number; numero: string | null; statut: string; date: Date; totalTTC: number }
/** `laitTTC` : part de lait cru de la facture, lue sur les lignes sorties du stock. */
export type FactureLaitCru = PieceLait & { type: string; emetteurSnapshot: unknown; laitTTC: number; avoirs: PieceLait[]
  /** Facture d'une vente d'élevage : la vente porte déjà la recette, seuls ses avoirs restent à déduire (FB-XC9SF2). */
  venteDirecte?: boolean }

const active = (f: { statut: string }) => !['brouillon', 'annulee'].includes(f.statut)
const centimes = (montant: number) => Math.round(montant * 100)

/**
 * Recette TTC de lait cru de la période. Un avoir est déduit quand la part du
 * lait est certaine : facture de lait seul, ou facture mixte que ses avoirs
 * soldent, dont tout le lait est rendu à la date du dernier. Sinon la pièce est
 * écartée et nommée, jamais répartie au prorata.
 */
export function recettesLaitCruPieces(
  factures: FactureLaitCru[],
  devise: Devise,
  periode: { debut: Date; fin: Date },
): { total: number; ecartees: PieceEcarteeFromage[] } {
  const dans = (d: Date) => d >= periode.debut && d <= periode.fin
  const ecartees: PieceEcarteeFromage[] = []
  const ecarter = (f: PieceLait, type: string, motif: string) => ecartees.push({ factureId: f.id, numero: f.numero, type, motif, typesFromage: [] })
  let total = 0
  for (const f of factures) {
    if (!active(f)) continue
    const lait = centimes(f.laitTTC)
    const entier = centimes(f.totalTTC)
    if (lait === 0) continue
    const lisible = f.venteDirecte === true || monnaieFacture(f.emetteurSnapshot, f.date) === devise
    if (!f.venteDirecte && dans(f.date)) {
      if (lisible) total += lait
      else ecarter(f, f.type, MOTIF_DEVISE)
    }
    const avoirs = f.avoirs.filter(active).sort((a, b) => a.date.getTime() - b.date.getTime() || a.id - b.id)
    const soldee = avoirs.reduce((s, a) => s + centimes(a.totalTTC), 0) >= entier
    avoirs.forEach((a, i) => {
      if (!dans(a.date)) return
      if (!lisible) ecarter(a, 'avoir', MOTIF_ORIGINE_ECARTEE)
      else if (lait === entier) total -= centimes(a.totalTTC)
      else if (!soldee) ecarter(a, 'avoir', MOTIF_AVOIR_LAIT)
      else if (i === avoirs.length - 1) total -= lait
    })
  }
  return { total: total / 100, ecartees }
}

/** Factures de lait cru de la période, et celles qu'un avoir de la période corrige. */
export async function chargerRecettesLaitCruPieces(
  db: Pick<Prisma.TransactionClient, 'facture'>,
  userId: string,
  periode: { debut: Date; fin: Date },
  devise: Devise,
) {
  const date = { gte: periode.debut, lte: periode.fin }
  const venteLait = { userId, lotFromageId: null, annule: false, type: { contains: 'lait', mode: 'insensitive' } } satisfies Prisma.VenteProduitWhereInput
  const avoirPeriode = { avoirsLies: { some: { userId, type: 'avoir', date } } } satisfies Prisma.FactureWhereInput
  const factures = await db.facture.findMany({
    where: {
      userId,
      type: { not: 'avoir' },
      OR: [
        { mouvementsStock: { some: { ...SORTIE_LAIT, userId } }, OR: [{ date }, avoirPeriode] },
        // Vente directe facturée : sans mouvement commercial, lue pour ses avoirs.
        { mouvementsStock: { none: { ...SORTIE_LAIT, userId } }, ventesProduits: { some: venteLait }, ...avoirPeriode },
      ],
    },
    select: {
      id: true, numero: true, type: true, statut: true, date: true, totalTTC: true, emetteurSnapshot: true,
      // La ligne du bon porte le montant convenu ; une facture directe, le sien.
      mouvementsStock: {
        where: { ...SORTIE_LAIT, userId },
        select: { ligneDocument: { select: { montantTTC: true } }, ligneFacture: { select: { montantTTC: true } } },
      },
      ventesProduits: { where: venteLait, select: { prixTotal: true } },
      avoirsLies: { where: { userId, type: 'avoir' }, select: { id: true, numero: true, statut: true, date: true, totalTTC: true } },
    },
  })
  return recettesLaitCruPieces(factures.map(({ mouvementsStock, ventesProduits, avoirsLies, ...f }) => ({
    ...f,
    venteDirecte: mouvementsStock.length === 0,
    laitTTC: mouvementsStock.length > 0
      ? mouvementsStock.reduce((s, m) => s + ((m.ligneDocument ?? m.ligneFacture)?.montantTTC ?? 0), 0)
      : ventesProduits.reduce((s, v) => s + v.prixTotal, 0),
    avoirs: avoirsLies,
  })), devise, periode)
}
