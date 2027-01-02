/**
 * Solde d'un lot à une date passée.
 *
 * Le stock d'un lot est son reste d'aujourd'hui : livrer un bon daté du 24
 * septembre ne regardait que lui. Un retour enregistré le 31 décembre rendait
 * donc possible une livraison au 24 septembre, et le journal reconstitué du lot
 * passait à −6 kg entre les deux dates (revue du 2026-12-31).
 *
 * Le calcul se fait à rebours depuis le reste d'aujourd'hui, sans relire la
 * production : le solde à la fin d'un jour est le reste d'aujourd'hui plus les
 * mouvements datés après lui (une sortie est positive, un retour négatif).
 */
import type { Prisma } from '@prisma/client'
import { dateIsoFacture, formatJourPiece } from '@/lib/facture-regles'
import { formatNombre } from '@/lib/format-utils'
import { quantiteBois } from './stock-types'
import { ErreurCommerciale } from './regles'

type Tx = Prisma.TransactionClient

export interface MouvementDate { quantite: number; date: Date | string }

/**
 * Le plus petit solde d'un lot, de la fin du jour `jour` (« AAAA-MM-JJ ») à
 * aujourd'hui, et le premier jour où il est atteint. PUR.
 */
export function soldeMinimalDepuis(stockCourant: number, mouvements: readonly MouvementDate[], jour: string): { quantite: number; jour: string } {
  const parJour = new Map<string, number>()
  for (const m of mouvements) {
    const j = dateIsoFacture(m.date)
    parJour.set(j, (parJour.get(j) ?? 0) + m.quantite)
  }
  const jours = [...parJour.keys()].sort()
  // Le solde à la fin d'un jour ; après le dernier mouvement, c'est le reste d'aujourd'hui.
  let minimum = { quantite: Infinity, jour }
  for (const k of [jour, ...jours.filter((j) => j > jour)]) {
    const solde = stockCourant + jours.filter((j) => j > k).reduce((s, j) => s + parJour.get(j)!, 0)
    if (solde < minimum.quantite) minimum = { quantite: solde, jour: k }
  }
  return { quantite: Math.round(minimum.quantite * 1e6) / 1e6, jour: minimum.jour }
}

/**
 * Ce qu'un lot peut encore livrer à la date `jour` : le plus petit de ses
 * soldes, de ce jour à aujourd'hui. PUR. Sans retour postérieur, c'est le
 * reste d'aujourd'hui.
 */
export function disponibleDepuis(stockCourant: number, mouvements: readonly MouvementDate[], jour: string): number {
  return soldeMinimalDepuis(stockCourant, mouvements, jour).quantite
}

/**
 * Part du reste d'aujourd'hui qui n'était pas encore là le jour `jour` : rendue ensuite, par un retour. PUR. Zéro
 * sans retour postérieur, quel que soit le lot. Sert aux œufs, à la ruche et à la cave, dont une sortie se répartit
 * sur plusieurs lots : douze œufs cassés « le 1er » en prenaient trois revenus du marché le 2 (fiche du 2027-01-02).
 */
export const revenuDepuis = (mouvements: readonly MouvementDate[], jour: string): number =>
  Math.max(0, -soldeMinimalDepuis(0, mouvements, jour).quantite)

/** Ajouté au refus d'une sortie antidatée quand un retour plus récent explique l'écart : sans lui, le stock suffisait. */
export const CONSEIL_RETOUR_POSTERIEUR = 'Ce qui est revenu en stock après cette date ne compte pas : indiquez la date réelle de la sortie.'

interface LigneLivree { description: string; quantite: number; unite: string; articleStockType?: string | null; articleStockId?: string | null }

const COLONNE = { recolte: 'recolteId', fruit: 'fruitId', bois: 'boisId', transforme: 'lotTransformeId' } as const
type TypeDate = keyof typeof COLONNE

/**
 * Sortie antidatée d'un lot (récolte de légumes, verger) : le solde qui manquerait, et son jour,
 * si le lot ne couvrait pas `quantite` à cette date ou à un mouvement suivant ;
 * `null` si tout va bien ou si la sortie est d'aujourd'hui. `courant` : le
 * reste d'aujourd'hui, lu sous le verrou du lot. Sert aux bons, aux factures,
 * et aux pertes, usages et transformations du verger : après un retour
 * enregistré en décembre, un jus daté de septembre remettait lui aussi le
 * journal en négatif (revue du 2026-12-31).
 */
