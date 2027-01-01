import type { Prisma } from '@prisma/client'
import prisma from '@/lib/prisma'
import type { VenteCommercialeVerger } from './suivi-commercial-types'
import { chargerVentesCaisseVerger } from '@/lib/caisse/verger-caisse'
import { repartirAuProrata } from '@/lib/comptabilite/categorie-fec'
import { deviseCouranteExploitation, monnaieFacture } from '@/lib/comptabilite/devise-reglement'
import { monnaieCommande, monnaieVente, SELECT_CONTEXTE_FISCAL_COMMANDE, SELECT_CONTEXTE_FISCAL_VENTE } from '@/lib/comptabilite/devise-vente'
import { avecDeviseVersee } from '@/lib/comptabilite/devise-ecritures'
import { arrondir } from '@/lib/commercial/regles'

type Nature = 'fruit' | 'bois'
type Ligne = { articleStockType: string | null; articleStockId: string | null; montantTTC: number }
type Facture = { id: number; numero: string; statut: string; type: string; totalTTC: number; date: Date;
  clientNom: string; factureOrigineId: number | null; emetteurSnapshot: unknown; lignes: Ligne[] }
const active = (f: Facture) => !['brouillon', 'annulee'].includes(f.statut)

/** Les quantités viennent des mouvements ; la recette vient une seule fois de
 * la facture et de ses avoirs. Un retour physique seul ne réduit pas la recette. */
