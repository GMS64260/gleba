import { lotsReservesCaisse, lotsArticleCaisse, resteLot, atomesLot, consommerLotCaisse } from '@/lib/caisse/reservations'
import {verrouillerStockCommercial} from '@/lib/stocks/verrou-commercial'
import type { Prisma } from "@prisma/client"
import { finJourLivraison } from '@/lib/commercial/dates-stock'
import { CONSEIL_RETOUR_POSTERIEUR, revenuDepuis } from '@/lib/commercial/solde-date'
import { dateIsoFacture } from '@/lib/facture-regles'
import { randomUUID } from "node:crypto"
import { chargerBlocages } from "@/lib/blocage/blocage.server"
import {
  PRODUITS_RUCHE,
  UNITES_PRODUITS_RUCHE,
  type ProduitRuche,
  type UniteProduitRuche,
  typeVenteVersProduitRuche,
  uniteProduitRucheParDefaut,
} from "./produits-ruche"

const EPSILON = 1e-6
type TypeSortieStockRuche = 'vente' | 'autoconsommation' | 'don' | 'destruction' | 'transformation'

export class StockRucheError extends Error {
  constructor(message: string, readonly status = 409) {
    super(message)
    this.name = "StockRucheError"
  }
}

export type StockRuche = {
  produit: ProduitRuche
  unite: UniteProduitRuche
  quantiteProduite: number
  sorti: number
  /** Ce qui peut sortir : le reste des récoltes non bloquées. */
  disponible: number
  /** Reste des récoltes bloquées, présent mais retenu ; absent quand rien n'est bloqué. */
  bloque?: number
}

function facteurVersGrammes(unite: UniteProduitRuche) {
  return unite === "kg" ? 1000 : 1
}

export function convertirQuantiteProduitRuche(
  quantite: number,
  uniteSource: UniteProduitRuche,
  uniteCible: UniteProduitRuche,
) {
  return quantite * facteurVersGrammes(uniteSource) / facteurVersGrammes(uniteCible)
}

/** En deçà, la différence entre une récolte et ses sorties n'est qu'un résidu de calcul, pas un reste. */
export const RESTE_NUL = 1e-6

type ProductionAvecSorties = {
  produit: string
  unite: string
  quantite: number
  mouvementsStock: Array<{ quantite: number }>
  /** Récolte bloquée : son reste est présent, mais ne peut sortir que pour être détruit. */
  bloquee?: boolean
}

export function calculerStocksRuche(productions: ProductionAvecSorties[]) {
  const stocks = new Map<ProduitRuche, StockRuche>()
  for (const production of productions) {
    if (!(PRODUITS_RUCHE as readonly string[]).includes(production.produit)) continue
    if (!(UNITES_PRODUITS_RUCHE as readonly string[]).includes(production.unite)) continue
    const produit = production.produit as ProduitRuche
    const uniteSource = production.unite as UniteProduitRuche
    const uniteCible = uniteProduitRucheParDefaut(produit)
    const courant = stocks.get(produit) ?? {
      produit,
      unite: uniteCible,
      quantiteProduite: 0,
      sorti: 0,
      disponible: 0,
    }
    courant.quantiteProduite += convertirQuantiteProduitRuche(
      production.quantite,
      uniteSource,
      uniteCible,
    )
    courant.sorti += convertirQuantiteProduitRuche(
      production.mouvementsStock.reduce(
        (somme, mouvement) => somme + mouvement.quantite,
        0,
      ),
      uniteSource,
      uniteCible,
    )
    // Le reste d'une récolte bloquée est présent sans être utilisable : il se compte à part (fiche du
    // 2026-12-31 : 1,75 kg de miel annoncés disponibles, alors que la sortie en refusait chaque gramme).
    if (production.bloquee) {
      const sortiDuLot = production.mouvementsStock.reduce((somme, mouvement) => somme + mouvement.quantite, 0)
      const resteDuLot = Math.max(0, production.quantite - sortiDuLot)
      if (resteDuLot >= RESTE_NUL) courant.bloque = (courant.bloque ?? 0) + convertirQuantiteProduitRuche(resteDuLot, uniteSource, uniteCible)
    }
    courant.disponible = Math.max(0, courant.quantiteProduite - courant.sorti - (courant.bloque ?? 0))
    stocks.set(produit, courant)
  }
  return [...stocks.values()].sort((a, b) =>
    a.produit.localeCompare(b.produit, "fr"),
  )
}

