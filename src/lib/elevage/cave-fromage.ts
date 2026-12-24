/**
 * Cave de fromage : unité d'une vente, stock restant d'un lot et valorisation.
 *
 * Signalement QA du 2026-10-19 : un lot de 4 pièces pour 0,30 kg, dont 2 pièces
 * vendues à 2 €/pièce sans pesée, s'affichait « 2 pc · 0,3 kg » valorisé
 * 0,60 € (0,3 kg × 2 €). La cave lisait toute quantité vendue comme des kilos
 * et ne retirait aucun poids d'une vente à la pièce.
 *
 * Règles (une seule source pour la cave, les ventes et les sorties de cave) :
 * - Unité d'une vente de fromage : au poids (kg, ou g converti en kg) ou à la
 *   pièce (pièce, unité). Toute autre unité est refusée par la route.
 * - Stock d'un lot : les pièces suivent le compte (fabriquées moins pièces
 *   sorties, pièces entières), jamais plafonnées par le poids. Le poids suit la
 *   pesée réelle d'une sortie, sinon ses pièces au poids moyen (poids fabriqué
 *   divisé par les pièces fabriquées), borné à 0. Le lot est épuisé sans pièce
 *   restante, ou quand des sorties au poids seul (coupe, vente au kg) ont
 *   consommé tout le poids : une tomme vendue à la coupe ne garde pas « 1 pièce ».
 *   Épuisé, son stock vaut 0 pièce et 0 kg.
 * - Pièces entières : le compte, tant que rien n'est sorti au poids seul. Une
 *   vente, un don ou une perte au kg ne dit pas si la pièce est partie entière
 *   ou coupée : leur nombre s'estime alors d'après les poids sortis et restant
 *   (`estimerPiecesEntieres`) ; un lot sans poids ne permet pas de le faire. La
 *   boutique en ligne ne vend que celles-là : personne n'y voit le fromage.
 * - Valorisation : prix moyen constaté des ventes payantes du lot, dans leur
 *   unité. Prix à la pièce : pièces restantes × prix, ou, pour un lot sorti en
 *   partie au poids, ce que son poids restant représente de pièces ; prix au
 *   kg : poids restant × prix ; ventes des deux sortes : tout est ramené au kg
 *   par le poids moyen d'une pièce.
 *
 * Module pur (aucun accès base) : testé dans `cave-fromage.test.ts`.
 */

export type UniteVenteFromage = 'kg' | 'piece'

const sansAccent = (texte: string) =>
  texte.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim().replace(/\.$/, '')

const UNITES_KG = new Set(['kg', 'kgs', 'kilo', 'kilos', 'kilogramme', 'kilogrammes'])
const UNITES_G = new Set(['g', 'gr', 'gramme', 'grammes'])
const UNITES_PIECE = new Set(['piece', 'pieces', 'pc', 'pcs', 'unite', 'unites', 'u'])

/** Tolérance de comparaison des poids (kg). */
export const EPSILON_KG = 1e-6

export const arrondirKg = (kg: number) => Math.round(kg * 1000) / 1000
const arrondirEuros = (euros: number) => Math.round(euros * 100) / 100

/**
 * Unité de prix d'une vente de fromage. `facteurKg` convertit la quantité en
 * kilos pour une vente au poids (1 pour kg, 0,001 pour g). Null si l'unité
 * n'a pas de sens pour un fromage (douzaine, litre, vide…).
 */
export function uniteVenteFromage(
  unite: string | null | undefined,
): { unite: UniteVenteFromage; facteurKg: number } | null {
  const cle = sansAccent(unite ?? '')
  if (UNITES_KG.has(cle)) return { unite: 'kg', facteurKg: 1 }
  if (UNITES_G.has(cle)) return { unite: 'kg', facteurKg: 0.001 }
  if (UNITES_PIECE.has(cle)) return { unite: 'piece', facteurKg: 0 }
  return null
}

export type SortieVenteFromage =
  | { ok: true; nbPieces: number; poidsKg: number }
  | { ok: false; champ: 'unite' | 'quantite'; message: string }

/**
 * Sortie de cave d'une vente : des pièces OU un poids, selon l'unité de vente.
 * Une vente à la pièce porte sur un nombre entier de pièces.
 */
export function sortieCaveDepuisVente(
  quantite: number,
  unite: string | null | undefined,
): SortieVenteFromage {
  const u = uniteVenteFromage(unite)
  if (!u) {
    return {
      ok: false,
      champ: 'unite',
      message: 'Unité de vente du fromage non prise en charge : vendez au kg, au gramme ou à la pièce.',
    }
  }
  if (u.unite === 'kg') return { ok: true, nbPieces: 0, poidsKg: arrondirKg(quantite * u.facteurKg) }
  if (!Number.isInteger(quantite)) {
    return { ok: false, champ: 'quantite', message: 'Une vente à la pièce porte sur un nombre entier de pièces.' }
  }
  return { ok: true, nbPieces: quantite, poidsKg: 0 }
}

