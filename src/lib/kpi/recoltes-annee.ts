/**
 * Agrégat unifié des récoltes annuelles — source de vérité pour
 * /maraichage/planification/recoltes-prevues, le module Récoltes et le
 * Dashboard.
 *
 * Audit Marc BUG-03 (2026-05-14) : « Récoltes prévues » affichait 0 kg sur
 * la Planification alors que le module Récoltes et le Dashboard affichaient
 * 90 kg. Cause : la Planif n'utilisait que la PROJECTION (culture × rendement)
 * et ignorait les Recolte réelles déjà saisies. Désormais on combine :
 *
 *   - réalisé   = SUM(Recolte.quantite WHERE date dans l'année)
 *   - projeté   = SUM(culture × rendement) pour les cultures encore en
 *                 cours (recolteFaite=false, non terminée)
 *   - attendu   = réalisé + projeté
 *
 * Les 3 écrans utilisent la même fonction → cohérence garantie.
 *
 * 2026-08-20 — une quantité de récolte n'est plus un nombre de kilos. Le
 * rendement peut s'exprimer en tiges, pièces ou bottes, et une récolte porte
 * l'unité qu'elle avait à la saisie. Chaque total existe donc en deux formes :
 * `*Kg`, la PART EN KILOS, seule comparable à un tonnage ou valorisable au
 * kilo ; et `*ParUnite`, la ventilation complète, seule affichable. Les champs
 * en kilos gardent leur nom et leur sens : c'est la ventilation qui est
 * nouvelle, pas une redéfinition. Le rendement utilisé est celui de la FERME
 * quand elle en a déclaré un (`rendement-effectif`), pas celui du catalogue.
 */

import prisma from '@/lib/prisma'
import { chargerOccupantsPlanches, chargerRealisesParCulture, dateDuReste, resteARecolter, surfacePrevisionCulture } from '@/lib/recolte/prevision-culture'
import { projectionRecolte, type UniteQuantite } from '@/lib/recolte/projection'
import {
  ajouterQuantite,
  arrondirQuantites,
  arrondirQuantitesPesees,
  fusionnerQuantites,
  partKg,
  type QuantiteParUnite,
} from '@/lib/recolte/quantites'
import { chargerSurchargesRendement, rendementEffectif } from '@/lib/recolte/rendement-effectif'
import { lundiDeSemaineIso } from '@/lib/commandes/couverture'

export interface RecoltesParEspece {
  especeId: string
  especeCouleur: string | null
  realiseesKg: number
  projectionKg: number
  realiseesParUnite: QuantiteParUnite
  projectionParUnite: QuantiteParUnite
}

export interface RecoltesAnneeAggregat {
  year: number
  realiseesKg: number          // récoltes déjà saisies dans l'année (part en kilos)
  projectionKg: number         // estimation pour cultures non encore récoltées
  totalAttenduKg: number       // realisees + projection
  realiseesParUnite: QuantiteParUnite
  projectionParUnite: QuantiteParUnite
  totalAttenduParUnite: QuantiteParUnite
  /** Cultures à récolter dont l'espèce n'a pas de rendement : le total attendu ne les compte pas. */
  culturesSansRendement: number
  parMois: {
    mois: number               // 1..12
    realiseesKg: number
    projectionKg: number
    realiseesParUnite: QuantiteParUnite
    projectionParUnite: QuantiteParUnite
  }[]
  parEspece: RecoltesParEspece[]
}

/**
 * Récolté de l'année ISO `annee`, de sa semaine 1 à sa dernière semaine, même population que le réalisé de
 * l'agrégat. À composer avec une projection rangée par semaines : pesés le 1er janvier 2027 (semaine 53 de
 * 2026), les 15 kg prévus quittaient le total 2026 et gonflaient celui de 2027 (fiche du 2027-01-01).
 */
