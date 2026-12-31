/**
 * Algorithme de calcul des rotations de cultures
 */

import {
  BlockedFamily,
  RecommendedFamily,
  SoilAnalysis,
  SoilStatus,
  EspeceAdvice,
  RotationAdvice,
} from './types'
import { nomEspece } from '@/lib/especes/affichage'

interface CultureData {
  annee: number
  especeId: string
  espece: {
    id: string
    /** Nom d'une espèce personnelle (son identifiant est une clé technique). */
    nom?: string | null
    familleId: string | null
    famille: {
      id: string
      intervalle: number
      couleur: string | null
    } | null
    besoinN: number | null
    besoinP: number | null
    besoinK: number | null
  }
}

interface FamilleData {
  id: string
  intervalle: number
  couleur: string | null
  nomFr?: string | null
}

interface RotationContext {
  plancheId: string
  targetYear: number
  cultures: CultureData[]
  allFamilies: FamilleData[]
  especeToCheck?: {
    id: string
    nom?: string | null
    familleId: string | null
    besoinN: number | null
  }
  /**
   * État du sol lu sur le bilan de fumure des trois campagnes précédentes, par
   * élément ; `null` pour un élément dont le bilan n'est pas sûr.
   */
  etatsDuBilan?: { n: SoilStatus | null; p2o5: SoilStatus | null; k2o: SoilStatus | null }
}

/**
 * Calcule l'état estimé du sol basé sur les cultures récentes
 */
function calculateSoilStatus(
  cultures: CultureData[],
  targetYear: number
): SoilAnalysis {
  // Cultures des 3 dernières annees
  const recentCultures = cultures.filter(
    (c) => c.annee >= targetYear - 3 && c.annee < targetYear
  )

  if (recentCultures.length === 0) {
    // Bug #4 (testeur) — Le message « Pas d'historique récent - toutes les
    // cultures sont possibles » contredisait l'encart « Familles bloquées »
    // quand des cultures ont été plantées l'ANNÉE COURANTE (targetYear).
    // `calculateSoilStatus` ignore l'année courante (c.annee < targetYear)
    // pour estimer les nutriments, mais `calculateBlockedFamilies` la prend
    // en compte. Si des cultures existent cette année, l'historique n'est
    // donc PAS vide : on adapte le message pour rester cohérent.
    const hasCurrentYearCultures = cultures.some((c) => c.annee === targetYear)
    return {
      estimatedN: 'normal',
      estimatedP: 'normal',
      estimatedK: 'normal',
      lastHeavyFeeder: null,
      suggestion: hasCurrentYearCultures
        ? 'Cultures en place cette année — voir les familles bloquées ci-dessous'
        : 'Pas d\'historique récent - toutes les cultures sont possibles',
    }
  }

  // Calcul des moyennes de besoins
  const avgN =
    recentCultures.reduce((sum, c) => sum + (c.espece.besoinN ?? 3), 0) /
    recentCultures.length
  const avgP =
    recentCultures.reduce((sum, c) => sum + (c.espece.besoinP ?? 3), 0) /
    recentCultures.length
  const avgK =
    recentCultures.reduce((sum, c) => sum + (c.espece.besoinK ?? 3), 0) /
    recentCultures.length

  const getStatus = (avg: number): SoilStatus => {
    if (avg > 4) return 'depleted'
    if (avg < 2) return 'enriched'
    return 'normal'
  }

  const estimatedN = getStatus(avgN)
  const estimatedP = getStatus(avgP)
  const estimatedK = getStatus(avgK)

  // Trouver le dernier gros consommateur d'azote
  const heavyFeeders = recentCultures
    .filter((c) => (c.espece.besoinN ?? 0) >= 4)
    .sort((a, b) => b.annee - a.annee)

  const lastHeavyFeeder = heavyFeeders[0]
    ? {
        year: heavyFeeders[0].annee,
        especeId: heavyFeeders[0].especeId,
        especeNom: nomEspece({ id: heavyFeeders[0].especeId, nom: heavyFeeders[0].espece.nom }),
      }
    : null

  // Suggestion basée sur l'état (les noms latins APG IV sont les IDs en base
  // depuis l'audit Marc — voir migration 20260514240000_ref_agronomique_v1)
  return {
    estimatedN,
    estimatedP,
    estimatedK,
    lastHeavyFeeder,
    suggestion: suggestionAzote(estimatedN),
  }
}

function suggestionAzote(etat: SoilStatus): string {
  if (etat === 'depleted') return 'Sol appauvri en azote — privilégiez les légumineuses (Fabacées) pour régénérer'
  if (etat === 'enriched') return 'Sol riche en azote — idéal pour les cultures gourmandes (Solanacées, Cucurbitacées)'
  return 'Sol équilibré - continuez les rotations variées'
}

