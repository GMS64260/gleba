import type { Prisma } from '@prisma/client'
import prisma from '@/lib/prisma'
import { chargerAvertissementsDarFruits, chargerVerdictsDarTransformes } from '@/lib/verger/dar'
import { chargerAvertissementsDarLegumes } from '@/lib/recolte/dar'
import { dateIsoFacture } from '@/lib/facture-regles'
import { chargerPrixVentesMoyens, prixProposeDeVente, valoriserLot } from '@/lib/recolte/valorisation'
import { messageBlocage } from '@/lib/blocage/blocage'
import { computeStockOeufsParLots } from '@/lib/elevage/stock-oeufs-lots'
import { calculerStocksRuche } from '@/lib/elevage/stock-ruche'
import { chargerBlocages, marquerArticlesBloques } from '@/lib/blocage/blocage.server'
import { PRODUITS_RUCHE_LABELS, tauxTvaProduitRucheParDefaut } from '@/lib/elevage/produits-ruche'
import { messageLotEntame } from '@/lib/elevage/cave-fromage'
import { stockDuLotFromage } from '@/lib/elevage/stock-fromage'
import { disponibleCommercial, quantiteBois, type ArticleStockCommercial } from './stock-types'
import { TAUX_TVA_BOIS_PAR_DEFAUT } from '@/lib/verger/tva-bois'
import { tauxFruitsVerger } from '@/lib/comptabilite/tva-vente'
import { indisponibiliteLotVerger } from '@/lib/verger/disponibilite-lot'
import { finJourLivraison } from './dates-stock'
import { quantitesReservees, stockCommandable } from './reservations-boutique'
import { libelleFruits } from '@/lib/boutique/stock-lie'
import { cibleDe, SELECT_LOT_CIBLE } from '@/lib/verger/cible'
import { identiteFruit } from '@/lib/verger/identite-fruit'

export type DbStockCommercial = Prisma.TransactionClient

/**
 * Seulement des stocks du tenant, jamais les projections de cultures ou les prix de référence.
 *
 * Un lot existe à la date d'effet s'il a été produit ce jour civil (Paris) ou
 * avant, pour tous les ateliers. Revue du 2026-10-29 : un document passe midi
 * UTC de son jour ; une récolte maraîchère ou une ponte horodatée à l'instant
 * réel de sa saisie (tableau de bord, tâches, accueil, assistant) disparaissait
 * l'après-midi du BL du jour même.
 */