function quantiteFormatee(quantite: number) {
  return quantite.toLocaleString("fr-FR", { maximumFractionDigits: 3 })
}

export async function verrouillerStockRuche(
  tx: Prisma.TransactionClient,
  userId: string,
  produit: ProduitRuche,
) {
  await tx.$executeRaw`
    SELECT pg_advisory_xact_lock(
      hashtext(${`gleba:stock-ruche:${userId}:${produit}`})
    )
  `
}

async function ventilerSortieFifo(
  tx: Prisma.TransactionClient,
  input: {
    userId: string
    produit: ProduitRuche
    unite: UniteProduitRuche
    date: Date
    quantite: number
    type: TypeSortieStockRuche
    venteProduitId?: number | null
    operationId: string
    notes?: string | null
    sessionCaisseId?: string
    caisseArticleId?: string
    /** Récolte désignée : la sortie ne touche qu'elle. */
    productionId?: number | null
  },
) {
  if (!Number.isFinite(input.quantite) || input.quantite <= 0) {
    throw new StockRucheError("La quantité de sortie doit être positive.", 400)
  }
  await verrouillerStockCommercial(tx,input.userId)
  await verrouillerStockRuche(tx, input.userId, input.produit)

  // Une vente corrigée après le blocage d'une récolte garde ce qu'elle en avait
  // déjà pris : le reporter ailleurs perdrait la trace du destinataire.
  const servis = new Map<number, number>()
  const jour = dateIsoFacture(input.date)
  let avancee = false
  if (input.venteProduitId) {
    const dejaSortis = { userId: input.userId, venteProduitId: input.venteProduitId }
    for (const m of await tx.mouvementStockRuche.findMany({ where: dejaSortis, select: { productionId: true, quantite: true, date: true } })) {
      servis.set(m.productionId, (servis.get(m.productionId) ?? 0) + m.quantite)
      if (jour < dateIsoFacture(m.date)) avancee = true
    }
    await tx.mouvementStockRuche.deleteMany({ where: dejaSortis })
  }

  const facteurDemande = facteurVersGrammes(input.unite)
  const quantiteDemandeeGrammes = input.quantite * facteurDemande
  let restantGrammes = quantiteDemandeeGrammes
  const productions = await tx.productionRuche.findMany({
    where: {
      userId: input.userId,
      produit: input.produit,
      date: { lte: finJourLivraison(input.date) },
      ...(input.productionId != null && { id: input.productionId }),
    },
    orderBy: [{ date: "asc" }, { id: "asc" }],
    include: { mouvementsStock: { select: { quantite: true, date: true } } },
  })

  const reserves = await lotsReservesCaisse(tx, input.userId, input.sessionCaisseId)
  if (input.sessionCaisseId && !input.caisseArticleId) throw new StockRucheError('Identifiez le produit affecté à cette caisse.', 400)
  const propres = input.sessionCaisseId ? await lotsArticleCaisse(tx, input.userId, input.sessionCaisseId, input.caisseArticleId!) : null
  // Récolte suspecte bloquée : elle ne sort que si elle est désignée pour être
  // détruite. Ce qu'une caisse a emporté est un fait passé, signalé à part.
  const retraits = propres ? new Map() : await chargerBlocages(tx, input.userId, "ruche", productions.map((p) => p.id), { le: input.date })
  if (input.productionId != null && input.type !== "destruction" && retraits.has(input.productionId)) {
    throw new StockRucheError("Cette récolte est bloquée. Levez le blocage, ou enregistrez une destruction.")
  }

  const sources = productions.flatMap((production) => {
    if (!(UNITES_PRODUITS_RUCHE as readonly string[]).includes(production.unite)) return []
    const unite = production.unite as UniteProduitRuche, facteur = facteurVersGrammes(unite)
    const dejaSorti = production.mouvementsStock.reduce((somme, mouvement) => somme + mouvement.quantite, 0)
    const reserve = reserves.filter(l => l.rucheId === production.id).reduce((q, l) => q + resteLot(l), 0)
    const propre = propres?.find(l => l.rucheId === production.id)
    if (propres && !propre) return []
    const physique = Math.max(0, (production.quantite - dejaSorti - reserve) * facteur)
    // Revenu après ce jour : pas encore là pour cette sortie. Ce qu'une caisse a emporté est un fait passé.
    const revenu = propre ? 0 : revenuDepuis(production.mouvementsStock, jour) * facteur
    const present = revenu > EPSILON ? (production.quantite - dejaSorti) * facteur - revenu : Infinity
    return [{ production, unite, facteur, propre, present, retenue: retraits.has(production.id) && input.productionId == null, libre: propre ? Math.min(physique, resteLot(propre) * facteur) : physique, pris: 0 }]
  })
  const prendre = (s: (typeof sources)[number], max: number, aLaDate = true) => {
    const grammes = Math.min(restantGrammes, max, s.libre - s.pris, aLaDate ? s.present - s.pris : Infinity)
    if (grammes <= EPSILON) return
    s.pris += grammes
    restantGrammes -= grammes
  }
  // D'abord les récoltes que cette vente avait prises, puis les plus anciennes :
  // corriger un prix ou un nom ne change pas ce que ce client a reçu.
  for (const s of sources) prendre(s, (servis.get(s.production.id) ?? 0) * s.facteur, avancee)
  for (const s of sources) if (!s.retenue) prendre(s, Infinity)
  for (const s of sources) {
    if (s.pris <= EPSILON) continue
    // Un mouvement est toujours exprimé dans l'unité de sa récolte source.
    const quantite = s.pris / s.facteur
    await tx.mouvementStockRuche.create({
      data: {
        userId: input.userId,
        productionId: s.production.id,
        venteProduitId: input.venteProduitId ?? null,
        operationId: input.operationId,
        date: input.date,
        type: input.type,
        quantite,
        notes: input.notes ?? null,
      },
    })
    if (s.propre) await consommerLotCaisse(tx, input.userId, s.propre.id, atomesLot(quantite, s.unite))
  }

  if (restantGrammes > EPSILON) {
    const disponible = Math.max(
      0,
      (quantiteDemandeeGrammes - restantGrammes) / facteurDemande,
    )
    throw new StockRucheError(
      `Stock de ${input.produit.replaceAll("_", " ")} insuffisant : ` +
      `${quantiteFormatee(disponible)} ${input.unite} disponible(s), ` +
      `${quantiteFormatee(input.quantite)} ${input.unite} demandé(s).` +
      (retraits.size && input.productionId == null ? " Les récoltes bloquées ne comptent pas ; pour en détruire une, désignez-la." : "") +
      // Une autre date ne servirait à rien si le stock d'aujourd'hui ne suffit pas non plus.
      (restantGrammes <= sources.reduce((q, s) => q + (s.retenue ? 0 : s.libre - s.pris), 0) + EPSILON ? ` ${CONSEIL_RETOUR_POSTERIEUR}` : ""),
    )
  }
}

