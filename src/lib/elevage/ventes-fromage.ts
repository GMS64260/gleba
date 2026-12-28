import type { Prisma } from '@prisma/client'
import prisma from '@/lib/prisma'
import { deviseCouranteExploitation } from '@/lib/comptabilite/devise-reglement'
import { chargerVentesCaisseFromage } from '@/lib/caisse/ventes-fromage-caisse'
import { refAnnulationCommande } from '@/lib/comptabilite/cle-reglement'
import { projeterVentesBoutiqueFromage } from './ventes-fromage-boutique'
import { projeterVentesFromage, type PeriodeVentesFromage, type PieceEcarteeFromage } from './economie-lait-ventes'

/** Lecteur commun à Économie du lait, Cave et Comptabilité > Stocks.
 * Les liens techniques de facture ne sont retenus que pour les lots du tenant.
 * Les fromages vendus en caisse de marché sont repris de leurs tickets, ceux
 * de la boutique en ligne de leurs commandes.
 */
export async function chargerVentesFromage(userId: string, periode?: PeriodeVentesFromage, options: { lotIds?: string[]; valorisation?: boolean; ecartees?: PieceEcarteeFromage[] } = {}) {
  // Une facturation concurrente ne peut être lue entre la vente native et sa pièce.
  return prisma.$transaction(tx => lireVentesFromage(tx, userId, periode, options), { isolationLevel: 'RepeatableRead' })
}

async function lireVentesFromage(db: Prisma.TransactionClient, userId: string, periode: PeriodeVentesFromage | undefined, options: { lotIds?: string[]; valorisation?: boolean; ecartees?: PieceEcarteeFromage[] }) {
  const lots = await db.lotFromage.findMany({ where: { userId, ...(options.lotIds ? { id: { in: options.lotIds } } : {}) }, select: { id: true, typeFromage: true, nbPieces: true, poidsTotalKg: true } })
  if (!lots.length) return []
  const ids = lots.map(l => l.id)
  const lienFromage = { articleStockType: 'fromage', articleStockId: { in: ids } }
  const lienAtelier = { userId, lotFromageId: { in: ids } }
  const [atelier, mouvements, factures, exploitation, caisse, boutique] = await Promise.all([
    db.venteProduit.findMany({ where: lienAtelier, select: { id: true, lotFromageId: true, date: true, annule: true, factureId: true, quantite: true, unite: true, prixTotal: true,
      mouvementsFromage: { where: { userId }, select: { poidsKg: true } } } }),
    db.mouvementStockCommercial.findMany({
      where: { userId, fromageId: { in: ids }, nature: { in: ['livraison', 'retour'] },
        OR: [{ document: { userId } }, { facture: { userId } }] },
      select: { id: true, fromageId: true, date: true, quantite: true, unite: true, poidsKg: true, factureId: true, documentId: true,
        facture: { select: { userId: true } }, document: { select: { userId: true, factureId: true, facture: { select: { userId: true } } } } },
    }),
    db.facture.findMany({ where: { userId, OR: [
      { lignes: { some: lienFromage } },
      { ventesProduits: { some: lienAtelier } },
      { factureOrigineRef: { userId, OR: [{ lignes: { some: lienFromage } }, { ventesProduits: { some: lienAtelier } }] } },
    ] }, select: { id: true, numero: true, type: true, statut: true, date: true, factureOrigineId: true, totalTTC: true, emetteurSnapshot: true,
      ventesProduits: { where: { userId }, select: { lotFromageId: true, unite: true, quantite: true, prixTotal: true } },
      lignes: { select: { articleStockType: true, articleStockId: true, unite: true, quantite: true, montantTTC: true } } } }),
    db.exploitation.findUnique({ where: { userId }, select: { devise: true, territoire: true } }),
    chargerVentesCaisseFromage(db, userId, ids),
    chargerVentesBoutiqueFromage(db, userId, ids),
  ])
  return projeterVentesFromage({
    lots: lots.map(l => ({ ...l, poidsTotalKg: Number(l.poidsTotalKg) })),
    atelier: atelier.flatMap(v => v.lotFromageId == null ? [] : [{ ...v, lotFromageId: v.lotFromageId, poidsKg: v.mouvementsFromage.reduce((s, m) => s + Number(m.poidsKg), 0) }]),
    mouvements: mouvements.flatMap(m => m.fromageId == null ? [] : [{ ...m, lotFromageId: m.fromageId,
      factureId: m.facture?.userId === userId ? m.factureId : m.document?.userId === userId && m.document.facture?.userId === userId ? m.document.factureId : null }]),
    factures: factures.map(f => ({ ...f, ventesAtelier: f.ventesProduits })),
    directes: [...caisse, ...boutique],
  }, deviseCouranteExploitation(exploitation), periode, options.valorisation, options.ecartees)
}

