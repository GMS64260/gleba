/**
 * Types pour le système de rotation des cultures
 */

export interface CultureHistory {
  id: number
  annee: number
  especeId: string
  especeNom: string
  familleId: string | null
  familleNom: string | null
  familleCouleur: string | null
  dateSemis: Date | null
  datePlantation: Date | null
  dateRecolte: Date | null
  terminee: string | null
  etat: string
  recoltes: {
    date: Date
    quantite: number
    /** kg | tige | piece | botte ; absent sur une ligne héritée (= kg). */
    unite?: string | null
  }[]
  /** Récoltes saisies (lignées distinctes) : `recoltes` liste des lots, qu'une sortie partielle scinde. */
  nombreRecoltes?: number
  /** Part en KILOS seulement ; le total affichable est `totalRecolteTexte`. */
  totalRecolte: number
  /** « 12 kg + 360 tiges » : total ventilé par unité, à afficher tel quel. */
  totalRecolteTexte: string
}

export interface FertilisationHistory {
  id: number
  date: Date
  fertilisantId: string
  fertilisantNom: string
  quantite: number
  n: number | null
  p: number | null
  k: number | null
}

export interface PlancheHistory {
  plancheId: string
  cultures: CultureHistory[]
  fertilisations: FertilisationHistory[]
  yearsAvailable: number[]
}

export interface BlockedFamily {
  familleId: string
  familleNom: string
  familleCouleur: string | null
  lastYear: number
  intervalle: number
  yearsRemaining: number
  reason: string
}

export interface RecommendedFamily {
  familleId: string
  familleNom: string
  familleCouleur: string | null
  reason: string
  score: number // 0-100
}

export type SoilStatus = 'depleted' | 'normal' | 'enriched'

export interface SoilAnalysis {
  estimatedN: SoilStatus
  estimatedP: SoilStatus
  estimatedK: SoilStatus
  lastHeavyFeeder: { year: number; especeId: string; especeNom: string } | null
  suggestion: string
}

export interface EspeceAdvice {
  especeId: string
  familleId: string | null
  status: 'safe' | 'warning' | 'blocked' | 'unknown'
  message: string
  details: string[]
}

export interface RotationAdvice {
  plancheId: string
  targetYear: number
  recentCultures: {
    annee: number
    familleId: string | null
    especeId: string
    /** Libellé à afficher ; `especeId` reste la clé. */
    especeNom: string
    besoinN: number | null
  }[]
  blockedFamilies: BlockedFamily[]
  recommendedFamilies: RecommendedFamily[]
  soilStatus: SoilAnalysis
  especeAdvice?: EspeceAdvice
  /**
   * Conformité au PLAN de rotation (Rotation + RotationDetail), distincte du
   * conseil agronomique ci-dessus qui ne regarde que les intervalles de retour
   * par famille. QA cmsg52uzr : les deux étaient présentés sous le même mot
   * « rotation », donc le formulaire annonçait « Rotation respectée » là où
   * l'enregistrement répondait « plan de rotation non respecté ». Renseigné
   * seulement quand une espèce est soumise et que la planche suit un plan ;
   * provient de `checkRotationViolation`, la fonction qu'applique le POST.
   */
  planRotation?: {
    conforme: boolean
    etapeAttendue?: number
    familleAttendue?: string | null
    message?: string
  }
}
