import { verrouillerStockCommercial } from '@/lib/stocks/verrou-commercial'
export { verrouillerStockCommercial } from '@/lib/stocks/verrou-commercial'
import type { Prisma } from '@prisma/client'
import { controlerPromessesBoutique, lirePromessesBoutique, type PromessesBoutique } from '@/lib/boutique/stock-promis'
import { chargerCatalogueStock } from './catalogue-stock'
import { cleArticle, stockEstDenombrable, type ReferenceArticleStock } from './stock-types'
import { ErreurCommerciale } from './regles'
import { exigerArticleLu, sansNomLu } from './lot-de-document'
import { formatNombre } from '@/lib/format-utils'
import { livraisonFuture, finJourLivraison, dateEffetStockCommercial } from './dates-stock'
import { computeStockOeufsParLots } from '@/lib/elevage/stock-oeufs-lots'
import { CONSEIL_RETOUR_POSTERIEUR, revenuDepuis } from './solde-date'
import { dateIsoFacture } from '@/lib/facture-regles'
import { sortirStockRuche, verrouillerStockRuche } from '@/lib/elevage/stock-ruche'
import type { ProduitRuche, UniteProduitRuche } from '@/lib/elevage/produits-ruche'
import { poidsPiecesSansPeseeKg } from '@/lib/elevage/cave-fromage'
import { recalerEtatLotFromage, verdictsLotsFromage, verrouillerEtVerifierStockFromage } from '@/lib/elevage/stock-fromage'
import { ErreurDarEnCours } from '@/lib/phyto/refus-dar'
import { controlerSortieFromages } from './refus-fromage'
import { calculerStocksNet } from '@/lib/stocks-helpers'

type Tx = Prisma.TransactionClient
type Ligne = ReferenceArticleStock & { id?: string | number; description: string; quantite: number; unite: string; statutBio?: string | null; articleNom?: string | null }
type Origine = { documentId?: string; factureId?: number; commandeBoutiqueId?: number; numero: string; date: Date; confirmerLaitEcarte?: boolean; confirmerStockPromis?: boolean }

/** Le navigateur choisit une référence ; l'appartenance, l'unité et le bio viennent du serveur. */
export async function verifierLignesStock<T extends Ligne>(tx: Tx, userId: string, lignes: T[], dateEffet = new Date()): Promise<T[]> {
  if (!lignes.some((l) => l.articleStockType || l.articleStockId)) return lignes.map(sansNomLu)
  // Revue du 2026-12-19 : une DLC dépassée à la date de la pièce est refusée en
  // nommant le lot ; le catalogue l'écartait avec un refus générique qui
  // proposait une ligne libre. Le lait écarté se confirme à la sortie.
  const lotsFromage = lignes.filter((l) => l.articleStockType === 'fromage' && l.articleStockId).map((l) => l.articleStockId!)
  if (lotsFromage.length) {
    controlerSortieFromages((await verdictsLotsFromage(tx, userId, lotsFromage, dateEffet)).values(), {
      refus: 'Enregistrement refusé', verbe: 'vendre', confirmerLaitEcarte: true,
    })
  }
  const catalogue = new Map((await chargerCatalogueStock(userId, tx, dateEffet)).map((a) => [cleArticle(a), a]))
  return lignes.map((l) => {
    if (!l.articleStockType && !l.articleStockId) return sansNomLu(l)
    const a = catalogue.get(`${l.articleStockType}:${l.articleStockId}`)
    if (a?.blocageDar) throw new ErreurDarEnCours(a.blocageDar)
    if (!a) throw new ErreurCommerciale(`Le stock lié à « ${l.description} » n'est plus disponible. Choisissez un autre stock ou une ligne libre.`)
    exigerArticleLu(a, l)
    if (a.unite !== l.unite) throw new ErreurCommerciale(`Conservez l'unité du stock « ${a.nom} » : ${a.unite}.`, 400)
    if (stockEstDenombrable(a.unite) && !Number.isInteger(l.quantite)) throw new ErreurCommerciale(`« ${a.nom} » se compte en quantités entières.`, 400)
    return { ...sansNomLu(l), statutBio: a.statutBio }
  })
}

