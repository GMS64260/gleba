/**
 * Lecture des produits de la ruche (récoltes, totaux annuels, stocks FIFO) —
 * source unique de vérité de l'écran Élevage > Production > Produits de la ruche.
 *
 * Extrait de GET /api/elevage/production-ruche (lot assistant 2026-08-11) pour
 * être partagé avec l'outil assistant `get_productions_ruche` : les quantités
 * récoltées et disponibles citées par l'assistant sont celles de l'écran.
 */

import { finJourLivraison } from '@/lib/commercial/dates-stock'
import prisma from '@/lib/prisma'
import { calculerStocksRuche, RESTE_NUL } from '@/lib/elevage/stock-ruche'
import { repereBlocage } from '@/lib/blocage/blocage'
import { chargerBlocages } from '@/lib/blocage/blocage.server'

function periodeAnnee(annee: number) {
  return {
    gte: new Date(annee, 0, 1),
    lte: new Date(annee, 11, 31, 23, 59, 59, 999),
  }
}

const ligneTotal = (total: { produit: string; unite: string; _sum: { quantite: number | null }; _count: number }) => ({
  produit: total.produit,
  unite: total.unite,
  quantite: total._sum.quantite ?? 0,
  nbRecoltes: total._count,
})

/**
 * `limit` borne la liste des récoltes (les plus récentes) ; `null` = toutes.
 * Les totaux et stocks portent toujours sur toute l'année. `meta.total` est
 * le nombre réel de récoltes de l'année : la liste était coupée à 200 sans le
 * dire (défaut ouvert de Gleba-motifs-bugs, 2026-10-10).
 */
export async function computeProductionsRuche(
  userId: string,
  annee: number,
  limit: number | null = 200,
) {
  const where = {
    userId,
    date: periodeAnnee(annee),
  }

  // Une récolte datée après aujourd'hui n'est pas acquise : 17 kg de cire du 31
  // décembre gonflaient le « Récolté » du 27 (revue du 2026-12-27).
  const finDuJour = finJourLivraison(new Date())
  const [productions, totaux, aVenirTotaux, productionsStock] = await Promise.all([
    prisma.productionRuche.findMany({
      where,
      orderBy: [{ date: "desc" }, { id: "desc" }],
      ...(limit != null ? { take: limit } : {}),
      include: {
        mouvementsStock: { select: { quantite: true } },
        lot: {
          select: {
            id: true,
            nom: true,
            especeAnimale: { select: { nom: true } },
          },
        },
        animal: {
          select: {
            id: true,
            nom: true,
            identifiant: true,
            especeAnimale: { select: { nom: true } },
          },
        },
      },
    }),
    prisma.productionRuche.groupBy({
      by: ["produit", "unite"],
      where: { ...where, AND: [{ date: { lte: finDuJour } }] },
      _sum: { quantite: true },
      _count: true,
      orderBy: [{ produit: "asc" }, { unite: "asc" }],
    }),
    prisma.productionRuche.groupBy({
      by: ["produit", "unite"],
      where: { ...where, AND: [{ date: { gt: finDuJour } }] },
      _sum: { quantite: true },
      _count: true,
      orderBy: [{ produit: "asc" }, { unite: "asc" }],
    }),
    prisma.productionRuche.findMany({
      // Une récolte datée après aujourd'hui n'est pas en stock, comme une ponte
      // future et comme le catalogue commercial (`finJourLivraison`).
      where: { userId, date: { lte: finDuJour } },
      select: {
        id: true,
        produit: true,
        unite: true,
        quantite: true,
        mouvementsStock: { select: { quantite: true } },
      },
    }),
  ])
  // Une récolte bloquée reste en rayon sans pouvoir sortir : la lecture le dit, comme la sortie le refuse
  // (`sortirStockRuche`). Sans cela, la carte annonçait « disponible » ce que la sortie refusait en entier.
  const blocages = await chargerBlocages(prisma, userId, 'ruche', [...new Set([...productions, ...productionsStock].map((p) => p.id))], { le: new Date() })

  return {
    data: productions.map((production) => {
      const sorti = production.mouvementsStock.reduce(
        (somme, mouvement) => somme + mouvement.quantite,
        0,
      )
      // Une récolte datée après aujourd'hui n'est pas encore disponible, comme
      // dans les stocks agrégés et à la sortie (équipe debug, D196).
      const aVenir = production.date.getTime() > finDuJour.getTime()
      // Trois sorties de 0,7, 0,2 et 0,1 kg laissent 1,1e-16 kg d'une récolte de 1 kg : ce n'est pas un reste.
      const brut = Math.max(0, production.quantite - sorti)
      const reste = aVenir || brut < RESTE_NUL ? 0 : brut
      const blocage = blocages.get(production.id)
      return {
        ...production,
        aVenir,
        quantiteDisponible: blocage ? 0 : reste,
        // Présent mais retenu : ne sort que pour une destruction qui désigne cette récolte.
        quantiteBloquee: blocage ? reste : 0,
        blocage: blocage ? repereBlocage(blocage) : null,
      }
    }),
    stats: totaux.map(ligneTotal),
    aVenir: aVenirTotaux.map(ligneTotal),
    stocks: calculerStocksRuche(productionsStock.map((p) => ({ ...p, bloquee: blocages.has(p.id) }))),
    meta: {
      annee,
      total: [...totaux, ...aVenirTotaux].reduce((somme, total) => somme + total._count, 0),
      affichees: productions.length,
    },
  }
}
