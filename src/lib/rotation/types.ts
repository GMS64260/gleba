/**
 * Types pour le système de rotation des cultures
 */

import type { BilanPlancheNomme } from '@/lib/fertilisation/charger-bilan'
import type { RaisonNonCalcule } from '@/lib/fertilisation/quantites'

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

/** Un apport d'engrais ou d'amendement, saisi au journal ou importé (`src/lib/fertilisation/apports.ts`). */
export interface FertilisationHistory {
  /** Unique entre les deux origines : « intervention:12 », « import:7 ». */
  cle: string
  source: 'intervention' | 'import'
  id: number
  date: Date
  /** `null` pour un produit saisi librement, sans fiche. */
  fertilisantId: string | null
  fertilisantNom: string
  quantite: number | null
  unite: string | null
  /** Kilos de produit brut ; `null` quand l'unité ou la densité ne permet pas de les calculer. */
  kg: number | null
  /** Kilos de N, P2O5 et K2O apportés ; `null` = non compté, jamais zéro. */
  n: number | null
  p2o5: number | null
  k2o: number | null
  nonCalcule: RaisonNonCalcule | null
}

export interface PlancheHistory {
  plancheId: string
  /** Surface de la planche en m², pour les doses au mètre carré ; `null` si elle n'est pas connue. */
  surfaceM2: number | null
  cultures: CultureHistory[]
  fertilisations: FertilisationHistory[]
  /** Bilan de fumure de la planche pour chaque année de `yearsAvailable` : besoins des cultures, apports, écart. */
  bilans?: BilanPlancheNomme[]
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

/**
 * D'où vient l'état d'un élément : du bilan de fumure (besoins des cultures et
 * apports notés sur trois campagnes) quand il est calculable, sinon de
 * l'estimation tirée des seules cultures précédentes.
 */
export type SourceEtatSol = 'bilan' | 'cultures'

export interface SoilAnalysis {
  estimatedN: SoilStatus
  estimatedP: SoilStatus
  estimatedK: SoilStatus
  lastHeavyFeeder: { year: number; especeId: string; especeNom: string } | null
  suggestion: string
  /** Absent : les trois états viennent de l'estimation par les cultures. */
  sources?: { n: SourceEtatSol; p: SourceEtatSol; k: SourceEtatSol }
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
