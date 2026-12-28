/**
 * API TVA - Résumé pour déclaration
 * GET /api/comptabilite/tva
 *
 * Audit comptable BUG #8 — la logique a été extraite dans
 * `src/lib/kpi/tva.ts` (`computeTvaPeriode`) pour que le Bilan
 * (`/api/comptabilite/bilan`) utilise EXACTEMENT la même formule
 * et le même arrondi global par taux. Plus d'écart de 0,91 €.
 */

import { NextRequest, NextResponse } from 'next/server'
import { requireAuthApi } from '@/lib/auth-utils'
import { avecCloture } from '@/lib/comptabilite/avec-cloture'
import { computeTvaPeriode } from '@/lib/kpi/tva'
import { bornesPeriodeTva } from '@/lib/comptabilite/periode-tva'

export const GET = avecCloture('tva', lireTva)
async function lireTva(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error

  try {
    const { searchParams } = new URL(request.url)
    const year = searchParams.get('year') ? parseInt(searchParams.get('year')!) : new Date().getFullYear()
    const trimestre = searchParams.get('trimestre')

    const userId = session.user.id

    const { debut: startDate, fin: endDate } = bornesPeriodeTva(year, trimestre ? parseInt(trimestre) : null)

    const tva = await computeTvaPeriode(userId, startDate, endDate)

    return NextResponse.json({
      periode: {
        annee: year,
        trimestre: trimestre ? parseInt(trimestre) : null,
        debut: startDate.toISOString(),
        fin: endDate.toISOString(),
      },
      collectee: tva.collectee,
      deductible: tva.deductible,
      solde: tva.solde,
      regimeTva: tva.regimeTva,
      franchise: tva.franchise,
      enAttente: tva.enAttente,
      aLEncaissement: tva.aLEncaissement,
      dejaDeclarables: tva.dejaDeclarables,
      details: tva.details,
    })
  } catch (error) {
    console.error('GET /api/comptabilite/tva error:', error)
    return NextResponse.json(
      { error: 'Erreur lors de la récupération', details: 'Erreur interne du serveur' },
      { status: 500 }
    )
  }
}
