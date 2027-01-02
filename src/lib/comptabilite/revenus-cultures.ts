import prisma from '@/lib/prisma'
import { ajouterQuantite, type QuantiteParUnite } from '@/lib/recolte/quantites'
import { UNITES_QUANTITE } from '@/lib/recolte/projection'
import { arrondiEuros } from './arrondi'
import { chargerIdsRecoltesAvecMiroir } from './recoltes-vendues'
import { chargerAvoirsParOrigine } from './avoirs-precedents.server'
import { chargerRetoursFactures, partagerAvoirs } from './retours-factures'
import { normaliserUniteFacture } from './unites-facture'
import { chargerPartsVentesEnLigne, SELECT_VENTE_EN_LIGNE } from './ventes-en-ligne'

const LIGNES_LUES = {
  select: { articleStockType: true, articleStockId: true, tauxTVA: true, quantite: true, unite: true, montantTTC: true },
  orderBy: [{ ordre: 'asc' as const }, { id: 'asc' as const }],
}

export interface RevenuCulture {
  revenus: number
  quantiteVendueParUnite: QuantiteParUnite
}

/** Vente, ligne de facture ou part d'avoir rattachée à une culture, dans l'unité où elle s'est vendue. */
export interface VenteCulture { cultureId: number; unite: string; revenus: number; quantite: number }

/** Ventes réunies par unité. `prixMoyen` est nul quand la quantité manque : le revenu reste, le ratio non. */
export interface VentesUnite { unite: string; revenus: number; quantite: number; prixMoyen: number | null }

/** Unité de vente : celle des récoltes (`kg`, `piece`…), sinon son nom (« barquette »). Une « unité » est une pièce. */
const uniteDeVente = (unite: string | null) => {
  const nom = normaliserUniteFacture(unite) || 'kg'
  return nom === 'pièce' || nom === 'unité' ? 'piece' : nom
}

/**
 * Ventes d'une culture ou d'une espèce, unité par unité : 100 € vendus à la
 * pièce ne montent pas le prix du kilo (FB-YBJ1JF). Les unités des récoltes
 * d'abord, puis les autres par ordre alphabétique.
 */
export function ventesParUnite(ventes: ReadonlyArray<Omit<VentesUnite, 'prixMoyen'>>): VentesUnite[] {
  const parUnite = new Map<string, { revenus: number; quantite: number }>()
  for (const v of ventes) {
    const cumul = parUnite.get(v.unite) ?? { revenus: 0, quantite: 0 }
    parUnite.set(v.unite, { revenus: cumul.revenus + v.revenus, quantite: cumul.quantite + v.quantite })
  }
  const rang = (unite: string) => { const i = (UNITES_QUANTITE as readonly string[]).indexOf(unite); return i < 0 ? UNITES_QUANTITE.length : i }
  return [...parUnite].map(([unite, v]) => {
    // Au gramme avant de juger : des ventes toutes reprises laissent un reste de calcul, pas une quantité.
    const quantite = Math.round(v.quantite * 1000) / 1000
    return { unite, revenus: arrondiEuros(v.revenus), quantite, prixMoyen: quantite > 0 ? arrondiEuros(v.revenus / quantite) : null }
  }).sort((a, b) => rang(a.unite) - rang(b.unite) || a.unite.localeCompare(b.unite, 'fr'))
}

/** Vente directe, facture ou commande en ligne : un seul revenu, à sa date de vente ou d'émission.
 * Les BL non facturés et les retours physiques ne sont pas des revenus.
 * Une ligne libre sans lien technique reste non affectée à une culture.
 * Un avoir se déduit à sa propre date. Saisi par taux sur une facture à ligne
 * de stock (bon de livraison facturé, facture depuis les stocks), il se
 * répartit au prorata TTC des lignes d'origine au même taux
 * (`repartition-avoir.ts`, revue du 2026-12-19) ; la part d'une ligne libre ou
 * d'un autre stock reste non affectée. Sans ligne de stock à l'origine, il suit
 * `Recolte.factureId`. Il ne retire de quantité que par une ligne liée, par le
 * retour enregistré de la marchandise qu'il crédite, ou s'il achève de rendre
 * la facture (`retours-factures.ts`).
 * Une commande en ligne crédite les cultures des récoltes publiées qu'elle
 * vend, ligne par ligne, et son annulation les débite à sa date
 * (`ventes-en-ligne.ts`, revue du 2026-12-24). Une vente au marché de même,
 * d'après la récolte gardée sur chaque ligne (FB-XURSVP). Une ancienne récolte
 * « vendue » par la boutique, sans écriture propre, ne compte pas une seconde
 * fois. */
