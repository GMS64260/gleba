/**
 * Composant d'affichage de l'historique d'une planche
 */

'use client'

import { useState, useEffect } from 'react'
import { CultureHistory, PlancheHistory as PlancheHistoryType } from '@/lib/rotation'
import { FamilyBadge } from './RotationBadge'
import { FertilisationsPlanche } from './FertilisationsPlanche'
import { BilanDePlanche, PrudenceBilan } from '@/components/fertilisation/BilanFumure'
import { format } from 'date-fns'
import { fr } from 'date-fns/locale'
import { formatNombre } from '@/lib/format-utils'
import { anneeCivile } from '@/lib/jour-civil'
import { Label } from '@/components/ui/label'

interface PlancheHistoryProps {
  plancheId: string
}

export function PlancheHistory({ plancheId }: PlancheHistoryProps) {
  const [history, setHistory] = useState<PlancheHistoryType | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [selectedYear, setSelectedYear] = useState<number | 'all'>('all')

  useEffect(() => {
    async function fetchHistory() {
      try {
        setLoading(true)
        const res = await fetch(`/api/planches/${encodeURIComponent(plancheId)}/history`)
        if (!res.ok) throw new Error('Erreur lors du chargement')
        const data = await res.json()
        setHistory(data)
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Erreur inconnue')
      } finally {
        setLoading(false)
      }
    }
    fetchHistory()
  }, [plancheId])

  if (loading) {
    return <div className="p-4 text-center text-slate-500">Chargement...</div>
  }

  if (error) {
    return <div className="p-4 text-center text-red-500">{error}</div>
  }

  if (!history) {
    return <div className="p-4 text-center text-slate-500">Aucune donnée</div>
  }

  const filteredCultures =
    selectedYear === 'all'
      ? history.cultures
      : history.cultures.filter((c) => c.annee === selectedYear)

  // Bilan de fumure de l'année choisie ; sans filtre, celui de la campagne en cours, sinon de la
  // dernière campagne commencée, sinon de la prochaine prévue : une culture prévue dans trois ans
  // n'a encore rien reçu, et ne doit pas masquer celle de l'an prochain.
  const bilansUtiles = (history.bilans ?? []).filter((b) => b.cultures.length > 0 || b.apports > 0)
  const anneeCourante = new Date().getFullYear()
  const parAnnee = [...bilansUtiles].sort((a, b) => b.annee - a.annee)
  const bilan = selectedYear === 'all'
    ? parAnnee.find((b) => b.annee === anneeCourante)
      ?? parAnnee.find((b) => b.annee < anneeCourante)
      ?? parAnnee[parAnnee.length - 1] ?? null
    : bilansUtiles.find((b) => b.annee === selectedYear) ?? null
  const situation = !bilan ? '' : bilan.annee === anneeCourante ? 'Campagne en cours.' : bilan.annee < anneeCourante ? 'Dernière campagne connue.' : 'Prochaine campagne prévue.'

  const filteredFertilisations =
    selectedYear === 'all'
      ? history.fertilisations
      : history.fertilisations.filter((f) => anneeCivile(f.date) === selectedYear)

  // Grouper les cultures par annee
  const culturesByYear = filteredCultures.reduce(
    (acc, culture) => {
      const year = culture.annee
      if (!acc[year]) acc[year] = []
      acc[year].push(culture)
      return acc
    },
    {} as Record<number, CultureHistory[]>
  )

  const years = Object.keys(culturesByYear)
    .map(Number)
    .sort((a, b) => b - a)

  // Bug cmp8rtks0 (Marc 2026-05-16) — détection co-culture vivace + annuelle
  // sur une même planche/année. Une vivace (Kiwi, Asperge, Artichaut…) occupe
  // la planche en permanence et n'est pas compatible avec une rotation
  // annuelle (Carotte, Salade…). On marque l'année litigieuse pour afficher
  // un bandeau d'avertissement.
  const isVivaceCulture = (c: CultureHistory): boolean => {
    if (c.etat === 'Vivace') return true
    const nom = (c.especeNom || '').toLowerCase()
    return /^(kiwi|asperge|artichaut|rhubarbe|fraisier|framboisier|cassissier|groseillier|myrtille|menthe|oseille)$/i.test(nom)
  }
  const conflitsVivace = new Set<number>()
  for (const [yr, cs] of Object.entries(culturesByYear)) {
    const aVivace = cs.some(isVivaceCulture)
    const aAnnuelle = cs.some((c) => !isVivaceCulture(c))
    if (aVivace && aAnnuelle) conflitsVivace.add(Number(yr))
  }

  return (
    <div className="space-y-6">
      {/* Filtre par annee */}
      <div className="flex items-center gap-2">
        <Label className="text-sm font-medium text-slate-700">Année :</Label>
        <select
          value={selectedYear}
          onChange={(e) => setSelectedYear(e.target.value === 'all' ? 'all' : Number(e.target.value))}
          className="rounded-md border border-slate-300 px-3 py-1.5 text-sm"
        >
          <option value="all">Toutes</option>
          {history.yearsAvailable.map((year) => (
            <option key={year} value={year}>
              {year}
            </option>
          ))}
        </select>
      </div>

      {/* Cultures */}
      <div>
        <h3 className="mb-3 text-lg font-semibold text-slate-900">Cultures</h3>
        {years.length === 0 ? (
          <p className="text-sm text-slate-500">
            {selectedYear !== 'all' && bilan && bilan.cultures.length > 0
              ? `Aucune fiche de culture créée pour ${selectedYear} : les plantes restées en place figurent dans le bilan ci-dessous.`
              : 'Aucune culture enregistrée'}
          </p>
        ) : (
          <div className="space-y-6">
            {years.map((year) => (
              <div key={year} className="rounded-lg border border-slate-200 bg-white p-4">
                <h4 className="mb-3 text-base font-medium text-slate-800">{year}</h4>
                {conflitsVivace.has(year) && (
                  <div className="mb-3 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-800">
                    ⚠ Incohérence rotation : une culture pérenne (palissage permanent) cohabite avec une culture annuelle la même année. Vérifier le plan : un kiwi/asperge occupe la planche en permanence et exclut la rotation maraîchère.
                  </div>
                )}
                <div className="space-y-3">
                  {culturesByYear[year].map((culture) => (
                    <CultureCard key={culture.id} culture={culture} />
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {bilan ? (
        <div>
          <h3 className="mb-1 text-lg font-semibold text-slate-900">Besoins et apports de la campagne {bilan.annee}</h3>
          {selectedYear === 'all' && (
            <p className="mb-3 text-xs text-slate-600">
              {situation} Choisissez une année pour voir son bilan.
            </p>
          )}
          <div className="mt-2 rounded-lg border border-slate-200 bg-white p-4">
            <BilanDePlanche bilan={bilan} />
          </div>
          <PrudenceBilan className="mt-2" />
        </div>
      ) : selectedYear !== 'all' ? (
        <div>
          <h3 className="mb-1 text-lg font-semibold text-slate-900">Besoins et apports de la campagne {selectedYear}</h3>
          <p className="max-w-prose text-sm text-slate-600">
            Aucune culture ni fertilisation cette campagne-là : il n’y a rien à comparer.
          </p>
        </div>
      ) : null}

      <FertilisationsPlanche
        fertilisations={filteredFertilisations}
        surfaceM2={history.surfaceM2}
        plancheId={plancheId}
        annee={selectedYear}
      />
    </div>
  )
}

function CultureCard({ culture }: { culture: CultureHistory }) {
  const stateColors: Record<string, string> = {
    Planifiée: 'text-slate-500',
    Semée: 'text-blue-600',
    Plantée: 'text-green-600',
    'En récolte': 'text-orange-600',
    Terminée: 'text-slate-400',
    Vivace: 'text-purple-600',
    'Non significative': 'text-slate-400',
  }

  return (
    <div className="flex items-start justify-between gap-3 rounded-md bg-slate-50 p-3">
      <div className="min-w-0 space-y-1">
        <div className="flex items-center gap-2">
          <span className="font-medium text-slate-900">{culture.especeNom}</span>
          {culture.familleId && (
            <FamilyBadge
              familleId={culture.familleId}
              familleNom={culture.familleNom || culture.familleId}
              familleCouleur={culture.familleCouleur}
            />
          )}
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-slate-500">
          <span className={stateColors[culture.etat] || 'text-slate-500'}>{culture.etat}</span>
          {culture.dateSemis && <span>Semis : {formatDate(culture.dateSemis)}</span>}
          {culture.datePlantation && <span>Plantation : {formatDate(culture.datePlantation)}</span>}
          {culture.dateRecolte && <span>Récolte : {formatDate(culture.dateRecolte)}</span>}
        </div>
      </div>
      {culture.recoltes.length > 0 && (
        <div className="shrink-0 text-right">
          <div className="text-lg font-semibold text-green-600">
            {culture.totalRecolteTexte ?? `${formatNombre(culture.totalRecolte, 3)} kg`}
          </div>
          <div className="text-xs text-slate-500">
            {culture.nombreRecoltes ?? culture.recoltes.length} récolte{(culture.nombreRecoltes ?? culture.recoltes.length) > 1 ? 's' : ''}
          </div>
        </div>
      )}
    </div>
  )
}

function formatDate(date: Date | string): string {
  const d = typeof date === 'string' ? new Date(date) : date
  return format(d, 'd MMM yyyy', { locale: fr })
}
