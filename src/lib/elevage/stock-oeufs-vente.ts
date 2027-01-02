import { lotsReservesCaisse, resteLot } from '@/lib/caisse/reservations'
import {verrouillerStockCommercial} from '@/lib/stocks/verrou-commercial'
import type { Prisma } from "@prisma/client"
import { OEUFS_PAR_UNITE, oeufsDepuisUnite } from "@/lib/stocks-helpers"
import { statutLotOeufs, stockRestantLotOeufs } from "./stock-oeufs"
import { chargerBlocages } from "@/lib/blocage/blocage.server"
import { blocagesVetoPontes } from "./stock-oeufs-lots"
import { finJourLivraison } from '@/lib/commercial/dates-stock'
import { CONSEIL_RETOUR_POSTERIEUR, revenuDepuis } from '@/lib/commercial/solde-date'
import { dateIsoFacture } from '@/lib/facture-regles'

export class StockOeufsVenteError extends Error {
  constructor(
    message: string,
    readonly status = 422,
  ) {
    super(message)
    this.name = "StockOeufsVenteError"
  }
}

export function quantiteOeufsVendus(quantite: number, unite: string): number {
  // QA cmsnokro7 — cette table locale n'acceptait que douzaine/unité alors
  // que le référentiel partagé (OEUFS_PAR_UNITE, stocks-helpers) en connaît
  // sept : une vente en « boîte »/« plaque »/« plateau » était rejetée en 400
  // et le registre par lot divergeait du stock global. Une seule conversion.
  const uniteNormalisee = unite.trim().toLowerCase().replace(/s$/, "")
  const connue =
    uniteNormalisee in OEUFS_PAR_UNITE ||
    uniteNormalisee === "unité" ||
    uniteNormalisee === "douzaine"
  const brut = connue ? oeufsDepuisUnite(quantite, uniteNormalisee === "unité" ? "unite" : uniteNormalisee) : Number.NaN
  const arrondi = Math.round(brut)
  if (!Number.isFinite(brut) || brut <= 0 || Math.abs(brut - arrondi) > 1e-6) {
    throw new StockOeufsVenteError(
      "Une vente d’œufs doit être exprimée en œufs entiers (unité, demi-douzaine, boîte, douzaine, plaque, plateau).",
      400,
    )
  }
  return arrondi
}

export function marqueurVenteOeufs(venteId: number): string {
  return `[vente-produit:${venteId}]`
}

/**
 * Reconstitue les sorties de stock d'une vente d'œufs en FIFO sur les lots
 * encore commercialisables à la date de vente.
 */
