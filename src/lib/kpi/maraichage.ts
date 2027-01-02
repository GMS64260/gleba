/**
 * KPI Maraîchage — source unique de vérité.
 *
 * Toutes les vues qui affichent un agrégat (surface, récoltes, cultures…)
 * DOIVENT appeler `getKpiMaraichage` au lieu de recalculer localement.
 *
 * Sémantique de la "surface cultivée" vs "surface planifiée" :
 *   - planifiée  = somme des surfaces des planches qui portent une culture
 *                  de l'année `year`, quel que soit le statut.
 *   - cultivée   = idem, mais filtré sur les cultures actives (semisFait OU
 *                  plantationFaite OU recolteFaite) et non terminées.
 *
 * Ces deux valeurs PEUVENT diverger : c'est attendu (cultures planifiées non
 * encore semées). L'UI doit afficher les DEUX, pas l'une à la place de l'autre.
 *
 * Pour l'année en cours s'y ajoutent les cultures des années passées encore en
 * place (ail d'automne, poireaux, vivaces) : sans elles, « Cultures en place »
 * et « Surface cultivée » tombaient à zéro au 1er janvier.
 */

import prisma from '@/lib/prisma'
import { surfaceCultureM2 } from '@/lib/culture-surface'
import type { KPIMaraichage } from './types'
import { shiftToPrevYear } from './types'
import { asOfDayKey, memoize } from './cache'
import { finRecoltesYtd } from './periode-recoltes'
import { SELECT_CULTURE_PASSEE, whereCulturesPassees } from '@/lib/cultures/cultures-reportees'
import { estEnPlace } from '@/lib/cultures/en-place'
import { type UniteQuantite } from '@/lib/recolte/projection'
import {
  ajouterQuantite,
  arrondirQuantitesPesees,
  partKg,
  type QuantiteParUnite,
} from '@/lib/recolte/quantites'

/**
 * Récupère les KPI maraîchage pour `userId` / `year` à la date `asOf`.
 *
 * @param userId Identifiant utilisateur (multi-tenancy).
 * @param year   Année de référence (ex : 2026).
 * @param asOf   Date "now" pour le calcul YTD ; par défaut, l'instant courant.
 */
export async function getKpiMaraichage(
  userId: string,
  year: number,
  asOf: Date = new Date()
): Promise<KPIMaraichage> {
  const key = `maraichage:${userId}:${year}:${asOfDayKey(asOf)}`
  return memoize(key, () => computeKpiMaraichage(userId, year, asOf))
}

