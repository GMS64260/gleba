/**
 * API Stats Comptabilité - Dashboard
 * GET /api/comptabilite/stats
 * Agrège les données financières de tous les modules.
 *
 * Le calcul vit dans `@/lib/comptabilite/stats-exercice` (module public, aussi
 * servi par GET /api/comptabilite/stats/devises).
 */

import { NextRequest, NextResponse } from 'next/server'
import { requireAuthApi } from '@/lib/auth-utils'
import { avecCloture } from '@/lib/comptabilite/avec-cloture'
import { calculerStatsExercice } from '@/lib/comptabilite/stats-exercice'

export const GET = avecCloture('stats', lireStats)
async function lireStats(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error

  try {
    const { searchParams } = new URL(request.url)
    const year = parseInt(searchParams.get('year') || new Date().getFullYear().toString())
    return NextResponse.json(await calculerStatsExercice(session.user.id, year))
  } catch (error) {
    console.error('GET /api/comptabilite/stats error:', error)
    return NextResponse.json(
      { error: 'Erreur lors de la récupération des stats', details: "Erreur interne du serveur" },
      { status: 500 }
    )
  }
}