export interface LotCave {
  nbPieces: number
  poidsTotalKg: number
}

export interface SortieCave {
  nbPieces: number
  poidsKg: number
  /** Type du mouvement. Un « ajustement » au poids seul corrige la pesée (séchage) sans sortir de pièce ; toute autre sortie au poids seul, ou de type inconnu, emporte des pièces entières ou coupées. */
  type?: string | null
}

/** Écart admis entre un poids vendu et celui de pièces entières : les pièces d'un lot ne pèsent pas toutes le même poids. */
const TOLERANCE_PIECE_ENTIERE = 0.1
/** Précision de la balance, en part d'une pièce. */
const MARGE_PESEE = 0.02
/** Plus petit poids enregistré. */
const GRAMME_KG = 0.001
/** Sorties dont l'éleveur saisit lui-même les pièces et le poids. */
const RETRAITS_SAISIS = ['ajustement', 'sortie_perte', 'sortie_don', 'sortie_autoconsommation']

/** Poids moyen d'une pièce du lot (kg), null si le lot n'a pas de poids ou de pièces. */
export function poidsMoyenPieceKg(lot: LotCave): number | null {
  return lot.nbPieces > 0 && lot.poidsTotalKg > 0 ? lot.poidsTotalKg / lot.nbPieces : null
}

/** Poids retiré par une sortie : son poids pesé, sinon ses pièces au poids moyen. */
export function poidsSortieKg(sortie: SortieCave, poidsMoyen: number | null): number {
  if (sortie.poidsKg !== 0) return sortie.poidsKg
  return poidsMoyen != null ? sortie.nbPieces * poidsMoyen : 0
}

export interface StockLotFromage {
  /** Pièces sorties, telles que saisies. */
  sortiPieces: number
  /** Poids sorti (kg), pièces non pesées comprises au poids moyen. */
  sortiKg: number
  restantPieces: number
  restantKg: number
  /** Le lot a un poids de fabrication : le stock se suit aussi en kg. */
  suiviPoids: boolean
  /** Plus aucune pièce en cave. */
  epuise: boolean
  /** Pièces encore entières : le compte, sauf lot entamé (estimation, 0 si le lot n'a pas de poids). */
  piecesEntieres: number
  /** Lot sorti en partie au poids, coupé ou vendu entier au kg : `piecesEntieres` est une estimation. */
  entame: boolean
  /** Lot sorti en partie au poids : poids moyen d'une de ses pièces entières (kg) ; `null` sinon, ou sans poids. */
  poidsPieceEntiereKg: number | null
}

/**
 * Pièces encore entières d'un lot dont des sorties n'ont noté qu'un poids. Un
 * poids égal à une ou plusieurs pièces moyennes, à 10 % près, a emporté ces
 * pièces entières (une tomme de 2,1 kg vendue au kilo) ; les autres viennent de
 * pièces coupées. `bouts` : pièces coupées que l'éleveur a déjà ôtées du compte,
 * et le poids qu'il en restait. Ce poids complète les parts vendues : quatre
 * tommes vendues aux deux tiers n'en font pas trois.
 * Le poids restant donne un second avis, sans le gramme que garde chaque pièce
 * au compte (`poidsPiecesSansPeseeKg`) : sur des bouchées de 15 g, il passait
 * pour des pièces. Sous la moitié du poids d'une pièce, il n'en reste aucune.
 */
function estimerPiecesEntieres(auCompte: number, restantKg: number, poidsPieceKg: number, sortiesKg: number[], bouts: { pieces: number; kg: number }): number {
  let entieres = 0
  let coupeKg = 0
  for (const kg of sortiesKg) {
    const n = Math.round(kg / poidsPieceKg)
    if (n > 0 && Math.abs(kg - n * poidsPieceKg) <= n * poidsPieceKg * TOLERANCE_PIECE_ENTIERE + EPSILON_KG) entieres += n
    else coupeKg += kg
  }
  const auPoids = entieres + Math.ceil((coupeKg + bouts.kg) / poidsPieceKg - (bouts.pieces > 0 ? TOLERANCE_PIECE_ENTIERE : MARGE_PESEE))
  const parSorties = auCompte - Math.max(0, auPoids - bouts.pieces)
  const parPoids = Math.floor(Math.max(0, restantKg - auCompte * GRAMME_KG) / poidsPieceKg + MARGE_PESEE)
  return Math.max(0, Math.min(auCompte, Math.max(parSorties, parPoids), Math.floor((2 * restantKg) / poidsPieceKg)))
}

