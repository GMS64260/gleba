/**
 * API Dashboard Arbres - Statistiques pour le dashboard arboricole
 * GET /api/arbres/stats - Retourne toutes les stats des arbres
 */

import { jourCivilStocke, jourLocalISO } from '@/lib/jour-civil'
import { NextRequest, NextResponse } from "next/server"
import { finComparaisonN1 } from "@/lib/kpi/types"
import prisma from "@/lib/prisma"
import { requireAuthApi } from "@/lib/auth-utils"
import { filtreArbresVivants, filtreCiblesVivantes, filtreOperationsArbresEnAttente } from "@/lib/verger/arbres-vivants"
import { cibleDe, cleCible, SELECT_LOT_CIBLE } from "@/lib/verger/cible"
import { LOT_EN_PLACE } from "@/lib/verger/lot-clos"
import { TYPES_ARBRE, TYPES_ARBRE_FRUITIERS, estTypeArbre, couleurTypeArbre } from "@/lib/verger/types-arbre"
import { chargerAvoirsBois } from '@/lib/comptabilite/avoirs-bois.server'
import { chargerSuiviCommercialVerger } from '@/lib/verger/suivi-commercial'

export async function GET(request: NextRequest) {
  const { error, session } = await requireAuthApi()
  if (error) return error

  try {
    const userId = session!.user.id
    const vivants = filtreArbresVivants(userId)

    // Récupérer l'annee depuis les parametres de requête
    const searchParams = request.nextUrl.searchParams
    const yearParam = searchParams.get("year")
    const currentYear = yearParam ? parseInt(yearParam) : new Date().getFullYear()

    const startOfYear = new Date(currentYear, 0, 1)
    // Borne exclusive (1er janvier suivant) pour ne pas exclure les
    // enregistrements du 31 décembre portant une heure.
    const endOfYear = new Date(currentYear + 1, 0, 1)

    // Statistiques générales des arbres
    const [
      arbresTotal,
      arbresFruitiers,
      arbresPetitsFruits,
      arbresLianes,
      arbresForestiers,
      arbresProductifs,
    ] = await Promise.all([
      prisma.arbre.count({ where: vivants }),
      prisma.arbre.count({ where: { ...vivants, type: "fruitier" } }),
      prisma.arbre.count({ where: { ...vivants, type: "petit_fruit" } }),
      // QA 2026-10-19 — lianes fruitières (kiwi, vigne) : type d'arbre à part entière.
      prisma.arbre.count({ where: { ...vivants, type: "liane" } }),
      prisma.arbre.count({ where: { ...vivants, type: "forestier" } }),
      // Bug #13 — Le filtre strict (productif=true + datePlantation passée)
      // descendait le compteur à 0 dès que la date était absente, malgré
      // récoltes enregistrées et flag Productif=Oui dans la fiche.
      //
      // Fix verger 2026-05-31 — La condition `datePlantation <= now()`
      // ramenait le compteur à 0 sur le compte démo (21 arbres
      // Productif=Oui mais sans date de plantation saisie). Le KPI
      // "fruitiers productifs" doit refléter le flag métier `productif`,
      // pas la présence d'une date de plantation. On compte donc tous les
      // fruitiers/petits fruits marqués productifs, indépendamment de la
      // date. (La complétude des dates est suivie via `pyramideAge.sansDate`.)
      prisma.arbre.count({
        where: {
          ...vivants,
          productif: true,
          type: { in: [...TYPES_ARBRE_FRUITIERS] },
        },
      }),
    ])

    // Arbres suivis en lot (`LotArbres`) : un effectif, pas des fiches. Ils
    // comptent dans le total et la surface ; type, âge et état restent inconnus.
    const lots = await prisma.lotArbres.aggregate({ where: { userId, ...LOT_EN_PLACE }, _sum: { effectif: true }, _count: { _all: true } })
    const arbresEnLot = lots._sum.effectif ?? 0

    // Le compteur de rattachement porte sur le même inventaire vivant.
    const arbresSansParcelle = await prisma.arbre.count({
      where: { ...vivants, parcelleGeoId: null },
    })

    // Bug #6 — Surface verger : somme des parcelles ayant au moins un
    // arbre vivant ou un lot, chacune une fois. Feedback Marc 2026-05-16 : la valeur affichée était 0 ha
    // alors que la parcelle Demo-V Verger fait 0.08 ha. Cause : le
    // champ Prisma `parcelleGeo.surface` est mappé sur la colonne
    // `surface_ha` (hectares déjà), mais le code divisait par 10000
    // (×0.0001) en croyant traiter des m². On lit donc directement en
    // hectares et on dérive les m² (×10000).
    const parcellesAvecArbres = await prisma.parcelleGeo.findMany({
      where: { userId, OR: [{ arbres: { some: vivants } }, { lotsArbres: { some: { userId, ...LOT_EN_PLACE } } }] },
      select: { surface: true },
    })
    const surfaceVergerHaBrut = parcellesAvecArbres.reduce(
      (s, p) => s + (p.surface || 0),
      0
    )
    // Au mètre carré : à deux décimales, 40 m² se lisaient 0 ha.
    const surfaceVergerHa = Math.round(surfaceVergerHaBrut * 10000) / 10000
    const surfaceVergerM2 = Math.round(surfaceVergerHaBrut * 10000)

    // Bug #6 — Pyramide d'âge : count d'arbres par tranche, basée sur
    // datePlantation.
    const arbresAvecDates = await prisma.arbre.findMany({
      where: { ...vivants, type: { in: [...TYPES_ARBRE_FRUITIERS] }, datePlantation: { not: null } },
      select: { datePlantation: true },
    })
    const now = new Date()
    const pyramideAge = { age_0_5: 0, age_5_15: 0, age_15_30: 0, age_30_plus: 0, sansDate: 0 }
    const arbresFruitsTotal = arbresFruitiers + arbresPetitsFruits + arbresLianes
    for (const a of arbresAvecDates) {
      if (!a.datePlantation) continue
      // Un arbre dont la plantation est encore à venir n'a pas d'âge : son âge
      // négatif le rangeait parmi les « 0 à 5 ans » (équipe debug, D310).
      // Comparaison en jours civils : planté aujourd'hui, il compte.
      if ((jourCivilStocke(a.datePlantation) ?? '') > jourLocalISO(now)) continue
      const ageMs = now.getTime() - new Date(a.datePlantation).getTime()
      const ageYears = ageMs / (1000 * 60 * 60 * 24 * 365.25)
      if (ageYears < 5) pyramideAge.age_0_5++
      else if (ageYears < 15) pyramideAge.age_5_15++
      else if (ageYears < 30) pyramideAge.age_15_30++
      else pyramideAge.age_30_plus++
    }
    pyramideAge.sansDate = Math.max(0, arbresFruitsTotal - arbresAvecDates.length)

    // Bug #6 — Top 5 espèces par nombre d'arbres.
    // Bug cmp8sbgi1 (Marc 2026-05-16) — auparavant on tronquait à 5 sans
    // regroupement, donc Figuier (1 arbre) disparaissait et la somme du
    // donut ≠ total fruitiers. On regroupe l'éventuel reliquat en
    // "Autres" pour conserver la cohérence visuelle.
    // Ticket cmsofze9p — ne pas exclure les arbres sans espèce : le donut
    // affichait 17 arbres pour 18 fruitiers. L'espèce nulle est regroupée
    // sous « Non renseigné » et le tri se fait en JS (l'orderBy Prisma sur
    // `_count.espece` compte les valeurs non nulles et classerait toujours
    // ce groupe dernier, quel que soit son effectif).
    const especesRaw = await prisma.arbre.groupBy({
      by: ["espece"],
      where: { ...vivants, type: { in: [...TYPES_ARBRE_FRUITIERS] } },
      _count: { _all: true },
    })
    const especesSorted = especesRaw
      .map((r) => ({ espece: r.espece ?? "Non renseigné", count: r._count._all }))
      .sort((a, b) => b.count - a.count)
    const topEspeces = especesSorted.slice(0, 5)
    if (especesSorted.length > 5) {
      const autresCount = especesSorted.slice(5).reduce((s, e) => s + e.count, 0)
      if (autresCount > 0) topEspeces.push({ espece: "Autres", count: autresCount })
    }

    // Récoltes de fruits de l'annee
    const recoltesFruitsYear = await prisma.recolteArbre.aggregate({
      where: {
        userId,
        date: { gte: startOfYear, lt: endOfYear },
      },
      _sum: { quantite: true },
      _count: { id: true },
    })

    // Récoltes par mois
    const recoltesFruitsParMois = await prisma.recolteArbre.groupBy({
      by: ["date"],
      where: {
        userId,
        date: { gte: startOfYear, lt: endOfYear },
      },
      _sum: { quantite: true },
    })

    // Agréger par mois
    const moisNoms = ["Jan", "Fév", "Mar", "Avr", "Mai", "Juin", "Juil", "Août", "Sep", "Oct", "Nov", "Déc"]
    const monthlyFruits: number[] = new Array(12).fill(0)

    recoltesFruitsParMois.forEach((r) => {
      const month = new Date(r.date).getMonth()
      monthlyFruits[month] += r._sum.quantite || 0
    })

    const recoltesFruitsMois = moisNoms.map((nom, i) => ({
      mois: nom,
      quantite: Math.round(monthlyFruits[i] * 1000) / 1000,
    }))

    // Production de bois de l'annee
    const productionBoisYear = await prisma.productionBois.aggregate({
      where: {
        userId,
        date: { gte: startOfYear, lt: endOfYear },
      },
      _sum: { volumeM3: true },
    })
    // Une vente de bois facturée se corrige par un avoir : la tuile restait au
    // montant d'origine alors que les Rapports le déduisaient (FB-6Y9GPS).
    // L'avoir suit son lot, pas sa propre date : la vente est comptée l'année
    // de production du lot, un avoir de l'année suivante doit s'en déduire là.
    const lotsBois = await prisma.productionBois.findMany({
      where: { userId, date: { gte: startOfYear, lt: endOfYear } },
      select: { id: true, statut: true, factureId: true, prixVente: true, volumeM3: true, poidsKg: true, stockDisponibleCommercial: true },
    })
    // Même décompte que Productions > Bois : les lots vendus en direct (une vente
    // annulée garde son prix, mais plus son statut), puis les bons et factures.
    const ventesBois = await chargerSuiviCommercialVerger(userId, 'bois', lotsBois.filter((l) => l.stockDisponibleCommercial != null).map((l) => l.id))
    const vendusDirects = lotsBois.filter((l) => l.statut === 'vendu' && !ventesBois.get(l.id)?.some((v) => v.facture?.id === l.factureId))
    const facturesBois = vendusDirects.flatMap((l) => (l.factureId == null ? [] : [l.factureId]))
    const avoirsBoisAnnee = (await chargerAvoirsBois(userId, { factureOrigineIds: [...new Set(facturesBois)] }))
      .reduce((somme, a) => somme + a.montant, 0)
    const venteBoisAnnee = vendusDirects.reduce((somme, l) => somme + (l.prixVente || 0), 0) - avoirsBoisAnnee
      + [...ventesBois.values()].flat().reduce((somme, v) => somme + (v.revenuTTC ?? 0), 0)
    // Un lot mesuré seulement au poids n'a pas de volume : il est rendu à part.
    const poidsBoisSansVolume = lotsBois.reduce((somme, l) => somme + (l.volumeM3 ? 0 : l.poidsKg || 0), 0)

    // Production bois par mois
    const productionBoisParMois = await prisma.productionBois.groupBy({
      by: ["date"],
      where: {
        userId,
        date: { gte: startOfYear, lt: endOfYear },
      },
      _sum: { volumeM3: true },
    })

    const monthlyBois: number[] = new Array(12).fill(0)
    productionBoisParMois.forEach((p) => {
      const month = new Date(p.date).getMonth()
      monthlyBois[month] += p._sum.volumeM3 || 0
    })

    const productionBoisMois = moisNoms.map((nom, i) => ({
      mois: nom,
      volumeM3: Math.round(monthlyBois[i] * 100) / 100,
    }))

    // Production bois par destination
    const boisParDestination = await prisma.productionBois.groupBy({
      by: ["destination"],
      where: {
        userId,
        date: { gte: startOfYear, lt: endOfYear },
      },
      _sum: { volumeM3: true },
    })

    const destinationColors: Record<string, string> = {
      chauffage: "#f97316",
      BRF: "#22c55e",
      vente: "#3b82f6",
      construction: "#8b5cf6",
    }

    const boisParDestinationData = boisParDestination
      .filter((d) => d.destination)
      .map((d) => ({
        destination: d.destination || "Autre",
        volumeM3: Math.round((d._sum.volumeM3 || 0) * 100) / 100,
        couleur: destinationColors[d.destination || ""] || "#9ca3af",
      }))

    // Opérations en attente : seulement ce qui est réellement faisable. Une
    // fenêtre saisonnière refermée ou soldée n'est plus du travail en attente
    // (cf. `src/lib/operation-arbre-statut.ts`) — la compter gonflait le KPI de
    // 125 tâches hors saison sur un verger de 86 arbres (constat 2026-08-03).
    const maintenant = new Date()
    const operationsEnAttente = await prisma.operationArbre.count({
      where: filtreOperationsArbresEnAttente(userId, maintenant),
    })

    // Prochaines opérations planifiées
    const prochainesOperations = await prisma.operationArbre.findMany({
      where: {
        userId,
        AND: [filtreCiblesVivantes(userId)],
        fait: false,
        abandonneeLe: null,
        aConfirmer: false,
        datePrevue: { gte: new Date() },
      },
      select: {
        id: true,
        type: true,
        datePrevue: true,
        arbre: {
          select: {
            id: true,
            nom: true,
            type: true,
          },
        },
        effectifConcerne: true,
        lotArbres: { select: SELECT_LOT_CIBLE },
      },
      orderBy: { datePrevue: "asc" },
      take: 5,
    })

    // Top 10 recoltes par arbre ou lot d'arbres
    const recoltesParArbre = await prisma.recolteArbre.groupBy({
      by: ["arbreId", "lotArbresId"],
      where: {
        userId,
        date: { gte: startOfYear, lt: endOfYear },
      },
      _sum: { quantite: true },
      orderBy: { _sum: { quantite: "desc" } },
      take: 10,
    })

    // Récupérer les noms des arbres
    const [arbresData, lotsData] = await Promise.all([
      prisma.arbre.findMany({
        where: { userId, id: { in: recoltesParArbre.flatMap((r) => (r.arbreId != null ? [r.arbreId] : [])) } },
        select: { id: true, nom: true, type: true },
      }),
      prisma.lotArbres.findMany({
        where: { userId, id: { in: recoltesParArbre.flatMap((r) => (r.lotArbresId != null ? [r.lotArbresId] : [])) } },
        select: SELECT_LOT_CIBLE,
      }),
    ])
    const cibles = new Map([...arbresData.map((arbre) => cibleDe({ arbre })), ...lotsData.map((lotArbres) => cibleDe({ lotArbres }))].map((c) => [c.cle, c]))

    const topRecoltesArbres = recoltesParArbre.map((r) => {
      const cible = cibles.get(cleCible(r))
      return {
        arbreId: r.arbreId,
        lotArbresId: r.lotArbresId,
        nom: cible?.libelle ?? `Arbre #${r.arbreId}`,
        type: cible?.type ?? "fruitier",
        quantite: Math.round((r._sum.quantite || 0) * 1000) / 1000,
      }
    })

    // Récoltes annee précédente (comparaison)
    const lastYearStart = new Date(currentYear - 1, 0, 1)
    const finN1 = finComparaisonN1(currentYear)

    const recoltesFruitsLastYear = await prisma.recolteArbre.aggregate({
      where: {
        userId,
        date: { gte: lastYearStart, lte: finN1 },
      },
      _sum: { quantite: true },
    })

    // Arbres par type (pour pie chart). QA 2026-10-19 — tous les types de la
    // liste unique : ornementaux, haies et lianes manquaient, le disque ne
    // totalisait pas le nombre d'arbres. Un type hérité hors liste reste
    // compté sous son libellé brut.
    const parType = await prisma.arbre.groupBy({
      by: ["type"],
      where: vivants,
      _count: { _all: true },
    })
    const ordreTypes: string[] = TYPES_ARBRE.map((t) => t.value)
    const rangType = (type: string) => {
      const rang = ordreTypes.indexOf(type)
      return rang < 0 ? ordreTypes.length : rang
    }
    const arbresParType = parType
      .filter((r) => r._count._all > 0)
      .sort((a, b) => rangType(a.type) - rangType(b.type))
      .map((r) => ({
        type: TYPES_ARBRE.find((t) => t.value === r.type)?.labelPluriel ?? r.type,
        count: r._count._all,
        couleur: estTypeArbre(r.type) ? couleurTypeArbre(r.type) : "#94a3b8",
      }))
    if (arbresEnLot > 0) arbresParType.push({ type: "Suivis en lot", count: arbresEnLot, couleur: "#cbd5e1" })

    // Arbres vivants nécessitant attention
    const arbresAttention = await prisma.arbre.findMany({
      where: {
        ...vivants,
        etat: { in: ["mauvais", "moyen"] },
      },
      select: {
        id: true,
        nom: true,
        type: true,
        etat: true,
      },
      take: 5,
    })

    return NextResponse.json({
      // Stats générales
      stats: {
        arbresTotal: arbresTotal + arbresEnLot,
        arbresFruitiers,
        arbresPetitsFruits,
        arbresLianes,
        arbresForestiers,
        arbresProductifs,
        arbresSansParcelle,
        arbresEnLot,
        nbLots: lots._count._all,
        recoltesFruitsAnnee: Math.round((recoltesFruitsYear._sum.quantite || 0) * 1000) / 1000,
        recoltesFruitsCount: recoltesFruitsYear._count?.id || 0,
        recoltesFruitsAnneePrecedente: Math.round((recoltesFruitsLastYear._sum.quantite || 0) * 1000) / 1000,
        productionBoisAnnee: Math.round((productionBoisYear._sum.volumeM3 || 0) * 100) / 100,
        productionBoisKg: Math.round(poidsBoisSansVolume * 100) / 100,
        venteBoisAnnee: Math.round(venteBoisAnnee * 100) / 100,
        operationsEnAttente,
        // Bug #6 — Nouveaux KPI Verger (audit Marc 2026-05-14).
        surfaceVergerHa,
        surfaceVergerM2,
        pyramideAge,
        topEspeces,
      },

      // Graphiques
      charts: {
        recoltesFruitsMois,
        productionBoisMois,
        boisParDestination: boisParDestinationData,
        topRecoltesArbres,
        arbresParType,
      },

      // Activité
      activity: {
        prochainesOperations,
        arbresAttention,
      },

      // Metadata
      meta: {
        year: currentYear,
        generatedAt: new Date().toISOString(),
      },
    })
  } catch (err) {
    console.error("GET /api/arbres/stats error:", err)
    const errorMessage = err instanceof Error ? err.message : String(err)
    const errorStack = err instanceof Error ? err.stack : undefined
    return NextResponse.json(
      {
        error: "Erreur lors de la récupération des statistiques arbres",
        details: process.env.NODE_ENV === "development" ? errorMessage : "Erreur interne du serveur",
        stack: process.env.NODE_ENV === "development" ? errorStack : undefined,
      },
      { status: 500 }
    )
  }
}
