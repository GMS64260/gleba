/** Trésorerie prévisionnelle : solde du jour, entrées et sorties à venir, ce qui manque. */
import { NextRequest, NextResponse } from 'next/server'
import { requireAuthApi } from '@/lib/auth-utils'
import { refus } from '@/lib/comptabilite/reponses-patrimoine'
import { chargerTresorerie } from '@/lib/comptabilite/tresorerie.server'

export async function GET(request: NextRequest) {
  const { session, error } = await requireAuthApi(request)
  if (error) return error
  try {
    return NextResponse.json({ data: await chargerTresorerie(session.user.id) })
  } catch (e) { return refus(e, 'GET /api/comptabilite/tresorerie') }
}