export function stockLotFromage(lot: LotCave, sorties: ReadonlyArray<SortieCave>): StockLotFromage {
  const poidsMoyen = poidsMoyenPieceKg(lot)
  const sortiPieces = sorties.reduce((s, m) => s + (m.nbPieces || 0), 0)
  const sortiKg = arrondirKg(sorties.reduce((s, m) => s + poidsSortieKg(m, poidsMoyen), 0))
  const poidsRestant = Math.max(0, arrondirKg(lot.poidsTotalKg - sortiKg))
  const piecesAuCompte = Math.max(0, lot.nbPieces - sortiPieces)

  // Revue 2026-10-19 : pas de plafond des pièces par le poids. Sur 10 pièces
  // pour 1,5 kg, un don de 5 pièces pesées 0,9 kg laissait 4 pièces et refusait
  // la 5e, qui existe pourtant. Seules des sorties au poids seul épuisent le lot
  // par le poids.
  const auPoidsSeul = sorties.filter((m) => !(m.nbPieces > 0) && m.poidsKg > 0)
  const epuise =
    piecesAuCompte <= 0 || (poidsMoyen != null && auPoidsSeul.length > 0 && poidsRestant <= EPSILON_KG)

  // Revue du 2026-12-19 : 290 g vendus à la coupe sur une tomme de 300 g
  // laissaient « 1 pièce », que la boutique vendait et livrait pour 10 g.
  const sortiesAuPoids = auPoidsSeul.filter((m) => m.type !== 'ajustement').map((m) => m.poidsKg)
  const entame = !epuise && sortiesAuPoids.length > 0
  const ajusteKg = auPoidsSeul.reduce((s, m) => s + (m.type === 'ajustement' ? m.poidsKg : 0), 0)
  const poidsPieceEntiereKg = entame && lot.poidsTotalKg - ajusteKg > EPSILON_KG ? (lot.poidsTotalKg - ajusteKg) / lot.nbPieces : null
  // Pièces ôtées du compte pour un poids bien trop faible : le leur est déjà
  // parti au kilo. C'est le bout d'une tomme coupée, jeté ou donné (« 1 pièce,
  // 10 g »), ou un compte recalé à 0,001 kg. Jamais une vente : d'anciens bons
  // notaient une part du poids restant, trop faible pour des pièces pourtant
  // entières. Sans poids saisi, rien ne dit que la pièce est déjà partie.
  const boutsRetires = sorties.filter((m) => RETRAITS_SAISIS.includes(m.type ?? '') && m.nbPieces > 0 && m.poidsKg > 0
    && m.poidsKg < (m.nbPieces * (poidsPieceEntiereKg ?? 0)) / 2)
  const bouts = {
    pieces: boutsRetires.reduce((n, m) => n + m.nbPieces, 0),
    kg: boutsRetires.reduce((kg, m) => kg + m.poidsKg, 0),
  }
  const piecesEntieres = epuise ? 0
    : !entame ? piecesAuCompte
      : poidsPieceEntiereKg == null ? 0
        : estimerPiecesEntieres(piecesAuCompte, poidsRestant, poidsPieceEntiereKg, sortiesAuPoids, bouts)

  return {
    sortiPieces,
    sortiKg,
    restantPieces: epuise ? 0 : piecesAuCompte,
    restantKg: epuise ? 0 : poidsRestant,
    suiviPoids: poidsMoyen != null,
    epuise,
    piecesEntieres,
    entame,
    poidsPieceEntiereKg,
  }
}

/**
 * Poids de `n` pièces sorties sans pesée : leur part du poids restant. Lot
 * entamé : leur part entre les pièces encore entières, sans dépasser le poids
 * moyen, sinon une pièce entière emporterait une part du morceau déjà coupé.
 *
 * Ce nombre de pièces n'est qu'estimé : chaque pièce encore au compte garde
 * donc un gramme. Sans lui, une pièce de trop dans le calcul viderait le lot,
 * et la dernière tomme, bien en cave, ne pourrait plus sortir nulle part.
 */
export function poidsPiecesSansPeseeKg(
  stock: Pick<StockLotFromage, 'restantPieces' | 'restantKg' | 'poidsPieceEntiereKg' | 'piecesEntieres'>,
  n: number,
): number {
  if (!(stock.restantPieces > 0)) return 0
  if (stock.poidsPieceEntiereKg == null) return (stock.restantKg * n) / stock.restantPieces
  const part = n * Math.min(stock.poidsPieceEntiereKg, stock.restantKg / Math.max(n, stock.piecesEntieres))
  const libre = stock.restantKg - (stock.restantPieces - n) * GRAMME_KG
  return arrondirKg(Math.max(Math.min(stock.restantKg, GRAMME_KG), Math.min(part, libre)))
}