export async function chargerSuiviCommercialVerger(
  userId: string,
  nature: Nature,
  ids: number[],
  db: Prisma.TransactionClient = prisma,
): Promise<Map<number, VenteCommercialeVerger[]>> {
  const resultat = new Map<number, VenteCommercialeVerger[]>()
  if (!ids.length) return resultat
  const mouvements = await db.mouvementStockCommercial.findMany({
    where: { userId, nature: 'livraison', origineRetourId: null, ...(nature === 'fruit' ? { fruitId: { in: ids } } : { boisId: { in: ids } }) },
    select: {
      id: true, fruitId: true, boisId: true, quantite: true, unite: true, date: true, factureId: true,
      document: { select: { id: true, userId: true, numero: true, clientNom: true, factureId: true, emetteurSnapshot: true } },
      ligneDocument: { select: { quantite: true, montantTTC: true } },
      ligneFacture: { select: { quantite: true, montantTTC: true } },
      retour: { select: { userId: true, quantite: true } },
    },
    orderBy: [{ date: 'desc' }, { id: 'asc' }],
  })
  const idsFactures = [...new Set(mouvements.flatMap(m => {
    const id = m.factureId ?? (m.document?.userId === userId ? m.document.factureId : null)
    return id == null ? [] : [id]
  }))]
  const factures = idsFactures.length ? await db.facture.findMany({
    where: { userId, OR: [{ id: { in: idsFactures } }, { type: 'avoir', factureOrigineId: { in: idsFactures } }] },
    select: { id: true, numero: true, statut: true, type: true, totalTTC: true, date: true, clientNom: true, factureOrigineId: true, emetteurSnapshot: true,
      lignes: { select: { articleStockType: true, articleStockId: true, montantTTC: true } } },
  }) : []
  const parFacture = new Map(factures.filter(f => f.type !== 'avoir').map(f => [f.id, f]))
  const groupes = new Map<string, { lotId: number; vente: VenteCommercialeVerger }>()
  for (const m of mouvements) {
    const lotId = nature === 'fruit' ? m.fruitId : m.boisId
    if (lotId == null || m.quantite <= 0) continue
    const document = m.document?.userId === userId ? m.document : null
    const factureId = m.factureId ?? document?.factureId
    const facture = factureId == null ? null : parFacture.get(factureId) ?? null
    if (!document && !facture) continue
    // Plusieurs BL du même lot regroupés sur une facture : une seule recette.
    const cle = `${lotId}:${facture ? 'facture:' + facture.id : 'livraison:' + document!.id}`
    let groupe = groupes.get(cle)
    if (!groupe) {
      groupe = { lotId, vente: { cle, date: (facture?.date ?? m.date).toISOString(), quantiteLivree: 0, quantiteRetournee: 0,
        quantiteNette: 0, unite: m.unite, devise: monnaieFacture(facture ? facture.emetteurSnapshot : document?.emetteurSnapshot, facture?.date ?? m.date) ?? (facture ? '' : 'EUR'), montantLivre: 0, revenuTTC: 0, montantAvoirs: 0, documents: [],
        facture: facture ? { id: facture.id, numero: facture.numero, statut: facture.statut } : null,
        clientNom: facture?.clientNom ?? document!.clientNom } }
      if (facture && active(facture) && groupe.vente.devise === '') groupe.vente.revenuTTC = null
      if (facture && active(facture) && groupe.vente.devise !== '') {
        const duLot = (l: Ligne) => l.articleStockType === nature && l.articleStockId === String(lotId)
        const lignes = facture.lignes.filter(duLot)
        // Une facture commerciale sans lien de ligne ne permet pas d'inventer
        // une ventilation entre plusieurs lots.
        groupe.vente.revenuTTC = lignes.length ? lignes.reduce((s, l) => s + l.montantTTC, 0) : null
        for (const avoir of factures.filter(f => f.type === 'avoir' && f.factureOrigineId === facture.id && active(f))) {
          if (monnaieFacture(avoir.emetteurSnapshot, avoir.date) !== groupe.vente.devise) {
            groupe.vente.revenuTTC = null
            continue
          }
          const liees = avoir.lignes.filter(duLot)
          let montant = liees.reduce((s, l) => s + l.montantTTC, 0)
          const libres = avoir.lignes.filter(l => !l.articleStockType)
          const sansLignes = avoir.lignes.length === 0
          if (sansLignes || libres.some(l => l.montantTTC !== 0)) {
            if (facture.lignes.length > 0 && facture.lignes.every(duLot)) montant += sansLignes ? avoir.totalTTC : libres.reduce((s, l) => s + l.montantTTC, 0)
            else if (avoir.totalTTC !== 0) groupe.vente.revenuTTC = null
          }
          groupe.vente.montantAvoirs += montant
          if (groupe.vente.revenuTTC != null) groupe.vente.revenuTTC -= montant
        }
      }
      groupes.set(cle, groupe)
    }
    const v = groupe.vente
    v.quantiteLivree += m.quantite
    if (m.retour?.userId === userId) v.quantiteRetournee += Math.abs(m.retour.quantite)
    const ligne = m.ligneDocument ?? m.ligneFacture
    if (ligne && ligne.quantite > 0) v.montantLivre += ligne.montantTTC * m.quantite / ligne.quantite
    if (document && !v.documents.some(d => d.id === document.id)) v.documents.push({ id: document.id, numero: document.numero })
  }
  const autres = await Promise.all([nature === 'fruit' ? ventesBoutique(db, userId, ids) : [], chargerVentesCaisseVerger(db, userId, nature, ids)])
  for (const { lotId, vente } of autres.flat()) groupes.set(vente.cle, { lotId, vente })
  for (const { lotId, vente } of groupes.values()) {
    vente.quantiteNette = Math.max(0, vente.quantiteLivree - vente.quantiteRetournee)
    vente.montantLivre = arrondir(vente.montantLivre)
    vente.montantAvoirs = arrondir(vente.montantAvoirs)
    if (vente.revenuTTC != null) vente.revenuTTC = arrondir(vente.revenuTTC)
    const lots = resultat.get(lotId) ?? []
    lots.push(vente)
    resultat.set(lotId, lots)
  }
  return resultat
}

/**
 * Fruits sortis pour une commande de la boutique. La recette est celle de la
 * commande, répartie entre les lots servis selon les quantités : zéro tant
 * qu'elle n'est pas en comptabilité. Une commande annulée a rendu ses lots :
 * elle ne laisse aucune vente.
 */
