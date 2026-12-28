/**
 * Disponible des stocks reliés aux produits de la boutique, lu dans le
 * catalogue du stock commercial (même fraîcheur qu'un bon de livraison), net de
 * ce que les commandes en cours retiennent. Un bon de livraison, une facture ou
 * une vente directe qui entamerait cette retenue la fait confirmer à l'éleveur
 * (`stock-promis.ts`, FB-YZENNB).
 */
import type { Prisma } from '@prisma/client'
import { chargerCatalogueStock } from '@/lib/commercial/catalogue-stock'
import { motifBlocageRattachement } from '@/lib/commercial/engagements-rattachement'
import { piecesFromageEnLigne } from '@/lib/boutique/fromages-en-ligne'
import { uniteEntiereBoutique } from '@/lib/boutique/unites'
import { stockEstDenombrable, type ArticleStockCommercial } from '@/lib/commercial/stock-types'
import { uniteVenteFromage } from '@/lib/elevage/cave-fromage'
import { verrouillerStockCommercial } from '@/lib/stocks/verrou-commercial'
import { PRODUITS_RUCHE, PRODUITS_RUCHE_LABELS, tauxTvaProduitRucheParDefaut, uniteProduitRucheParDefaut, type ProduitRuche } from '@/lib/elevage/produits-ruche'
import { champsStockLie, cleFruits, cleStockLie, commandableStockLie, ErreurStockLie, libelleFruits, lireModeStockLie, lireStockLie, pasStockLie, quantiteStockLie, refStockLie, respectePasStockLie, stockLieRetenu, TYPES_A_PRODUIRE, validerModeStockLie, validerStockLie, type ChampsStockLie, type ModeStockLie, type StockLie } from './stock-lie'

/** `lots` : lots qui composent le stock, du plus ancien au plus récent (fromage, fruits). */
export interface EtatStockLie { type: string; ref: string; nom: string; unite: string; disponible: number; retenu: number; tauxTVA: number; lots?: Array<{ id: string; disponible: number }> }
export const nomStockFromage = (typeFromage: string) => `Fromage : ${typeFromage}`
export const nomStockFruits = (libelle: string) => `Fruits : ${libelle}`
const auMillieme = (n: number) => Math.round(n * 1000) / 1000

/**
 * Stocks que la boutique sait vendre, lus dans un catalogue du stock
 * commercial déjà chargé, par clé `type:ref` (retenue des commandes à zéro).
 * Le fromage se regroupe par type et les fruits par espèce et variété : la
 * boutique vend « la tomme » ou « la golden », pas un lot. Une récolte sous
 * délai avant récolte ne compte pas : sa sortie serait refusée.
 * Les lots servis et leurs pièces suivent `piecesFromageEnLigne` (`auCompte` :
 * pièces au compte, pour une livraison confirmée par l'éleveur).
 */
export async function etatsStocksLiesDuCatalogue(db: Prisma.TransactionClient, userId: string, catalogue: ArticleStockCommercial[], auCompte = false): Promise<Map<string, EtatStockLie>> {
  const etats = new Map<string, EtatStockLie>()
  const fromages = await piecesFromageEnLigne(db, userId, catalogue, auCompte)
  for (const a of catalogue) {
    const ref = refStockLie(a)
    if (!ref) continue
    if (a.type !== 'fromage' && a.type !== 'fruit') {
      // Bois ou produit transformé bloqué : rien à servir en ligne.
      if (a.blocageDar) continue
      etats.set(`${a.type}:${a.id}`, { type: a.type, ref: a.id, nom: a.nom, unite: a.unite, disponible: a.disponible ?? 0, retenu: 0, tauxTVA: a.tauxTVA })
      continue
    }
    // Fruits : arrondi par défaut au gramme, la sortie ne prend jamais plus que le lot.
    const servi = a.type === 'fromage' ? fromages.get(a.id) ?? 0 : a.blocageDar ? 0 : Math.floor((a.disponible ?? 0) * 1000 + 1e-6) / 1000
    if (!(servi > 0)) continue
    const cle = `${a.type}:${ref}`
    const etat = etats.get(cle) ?? { type: a.type, ref, nom: a.type === 'fromage' ? nomStockFromage(ref) : nomStockFruits(a.groupe!), unite: a.unite, disponible: 0, retenu: 0, tauxTVA: a.tauxTVA, lots: [] }
    etat.disponible = auMillieme(etat.disponible + servi)
    etat.lots!.push({ id: a.id, disponible: servi })
    etats.set(cle, etat)
  }
  return etats
}