export async function getRecoltesRealiseesAnneeIso(userId: string, annee: number): Promise<{ realiseesKg: number; realiseesParUnite: QuantiteParUnite }> {
  // Minuit du lieu, comme les bornes de l'année civile ci-dessous.
  const lundi = (a: number) => { const [y, m, j] = lundiDeSemaineIso(a, 1).split('-').map(Number); return new Date(y, m - 1, j) }
  const parUnite = await prisma.recolte.groupBy({
    by: ['unite'],
    where: { userId, date: { gte: lundi(annee), lt: lundi(annee + 1) }, cultureId: { not: null } },
    _sum: { quantite: true },
  })
  const total: QuantiteParUnite = {}
  for (const ligne of parUnite) ajouterQuantite(total, (ligne.unite ?? 'kg') as UniteQuantite, ligne._sum.quantite ?? 0)
  const realiseesParUnite = arrondirQuantitesPesees(total)
  return { realiseesKg: partKg(realiseesParUnite), realiseesParUnite }
}

export async function getRecoltesAnneeAggregat(
  userId: string,
  year: number,
  maintenant: Date = new Date(),
): Promise<RecoltesAnneeAggregat> {
  const startOfYear = new Date(year, 0, 1, 0, 0, 0, 0)
  const endOfYear = new Date(year, 11, 31, 23, 59, 59, 999)

  // 1. Récoltes réelles déjà saisies dans l'année.
  const recoltes = await prisma.recolte.findMany({
    where: {
      userId,
      date: { gte: startOfYear, lte: endOfYear },
      // Récolté seulement : un lot d'inventaire (né d'un comptage) n'a pas été récolté.
      cultureId: { not: null },
    },
    select: {
      quantite: true,
      // Unité figée à la saisie : c'est elle qui fait foi, pas l'unité actuelle
      // de l'espèce (qui a pu changer depuis).
      unite: true,
      date: true,
      especeId: true,
      espece: { select: { couleur: true } },
    },
  })

  // 2. Récoltes prévues pendant cette année civile, même si le cycle a débuté
  // la saison précédente. Sans date de récolte, aucune projection mensuelle
  // n'est établie ; elle ne doit pas non plus gonfler le détail par espèce.
  const cultures = await prisma.culture.findMany({
    where: {
      userId,
      terminee: null,
      // Récolte commencée : elle garde son RESTE tant que la culture n'est pas
      // terminée (revue du 2026-12-19 : la première pesée effaçait les 19 kg
      // restants d'une prévision de 20 kg). Même population que le détail de
      // « Récoltes prévues » : la récolte débute dans l'année. Le reste d'une
      // fenêtre à cheval sur deux années n'est pas reporté sur la suivante.
      dateRecolte: { gte: startOfYear, lte: endOfYear },
    },
    select: {
      id: true,
      annee: true,
      recolteFaite: true,
      finRecolte: true,
      dateSemis: true,
      datePlantation: true,
      terminee: true,
      // Note DEV2 : Culture.dateRecolte (pas .semaineRecolte qui
      // n'existe pas sur le modèle Culture — seulement sur ITP/Variete).
      dateRecolte: true,
      longueur: true,
      plancheId: true,
      especeId: true,
      planche: { select: { surface: true, largeur: true, longueur: true } },
      // `uniteRendement` est indispensable : `rendement` seul ne dit pas s'il
      // s'agit de kg/m², de kg/arbre, de t/ha ou de tiges/m² (cf.
      // recolte/projection).
      espece: { select: { id: true, couleur: true, rendement: true, uniteRendement: true, vivace: true } },
    },
  })

  // Rendements propres à la ferme : ils priment sur le catalogue.
  const surcharges = await chargerSurchargesRendement(
    userId,
    [...new Set(cultures.map((c) => c.especeId).filter(Boolean))],
  )

  // Init buckets
  const moisBuckets: Array<{
    realisees: QuantiteParUnite
    projection: QuantiteParUnite
  }> = Array.from({ length: 12 }, () => ({ realisees: {}, projection: {} }))
  const parEspeceMap = new Map<
    string,
    { especeId: string; especeCouleur: string | null; realisees: QuantiteParUnite; projection: QuantiteParUnite }
  >()

  const bucketEspece = (especeId: string, couleur: string | null) => {
    const existant = parEspeceMap.get(especeId)
    if (existant) return existant
    const cree = { especeId, especeCouleur: couleur, realisees: {}, projection: {} }
    parEspeceMap.set(especeId, cree)
    return cree
  }

  // Réalisé
  for (const r of recoltes) {
    const unite = (r.unite ?? 'kg') as UniteQuantite
    const mois = r.date.getMonth() // 0..11
    ajouterQuantite(moisBuckets[mois].realisees, unite, r.quantite)
    if (r.especeId) {
      ajouterQuantite(bucketEspece(r.especeId, r.espece?.couleur ?? null).realisees, unite, r.quantite)
    }
  }

  // Récolté cumulé des cultures commencées, et occupants des planches : des
  // cultures simultanées sans longueur propre se partagent la planche.
  const [realisesParCulture, occupants] = await Promise.all([
    chargerRealisesParCulture(prisma, userId, cultures.filter((c) => c.recolteFaite).map((c) => c.id)),
    chargerOccupantsPlanches(prisma, userId, cultures.flatMap((c) => (c.plancheId ? [c.plancheId] : []))),
  ])

  // Projection
  let culturesSansRendement = 0
  for (const c of cultures) {
    if (!c.especeId || !c.dateRecolte) continue
    const realises = realisesParCulture.get(c.id) ?? []
    // Marquée « récoltée » sans aucune pesée : rien ne dit ce qui reste, la
    // prévision reste retirée comme avant.
    if (c.recolteFaite && !realises.length) continue
    const date = c.recolteFaite ? dateDuReste(c, maintenant) : c.dateRecolte
    if (!date || date < startOfYear || date > endOfYear) continue
    const effectif = rendementEffectif(c.espece, surcharges.get(c.especeId))
    if (!effectif.rendement) {
      culturesSansRendement++
      continue
    }
    const surface = surfacePrevisionCulture(c, c.plancheId ? occupants.get(c.plancheId) ?? [] : [])
    if (surface <= 0) continue
    const prevu = projectionRecolte(surface, effectif.rendement, effectif.uniteRendement)
    const unite = prevu.unite
    const quantite = c.recolteFaite ? resteARecolter(prevu, realises) : prevu.quantite
    if (!(quantite > 0)) continue
    // Mois prévu de récolte ; pour une récolte commencée, celui où il reste à récolter.
    const mois = date.getMonth()
    ajouterQuantite(moisBuckets[mois].projection, unite, quantite)
    ajouterQuantite(bucketEspece(c.especeId, c.espece?.couleur ?? null).projection, unite, quantite)
  }

  const realiseesParUnite = arrondirQuantitesPesees(
    fusionnerQuantites(...moisBuckets.map((m) => m.realisees)),
  )
  const projectionParUnite = arrondirQuantites(
    fusionnerQuantites(...moisBuckets.map((m) => m.projection)),
  )
  const totalAttenduParUnite = arrondirQuantitesPesees(
    fusionnerQuantites(realiseesParUnite, projectionParUnite),
  )

  return {
    year,
    realiseesKg: partKg(realiseesParUnite),
    projectionKg: partKg(projectionParUnite),
    totalAttenduKg: partKg(totalAttenduParUnite),
    realiseesParUnite,
    projectionParUnite,
    totalAttenduParUnite,
    culturesSansRendement,
    parMois: moisBuckets.map((b, i) => {
      const realisees = arrondirQuantitesPesees(b.realisees)
      const projection = arrondirQuantites(b.projection)
      return {
        mois: i + 1,
        realiseesKg: partKg(realisees),
        projectionKg: partKg(projection),
        realiseesParUnite: realisees,
        projectionParUnite: projection,
      }
    }),
    parEspece: Array.from(parEspeceMap.values())
      .map((e) => {
        const realisees = arrondirQuantitesPesees(e.realisees)
        const projection = arrondirQuantites(e.projection)
        return {
          especeId: e.especeId,
          especeCouleur: e.especeCouleur,
          realiseesKg: partKg(realisees),
          projectionKg: partKg(projection),
          realiseesParUnite: realisees,
          projectionParUnite: projection,
        }
      })
      // Tri sur le VOLUME toutes unités confondues : additionner des tiges à des
      // kilos serait faux pour un affichage, mais c'est ici un simple critère
      // d'ordre — et il vaut mieux qu'un tri en kilos, qui reléguait en queue de
      // liste toute la production non pondérale.
      .sort((a, b) => volumeTotal(b) - volumeTotal(a)),
  }
}

/** Somme brute toutes unités confondues — critère de TRI, jamais d'affichage. */
function volumeTotal(e: RecoltesParEspece): number {
  const total = fusionnerQuantites(e.realiseesParUnite, e.projectionParUnite)
  return Object.values(total).reduce((somme, valeur) => somme + (valeur ?? 0), 0)
}
