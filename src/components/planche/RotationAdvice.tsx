/**
 * Composant d'affichage des conseils de rotation
 */

'use client'

import { useState, useEffect } from 'react'
import { RotationAdvice as RotationAdviceType } from '@/lib/rotation'
import type { EspeceAdvice, SoilAnalysis } from '@/lib/rotation/types'
import { RotationBadge, FamilyBadge } from './RotationBadge'

interface RotationAdviceProps {
  plancheId: string
  year?: number
}

const ELEMENTS_DU_BILAN = [['p', 'le phosphore'], ['k', 'la potasse']] as const
const ESTIMATION = 'Estimation tirée des cultures des trois dernières années, sans les apports de fertilisants : ils se lisent dans l’onglet Historique.'

/**
 * D'où vient l'état affiché. Le phosphore et la potasse se lisent sur le bilan
 * de fumure quand des apports sont notés et que tout est compté ; l'azote reste
 * une estimation par les cultures, parce qu'il ne s'accumule pas dans le sol.
 */
export function origineEtatDuSol(sources: SoilAnalysis['sources']): string {
  const duBilan = ELEMENTS_DU_BILAN.filter(([cle]) => sources?.[cle] === 'bilan').map(([, nom]) => nom)
  if (duBilan.length === 0) return ESTIMATION
  const estimes = ['l’azote', ...ELEMENTS_DU_BILAN.filter(([cle]) => sources?.[cle] !== 'bilan').map(([, nom]) => nom)]
  const liste = (noms: readonly string[]) => (noms.length > 1 ? `${noms.slice(0, -1).join(', ')} et ${noms[noms.length - 1]}` : noms[0])
  return `Pour ${liste(duBilan)} : bilan de fumure des trois dernières campagnes (besoins des cultures et apports notés, détail dans l’onglet Historique). `
    + `Pour ${liste(estimes)} : estimation tirée des cultures. L’azote se raisonne culture par culture, il ne s’accumule pas d’une année à l’autre.`
}

