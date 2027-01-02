import { NextResponse } from 'next/server'
import { avecPortees } from '@/lib/api/portee-creation'
import { requireAuthApi } from '@/lib/auth-utils'
import { GESTES_PAR_ADRESSE, type AdresseAPortee } from '@/lib/creation-cliente'

/**
 * Portées des créations, pour une saisie validée avant que la liste de son écran ne soit arrivée
 * (`porteeDe`, `src/lib/creation-cliente.ts`). Elle ne lit que la session : elle répond avant la liste.
 */
export async function GET() {
  const { session, error } = await requireAuthApi()
  if (error) return error
  return avecPortees(
    NextResponse.json({ ok: true }, { headers: { 'Cache-Control': 'private, no-store' } }),
    session,
    Object.keys(GESTES_PAR_ADRESSE) as AdresseAPortee[],
  )
}