/** État de chaque stock que la boutique sait vendre, par clé `type:ref`. */
export async function chargerStocksLies(db: Prisma.TransactionClient, userId: string, date = new Date()): Promise<Map<string, EtatStockLie>> {
  const [catalogue, retenu] = await Promise.all([chargerCatalogueStock(userId, db, date), stockLieRetenu(db, userId)])
  const etats = await etatsStocksLiesDuCatalogue(db, userId, catalogue)
  for (const [cle, etat] of etats) etat.retenu = retenu.get(cle) ?? 0
  return etats
}

/**
 * Unités de vente encore commandables d'un produit relié ; 0 si le stock est
 * vide ou inconnu, `null` (sans limite) pour un produit vendu « à produire ».
 */
export function commandableProduitLie(etats: Map<string, EtatStockLie>, lie: StockLie, uniteVente: string, mode: ModeStockLie = 'stock'): number | null {
  if (mode === 'a_produire') return null
  const etat = etats.get(cleStockLie(lie))
  // Un stock compté à la pièce ne se vend que par unités entières, quelle que soit l'unité de vente.
  return etat ? commandableStockLie(etat.disponible, etat.retenu, lie.conditionnement, uniteEntiereBoutique(uniteVente) || stockEstDenombrable(etat.unite)) : 0
}

/** Pas de quantité que la vitrine propose pour un produit relié : ce que son stock sait sortir. */
export function pasProduitLie(etats: Map<string, EtatStockLie>, lie: StockLie): number {
  const unite = etats.get(cleStockLie(lie))?.unite
  return pasStockLie(lie.conditionnement, unite ? stockEstDenombrable(unite) : lie.type === 'oeufs' || lie.type === 'fromage')
}

/** Lignes dont la quantité ne correspond à aucune sortie possible du stock lié, avec le pas à respecter. */
export function lignesHorsPasStockLie<L extends { quantite: number } & ChampsStockLie>(etats: Map<string, EtatStockLie>, lignes: L[]): Array<{ ligne: L; pas: number }> {
  return lignes.flatMap((ligne) => {
    const lie = lireStockLie(ligne)
    if (!lie) return []
    const pas = pasProduitLie(etats, lie)
    return respectePasStockLie(ligne.quantite, pas) ? [] : [{ ligne, pas }]
  })
}

/**
 * Lignes d'un panier que le stock lié ne couvre pas, ou qui demanderaient une
 * fraction d'un stock compté à la pièce. Plusieurs produits peuvent
 * vendre le même stock (douzaine et demi-douzaine) : la demande se cumule par
 * stock, dans l'ordre du panier.
 */
export function lignesEnRuptureStockLie<L extends { nom: string; quantite: number; stockLieMode?: string | null } & ChampsStockLie>(etats: Map<string, EtatStockLie>, lignes: L[]): L[] {
  const demande = new Map<string, number>()
  return lignes.filter((l) => {
    const lie = lireStockLie(l)
    if (!lie) return false
    const cle = cleStockLie(lie)
    const etat = etats.get(cle)
    const quantite = quantiteStockLie(l.quantite, lie.conditionnement)
    const cumul = (demande.get(cle) ?? 0) + quantite
    // Une fraction d'œuf ne sortirait jamais du stock : la ligne est refusée à la commande.
    // « À produire » : pas de limite de stock à la commande, mais toujours pas de fraction d'œuf.
    if (lireModeStockLie(l.stockLieMode) === 'a_produire') return stockEstDenombrable(etat?.unite ?? (lie.type === 'oeufs' ? 'pièce' : '')) && !Number.isInteger(quantite)
    if (!etat || (stockEstDenombrable(etat.unite) && !Number.isInteger(quantite)) || cumul > etat.disponible - etat.retenu + 1e-6) return true
    demande.set(cle, cumul)
    return false
  })
}

/** `produit` : au moins une production enregistrée (sinon seul « à produire » peut s'y relier). */
export interface StockLiable { type: string; ref: string; nom: string; unite: string; disponible: number; retenu: number; tauxTVA: number; produit: boolean }

/**
 * Stocks qu'un produit peut vendre, y compris ceux qui sont vides aujourd'hui
 * ou qui n'ont encore rien produit (seul « à produire » s'y relie alors).
 */