export async function synchroniserStockRucheVente(
  tx: Prisma.TransactionClient,
  input: {
    userId: string
    venteId: number
    type: string
    date: Date
    quantite: number
    unite: string
  },
) {
  const produit = typeVenteVersProduitRuche(input.type)
  if (!produit) return false
  if (!(UNITES_PRODUITS_RUCHE as readonly string[]).includes(input.unite)) {
    throw new StockRucheError(
      "Une vente de produit de la ruche doit être exprimée en kg ou en g.",
      400,
    )
  }
  await ventilerSortieFifo(tx, {
    userId: input.userId,
    produit,
    unite: input.unite as UniteProduitRuche,
    date: input.date,
    quantite: input.quantite,
    type: "vente",
    venteProduitId: input.venteId,
    operationId: `vente:${input.venteId}`,
    notes: `Sortie automatique depuis Production > Ventes (vente #${input.venteId})`,
  })
  return true
}

export async function sortirStockRuche(
  tx: Prisma.TransactionClient,
  input: {
    userId: string
    produit: ProduitRuche
    unite: UniteProduitRuche
    date: Date
    quantite: number
    type: TypeSortieStockRuche
    notes?: string | null
    sessionCaisseId?: string
    caisseArticleId?: string
    productionId?: number | null
  },
) {
  const operationId = randomUUID()
  await ventilerSortieFifo(tx, { ...input, operationId })
  return operationId
}

export async function supprimerStockRucheVente(
  tx: Prisma.TransactionClient,
  userId: string,
  venteId: number,
) {
  await tx.mouvementStockRuche.deleteMany({
    where: { userId, venteProduitId: venteId },
  })
}