export async function chargerCatalogueStock(userId: string, db: DbStockCommercial = prisma, maintenant = new Date()): Promise<ArticleStockCommercial[]> {
  const finJour = finJourLivraison(maintenant)
  const [recoltes, fruits, bois, produits, oeufs, ruches, fromages, transformes, prixRecoltes, ventes] = await Promise.all([
    db.recolte.findMany({ where: { userId, statut: 'en_stock', date: { lte: finJour }, produitsBoutique: { none: {} } }, include: { espece: { select: { id: true, nom: true, prixKg: true, userId: true, uniteRendement: true } }, culture: { select: { plancheId: true, planche: { select: { parcelleGeoId: true } }, variete: { select: { nom: true } } } } }, orderBy: [{ date: 'asc' }, { id: 'asc' }] }),
    db.recolteArbre.findMany({ where: { userId, statut: 'en_stock', date: { lte: finJour } }, include: { arbre: { select: { id: true, nom: true, espece: true, variete: true } }, lotArbres: { select: SELECT_LOT_CIBLE } }, orderBy: [{ date: 'asc' }, { id: 'asc' }] }),
    db.productionBois.findMany({ where: { userId, statut: 'en_stock', date: { lte: finJour } }, orderBy: [{ date: 'asc' }, { id: 'asc' }] }),
    db.produitBoutique.findMany({ where: { userId }, include: { recolte: { select: { id: true, cultureId: true, date: true, datePeremption: true, culture: { select: { plancheId: true, planche: { select: { parcelleGeoId: true } } } } } } }, orderBy: { nom: 'asc' } }),
    computeStockOeufsParLots(userId, maintenant, db),
    db.productionRuche.findMany({ where: { userId, date: { lte: finJour } }, include: { mouvementsStock: { select: { quantite: true } } } }),
    db.lotFromage.findMany({ where: { userId, etat: 'pret', dateFabrication: { lte: finJour } }, include: { mouvements: { select: { nbPieces: true, poidsKg: true, type: true } } }, orderBy: [{ dateFabrication: 'asc' }, { id: 'asc' }] }),
    db.lotTransforme.findMany({ where: { userId, stockDisponibleCommercial: { gt: 0 }, date: { lte: finJour } }, orderBy: [{ date: 'asc' }, { id: 'asc' }] }),
    chargerPrixVentesMoyens(db, userId),
    db.venteProduit.findMany({ where: { userId, annule: false }, orderBy: { date: 'desc' }, take: 100, select: { type: true, unite: true, prixUnitaire: true, lotFromageId: true } }),
  ])
  const jour = dateIsoFacture(maintenant)
  const frais = (date: Date | null) => !date || dateIsoFacture(date) >= jour
  const articles: ArticleStockCommercial[] = []
  // Revue réglementaire du 2026-11-12 (C5) : une récolte publiée en boutique
  // sort de la liste des lots (`produitsBoutique: none`) ; son produit garde
  // l'avertissement DAR du lot d'origine, sinon il disparaissait du BL.
  const lotsLegumes = [
    ...recoltes.map(r => ({ id: r.id, cultureId: r.cultureId, plancheId: r.culture?.plancheId ?? null, parcelleId: r.culture?.planche?.parcelleGeoId ?? null, date: r.date })),
    ...produits.flatMap(p => p.recolte ? [{ id: p.recolte.id, cultureId: p.recolte.cultureId, plancheId: p.recolte.culture?.plancheId ?? null, parcelleId: p.recolte.culture?.planche?.parcelleGeoId ?? null, date: p.recolte.date }] : []),
  ]
  const avertissementsLegumes = await chargerAvertissementsDarLegumes(db, userId, lotsLegumes, { le: maintenant })
  for (const r of recoltes) {
    const dispo = disponibleCommercial(r)
    if (dispo <= 0 || !frais(r.datePeremption)) continue
    const prix = prixProposeDeVente(valoriserLot({ acteurId: userId, especeId: r.especeId, unite: r.unite, quantite: dispo, prixLot: r.prixKg, espece: r.espece }, prixRecoltes))
    articles.push({ type: 'recolte', id: String(r.id), nom: `${r.espece.nom || r.especeId}${r.culture?.variete?.nom ? ` · ${r.culture.variete.nom}` : ''}`, categorie: 'Récoltes maraîchères', disponible: dispo, unite: r.unite || 'kg', prixTTC: prix, tauxTVA: 5.5, statutBio: r.statutBioSnapshot, dateLot: dateIsoFacture(r.date), href: '/maraichage/recoltes', avertissements: avertissementsLegumes.get(r.id) })
  }
  const avertissementsFruits = await chargerAvertissementsDarFruits(db, userId, fruits, { le: maintenant })
  // Taux proposé sur un bon : le taux réduit du territoire, comme la vente directe.
  const tauxFruits = await tauxFruitsVerger(db, userId)
  for (const r of fruits) {
    const dispo = disponibleCommercial(r)
    if (dispo <= 0 || indisponibiliteLotVerger(r, maintenant)) continue
    const origine = cibleDe(r)
    // Le nom proposé sur un bon porte l'espèce notée à la pesée, comme l'étiquette. `groupe`, lui,
    // relie le lot aux produits de la boutique par la fiche de l'arbre : il ne change pas ici.
    articles.push({ type: 'fruit', id: String(r.id), nom: `${identiteFruit(r, origine).espece || 'Fruits'} · ${origine.nom}`, categorie: 'Récoltes du verger', disponible: dispo, unite: 'kg', prixTTC: r.prixKg, tauxTVA: tauxFruits, statutBio: r.statutBioSnapshot, dateLot: dateIsoFacture(r.date), ...(r.numLot ? { numLot: r.numLot } : {}), href: origine.href, groupe: libelleFruits(origine), avertissements: avertissementsFruits.get(r.id) })
  }
  for (const b of bois) {
    const q = quantiteBois(b); const dispo = b.stockDisponibleCommercial ?? q.quantite
    if (dispo <= 0 || indisponibiliteLotVerger(b, maintenant)) continue
    articles.push({ type: 'bois', id: String(b.id), nom: `${b.qualiteBois || 'Bois'}${b.numLot ? ` · ${b.numLot}` : ''}`, categorie: 'Bois', disponible: dispo, unite: q.unite, prixTTC: b.prixVente && q.quantite > 0 ? b.prixVente / q.quantite : null, tauxTVA: TAUX_TVA_BOIS_PAR_DEFAUT, statutBio: null, dateLot: dateIsoFacture(b.date), href: '/verger?tab=productions&sub=bois' })
  }
  // Le disponible d'un produit de la boutique est net des commandes en cours :
  // un bon de livraison ou une facture ne sort pas ce qu'un client a commandé
  // en ligne et n'a pas encore retiré (revue du 2026-11-11).
  const reservees = await quantitesReservees(db, userId, produits.filter((p) => p.stockDispo != null).map((p) => p.id))
  const recoltesBloquees = await chargerBlocages(db, userId, 'recolte', produits.flatMap((p) => p.recolte?.id ?? []), { le: maintenant })
  for (const p of produits) {
    // Relié à un stock du verger ou de l'élevage : c'est ce stock qui se choisit
    // sur un bon de livraison, sinon la vente ne sortirait rien.
    if (p.stockLieType) continue
    const disponible = stockCommandable(p.stockDispo, reservees.get(p.id))
    if ((disponible != null && disponible <= 0) || !frais(p.recolte?.datePeremption ?? null)) continue
    articles.push({ type: 'boutique', id: String(p.id), nom: p.nom, categorie: p.actif ? 'Catalogue de la boutique' : 'Catalogue hors ligne', disponible, unite: p.unite, prixTTC: p.prix, tauxTVA: p.categorie === 'autre' ? 20 : 5.5, statutBio: p.statutBio, href: '/boutique?tab=produits', avertissements: p.recolte ? avertissementsLegumes.get(p.recolte.id) : undefined, ...(p.recolte && recoltesBloquees.has(p.recolte.id) ? { blocageDar: { blocages: [messageBlocage(recoltesBloquees.get(p.recolte.id)!)], traitements: [] } } : {}) })
  }
  const oeufsDisponibles = oeufs.data.filter((lot) => lot.statut === 'commercialisable' && lot.datePonte <= finJour).reduce((s, lot) => s + lot.restant, 0)
  if (oeufsDisponibles > 0) {
    const derniere = ventes.find((v) => v.type === 'oeufs' && ['unite', 'unité'].includes(v.unite))
    articles.push({ type: 'oeufs', id: 'stock', nom: 'Œufs commercialisables', categorie: 'Élevage', disponible: oeufsDisponibles, unite: 'pièce', prixTTC: derniere?.prixUnitaire ?? null, tauxTVA: 5.5, statutBio: null, href: '/elevage?tab=production&sub=oeufs' })
  }
  // Miel et cire se vendent sans désigner de récolte : une récolte bloquée sort du disponible.
  const ruchesBloquees = await chargerBlocages(db, userId, 'ruche', ruches.map((r) => r.id), { le: maintenant })
  for (const r of calculerStocksRuche(ruches.filter((r) => !ruchesBloquees.has(r.id)))) {
    if (r.disponible <= 0) continue
    const prix = ventes.find((v) => v.type === (r.produit === 'autre' ? 'autre_ruche' : r.produit) && v.unite === r.unite)?.prixUnitaire ?? null
    articles.push({ type: 'ruche', id: r.produit, nom: PRODUITS_RUCHE_LABELS[r.produit], categorie: 'Produits de la ruche', disponible: r.disponible, unite: r.unite, prixTTC: prix, tauxTVA: tauxTvaProduitRucheParDefaut(r.produit), statutBio: null, href: '/elevage?tab=production&sub=ruche' })
  }
  for (const f of fromages) {
    const stock = stockDuLotFromage(f)
    if (stock.restantPieces <= 0 || !frais(f.dlc) || !frais(f.dluo)) continue
    const prix = ventes.find((v) => v.lotFromageId === f.id && ['piece', 'pièce', 'unite', 'unité'].includes(v.unite))?.prixUnitaire ?? null
    articles.push({ type: 'fromage', id: f.id, nom: `${f.typeFromage} · ${f.numeroLot}`, categorie: 'Fromages prêts', disponible: stock.restantPieces, unite: 'pièce', prixTTC: prix, tauxTVA: 5.5, statutBio: f.statutBioSnapshot, href: '/elevage?tab=production&sub=cave', groupe: f.typeFromage.trim(),
      ...(stock.entame ? { piecesEntieres: stock.piecesEntieres, avertissements: [messageLotEntame(stock.piecesEntieres)] } : {}) })
  }
  const verdictsTransformes = await chargerVerdictsDarTransformes(db, userId, transformes.map(t => t.id), { le: maintenant })
  for (const t of transformes) {
    if (!frais(t.datePeremption)) continue
    articles.push({ type: 'transforme', id: String(t.id), nom: `${t.produit} · ${t.numLot}`, categorie: 'Produits transformés', disponible: t.stockDisponibleCommercial, unite: t.unite, prixTTC: t.prixUnitaire, tauxTVA: t.tauxTVA, statutBio: t.statutBioSnapshot, dateLot: dateIsoFacture(t.date), href: '/verger?tab=productions&sub=transformes', avertissements: verdictsTransformes.get(t.id)?.avertissements })
  }
  return marquerArticlesBloques(db, userId, articles, maintenant)
}

/** Catalogue d'un bon ou d'une facture. La variante privée y garde, bloquées et avec leur motif, les récoltes sous délai (FB-7WSA29). */
export function chargerCatalogueDocument(userId: string, db: DbStockCommercial = prisma, maintenant = new Date()): Promise<ArticleStockCommercial[]> {
  return chargerCatalogueStock(userId, db, maintenant)
}