/**
 * Fromages sortis de la cave par une commande de la boutique en ligne (produit
 * relié à un type de fromage). Lecture seule : la recette est celle de la
 * commande, déjà en comptabilité.
 */
async function chargerVentesBoutiqueFromage(db: Prisma.TransactionClient, userId: string, lotIds: string[]) {
  // Une ligne peut être servie sur plusieurs lots, dont certains absents de
  // `lotIds` (la cave ne charge que les lots qui ont encore des pièces, et le
  // plus ancien se vide le premier). Le montant se répartit sur TOUS les lots
  // servis ; seuls les lots demandés sont ensuite rendus.
  const lignes = await db.mouvementStockCommercial.findMany({
    where: { userId, fromageId: { in: lotIds }, commandeBoutique: { userId }, ligneCommandeBoutiqueId: { not: null } },
    select: { ligneCommandeBoutiqueId: true }, distinct: ['ligneCommandeBoutiqueId'],
  })
  if (!lignes.length) return []
  const demandes = new Set(lotIds)
  const mouvements = await db.mouvementStockCommercial.findMany({
    where: { userId, fromageId: { not: null }, commandeBoutique: { userId }, ligneCommandeBoutiqueId: { in: lignes.map(l => l.ligneCommandeBoutiqueId!) } },
    select: { fromageId: true, date: true, quantite: true, unite: true, poidsKg: true, commandeBoutiqueId: true, ligneCommandeBoutiqueId: true,
      ligneCommandeBoutique: { select: { total: true } },
      commandeBoutique: { select: { venteManuelleId: true, createdAt: true } } },
  })
  // La vente d'une commande annulée reste en décembre ; l'écriture qui la reprend porte la date de janvier.
  const annulations = new Map((await db.venteManuelle.findMany({
    where: { userId, sourceType: 'commande_boutique', sourceRef: { in: [...new Set(mouvements.flatMap(m => m.commandeBoutiqueId == null ? [] : [refAnnulationCommande(m.commandeBoutiqueId)]))] } },
    select: { sourceRef: true, date: true },
  })).map(v => [v.sourceRef, v.date]))
  return projeterVentesBoutiqueFromage(mouvements.flatMap(m => m.fromageId == null || m.commandeBoutiqueId == null || m.ligneCommandeBoutiqueId == null || !m.commandeBoutique || !m.ligneCommandeBoutique ? [] : [{
    lotFromageId: m.fromageId, date: m.date, quantite: m.quantite, unite: m.unite, poidsKg: m.poidsKg,
    commandeId: m.commandeBoutiqueId, ligneId: m.ligneCommandeBoutiqueId, totalLigne: m.ligneCommandeBoutique.total,
    recette: m.commandeBoutique.venteManuelleId != null ? m.commandeBoutique.createdAt : null,
    annulee: annulations.get(refAnnulationCommande(m.commandeBoutiqueId)) ?? null,
  }])).filter(v => demandes.has(v.lotFromageId))
}