/** Dit à qui choisit un lot entamé combien de pièces entières il doit y trouver. */
export function messageLotEntame(piecesEntieres: number): string {
  const reste = piecesEntieres > 1 ? `il reste environ ${piecesEntieres} pièces entières`
    : piecesEntieres === 1 ? 'il reste environ une pièce entière' : 'il ne reste sans doute aucune pièce entière'
  return `Lot sorti en partie au poids : ${reste}. Vérifiez avant de l’ajouter.`
}

export interface VenteCave {
  quantite: number
  unite: string | null
  prixTotal: number
}

export interface PrixConstateFromage {
  /** Prix moyen (€ par unité). */
  montant: number
  unite: UniteVenteFromage
}

/**
 * Prix moyen constaté sur les ventes payantes du lot, dans leur unité. Ventes
 * à la pièce et au poids mêlées : ramené au kg par le poids moyen d'une pièce
 * (à la pièce si le lot n'a pas de poids).
 */
export function prixConstateFromage(lot: LotCave, ventes: ReadonlyArray<VenteCave>): PrixConstateFromage | null {
  let pieces = 0
  let caPieces = 0
  let kg = 0
  let caKg = 0
  for (const v of ventes) {
    const u = uniteVenteFromage(v.unite)
    if (!u || !(v.quantite > 0) || !(v.prixTotal > 0)) continue
    if (u.unite === 'piece') {
      pieces += v.quantite
      caPieces += v.prixTotal
    } else {
      kg += v.quantite * u.facteurKg
      caKg += v.prixTotal
    }
  }
  if (pieces > 0 && kg <= 0) return { montant: caPieces / pieces, unite: 'piece' }
  if (kg > 0 && pieces <= 0) return { montant: caKg / kg, unite: 'kg' }
  if (pieces <= 0 && kg <= 0) return null
  const poidsMoyen = poidsMoyenPieceKg(lot)
  if (poidsMoyen == null) return { montant: caPieces / pieces, unite: 'piece' }
  return { montant: (caPieces + caKg) / (kg + pieces * poidsMoyen), unite: 'kg' }
}

export interface ValorisationLotFromage {
  /** Valeur du stock restant (€), null sans vente pour fixer un prix. */
  valorisation: number | null
  prix: PrixConstateFromage | null
}

export function valoriserStockFromage(
  lot: LotCave,
  stock: Pick<StockLotFromage, 'restantPieces' | 'restantKg' | 'suiviPoids' | 'poidsPieceEntiereKg'>,
  ventes: ReadonlyArray<VenteCave>,
): ValorisationLotFromage {
  const prix = prixConstateFromage(lot, ventes)
  if (!prix) return { valorisation: null, prix: null }
  // Lot sorti en partie au poids : des pièces parties au kilo restent au compte.
  // Comptées au prix de la pièce, trois tommes données au poids laissaient 90 €
  // en cave quand le lot était vide.
  const pieces = stock.poidsPieceEntiereKg == null ? stock.restantPieces
    : Math.min(stock.restantPieces, stock.restantKg / stock.poidsPieceEntiereKg)
  const quantite = prix.unite === 'piece' ? pieces : stock.restantKg
  if (prix.unite === 'kg' && !stock.suiviPoids) return { valorisation: null, prix: arrondirPrix(prix) }
  return { valorisation: arrondirEuros(quantite * prix.montant), prix: arrondirPrix(prix) }
}

const arrondirPrix = (prix: PrixConstateFromage): PrixConstateFromage => ({
  montant: arrondirEuros(prix.montant),
  unite: prix.unite,
})

const jourParisIso = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'Europe/Paris' })

/**
 * Jours calendaires (à Paris) avant une DLC ou une DLUO : 0 le jour même,
 * négatif seulement à partir du lendemain. L'écart d'instants arrondi vers le
 * bas annonçait « dépassée » dès le matin du jour de l'échéance, alors que la
 * vente reste permise ce jour-là (`refusVenteFromage`).
 */
export function joursAvantEcheanceCave(echeance: Date | string, maintenant: Date = new Date()): number {
  const jour = Date.parse(jourParisIso(new Date(echeance)))
  const aujourdhui = Date.parse(jourParisIso(maintenant))
  return Math.round((jour - aujourdhui) / 86_400_000)
}