async function computeKpiMaraichage(
  userId: string,
  year: number,
  asOf: Date
): Promise<KPIMaraichage> {
  const startOfYear = new Date(year, 0, 1, 0, 0, 0, 0)
  const endOfYearN1 = new Date(year - 1, 11, 31, 23, 59, 59, 999)
  const startOfYearN1 = new Date(year - 1, 0, 1, 0, 0, 0, 0)
  // Même borne que le compteur du dashboard : année passée complète,
  // année courante à date et aucune récolte future dans le cumul réalisé.
  const isCurrentYear = asOf.getFullYear() === year
  const upperBound = finRecoltesYtd(year, asOf)
  const asOfN1 = isCurrentYear ? shiftToPrevYear(asOf) : endOfYearN1

  const [
    culturesAnnee,
    culturesActivesCount,
    recoltesYtdAgg,
    recoltesN1YtdAgg,
    recoltesN1TotalAgg,
    planchesTotalAgg,
    culturesPassees,
  ] = await Promise.all([
    // Toutes les cultures planifiées pour l'année (toutes statuts confondus).
    // Ticket #4 — On fetch aussi largeur/longueur pour fallback si la
    // colonne `surface` est null en base (état historique avant la
    // visite /jardin qui déclenche le recalcul). Évite "0 m²" au premier
    // affichage tant que l'utilisateur n'a pas ouvert le module jardin.
    prisma.culture.findMany({
      where: { userId, annee: year },
      select: {
        id: true,
        plancheId: true,
        longueur: true,
        semisFait: true,
        plantationFaite: true,
        recolteFaite: true,
        terminee: true,
        planche: { select: { surface: true, largeur: true, longueur: true } },
      },
    }),

    // Cultures actives : avancées au moins jusqu'au semis ET non terminées.
    prisma.culture.count({
      where: {
        userId,
        annee: year,
        terminee: null,
        OR: [
          { semisFait: true },
          { plantationFaite: true },
          { recolteFaite: true },
        ],
      },
    }),

    // Ventilées par unité (2026-08-20) : un `_sum` global additionnerait des
    // tiges de fleurs coupées à des kilos de légumes. Les champs `recoltesKg*`
    // gardent leur nom et deviennent la PART EN KILOS ; la ventilation complète
    // les accompagne, pour que les écrans puissent afficher le reste.
    prisma.recolte.groupBy({
      by: ['unite'],
      // Récolté seulement : un lot d'inventaire (né d'un comptage) n'a pas été récolté.
      where: { userId, date: { gte: startOfYear, lte: upperBound }, cultureId: { not: null } },
      _sum: { quantite: true },
    }),

    prisma.recolte.groupBy({
      by: ['unite'],
      where: { userId, date: { gte: startOfYearN1, lte: asOfN1 }, cultureId: { not: null } },
      _sum: { quantite: true },
    }),

    prisma.recolte.groupBy({
      by: ['unite'],
      where: { userId, date: { gte: startOfYearN1, lte: endOfYearN1 }, cultureId: { not: null } },
      _sum: { quantite: true },
    }),

    // Ticket #4 — on lit largeur+longueur en plus de surface pour
    // pouvoir calculer le total robuste même quand surface=null en base.
    //
    // QA Camille 2026-05-15 — Bug #2 : "12 planches" persistait au
    // changement d'année. La query d'origine listait toutes les planches
    // du user sans filtrer — on ne compte désormais que les planches
    // qui portent au moins une culture sur `year`. La surface totale
    // suit la même logique pour rester cohérente avec planchesCount.
    prisma.planche.findMany({
      where: {
        userId,
        cultures: { some: { annee: year } },
      },
      select: { id: true, surface: true, largeur: true, longueur: true },
    }),

    isCurrentYear
      ? prisma.culture.findMany({
          where: whereCulturesPassees(userId, year),
          select: {
            ...SELECT_CULTURE_PASSEE,
            plancheId: true,
            longueur: true,
            planche: { select: { id: true, surface: true, largeur: true, longueur: true } },
          },
        })
      : [],
  ])
  const culturesReportees = culturesPassees.filter((c) => estEnPlace(c, asOf))

  // Surface planifiée : somme des portions réellement allouées, plafonnée à
  // la capacité de la planche. Une culture de 10 m sur une planche de 15 m
  // compte donc 10 m, tandis que deux successions plein format ne doublent pas
  // artificiellement la surface physique.
  type SurfacePlanche = { allouee: number; capacite: number }
  const surfacePlanifieePlanches = new Map<string, SurfacePlanche>()
  const surfaceCultiveePlanches = new Map<string, SurfacePlanche>()
  const ajouterSurface = (
    map: Map<string, SurfacePlanche>,
    plancheId: string,
    culture: {
      longueur?: number | null
      planche?: { surface?: number | null; largeur?: number | null; longueur?: number | null } | null
    },
  ) => {
    const planche = culture.planche
    const capacite = Number(planche?.surface ?? 0) > 0
      ? Number(planche?.surface)
      : Number(planche?.largeur ?? 0) * Number(planche?.longueur ?? 0)
    const courant = map.get(plancheId) ?? { allouee: 0, capacite }
    courant.allouee += surfaceCultureM2(culture)
    courant.capacite = Math.max(courant.capacite, capacite)
    map.set(plancheId, courant)
  }
  for (const c of culturesAnnee) {
    if (!c.plancheId) continue
    ajouterSurface(surfacePlanifieePlanches, c.plancheId, c)
    const active =
      c.terminee === null &&
      (c.semisFait || c.plantationFaite || c.recolteFaite)
    if (active) {
      ajouterSurface(surfaceCultiveePlanches, c.plancheId, c)
    }
  }
  const planches = new Map(planchesTotalAgg.map((p) => [p.id, p]))
  for (const c of culturesReportees) {
    if (!c.plancheId || !c.planche) continue
    ajouterSurface(surfacePlanifieePlanches, c.plancheId, c)
    ajouterSurface(surfaceCultiveePlanches, c.plancheId, c)
    planches.set(c.plancheId, c.planche)
  }
  const sommeSurfaces = (map: Map<string, SurfacePlanche>) => {
    let total = 0
    for (const value of map.values()) {
      total += value.capacite > 0
        ? Math.min(value.allouee, value.capacite)
        : value.allouee
    }
    return total
  }
  const surfacePlanifieeM2 = sommeSurfaces(surfacePlanifieePlanches)
  const surfaceCultiveeM2 = sommeSurfaces(surfaceCultiveePlanches)

  const ventiler = (
    lignes: Array<{ unite: string | null; _sum: { quantite: number | null } }>,
  ): QuantiteParUnite =>
    arrondirQuantitesPesees(
      lignes.reduce<QuantiteParUnite>(
        (acc, ligne) =>
          ajouterQuantite(acc, (ligne.unite ?? 'kg') as UniteQuantite, ligne._sum.quantite ?? 0),
        {},
      ),
    )
  const recoltesYtd = ventiler(recoltesYtdAgg)
  const recoltesN1Ytd = ventiler(recoltesN1YtdAgg)
  const recoltesN1Total = ventiler(recoltesN1TotalAgg)

  return {
    year,
    asOf,
    surfaceCultiveeM2: round1(surfaceCultiveeM2),
    surfacePlanifieeM2: round1(surfacePlanifieeM2),
    recoltesKgYtd: round2(partKg(recoltesYtd)),
    recoltesKgN1Ytd: round2(partKg(recoltesN1Ytd)),
    recoltesKgN1Total: round2(partKg(recoltesN1Total)),
    recoltesParUniteYtd: recoltesYtd,
    recoltesParUniteN1Ytd: recoltesN1Ytd,
    recoltesParUniteN1Total: recoltesN1Total,
    culturesActives: culturesActivesCount + culturesReportees.length,
    culturesPlanifiees: culturesAnnee.length,
    culturesReportees: culturesReportees.length,
    culturesTerminees: culturesAnnee.filter((c) => c.terminee != null).length,
    planchesCount: planches.size,
    planchesSurfaceM2: round1(
      [...planches.values()].reduce((sum, p) => {
        const s = p.surface ?? (p.largeur && p.longueur ? p.largeur * p.longueur : 0)
        return sum + s
      }, 0)
    ),
  }
}

function round1(n: number): number {
  return Math.round(n * 10) / 10
}

function round2(n: number): number {
  return Math.round(n * 100) / 100
}
