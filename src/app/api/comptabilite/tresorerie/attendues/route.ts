/** Jour où l'argent d'une pièce est attendu, quand son échéance ne dit plus vrai. */
import { NextRequest, NextResponse } from 'next/server'
import { requireAuthApi } from '@/lib/auth-utils'
import { invalide, refus } from '@/lib/comptabilite/reponses-patrimoine'
import { dateAttendueSchema } from '@/lib/comptabilite/tresorerie'
import { fixerDateAttendue } from '@/lib/comptabilite/tresorerie.server'

export async function PUT(request: NextRequest) {
  const { session, error } = await requireAuthApi(request)
  if (error) return error
  const lu = dateAttendueSchema.safeParse(await request.json().catch(() => null))
  if (!lu.success) return invalide(lu.error)
  try {
    await fixerDateAttendue(session.user.id, session.user.name ?? null, lu.data)
    return NextResponse.json({ data: { id: lu.data.id } })
  } catch (e) { return refus(e, 'PUT /api/comptabilite/tresorerie/attendues') }
}