export async function listerStocksLiables(db: Prisma.TransactionClient, userId: string, date = new Date()): Promise<StockLiable[]> {
  const [etats, ruches, pontes, fromages, arbres, lotsArbres] = await Promise.all([
    chargerStocksLies(db, userId, date),
    db.productionRuche.findMany({ where: { userId }, distinct: ['produit'], select: { produit: true } }),
    db.productionOeuf.count({ where: { userId } }),
    db.lotFromage.findMany({ where: { userId }, distinct: ['typeFromage'], select: { typeFromage: true }, orderBy: { typeFromage: 'asc' } }),
    db.arbre.findMany({ where: { userId, recoltesArbres: { some: {} } }, select: { nom: true, espece: true, variete: true }, orderBy: [{ espece: 'asc' }, { variete: 'asc' }, { id: 'asc' }] }),
    db.lotArbres.findMany({ where: { userId, recoltesArbres: { some: {} } }, select: { nom: true, espece: true, variete: true }, orderBy: [{ espece: 'asc' }, { variete: 'asc' }, { id: 'asc' }] }),
  ])
  const liste: StockLiable[] = []
  const ajouter = (type: string, ref: string, nom: string, unite: string, tauxTVA: number) => {
    const etat = etats.get(`${type}:${ref}`)
    liste.push({ type, ref, nom: etat?.nom ?? nom, unite: etat?.unite ?? unite, disponible: etat?.disponible ?? 0, retenu: etat?.retenu ?? 0, tauxTVA: etat?.tauxTVA ?? tauxTVA, produit: type === 'oeufs' ? pontes > 0 || !!etat : ruches.some((r) => r.produit === ref) })
  }
  // Œufs et miel se proposent toujours : un produit « à produire » se relie
  // avant la première ponte ou la première récolte. Les autres produits de la
  // ruche apparaissent dès qu'ils ont été produits une fois.
  ajouter('oeufs', 'stock', 'Œufs commercialisables', 'pièce', 5.5)
  const produitsRuche = new Set<string>(['miel', ...ruches.map((r) => r.produit)])
  for (const produit of PRODUITS_RUCHE) {
    if (!produitsRuche.has(produit)) continue
    const p = produit as ProduitRuche
    ajouter('ruche', p, PRODUITS_RUCHE_LABELS[p], uniteProduitRucheParDefaut(p), tauxTvaProduitRucheParDefaut(p))
  }
  // Un type de fromage par ligne, dès son premier lot : le disponible est la
  // somme de ses lots prêts, hors lots au lait écarté.
  for (const ref of [...new Set(fromages.map((f) => f.typeFromage.trim()).filter(Boolean))]) {
    const etat = etats.get(`fromage:${ref}`)
    liste.push({ type: 'fromage', ref, nom: nomStockFromage(ref), unite: 'pièce', disponible: etat?.disponible ?? 0, retenu: etat?.retenu ?? 0, tauxTVA: etat?.tauxTVA ?? 5.5, produit: true })
  }
  // Une ligne par espèce et variété déjà récoltée au verger : son disponible
  // est la somme de ses récoltes en stock, ni futures ni périmées.
  const fruits = new Map<string, string>()
  for (const libelle of [...arbres, ...lotsArbres].map(libelleFruits)) if (!fruits.has(cleFruits(libelle))) fruits.set(cleFruits(libelle), libelle)
  for (const [ref, libelle] of fruits) {
    const etat = etats.get(`fruit:${ref}`)
    liste.push({ type: 'fruit', ref, nom: etat?.nom ?? nomStockFruits(libelle), unite: 'kg', disponible: etat?.disponible ?? 0, retenu: etat?.retenu ?? 0, tauxTVA: etat?.tauxTVA ?? 5.5, produit: true })
  }
  return liste
}

/**
 * Relie un produit à un stock, ou retire le lien (`null`). Le produit ne tient
 * alors plus de compteur propre : il doit être à « stock illimité » et ne pas
 * venir d'une récolte maraîchère.
 */