async function ventesBoutique(db: Prisma.TransactionClient, userId: string, ids: number[]) {
  const deCommande = { userId, nature: 'livraison', origineRetourId: null, retour: null, documentId: null, factureId: null,
    commandeBoutique: { userId, statut: { not: 'annulee' } } } satisfies Prisma.MouvementStockCommercialWhereInput
  const lignes = await db.mouvementStockCommercial.findMany({
    where: { ...deCommande, fruitId: { in: ids }, ligneCommandeBoutiqueId: { not: null } },
    select: { ligneCommandeBoutiqueId: true }, distinct: ['ligneCommandeBoutiqueId'],
  })
  if (!lignes.length) return []
  // Tous les lots servis sur ces lignes, même non demandés : ils portent une part du montant.
  const [mouvements, exploitation] = await Promise.all([
    db.mouvementStockCommercial.findMany({
      where: { ...deCommande, ligneCommandeBoutiqueId: { in: lignes.map(l => l.ligneCommandeBoutiqueId!) } },
      select: { fruitId: true, quantite: true, unite: true, date: true, ligneCommandeBoutiqueId: true, ligneCommandeBoutique: { select: { total: true } },
        commandeBoutique: { select: { id: true, numero: true, clientNom: true, venteManuelleId: true, ...SELECT_CONTEXTE_FISCAL_COMMANDE,
          venteManuelle: { select: { id: true, auto: true, sourceType: true, sourceId: true, sourceRef: true, ...SELECT_CONTEXTE_FISCAL_VENTE } } } } },
      orderBy: { id: 'asc' },
    }),
    db.exploitation.findUnique({ where: { userId }, select: { devise: true, territoire: true } }),
  ])
  // Devise de chaque commande, pas celle du jour : une commande payée en euros
  // passait en francs quand la ferme changeait de territoire, sans conversion
  // (revue du 2026-12-31). Ordre : contexte figé de la commande, puis sa recette
  // (contexte figé, à défaut ses versements), puis la devise courante. Inconnue :
  // devise vide et recette hors total, comme une facture illisible.
  const deviseCourante = deviseCouranteExploitation(exploitation)
  const recettes = new Map((await avecDeviseVersee(userId, mouvements.flatMap(m => (m.commandeBoutique?.venteManuelle ? [m.commandeBoutique.venteManuelle] : [])), deviseCourante, db)).map(r => [r.id, r]))
  const deviseDe = (commande: NonNullable<(typeof mouvements)[number]['commandeBoutique']>) => {
    if ((commande as { fiscaliteSnapshot?: unknown }).fiscaliteSnapshot != null) return monnaieCommande(commande, deviseCourante)
    const recette = commande.venteManuelle ? recettes.get(commande.venteManuelle.id) : null
    return recette ? monnaieVente(recette, deviseCourante) : deviseCourante
  }
  const ventes = new Map<string, { lotId: number; vente: VenteCommercialeVerger }>()
  for (const ligneId of new Set(mouvements.map(m => m.ligneCommandeBoutiqueId))) {
    const servis = mouvements.filter(m => m.ligneCommandeBoutiqueId === ligneId && m.quantite > 0)
    if (!servis.length) continue
    const parts = repartirAuProrata(servis[0].ligneCommandeBoutique?.total ?? 0, servis.map(m => m.quantite))
    servis.forEach((m, i) => {
      const lotId = m.fruitId, commande = m.commandeBoutique
      if (lotId == null || !commande || !ids.includes(lotId)) return
      const cle = `${lotId}:boutique:${commande.id}`
      const devise = deviseDe(commande) ?? ''
      const vente: VenteCommercialeVerger = ventes.get(cle)?.vente ?? { cle, date: m.date.toISOString(), quantiteLivree: 0, quantiteRetournee: 0, quantiteNette: 0, unite: m.unite, devise,
        montantLivre: 0, revenuTTC: devise === '' ? null : 0, montantAvoirs: 0, documents: [], facture: null, boutique: { numero: commande.numero }, clientNom: commande.clientNom }
      vente.quantiteLivree += m.quantite
      vente.montantLivre += parts[i]
      if (commande.venteManuelleId != null && vente.revenuTTC != null) vente.revenuTTC += parts[i]
      ventes.set(cle, { lotId, vente })
    })
  }
  return [...ventes.values()]
}