/**
 * L'état lu sur le bilan de fumure (besoins des cultures et apports notés)
 * remplace, élément par élément, l'estimation tirée des seules cultures : elle
 * ne voyait aucun apport, et annonçait « appauvri » une planche bien fumée.
 */
function avecBilan(estime: SoilAnalysis, bilan: RotationContext['etatsDuBilan']): SoilAnalysis {
  if (!bilan || (!bilan.n && !bilan.p2o5 && !bilan.k2o)) return estime
  const estimatedN = bilan.n ?? estime.estimatedN
  return {
    ...estime,
    estimatedN,
    estimatedP: bilan.p2o5 ?? estime.estimatedP,
    estimatedK: bilan.k2o ?? estime.estimatedK,
    suggestion: bilan.n ? suggestionAzote(estimatedN) : estime.suggestion,
    sources: { n: bilan.n ? 'bilan' : 'cultures', p: bilan.p2o5 ? 'bilan' : 'cultures', k: bilan.k2o ? 'bilan' : 'cultures' },
  }
}

/**
 * Calcule les familles bloquées par la rotation
 */
function calculateBlockedFamilies(
  cultures: CultureData[],
  allFamilies: FamilleData[],
  targetYear: number
): BlockedFamily[] {
  // Créer une map des dernières annees par famille
  const familyLastYears = new Map<string, { year: number; intervalle: number }>()

  for (const culture of cultures) {
    const familleId = culture.espece.familleId
    if (!familleId) continue

    const existing = familyLastYears.get(familleId)
    const intervalle = culture.espece.famille?.intervalle ?? 4

    if (!existing || culture.annee > existing.year) {
      familyLastYears.set(familleId, { year: culture.annee, intervalle })
    }
  }

  // Calculer les familles bloquées
  const blocked: BlockedFamily[] = []

  for (const [familleId, data] of familyLastYears) {
    const yearsRemaining = data.year + data.intervalle - targetYear

    if (yearsRemaining > 0) {
      const famille = allFamilies.find((f) => f.id === familleId)
      blocked.push({
        familleId,
        familleNom: familleId,
        familleCouleur: famille?.couleur ?? null,
        lastYear: data.year,
        intervalle: data.intervalle,
        yearsRemaining,
        reason: `${familleId} planté en ${data.year}, attendre ${data.year + data.intervalle}`,
      })
    }
  }

  return blocked.sort((a, b) => b.yearsRemaining - a.yearsRemaining)
}

/**
 * Calcule les familles recommandées
 */
function calculateRecommendedFamilies(
  cultures: CultureData[],
  allFamilies: FamilleData[],
  blockedFamilies: BlockedFamily[],
  soilStatus: SoilAnalysis,
  targetYear: number
): RecommendedFamily[] {
  const blockedIds = new Set(blockedFamilies.map((b) => b.familleId))
  const recommended: RecommendedFamily[] = []

  // Map des dernières utilisations
  const familyLastUsed = new Map<string, number>()
  for (const culture of cultures) {
    if (culture.espece.familleId) {
      const existing = familyLastUsed.get(culture.espece.familleId)
      if (!existing || culture.annee > existing) {
        familyLastUsed.set(culture.espece.familleId, culture.annee)
      }
    }
  }

  // Si azote appauvri, recommander fortement les Fabaceae (= Fabacées,
  // nomenclature APG IV — audit Marc 2026-05-14).
  if (soilStatus.estimatedN === 'depleted' && !blockedIds.has('Fabaceae')) {
    const fab = allFamilies.find((f) => f.id === 'Fabaceae')
    recommended.push({
      familleId: 'Fabaceae',
      familleNom: fab?.nomFr ?? 'Fabacées',
      familleCouleur: fab?.couleur ?? '#22c55e',
      reason: 'Fixe l\'azote - idéal après cultures gourmandes',
      score: 95,
    })
  }

  // Ajouter toutes les familles non bloquées
  for (const famille of allFamilies) {
    if (blockedIds.has(famille.id)) continue
    if (recommended.find((r) => r.familleId === famille.id)) continue

    const lastUsed = familyLastUsed.get(famille.id)
    const yearsSinceUse = lastUsed ? targetYear - lastUsed : 100

    let score = Math.min(100, yearsSinceUse * 15)
    let reason = ''

    if (!lastUsed) {
      reason = 'Jamais utilisé sur cette planche'
      score = 80
    } else if (yearsSinceUse >= 5) {
      reason = `Non utilisé depuis ${yearsSinceUse} ans`
    } else {
      reason = `Dernière utilisation en ${lastUsed}`
    }

    // Bonus si le sol est enrichi et la famille est gourmande (nomenclature
    // APG IV - audit Marc).
    if (
      soilStatus.estimatedN === 'enriched' &&
      ['Solanaceae', 'Cucurbitaceae', 'Brassicaceae'].includes(famille.id)
    ) {
      score = Math.min(100, score + 10)
      reason += ' - sol riche, idéal'
    }

    recommended.push({
      familleId: famille.id,
      // Affiche le nom français si disponible, sinon l'ID latin
      familleNom: famille.nomFr ?? famille.id,
      familleCouleur: famille.couleur,
      reason,
      score,
    })
  }

  return recommended.sort((a, b) => b.score - a.score)
}

