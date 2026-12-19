import prisma from '@/lib/prisma'
import { ajouterQuantite, type QuantiteParUnite } from '@/lib/recolte/quantites'
import type { UniteQuantite } from '@/lib/recolte/projection'
import { repartirAvoirSurOrigine } from './repartition-avoir'

const LIGNES_LUES = {
  select: { articleStockType: true, articleStockId: true, tauxTVA: true, quantite: true, unite: true, montantTTC: true },
  orderBy: [{ ordre: 'asc' as const }, { id: 'asc' as const }],
}

export interface RevenuCulture {
  revenus: number
  quantiteVendueParUnite: QuantiteParUnite
}

/** Vente directe ou facture : un seul revenu, à sa date de vente ou d'émission.
 * Les BL non facturés et les retours physiques ne sont pas des revenus.
 * Une ligne libre sans lien technique reste non affectée à une culture.
 * Un avoir se déduit à sa propre date. Saisi par taux sur une facture à ligne
 * de stock (bon de livraison facturé, facture depuis les stocks), il se
 * répartit au prorata TTC des lignes d'origine au même taux
 * (`repartition-avoir.ts`, revue du 2026-12-19) ; la part d'une ligne libre ou
 * d'un autre stock reste non affectée. Sans ligne de stock à l'origine, il suit
 * `Recolte.factureId`. Il ne retire de quantité que par une ligne liée. */
export async function chargerRevenusCultures(userId: string, debut: Date, fin: Date) {
  const [directes, factures] = await Promise.all([
    prisma.recolte.findMany({
      where: { userId, statut: 'vendu', factureId: null, dateVente: { gte: debut, lte: fin } },
      select: { cultureId: true, quantite: true, unite: true, prixKg: true, prixTotal: true },
    }),
    prisma.facture.findMany({
      where: { userId, date: { gte: debut, lte: fin }, statut: { notIn: ['annulee', 'brouillon'] } },
      select: { id: true, type: true, totalTTC: true, factureOrigineId: true,
        lignes: LIGNES_LUES,
      },
    }),
  ])
  // Lignes de la facture d'origine de chaque avoir, y compris hors période :
  // un avoir sans lien de stock suit sa facture d'origine.
  const lignesOrigine = new Map(factures.filter((f) => f.type !== 'avoir').map((f) => [f.id, f.lignes]))
  const manquantes = [...new Set(factures.flatMap((f) => (f.type === 'avoir' && f.factureOrigineId != null && !lignesOrigine.has(f.factureOrigineId) ? [f.factureOrigineId] : [])))]
  if (manquantes.length) {
    const origines = await prisma.facture.findMany({ where: { userId, id: { in: manquantes } }, select: { id: true, lignes: LIGNES_LUES } })
    for (const o of origines) lignesOrigine.set(o.id, o.lignes)
  }
  const idsFactures = [...new Set(factures.flatMap(f => [f.id, ...(f.factureOrigineId ? [f.factureOrigineId] : [])]))]
  const idsLots = [...new Set([...factures.flatMap(f => f.lignes), ...[...lignesOrigine.values()].flat()]
    .filter(l => l.articleStockType === 'recolte' && /^[1-9]\d*$/.test(l.articleStockId ?? ''))
    .map(l => Number(l.articleStockId)))]
  const lots = idsFactures.length || idsLots.length ? await prisma.recolte.findMany({
    where: { userId, OR: [...(idsFactures.length ? [{ factureId: { in: idsFactures } }] : []), ...(idsLots.length ? [{ id: { in: idsLots } }] : [])] },
    select: { id: true, cultureId: true, factureId: true, quantite: true, unite: true, prixTotal: true, prixKg: true },
  }) : []
  const parLot = new Map(lots.map(l => [String(l.id), l]))
  const legacyParFacture = new Map<number, typeof lots>()
  for (const lot of lots) {
    if (lot.factureId == null) continue
    const lies = legacyParFacture.get(lot.factureId) ?? []
    lies.push(lot); legacyParFacture.set(lot.factureId, lies)
  }
  const resultat = new Map<number, RevenuCulture>()
  // Un lot d'inventaire (sans culture) n'a pas de culture à créditer : sa vente
  // reste dans les totaux, pas dans le revenu d'une culture.
  const ajouter = (cultureId: number | null, revenus: number, quantite = 0, unite: string | null = 'kg') => {
    if (cultureId == null) return
    const r = resultat.get(cultureId) ?? { revenus: 0, quantiteVendueParUnite: {} }
    r.revenus += revenus
    if (quantite) ajouterQuantite(r.quantiteVendueParUnite, (unite ?? 'kg') as UniteQuantite, quantite)
    resultat.set(cultureId, r)
  }
  for (const r of directes) ajouter(r.cultureId, r.prixTotal || r.quantite * (r.prixKg ?? 0), r.quantite, r.unite)
  for (const f of factures) {
    const signe = f.type === 'avoir' ? -1 : 1
    const liees = f.lignes.filter(l => l.articleStockType === 'recolte')
    if (liees.length) {
      for (const l of liees) {
        const lot = parLot.get(l.articleStockId ?? '')
        if (lot) ajouter(lot.cultureId, signe * l.montantTTC, l.unite === (lot.unite ?? 'kg') ? signe * l.quantite : 0, lot.unite)
      }
      continue
    }
    if (f.lignes.some(l => l.articleStockType)) continue
    // Avoir sur une facture à ligne de stock : réparti sur les lignes
    // d'origine, la part d'une ligne de récolte revenant à sa culture. Jamais
    // de repli sur `Recolte.factureId`, que ces factures ne posent pas.
    const origine = f.type === 'avoir' && f.factureOrigineId != null ? lignesOrigine.get(f.factureOrigineId) : undefined
    if (origine?.some(l => l.articleStockType)) {
      const parts = repartirAvoirSurOrigine(f, origine)
      origine.forEach((l, i) => {
        const lot = l.articleStockType === 'recolte' && parts[i] > 0 ? parLot.get(l.articleStockId ?? '') : undefined
        if (lot) ajouter(lot.cultureId, -parts[i])
      })
      continue
    }
    // Ancienne vente directe facturée : factureId sur la récolte, sans ligne
    // de stock. Un avoir corrige la recette mais n'invente pas de retour.
    const legacy = legacyParFacture.get(f.type === 'avoir' ? f.factureOrigineId ?? -1 : f.id) ?? []
    if (legacy.length === 1) {
      const lot = legacy[0]
      ajouter(lot.cultureId, signe * f.totalTTC, f.type === 'avoir' ? 0 : lot.quantite, lot.unite)
    } else if (legacy.length > 1 && f.type !== 'avoir') {
      const somme = legacy.reduce((s,l) => s + (l.prixTotal || l.quantite * (l.prixKg ?? 0)), 0)
      // Sans égalité de montants, on n'invente aucune répartition.
      if (Math.abs(somme - f.totalTTC) < 0.005) for (const lot of legacy) {
        ajouter(lot.cultureId, lot.prixTotal || lot.quantite * (lot.prixKg ?? 0), lot.quantite, lot.unite)
      }
    }
  }
  return resultat
}