export function RotationAdvice({ plancheId, year }: RotationAdviceProps) {
  const [advice, setAdvice] = useState<RotationAdviceType | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const targetYear = year || new Date().getFullYear()

  useEffect(() => {
    // Le conseil d'une autre année ou d'une autre planche, arrivé après coup, est écarté.
    let perimee = false
    async function fetchAdvice() {
      try {
        setLoading(true)
        setError(null)
        const res = await fetch(
          `/api/planches/${encodeURIComponent(plancheId)}/rotation-advice?year=${targetYear}`
        )
        if (!res.ok) throw new Error('Erreur lors du chargement')
        const data = await res.json()
        if (!perimee) setAdvice(data)
      } catch (err) {
        if (!perimee) setError(err instanceof Error ? err.message : 'Erreur inconnue')
      } finally {
        if (!perimee) setLoading(false)
      }
    }
    fetchAdvice()
    return () => { perimee = true }
  }, [plancheId, targetYear])

  if (loading) {
    return <div className="p-4 text-center text-slate-500">Chargement...</div>
  }

  if (error) {
    return <div className="p-4 text-center text-red-500">{error}</div>
  }

  if (!advice) {
    return <div className="p-4 text-center text-slate-500">Aucune donnée</div>
  }

  return (
    <div className="space-y-6">
      {/* État du sol */}
      <div className="rounded-lg border border-slate-200 bg-white p-4">
        <h3 className="mb-3 text-lg font-semibold text-slate-900">État estimé du sol</h3>
        <div className="grid grid-cols-3 gap-4">
          <SoilIndicator label="Azote (N)" status={advice.soilStatus.estimatedN} />
          <SoilIndicator label="Phosphore (P)" status={advice.soilStatus.estimatedP} />
          <SoilIndicator label="Potassium (K)" status={advice.soilStatus.estimatedK} />
        </div>
        {advice.soilStatus.suggestion && (
          <p className="mt-3 text-sm text-slate-600">{advice.soilStatus.suggestion}</p>
        )}
        <p className="mt-3 text-xs text-slate-600">{origineEtatDuSol(advice.soilStatus.sources)}</p>
        {advice.soilStatus.lastHeavyFeeder && (
          <p className="mt-2 text-sm text-slate-500">
            Dernière culture gourmande : {advice.soilStatus.lastHeavyFeeder.especeNom} en{' '}
            {advice.soilStatus.lastHeavyFeeder.year}
          </p>
        )}
      </div>

      {/* Familles bloquées */}
      <div className="rounded-lg border border-red-200 bg-red-50 p-4">
        <h3 className="mb-3 flex items-center gap-2 text-lg font-semibold text-red-900">
          <span>Familles bloquées</span>
          <span className="rounded-full bg-red-200 px-2 py-0.5 text-sm">
            {advice.blockedFamilies.length}
          </span>
        </h3>
        {advice.blockedFamilies.length === 0 ? (
          <p className="text-sm text-slate-600">Aucune famille bloquée - toutes sont disponibles !</p>
        ) : (
          <div className="space-y-2">
            {advice.blockedFamilies.map((blocked) => (
              <div
                key={blocked.familleId}
                className="flex items-center justify-between rounded-md bg-white p-3"
              >
                <div className="flex items-center gap-2">
                  <FamilyBadge
                    familleId={blocked.familleId}
                    familleNom={blocked.familleNom}
                    familleCouleur={blocked.familleCouleur}
                  />
                  <span className="text-sm text-slate-600">{blocked.reason}</span>
                </div>
                <span className="rounded bg-red-100 px-2 py-1 text-sm font-medium text-red-800">
                  +{blocked.yearsRemaining} an{blocked.yearsRemaining > 1 ? 's' : ''}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Familles recommandées */}
      <div className="rounded-lg border border-green-200 bg-green-50 p-4">
        <h3 className="mb-3 text-lg font-semibold text-green-900">Familles recommandées</h3>
        {advice.recommendedFamilies.length === 0 ? (
          <p className="text-sm text-slate-600">Aucune recommandation spécifique</p>
        ) : (
          <div className="space-y-2">
            {advice.recommendedFamilies.slice(0, 8).map((rec) => (
              <div
                key={rec.familleId}
                className="flex items-center justify-between rounded-md bg-white p-3"
              >
                <div className="flex items-center gap-2">
                  <FamilyBadge
                    familleId={rec.familleId}
                    familleNom={rec.familleNom}
                    familleCouleur={rec.familleCouleur}
                  />
                  <span className="text-sm text-slate-600">{rec.reason}</span>
                </div>
                <ScoreBar score={rec.score} />
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Cultures récentes */}
      {advice.recentCultures.length > 0 && (
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <h3 className="mb-3 text-lg font-semibold text-slate-900">Cultures récentes (5 ans)</h3>
          <div className="flex flex-wrap gap-2">
            {advice.recentCultures.map((culture, idx) => (
              <span
                key={idx}
                className="rounded-full bg-slate-100 px-3 py-1 text-sm text-slate-700"
              >
                {culture.annee} - {culture.especeNom}
                {culture.besoinN !== null && culture.besoinN >= 4 && (
                  <span className="ml-1 text-orange-600" title="Culture gourmande en azote">
                    *
                  </span>
                )}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

function SoilIndicator({
  label,
  status,
}: {
  label: string
  status: 'depleted' | 'normal' | 'enriched'
}) {
  const colors = {
    depleted: 'bg-red-100 text-red-800 border-red-300',
    normal: 'bg-slate-100 text-slate-800 border-slate-300',
    enriched: 'bg-green-100 text-green-800 border-green-300',
  }

  const labels = {
    depleted: 'Appauvri',
    normal: 'Normal',
    enriched: 'Enrichi',
  }

  return (
    <div className="text-center">
      <div className="text-xs font-medium text-slate-500">{label}</div>
      <div
        className={`mt-1 rounded-full border px-3 py-1 text-sm font-medium ${colors[status]}`}
      >
        {labels[status]}
      </div>
    </div>
  )
}

function ScoreBar({ score }: { score: number }) {
  const color =
    score >= 80 ? 'bg-green-500' : score >= 50 ? 'bg-yellow-500' : 'bg-slate-400'

  return (
    <div className="flex items-center gap-2">
      <div className="h-2 w-16 overflow-hidden rounded-full bg-slate-200">
        <div className={`h-full ${color}`} style={{ width: `${score}%` }} />
      </div>
      <span className="text-xs text-slate-500">{score}</span>
    </div>
  )
}

/**
 * Composant compact pour afficher dans le formulaire de culture
 */
interface RotationAdviceCompactProps {
  plancheId: string
  especeId?: string
  year?: number
  onAdviceLoaded?: (advice: RotationAdviceType) => void
}

const ESPECE_ADVICE_COLORS: Record<EspeceAdvice['status'], string> = {
  safe: 'border-green-300 bg-green-50',
  warning: 'border-yellow-300 bg-yellow-50',
  blocked: 'border-red-300 bg-red-50',
  unknown: 'border-slate-300 bg-slate-50',
}

export function RotationAdviceCompact({
  plancheId,
  especeId,
  year,
  onAdviceLoaded,
}: RotationAdviceCompactProps) {
  const [advice, setAdvice] = useState<RotationAdviceType | null>(null)
  const [loading, setLoading] = useState(true)
  const targetYear = year || new Date().getFullYear()

  useEffect(() => {
    // La réponse lente de l'espèce choisie avant ne remplace pas celle affichée.
    let actuelle = true
    async function fetchAdvice() {
      try {
        setLoading(true)
        const url = new URL(
          `/api/planches/${encodeURIComponent(plancheId)}/rotation-advice`,
          window.location.origin
        )
        url.searchParams.set('year', String(targetYear))
        if (especeId) url.searchParams.set('especeId', especeId)

        const res = await fetch(url)
        if (!res.ok) throw new Error(`Lecture impossible (${res.status})`)
        const data = await res.json()
        if (!actuelle) return
        setAdvice(data)
        onAdviceLoaded?.(data)
      } catch {
        // Sans réponse, aucun conseil : celui de l'espèce choisie avant restait affiché.
        if (actuelle) setAdvice(null)
      } finally {
        if (actuelle) setLoading(false)
      }
    }
    fetchAdvice()
    return () => { actuelle = false }
  }, [plancheId, especeId, targetYear, onAdviceLoaded])

  if (loading || !advice) return null

  // QA cmsg52uzr — écart au plan de rotation, à afficher AVANT la sauvegarde.
  // Le conseil agronomique ci-dessous ne juge que les intervalles de retour par
  // famille : il pouvait annoncer « Rotation respectée » alors que le plan de la
  // planche attendait une autre famille, et la contradiction n'apparaissait qu'à
  // l'enregistrement. Les deux verdicts sont désormais montrés ensemble.
  const ecartPlan =
    advice.planRotation && !advice.planRotation.conforme ? advice.planRotation : null
  const blocPlan = ecartPlan ? (
    <div className="rounded-lg border border-amber-300 bg-amber-50 p-3">
      <div className="text-sm font-medium text-amber-900">
        Écart au plan de rotation de la planche
      </div>
      <p className="mt-1 text-xs text-amber-800">
        {ecartPlan.familleAttendue
          ? `L'étape ${ecartPlan.etapeAttendue} du cycle attend la famille « ${ecartPlan.familleAttendue} ».`
          : ecartPlan.message}{' '}
        L&apos;enregistrement demandera une confirmation.
      </p>
    </div>
  ) : null

  // Si une espece est sélectionnée, afficher le conseil spécifique
  if (advice.especeAdvice) {
    return (
      <div className="space-y-2">
        {blocPlan}
        <div
          className={`rounded-lg border p-3 ${
            ESPECE_ADVICE_COLORS[advice.especeAdvice.status]
          }`}
        >
          <div className="flex items-center gap-2">
            <RotationBadge status={advice.especeAdvice.status} size="sm" />
            <span className="text-sm font-medium">{advice.especeAdvice.message}</span>
          </div>
          {advice.especeAdvice.details.length > 0 && (
            <ul className="mt-2 space-y-1 text-xs text-slate-600">
              {advice.especeAdvice.details.map((detail, idx) => (
                <li key={idx}>• {detail}</li>
              ))}
            </ul>
          )}
          {/* Le conseil ci-dessus porte sur les intervalles de retour, pas sur
              le plan : le préciser évite de relire « Rotation respectée » comme
              une conformité au plan. */}
          {ecartPlan && (
            <p className="mt-2 text-xs text-slate-500">
              Ce conseil porte sur les intervalles de retour par famille, pas sur le plan.
            </p>
          )}
        </div>
      </div>
    )
  }

  // Sinon, afficher un résumé
  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
      <div className="text-sm font-medium text-slate-700">Conseils rotation pour {targetYear}</div>
      <div className="mt-2 flex flex-wrap gap-1">
        {advice.blockedFamilies.length > 0 && (
          <span className="rounded bg-red-100 px-2 py-0.5 text-xs text-red-700">
            {advice.blockedFamilies.length} famille{advice.blockedFamilies.length > 1 ? 's' : ''}{' '}
            bloquée{advice.blockedFamilies.length > 1 ? 's' : ''}
          </span>
        )}
        {advice.recommendedFamilies.filter((r) => r.score >= 80).length > 0 && (
          <span className="rounded bg-green-100 px-2 py-0.5 text-xs text-green-700">
            {advice.recommendedFamilies.filter((r) => r.score >= 80).length} recommandée
            {advice.recommendedFamilies.filter((r) => r.score >= 80).length > 1 ? 's' : ''}
          </span>
        )}
      </div>
    </div>
  )
}