export async function synchroniserStockOeufsVente(
  tx: Prisma.TransactionClient,
  input: {
    userId: string
    venteId: number
    date: Date
    quantite: number
    unite: string
  },
): Promise<number> {
  await verrouillerStockCommercial(tx,input.userId)
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`gleba:stock-oeufs:${input.userId}`}))`
  const marqueur = marqueurVenteOeufs(input.venteId)
  const dejaSortis = { userId: input.userId, type: "vente", notes: { startsWith: marqueur } }
  // Une vente corrigée après le blocage d'un lot garde les œufs qu'elle en avait
  // déjà pris : les reporter sur un autre lot perdrait la trace du destinataire.
  const servis = new Map<number, number>()
  const jour = dateIsoFacture(input.date)
  let avancee = false
  for (const m of await tx.mouvementStockOeuf.findMany({ where: dejaSortis, select: { productionId: true, quantite: true, date: true } })) {
    servis.set(m.productionId, (servis.get(m.productionId) ?? 0) + m.quantite)
    if (jour < dateIsoFacture(m.date)) avancee = true
  }
  await tx.mouvementStockOeuf.deleteMany({ where: dejaSortis })

  let restantAVentiler = quantiteOeufsVendus(input.quantite, input.unite)
  const productions = await tx.productionOeuf.findMany({
    where: {
      userId: input.userId,
      date: { lte: finJourLivraison(input.date) },
    },
    orderBy: [{ date: "asc" }, { id: "asc" }],
    include: {
      mouvementsStock: { select: { quantite: true, date: true } },
    },
  })

  // Ticket cmsoeyhs5 — les pontes sous délai d'attente vétérinaire (soin avec
  // finAttenteOeufs) ne sont pas vendables : même règle que computeStockOeufsParLots.
  const blocagesVeto = await blocagesVetoPontes(tx, input.userId, productions)
  const retraits = await chargerBlocages(tx, input.userId, 'oeufs', productions.map((p) => p.id), { le: input.date })
  const plafond = (id: number) => (retraits.has(id) ? servis.get(id) ?? 0 : Infinity)
  const reserves = await lotsReservesCaisse(tx, input.userId)
  const reserve = reserves.filter(l => l.ponteId !== null).reduce((q, l) => q + resteLot(l), 0)
  const disponibleTotal=productions.filter(p=>!blocagesVeto.has(p.id)&&statutLotOeufs(p.date,input.date)==='commercialisable').reduce((q,p)=>q+Math.min(plafond(p.id),Math.max(0,stockRestantLotOeufs({quantite:p.quantite,casses:p.casses,sales:p.sales,sorties:p.mouvementsStock})-reserves.filter(l=>l.ponteId===p.id).reduce((r,l)=>r+resteLot(l),0))),0)
  if(reserve>0&&restantAVentiler>disponibleTotal)throw new StockOeufsVenteError(`Le stock disponible hors marché est de ${disponibleTotal} œuf(s). ${reserve} œuf(s) restent réservés aux marchés.`,409)


  const libre = (p: (typeof productions)[number]) => Math.max(0, stockRestantLotOeufs({ quantite: p.quantite, casses: p.casses, sales: p.sales, sorties: p.mouvementsStock })
    - reserves.filter(l => l.ponteId === p.id).reduce((q, l) => q + resteLot(l), 0))
  const vendables = productions.filter(p => !blocagesVeto.has(p.id) && statutLotOeufs(p.date, input.date) === 'commercialisable')
  const pris = new Map<number, number>()
  // Œufs revenus après le jour de la vente : ils n'étaient pas là pour elle.
  const revenus = new Map(vendables.map(p => [p.id, revenuDepuis(p.mouvementsStock, jour)]))
  const prendre = (p: (typeof productions)[number], max: number, aLaDate = true) => {
    const present = aLaDate ? stockRestantLotOeufs({ quantite: p.quantite, casses: p.casses, sales: p.sales, sorties: p.mouvementsStock }) - revenus.get(p.id)! : Infinity
    const deja = pris.get(p.id) ?? 0, quantite = Math.min(restantAVentiler, max, libre(p) - deja, present - deja)
    if (quantite <= 0) return
    pris.set(p.id, deja + quantite)
    restantAVentiler -= quantite
  }
  // D'abord les lots qu'elle avait pris, puis les plus anciens : corriger un prix
  // ou un nom ne change pas les œufs que ce client a reçus.
  for (const p of vendables) prendre(p, servis.get(p.id) ?? 0, avancee)
  for (const p of vendables) if (!retraits.has(p.id)) prendre(p, Infinity)
  for (const production of vendables) {
    const quantite = pris.get(production.id)
    if (quantite) await tx.mouvementStockOeuf.create({
      data: {
        userId: input.userId,
        productionId: production.id,
        date: input.date,
        type: "vente",
        quantite,
        notes: `${marqueur} Sortie automatique depuis Production > Ventes`,
      },
    })
  }

  if (restantAVentiler > 0) {
    // Écartés pour leur seule date de retour : une autre date ne servirait à rien s'ils ne suffisent pas.
    const plusTard = vendables.reduce((q, p) => q + (retraits.has(p.id) ? 0 : libre(p) - (pris.get(p.id) ?? 0)), 0)
    throw new StockOeufsVenteError(
      `Stock d’œufs commercialisables insuffisant : il manque ${restantAVentiler} œuf(s).${retraits.size ? ' Des pontes bloquées ne se vendent pas.' : ''}${restantAVentiler <= plusTard ? ` ${CONSEIL_RETOUR_POSTERIEUR}` : ''}`,
      409,
    )
  }
  return quantiteOeufsVendus(input.quantite, input.unite)
}

export async function supprimerStockOeufsVente(
  tx: Prisma.TransactionClient,
  userId: string,
  venteId: number,
): Promise<void> {
  await tx.mouvementStockOeuf.deleteMany({
    where: {
      userId,
      type: "vente",
      notes: { startsWith: marqueurVenteOeufs(venteId) },
    },
  })
}