/** Les ressources sont verrouillées avant la séquence de facture, comme les ventes natives. */
export async function verrouillerStocksDesLignes(tx: Tx, userId: string, liees: Ligne[]) {
  if (!liees.some((l) => l.articleStockId)) return
  await verrouillerStockCommercial(tx, userId)
  // Même ordre que les ventes natives (œufs, ruche, cave) pour partager leurs verrous.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`gleba:stock-oeufs:${userId}`}))`
  for (const produit of [...new Set(liees.filter((l) => l.articleStockType === 'ruche').map((l) => l.articleStockId!))].sort()) {
    await verrouillerStockRuche(tx, userId, produit as ProduitRuche)
  }
  for (const id of [...new Set(liees.filter((l) => l.articleStockType === 'fromage').map((l) => l.articleStockId!))].sort()) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`gleba:fromage:${id}`}))`
  }
}

/**
 * Filtre des mouvements d'une origine. Une origine sans identifiant est
 * refusée : `{ factureId: undefined }` se lisait « tous les mouvements du
 * compte », si bien qu'une sortie ne faisait rien en silence et qu'un retour
 * aurait rendu tout le stock sorti par le compte.
 */
function filtreOrigineStock(origine: { documentId?: string; factureId?: number; commandeBoutiqueId?: number }) {
  if (origine.documentId) return { documentId: origine.documentId }
  if (origine.commandeBoutiqueId != null) return { commandeBoutiqueId: origine.commandeBoutiqueId }
  if (origine.factureId != null) return { factureId: origine.factureId }
  throw new ErreurCommerciale('Un mouvement de stock doit être relié à un document, une facture ou une commande.', 400)
}

/** Un BL livré OU une facture directe sort le stock ; facturer ce BL ne rappelle jamais cette fonction. */
export async function sortirStockCommercial(tx: Tx, userId: string, lignes: Ligne[], origine: Origine) {
  const liees = lignes.filter((l) => l.articleStockType || l.articleStockId)
  if (!liees.length) return
  if (livraisonFuture(origine.date)) throw new ErreurCommerciale('Une sortie de stock doit correspondre à une livraison réelle, aujourd’hui ou avant. Préparez un devis ou un BL pour une livraison future.', 400)
  await verrouillerStocksDesLignes(tx, userId, liees)
  const filtreOrigine = filtreOrigineStock(origine)
  let aSortir = liees
  if (origine.commandeBoutiqueId != null) {
    // Une commande se rejoue ligne par ligne : la ligne restée sans stock au
    // paiement sort à la livraison, sans redoubler celles déjà sorties.
    const sorties = await tx.mouvementStockCommercial.findMany({ where: { userId, ...filtreOrigine, origineRetourId: null }, select: { ligneCommandeBoutiqueId: true } })
    // Sans identifiant de ligne, rien ne distinguerait une ligne déjà sortie.
    if (liees.some((l) => !Number.isSafeInteger(Number(l.id)))) throw new ErreurCommerciale('Une sortie de commande doit désigner sa ligne.', 400)
    const lignesSorties = new Set(sorties.map((m) => m.ligneCommandeBoutiqueId))
    aSortir = liees.filter((l) => !lignesSorties.has(Number(l.id)))
    if (!aSortir.length) return
  } else {
    const deja = await tx.mouvementStockCommercial.count({ where: { userId, ...filtreOrigine, origineRetourId: null } })
    if (deja) return // reprise d'une même livraison / émission
  }
  // Revue du 2026-12-19 : un bon livré, une facture émise ou un devis facturé
  // relisent chaque lot de fromage au moment où il part, avant toute écriture.
  // DLC dépassée : refus ; lait écarté par un soin : confirmation (#decision du
  // 2026-12-19). La boutique juge ses lots en amont.
  let promesses: PromessesBoutique | null = null
  if (origine.commandeBoutiqueId == null) {
    const lotsFromage = aSortir.filter((l) => l.articleStockType === 'fromage' && l.articleStockId).map((l) => l.articleStockId!)
    if (lotsFromage.length) {
      controlerSortieFromages((await verdictsLotsFromage(tx, userId, lotsFromage, origine.date)).values(), {
        refus: origine.documentId ? 'Livraison refusée' : 'Facturation refusée',
        verbe: origine.documentId ? 'livrer' : 'facturer',
        confirmerLaitEcarte: origine.confirmerLaitEcarte === true,
      })
    }
    // FB-YZENNB (2026-12-24) : œufs, miel ou fromage promis à une commande en
    // ligne ne partent pas chez un autre client sans que l'éleveur tranche.
    if (!origine.confirmerStockPromis) promesses = await lirePromessesBoutique(tx, userId, aSortir.map((l) => l.articleStockType))
  }
  const dateLimite = finJourLivraison(origine.date)
  const catalogue = new Map((await chargerCatalogueStock(userId, tx, origine.date)).map((a) => [cleArticle(a), a]))
  for (const l of aSortir) {
    const a = catalogue.get(`${l.articleStockType}:${l.articleStockId}`)
    if (a?.blocageDar) throw new ErreurDarEnCours(a.blocageDar)
    if (!a) throw new ErreurCommerciale(`Stock indisponible pour « ${l.description} ». Actualisez les produits du document.`)
    if (l.unite !== a.unite || !Number.isFinite(l.quantite) || l.quantite <= 0 || (stockEstDenombrable(a.unite) && !Number.isInteger(l.quantite))) throw new ErreurCommerciale(`Quantité ou unité invalide pour « ${a.nom} ».`, 400)
    if (a.disponible != null && l.quantite > a.disponible + 1e-6) throw new ErreurCommerciale(`Stock insuffisant : ${a.nom}, ${formatNombre(a.disponible, 3)} ${a.unite} disponible(s), ${formatNombre(l.quantite, 3)} demandé(s).`)
    const instantSortie = new Date()
    const dateEffet = dateEffetStockCommercial({ date: origine.date, createdAt: instantSortie })
    const trace: Prisma.MouvementStockCommercialUncheckedCreateInput = {
      userId, documentId: origine.documentId, factureId: origine.factureId,
      ligneDocumentId: origine.documentId ? String(l.id) : undefined,
      ligneFactureId: origine.factureId != null && !origine.documentId && l.id != null ? Number(l.id) : undefined,
      commandeBoutiqueId: origine.commandeBoutiqueId,
      ligneCommandeBoutiqueId: origine.commandeBoutiqueId != null && l.id != null ? Number(l.id) : undefined,
      articleStockType: a.type, articleStockId: a.id, sourceNom: a.nom, unite: a.unite,
      quantite: l.quantite, date: dateEffet, createdAt: instantSortie,
    }
    const notes = `${origine.numero} · ${l.description}`
    if (a.type === 'recolte' || a.type === 'fruit' || a.type === 'bois') {
      // L'UPDATE conditionnel protège aussi contre une vente issue de l'ancien écran.
      let modifie: number
      if (a.type === 'recolte') {
        const lot = await tx.recolte.findFirstOrThrow({ where: { id: Number(a.id), userId } })
        const net = (await calculerStocksNet(userId, lot.especeId, tx))[lot.especeId]
        const disponibleNet = net?.unite === a.unite ? net.stockNet : net?.autresUnites[a.unite as keyof typeof net.autresUnites]
        if (disponibleNet != null && l.quantite > disponibleNet + 1e-6) throw new ErreurCommerciale(`Le stock de ${a.nom} est de ${formatNombre(disponibleNet, 3)} ${a.unite} (somme de ses lots en stock) : cette livraison le dépasse. Recomptez le stock de l’espèce s’il est plus grand.`)
        modifie = await tx.$executeRaw`UPDATE recoltes SET stock_disponible_commercial = COALESCE(stock_disponible_commercial, quantite) - ${l.quantite} WHERE id = ${Number(a.id)} AND user_id = ${userId} AND statut = 'en_stock' AND date <= ${dateLimite} AND NOT EXISTS (SELECT 1 FROM produits_boutique p WHERE p.user_id = ${userId} AND p.recolte_id = ${Number(a.id)}) AND COALESCE(stock_disponible_commercial, quantite) >= ${l.quantite}`
        trace.recolteId = Number(a.id)
      } else if (a.type === 'fruit') {
        modifie = await tx.$executeRaw`UPDATE recoltes_arbres SET stock_disponible_commercial = COALESCE(stock_disponible_commercial, quantite) - ${l.quantite} WHERE id = ${Number(a.id)} AND user_id = ${userId} AND statut = 'en_stock' AND date <= ${dateLimite} AND COALESCE(stock_disponible_commercial, quantite) >= ${l.quantite}`
        trace.fruitId = Number(a.id)
      } else {
        modifie = await tx.$executeRaw`UPDATE production_bois SET stock_disponible_commercial = COALESCE(stock_disponible_commercial, volume_stere, volume_m3, poids_kg, 0) - ${l.quantite} WHERE id = ${Number(a.id)} AND user_id = ${userId} AND statut = 'en_stock' AND date <= ${dateLimite} AND COALESCE(stock_disponible_commercial, volume_stere, volume_m3, poids_kg, 0) >= ${l.quantite}`
        trace.boisId = Number(a.id)
      }
      if (!modifie) throw new ErreurCommerciale(`Le lot « ${a.nom} » a changé ou n'existait pas à la date de livraison. Actualisez le document.`)
    } else if (a.type === 'transforme') {
      const modifie = await tx.$executeRaw`UPDATE lots_transformes SET stock_disponible_commercial = GREATEST(0, stock_disponible_commercial - ${l.quantite}), updated_at = CURRENT_TIMESTAMP WHERE id = ${Number(a.id)} AND user_id = ${userId} AND date <= ${dateLimite} AND stock_disponible_commercial >= ${l.quantite}`
      if (!modifie) throw new ErreurCommerciale(`Le lot « ${a.nom} » a changé ou n'existait pas à la date de livraison. Actualisez le document.`)
      trace.lotTransformeId = Number(a.id)
    } else if (a.type === 'boutique') {
      const lignes = await tx.$queryRaw<Array<{ stock_dispo: number | null; lait_cru_litres?: number | null }>>`UPDATE produits_boutique SET stock_dispo = CASE WHEN stock_dispo IS NULL THEN NULL ELSE stock_dispo - ${l.quantite} END WHERE id = ${Number(a.id)} AND user_id = ${userId} AND (stock_dispo IS NULL OR stock_dispo >= ${l.quantite}) RETURNING stock_dispo, lait_cru_litres`
      if (!lignes.length) throw new ErreurCommerciale(`Le stock boutique de « ${a.nom} » a changé. Actualisez le document.`)
      trace.produitBoutiqueId = Number(a.id); trace.stockSuivi = lignes[0].stock_dispo != null
      // Lait cru : volume du jour figé sur la sortie, comme sur la ligne d'une commande.
      if (lignes[0].lait_cru_litres != null) trace.laitCruLitres = lignes[0].lait_cru_litres
    } else if (a.type === 'oeufs') {
      let restant = l.quantite
      // Fraîcheur jugée à la date de la livraison, comme la vente directe
      // (`stock-oeufs-vente.ts`) : jugée à aujourd'hui, un bon daté
      // d'avant-hier ne pouvait plus prendre des œufs alors vendables et passés
      // depuis à J+21, et répondait « stock insuffisant ».
      const lots = await computeStockOeufsParLots(userId, dateLimite, tx)
      // Œufs revenus après ce jour : pas encore là pour cette livraison.
      const revenu = (lot: (typeof lots.data)[number]) => revenuDepuis(lot.mouvements, dateIsoFacture(origine.date))
      const vendables = lots.data.filter((p) => p.statut === 'commercialisable' && p.datePonte <= dateLimite)
      for (const lot of vendables) {
        if (restant <= 0) break
        const quantite = Math.min(restant, lot.restant - revenu(lot))
        if (quantite <= 0) continue
        const m = await tx.mouvementStockOeuf.create({ data: { userId, productionId: lot.id, date: origine.date, type: 'vente', quantite, notes } })
        await tx.mouvementStockCommercial.create({ data: { ...trace, quantite, ponteId: lot.id, mouvementOeufId: m.id } })
        restant -= quantite
      }
      if (restant > 0) throw new ErreurCommerciale(`Stock d’œufs commercialisables insuffisant à cette date.${vendables.reduce((q, lot) => q + lot.restant, 0) >= l.quantite ? ` ${CONSEIL_RETOUR_POSTERIEUR}` : ''}`)
    } else if (a.type === 'ruche') {
      const operationId = await sortirStockRuche(tx, { userId, produit: a.id as ProduitRuche, unite: a.unite as UniteProduitRuche, date: dateLimite, quantite: l.quantite, type: 'vente', notes })
      const mouvements = await tx.mouvementStockRuche.findMany({ where: { userId, operationId }, include: { production: { select: { unite: true } } } })
      for (const m of mouvements) await tx.mouvementStockCommercial.create({ data: { ...trace, rucheId: m.productionId, mouvementRucheId: m.id, quantite: m.quantite, unite: m.production.unite } })
    } else if (a.type === 'fromage') {
      const { stock } = await verrouillerEtVerifierStockFromage(tx, userId, a.id, l.quantite, 0, undefined, false, origine.date)
      const poidsKg = poidsPiecesSansPeseeKg(stock, l.quantite)
      const m = await tx.mouvementFromage.create({ data: { userId, lotFromageId: a.id, date: origine.date, type: 'sortie_vente', nbPieces: l.quantite, poidsKg, notes } })
      trace.fromageId = a.id; trace.mouvementFromageId = m.id; trace.poidsKg = poidsKg
      await recalerEtatLotFromage(tx, userId, a.id, 'sortie')
    }
    if (!['oeufs', 'ruche'].includes(a.type)) await tx.mouvementStockCommercial.create({ data: trace })
    if (a.disponible != null) a.disponible = Math.max(0, a.disponible - l.quantite)
  }
  await controlerPromessesBoutique(tx, userId, promesses)
}