export async function chargerVentesCultures(userId: string, debut: Date, fin: Date): Promise<VenteCulture[]> {
  const [vendues, ventesEnLigne, factures] = await Promise.all([
    prisma.recolte.findMany({
      where: { userId, statut: 'vendu', factureId: null, dateVente: { gte: debut, lte: fin } },
      select: { id: true, cultureId: true, quantite: true, unite: true, prixKg: true, prixTotal: true,
        produitsBoutique: { where: { userId }, select: { id: true }, take: 1 } },
    }),
    prisma.venteManuelle.findMany({
      // Commandes en ligne, et toute vente dont le détail garde une récolte d'origine (vente au marché).
      where: { userId, date: { gte: debut, lte: fin }, OR: [{ auto: true, sourceType: 'commande_boutique' }, { lignes: { some: { recolteId: { not: null } } } }] },
      select: SELECT_VENTE_EN_LIGNE,
    }),
    prisma.facture.findMany({
      where: { userId, date: { gte: debut, lte: fin }, statut: { notIn: ['annulee', 'brouillon'] } },
      select: { id: true, type: true, totalTTC: true, factureOrigineId: true,
        lignes: LIGNES_LUES,
      },
    }),
  ])
  const publiees = vendues.filter((r) => r.produitsBoutique?.length)
  const avecMiroir = await chargerIdsRecoltesAvecMiroir(prisma, userId, publiees.map((r) => r.id))
  const directes = vendues.filter((r) => !r.produitsBoutique?.length || avecMiroir.has(r.id))
  const partsEnLigne = [...(await chargerPartsVentesEnLigne(prisma, userId, ventesEnLigne)).values()].flat().filter((p) => p.recolteId != null)
  // Lignes de la facture d'origine de chaque avoir, y compris hors période :
  // un avoir sans lien de stock suit sa facture d'origine.
  const lignesOrigine = new Map(factures.filter((f) => f.type !== 'avoir').map((f) => [f.id, f.lignes]))
  const manquantes = [...new Set(factures.flatMap((f) => (f.type === 'avoir' && f.factureOrigineId != null && !lignesOrigine.has(f.factureOrigineId) ? [f.factureOrigineId] : [])))]
  if (manquantes.length) {
    const origines = await prisma.facture.findMany({ where: { userId, id: { in: manquantes } }, select: { id: true, lignes: LIGNES_LUES } })
    for (const o of origines) lignesOrigine.set(o.id, o.lignes)
  }
  const idsFactures = [...new Set(factures.flatMap(f => [f.id, ...(f.factureOrigineId ? [f.factureOrigineId] : [])]))]
  // Une ligne désigne sa récolte, ou le produit de la boutique qui la publie.
  const lignesLues = [...factures.flatMap(f => f.lignes), ...[...lignesOrigine.values()].flat()]
  const idsLies = (type: string) => [...new Set(lignesLues.filter(l => l.articleStockType === type && /^[1-9]\d{0,8}$/.test(l.articleStockId ?? '')).map(l => Number(l.articleStockId)))]
  const idsProduits = idsLies('boutique')
  const recolteDuProduit = new Map((idsProduits.length ? await prisma.produitBoutique.findMany({
    where: { userId, id: { in: idsProduits }, recolteId: { not: null } }, select: { id: true, recolteId: true },
  }) : []).map(p => [String(p.id), p.recolteId!]))
  const idsLots = [...new Set([...idsLies('recolte'), ...recolteDuProduit.values(), ...partsEnLigne.map(p => p.recolteId!)])]
  const lots = idsFactures.length || idsLots.length ? await prisma.recolte.findMany({
    where: { userId, OR: [...(idsFactures.length ? [{ factureId: { in: idsFactures } }] : []), ...(idsLots.length ? [{ id: { in: idsLots } }] : [])] },
    select: { id: true, cultureId: true, factureId: true, quantite: true, unite: true, prixTotal: true, prixKg: true },
  }) : []
  const parLot = new Map(lots.map(l => [String(l.id), l]))
  const lotDeLaLigne = (l: { articleStockType: string | null; articleStockId: string | null }) =>
    parLot.get(l.articleStockType === 'recolte' ? l.articleStockId ?? '' : l.articleStockType === 'boutique' ? String(recolteDuProduit.get(l.articleStockId ?? '') ?? '') : '')
  // Avoirs sur une facture à ligne de stock : lus tous ensemble, chacun prend sa part après les précédents.
  const corrigees = [...new Set(factures.flatMap((f) => (f.type === 'avoir' && f.factureOrigineId != null && lignesOrigine.get(f.factureOrigineId)?.some((l) => l.articleStockType) ? [f.factureOrigineId] : [])))]
  const [avoirsEmis, retours] = await Promise.all([chargerAvoirsParOrigine(prisma, userId, corrigees), chargerRetoursFactures(prisma, userId, corrigees)])
  const partsAvoirs = new Map(corrigees.flatMap((id) => [...partagerAvoirs(avoirsEmis.get(id) ?? [], lignesOrigine.get(id)!, retours.get(id) ?? [])]))
  const legacyParFacture = new Map<number, typeof lots>()
  for (const lot of lots) {
    if (lot.factureId == null) continue
    const lies = legacyParFacture.get(lot.factureId) ?? []
    lies.push(lot); legacyParFacture.set(lot.factureId, lies)
  }
  const resultat: VenteCulture[] = []
  // Un lot d'inventaire (sans culture) n'a pas de culture à créditer : sa vente
  // reste dans les totaux, pas dans le revenu d'une culture.
  const ajouter = (cultureId: number | null, revenus: number, quantite: number, unite: string | null) => {
    // Une vente à la fois, comme au FEC (FB-88N2JL).
    if (cultureId != null) resultat.push({ cultureId, unite: uniteDeVente(unite), revenus: arrondiEuros(revenus), quantite })
  }
  for (const r of directes) ajouter(r.cultureId, r.prixTotal || r.quantite * (r.prixKg ?? 0), r.quantite, r.unite)
  for (const p of partsEnLigne) {
    const lot = parLot.get(String(p.recolteId))
    if (lot) ajouter(lot.cultureId, p.montant, p.quantite, p.unite)
  }
  for (const f of factures) {
    const signe = f.type === 'avoir' ? -1 : 1
    if (f.lignes.some(l => l.articleStockType)) {
      for (const l of f.lignes) {
        const lot = lotDeLaLigne(l)
        if (lot) ajouter(lot.cultureId, signe * l.montantTTC, signe * l.quantite, l.unite)
      }
      continue
    }
    // Avoir sur une facture à ligne de stock : réparti sur les lignes
    // d'origine, la part d'une ligne de récolte revenant à sa culture. Jamais
    // de repli sur `Recolte.factureId`, que ces factures ne posent pas.
    const origine = f.type === 'avoir' && f.factureOrigineId != null ? lignesOrigine.get(f.factureOrigineId) : undefined
    if (origine?.some(l => l.articleStockType)) {
      // La marchandise rendue, ou toute la vente si l'avoir achève de la rendre,
      // n'est plus vendue. Laissée, un lot remis en stock puis revendu comptait
      // deux fois ses kilos (revue du 2026-12-28).
      const { montants, quantites } = partsAvoirs.get(f.id) ?? { montants: [], quantites: [] }
      origine.forEach((l, i) => {
        const lot = montants[i] > 0 || quantites[i] > 0 ? lotDeLaLigne(l) : undefined
        if (lot) ajouter(lot.cultureId, 0 - montants[i], 0 - quantites[i], l.unite)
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

/** Revenu total de chaque culture, et ses quantités vendues dans les unités des récoltes. */
export async function chargerRevenusCultures(userId: string, debut: Date, fin: Date): Promise<Map<number, RevenuCulture>> {
  const resultat = new Map<number, RevenuCulture>()
  for (const v of await chargerVentesCultures(userId, debut, fin)) {
    const r = resultat.get(v.cultureId) ?? { revenus: 0, quantiteVendueParUnite: {} }
    r.revenus += v.revenus
    const unite = UNITES_QUANTITE.find((u) => u === v.unite)
    if (unite) ajouterQuantite(r.quantiteVendueParUnite, unite, v.quantite)
    resultat.set(v.cultureId, r)
  }
  return resultat
}