/**
 * Calcule le conseil pour une espece spécifique
 */
function calculateEspeceAdvice(
  espece: { id: string; nom?: string | null; familleId: string | null; besoinN: number | null },
  blockedFamilies: BlockedFamily[],
  soilStatus: SoilAnalysis
): EspeceAdvice {
  if (!espece.familleId) {
    return {
      especeId: espece.id,
      familleId: espece.familleId,
      status: 'unknown',
      message: 'Rotation non évaluée',
      details: ['Famille botanique non renseignée : la rotation ne peut pas être vérifiée'],
    }
  }

  const details: string[] = []

  // Vérifier si la famille est bloquée
  const blockedFamily = espece.familleId
    ? blockedFamilies.find((b) => b.familleId === espece.familleId)
    : null

  if (blockedFamily) {
    return {
      especeId: espece.id,
      familleId: espece.familleId,
      status: 'blocked',
      message: `Rotation non respectée pour ${blockedFamily.familleNom}`,
      details: [
        `Dernière culture de ${blockedFamily.familleNom} en ${blockedFamily.lastYear}`,
        `Intervalle requis : ${blockedFamily.intervalle} ans`,
        `Attendre jusqu'en ${blockedFamily.lastYear + blockedFamily.intervalle}`,
      ],
    }
  }

  // Vérifier les avertissements basés sur le sol
  if ((espece.besoinN ?? 0) >= 4 && soilStatus.estimatedN === 'depleted') {
    return {
      especeId: espece.id,
      familleId: espece.familleId,
      status: 'warning',
      message: 'Culture gourmande sur sol appauvri',
      details: [
        `${espece.nom ?? espece.id} a un besoin élevé en azote (${espece.besoinN}/5)`,
        'Le sol est estimé appauvri en azote',
        'Envisagez une fertilisation ou une légumineuse avant',
      ],
    }
  }

  // Tout est OK
  details.push('Rotation respectée')
  if (espece.familleId) {
    details.push(`Famille : ${espece.familleId}`)
  }
  if (soilStatus.estimatedN === 'enriched' && (espece.besoinN ?? 0) >= 4) {
    details.push('Sol riche en azote - conditions idéales')
  }

  return {
    especeId: espece.id,
    familleId: espece.familleId,
    status: 'safe',
    message: 'Culture recommandée',
    details,
  }
}

/**
 * Fonction principale de calcul des conseils de rotation
 */
export function calculateRotationAdvice(ctx: RotationContext): RotationAdvice {
  const { plancheId, targetYear, allFamilies, especeToCheck } = ctx

  // QA cmsw8pzzw (2026-08-16) — seules les cultures acquises (annee <= cible)
  // sont des précédents culturaux. Une projection d'année future (plan de
  // rotation matérialisé) ne bloque pas une famille et n'apparaît pas dans les
  // cultures récentes. `<= targetYear` et non `<` : une culture en place
  // l'année visée bloque bien sa famille (Bug #4, voir calculateSoilStatus).
  const cultures = ctx.cultures.filter((c) => c.annee <= targetYear)

  // Calculer l'état du sol
  const soilStatus = avecBilan(calculateSoilStatus(cultures, targetYear), ctx.etatsDuBilan)

  // Calculer les familles bloquées
  const blockedFamilies = calculateBlockedFamilies(
    cultures,
    allFamilies,
    targetYear
  )

  // Calculer les familles recommandées
  const recommendedFamilies = calculateRecommendedFamilies(
    cultures,
    allFamilies,
    blockedFamilies,
    soilStatus,
    targetYear
  )

  // Cultures récentes pour reference
  const recentCultures = cultures
    .filter((c) => c.annee >= targetYear - 5)
    .map((c) => ({
      annee: c.annee,
      familleId: c.espece.familleId,
      especeId: c.especeId,
      // D339 : l'identifiant d'une espèce personnelle est une clé technique.
      especeNom: nomEspece({ id: c.especeId, nom: c.espece.nom }),
      besoinN: c.espece.besoinN,
    }))
    .sort((a, b) => b.annee - a.annee)

  // Conseil pour une espece spécifique si demandé
  let especeAdvice: EspeceAdvice | undefined
  if (especeToCheck) {
    especeAdvice = calculateEspeceAdvice(
      especeToCheck,
      blockedFamilies,
      soilStatus
    )
  }

  return {
    plancheId,
    targetYear,
    recentCultures,
    blockedFamilies,
    recommendedFamilies,
    soilStatus,
    especeAdvice,
  }
}

export * from './types'