export async function relierProduitAuStock(tx: Prisma.TransactionClient, userId: string, produitId: number, brut: unknown) {
  await verrouillerStockCommercial(tx, userId)
  await tx.$queryRaw`SELECT id FROM produits_boutique WHERE id=${produitId} AND user_id=${userId} FOR UPDATE`
  const produit = await tx.produitBoutique.findFirst({ where: { id: produitId, userId } })
  if (!produit) throw new ErreurStockLie('Produit introuvable.', 'introuvable')
  if (brut === null) return tx.produitBoutique.update({ where: { id: produitId }, data: { ...champsStockLie(null), stockLieMode: 'stock' } })
  if (produit.laitCruLitres != null) throw new ErreurStockLie('Ce produit est déclaré en lait cru de l’exploitation : retirez cette déclaration avant de le relier à un stock.')
  if (produit.recolteId) throw new ErreurStockLie('Ce produit vend déjà une récolte du maraîchage : créez un autre produit pour vendre un stock de l’élevage ou du verger.')
  if (produit.stockDispo !== null) throw new ErreurStockLie('Ce produit tient son propre compteur de stock. Passez-le d’abord en « stock illimité » : sa quantité sera ensuite lue dans le stock relié.')
  const blocage = await motifBlocageRattachement(tx, userId, produitId)
  if (blocage) throw new ErreurStockLie(blocage)
  const type = (brut as { type?: unknown } | undefined)?.type
  const refBrute = (brut as { ref?: unknown } | undefined)?.ref
  const ref = type === 'oeufs' ? 'stock' : type === 'fromage' && typeof refBrute === 'string' ? refBrute.trim() : type === 'fruit' && typeof refBrute === 'string' ? cleFruits(refBrute) : refBrute
  // Le fromage sort de la cave à la pièce : un produit vendu au poids
  // demanderait une pesée que la commande en ligne ne fait pas.
  if (type === 'fromage' && uniteVenteFromage(produit.unite)?.unite === 'kg') throw new ErreurStockLie('Le fromage de la cave se vend en ligne à la pièce : choisissez une unité à la pièce (pièce, portion, lot…) pour ce produit avant de le relier.')
  const stock = (await listerStocksLiables(tx, userId)).find((s) => s.type === type && s.ref === ref)
  // « À produire » se relie avant la première production ; le stock réel exige qu'il existe.
  const aProduire = (brut as { mode?: unknown }).mode === 'a_produire' || ((brut as { mode?: unknown }).mode === undefined && produit.stockLieMode === 'a_produire' && !!produit.stockLieType)
  if ((!stock || !stock.produit) && !aProduire) throw new ErreurStockLie('Ce stock n’existe pas encore dans votre exploitation. Enregistrez d’abord une production, ou vendez ce produit « à produire ».')
  // Les besoins « à produire » de l'élevage ne suivent que les œufs et la ruche :
  // un fromage ou des fruits commandés sans stock n'apparaîtraient nulle part.
  if (aProduire && !TYPES_A_PRODUIRE.includes(String(type))) throw new ErreurStockLie(`${type === 'fruit' ? 'Les fruits du verger se vendent sur leur' : 'Le fromage de la cave se vend sur son'} stock réel : choisissez « Le stock réel ».`, 'stockLieMode')
  const lie = validerStockLie(brut, stock?.unite ?? (type === 'oeufs' ? 'pièce' : undefined))!
  // Sans mode dans la demande, un produit déjà relié garde le sien.
  const modeDemande = (brut as { mode?: unknown }).mode
  const mode = modeDemande === undefined && produit.stockLieType ? lireModeStockLie(produit.stockLieMode) : validerModeStockLie(modeDemande)
  return tx.produitBoutique.update({ where: { id: produitId }, data: { ...champsStockLie(lie), stockLieMode: mode } })
}

export interface BesoinAProduire { type: string; ref: string; nom: string; unite: string; quantite: number; commandes: number; retraitLePlusProche: string | null; disponible: number; manque: number }

/**
 * Ce que les commandes « à produire » de la boutique attendent encore de la
 * ferme, par stock : lignes non sorties de commandes ni annulées ni livrées.
 * `manque` = ce qu'il reste à produire une fois servi le stock présent que les
 * commandes « stock réel » ne retiennent pas.
 */
export async function besoinsAProduire(db: Prisma.TransactionClient, userId: string, date = new Date()): Promise<BesoinAProduire[]> {
  const lignes = await db.ligneCommandeBoutique.findMany({
    where: { stockLieMode: 'a_produire', commande: { userId, statut: { notIn: ['annulee', 'livree'] } }, mouvementsStock: { none: { origineRetourId: null } } },
    select: { quantite: true, stockLieType: true, stockLieRef: true, stockLieConditionnement: true, commandeId: true, commande: { select: { dateRetraitSouhaitee: true } } },
  })
  if (!lignes.length) return []
  const stocks = new Map((await listerStocksLiables(db, userId, date)).map((s) => [`${s.type}:${s.ref}`, s]))
  const besoins = new Map<string, BesoinAProduire & { ids: Set<number> }>()
  for (const l of lignes) {
    const lie = lireStockLie(l)
    if (!lie) continue
    const cle = cleStockLie(lie), stock = stocks.get(cle)
    const b = besoins.get(cle) ?? { type: lie.type, ref: lie.ref, nom: stock?.nom ?? lie.ref, unite: stock?.unite ?? '', quantite: 0, commandes: 0, retraitLePlusProche: null, disponible: Math.max(0, (stock?.disponible ?? 0) - (stock?.retenu ?? 0)), manque: 0, ids: new Set<number>() }
    b.quantite = Math.round((b.quantite + quantiteStockLie(l.quantite, lie.conditionnement)) * 1000) / 1000
    b.ids.add(l.commandeId)
    const retrait = l.commande.dateRetraitSouhaitee?.toISOString() ?? null
    if (retrait && (!b.retraitLePlusProche || retrait < b.retraitLePlusProche)) b.retraitLePlusProche = retrait
    besoins.set(cle, b)
  }
  return [...besoins.values()].map(({ ids, ...b }) => ({ ...b, commandes: ids.size, manque: Math.max(0, Math.round((b.quantite - b.disponible) * 1000) / 1000) }))
}
