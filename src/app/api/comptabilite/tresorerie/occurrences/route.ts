/** Une échéance prévue : pièces qui peuvent la remplacer (GET), geste sur elle (PUT). */
import { NextRequest, NextResponse } from 'next/server'
import { requireAuthApi } from '@/lib/auth-utils'
import { invalide, refus } from '@/lib/comptabilite/reponses-patrimoine'
import { occurrenceSchema } from '@/lib/comptabilite/tresorerie'
import { candidatsPrevision, traiterOccurrence } from '@/lib/comptabilite/tresorerie.server'

const desigSchema = occurrenceSchema.options[2].pick({ previsionId: true, occurrence: true })
export async function GET(request: NextRequest) {
  const { session, error } = await requireAuthApi(request)
  if (error) return error
  const lu = desigSchema.safeParse({ previsionId: request.nextUrl.searchParams.get('previsionId'), occurrence: request.nextUrl.searchParams.get('occurrence') })
  if (!lu.success) return invalide(lu.error)
  try {
    return NextResponse.json({ data: await candidatsPrevision(session.user.id, lu.data.previsionId, lu.data.occurrence) })
  } catch (e) { return refus(e, 'GET /api/comptabilite/tresorerie/occurrences') }
}

export async function PUT(request: NextRequest) {
  const { session, error } = await requireAuthApi(request)
  if (error) return error
  const lu = occurrenceSchema.safeParse(await request.json().catch(() => null))
  if (!lu.success) return invalide(lu.error)
  try {
    await traiterOccurrence(session.user.id, session.user.name ?? null, lu.data)
    return NextResponse.json({ data: { previsionId: lu.data.previsionId } })
  } catch (e) { return refus(e, 'PUT /api/comptabilite/tresorerie/occurrences') }
}