export async function manqueALaDate(tx: Tx, userId: string, type: TypeDate, id: number, courant: number, quantite: number, jourSortie: Date, maintenant = new Date()): Promise<{ quantite: number; jour: string } | null> {
  const jour = dateIsoFacture(jourSortie)
  if (jour >= dateIsoFacture(maintenant)) return null
  const mouvements = await tx.mouvementStockCommercial.findMany({ where: { userId, [COLONNE[type]]: id }, select: { quantite: true, date: true } })
  const minimal = soldeMinimalDepuis(courant, mouvements, jour)
  return quantite > minimal.quantite + 1e-6 ? minimal : null
}

/** « le 1er novembre » ou « ce jour-là », selon que le lot manque au jour de la sortie ou plus tard. */
export const quandLeLotManque = (manque: { jour: string }, jourSortie: Date) =>
  (manque.jour !== dateIsoFacture(jourSortie) ? `le ${formatJourPiece(manque.jour)}` : 'ce jour-là')

/**
 * Livraison antidatée : chaque lot doit couvrir la quantité à la date du bon et
 * à chaque date suivante. À appeler sous le verrou des lots, avant la sortie de
 * stock. Une livraison du jour n'a rien à vérifier de plus. Les récoltes de
 * légumes y sont depuis la fiche du 2027-01-01 : 1,25 kg livrés le 31, rendus
 * le 1er, puis 1,25 kg livrés « le 31 » sortaient 2,50 kg d'un lot de 2 kg.
 */
export async function exigerStockALaDate(tx: Tx, userId: string, lignes: readonly LigneLivree[], livraison: Date, maintenant = new Date()) {
  // Aucune ligne de stock daté (légumes, fruits, bois, transformés) : rien à juger, quelle que soit la date.
  if (!lignes.some((l) => l.articleStockId && l.articleStockType && l.articleStockType in COLONNE)) return
  if (dateIsoFacture(livraison) >= dateIsoFacture(maintenant)) return
  // Plusieurs lignes du même lot se jugent ensemble.
  const demandes = new Map<string, { type: TypeDate; id: number; quantite: number; description: string; unite: string }>()
  for (const l of lignes) {
    if (!l.articleStockId || !l.articleStockType || !(l.articleStockType in COLONNE)) continue
    const id = Number(l.articleStockId)
    if (!Number.isInteger(id)) continue
    const cle = `${l.articleStockType}:${id}`, deja = demandes.get(cle)
    demandes.set(cle, { type: l.articleStockType as TypeDate, id, quantite: (deja?.quantite ?? 0) + l.quantite, description: deja?.description ?? l.description, unite: l.unite })
  }
  for (const d of demandes.values()) {
    const courant = d.type === 'recolte'
      ? await tx.recolte.findFirst({ where: { id: d.id, userId }, select: { quantite: true, stockDisponibleCommercial: true } }).then((r) => r && (r.stockDisponibleCommercial ?? r.quantite))
      : d.type === 'fruit'
      ? await tx.recolteArbre.findFirst({ where: { id: d.id, userId }, select: { quantite: true, stockDisponibleCommercial: true } }).then((r) => r && (r.stockDisponibleCommercial ?? r.quantite))
      : d.type === 'bois'
        ? await tx.productionBois.findFirst({ where: { id: d.id, userId } }).then((b) => b && (b.stockDisponibleCommercial ?? quantiteBois(b).quantite))
        : await tx.lotTransforme.findFirst({ where: { id: d.id, userId }, select: { stockDisponibleCommercial: true } }).then((t) => t && t.stockDisponibleCommercial)
    // Lot introuvable : la sortie de stock le dira avec son propre message.
    if (courant == null) continue
    const manque = await manqueALaDate(tx, userId, d.type, d.id, courant, d.quantite, livraison, maintenant)
    if (manque) {
      // Le jour où le lot manquerait, pas forcément celui du bon : 10 kg le 15, 1 kg en novembre.
      throw new ErreurCommerciale(
        `Stock insuffisant pour livrer « ${d.description} » le ${formatJourPiece(livraison)} : ${formatNombre(d.quantite, 3)} ${d.unite} demandé(s), et le lot n’en avait que ${formatNombre(Math.max(0, manque.quantite), 3)} ${quandLeLotManque(manque, livraison)}. `
          // Le reste d'aujourd'hui ne suffit pas non plus : aucune date ne changerait rien, seule la quantité est en cause.
          + (courant + 1e-6 < d.quantite
            ? `Il en reste ${formatNombre(Math.max(0, courant), 3)} aujourd’hui : corrigez la quantité, ou choisissez un autre lot.`
            : 'Le stock d’aujourd’hui lui est revenu ensuite, par un retour ou une correction. Indiquez la date réelle de cette livraison ; si le retour a eu lieu plus tôt qu’enregistré, c’est sa date qui est à reprendre (« Retour en stock » la demande).'),
      )
    }
  }
}