/**
 * Retour physique explicite, tracé et répétable sans ajouter deux fois les quantités. `dateRetour` : le jour
 * choisi, s'il n'est pas d'aujourd'hui ; œufs, ruche et cave le portent aussi. Redaté après coup dans le seul
 * journal commercial, le retour du 1er tombait le 2 dans les trois ateliers (fiche du 2027-01-02).
 */
export async function retournerStockCommercial(tx: Tx, userId: string, origine: { documentId?: string; factureId?: number; commandeBoutiqueId?: number; dateRetour?: Date }) {
  const filtreOrigine = filtreOrigineStock(origine)
  await verrouillerStockCommercial(tx, userId)
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`gleba:stock-oeufs:${userId}`}))`
  const mouvements = await tx.mouvementStockCommercial.findMany({ where: { userId, ...filtreOrigine, origineRetourId: null, retour: null }, orderBy: { id: 'asc' } })
  for (const m of mouvements) {
    if (m.stockSuivi && ![m.recolteId, m.fruitId, m.boisId, m.produitBoutiqueId, m.ponteId, m.rucheId, m.fromageId, m.lotTransformeId].some(Boolean)) throw new ErreurCommerciale('Le stock d’origine de ce document n’a pas été transféré dans ce compte. Rapprochez les stocks avant d’enregistrer ce retour.')
    if (m.recolteId) await tx.recolte.update({ where: { id: m.recolteId }, data: { stockDisponibleCommercial: { increment: m.quantite } } })
    if (m.fruitId) await tx.recolteArbre.update({ where: { id: m.fruitId }, data: { stockDisponibleCommercial: { increment: m.quantite } } })
    if (m.boisId) await tx.productionBois.update({ where: { id: m.boisId }, data: { stockDisponibleCommercial: { increment: m.quantite } } })
    if (m.lotTransformeId) await tx.$executeRaw`UPDATE lots_transformes SET stock_disponible_commercial = LEAST(quantite, stock_disponible_commercial + ${m.quantite}), updated_at = CURRENT_TIMESTAMP WHERE id = ${m.lotTransformeId} AND user_id = ${userId}`
    if (m.produitBoutiqueId && m.stockSuivi) await tx.produitBoutique.updateMany({ where: { id: m.produitBoutiqueId, stockDispo: { not: null } }, data: { stockDispo: { increment: m.quantite } } })
    const instantRetour = new Date()
    const data: Prisma.MouvementStockCommercialUncheckedCreateInput = {
      date: origine.dateRetour ?? instantRetour, createdAt: instantRetour,
      userId, documentId: m.documentId, factureId: m.factureId, ligneDocumentId: m.ligneDocumentId, ligneFactureId: m.ligneFactureId,
      commandeBoutiqueId: m.commandeBoutiqueId, ligneCommandeBoutiqueId: m.ligneCommandeBoutiqueId,
      origineRetourId: m.id, articleStockType: m.articleStockType, articleStockId: m.articleStockId, sourceNom: m.sourceNom,
      quantite: -m.quantite, unite: m.unite, poidsKg: m.poidsKg == null ? null : -m.poidsKg, stockSuivi: m.stockSuivi,
      recolteId: m.recolteId, fruitId: m.fruitId, boisId: m.boisId, produitBoutiqueId: m.produitBoutiqueId, ponteId: m.ponteId, rucheId: m.rucheId, fromageId: m.fromageId, lotTransformeId: m.lotTransformeId,
    }
    const notes = m.commandeBoutiqueId != null ? 'Retour en stock de la commande annulée' : 'Retour en stock du document commercial'
    if (m.ponteId) data.mouvementOeufId = (await tx.mouvementStockOeuf.create({ data: { userId, productionId: m.ponteId, date: origine.dateRetour, type: 'retour_commercial', quantite: -m.quantite, notes } })).id
    if (m.rucheId) {
      await verrouillerStockRuche(tx, userId, m.articleStockId as ProduitRuche)
      data.mouvementRucheId = (await tx.mouvementStockRuche.create({ data: { userId, productionId: m.rucheId, operationId: `retour:${m.id}`, date: origine.dateRetour && finJourLivraison(origine.dateRetour), type: 'retour_commercial', quantite: -m.quantite, notes } })).id
    }
    if (m.fromageId) {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`gleba:fromage:${m.fromageId}`}))`
      data.mouvementFromageId = (await tx.mouvementFromage.create({ data: { userId, lotFromageId: m.fromageId, date: origine.dateRetour ?? instantRetour, type: 'retour_commercial', nbPieces: -m.quantite, poidsKg: -(m.poidsKg ?? 0), notes } })).id
      await recalerEtatLotFromage(tx, userId, m.fromageId, 'retour')
    }
    await tx.mouvementStockCommercial.create({ data })
  }
}
