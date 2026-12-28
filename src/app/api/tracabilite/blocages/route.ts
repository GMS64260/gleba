/** Lots bloqués : le journal, et la pose d'un blocage. */
import { NextRequest, NextResponse } from 'next/server'
import { creationRejouable } from '@/lib/api/creation-rejouable'
import { requireAuthApi } from '@/lib/auth-utils'
import { bloquerSchema, lireRefLot } from '@/lib/blocage/blocage'
import { bloquerLot } from '@/lib/blocage/blocage.server'
import { refusType, reponseErreur, typesOuverts } from '@/lib/blocage/http'
import { journalBlocages } from '@/lib/blocage/trace.server'

export async function GET(request: NextRequest) {
  const { session, error } = await requireAuthApi(request)
  if (error) return error
  return NextResponse.json({ data: await journalBlocages(session.user.id, typesOuverts(session)) })
}

export const POST = creationRejouable(bloquer)

async function bloquer(request: NextRequest) {
  const { session, error } = await requireAuthApi(request)
  if (error) return error
  const lu = bloquerSchema.safeParse(await request.json().catch(() => null))
  if (!lu.success) return NextResponse.json({ error: lu.error.issues[0].message, champ: String(lu.error.issues[0].path[0] ?? '') }, { status: 400 })
  const lot = lireRefLot(lu.data.type, lu.data.id)
  if (!lot) return NextResponse.json({ error: 'Lot introuvable' }, { status: 404 })
  const refus = refusType(session, lot.type)
  if (refus) return refus
  try {
    return NextResponse.json({ data: await bloquerLot(session.user.id, session.user.name ?? null, lot, lu.data) }, { status: 201 })
  } catch (e) { return reponseErreur(e, 'POST /api/tracabilite/blocages') }
}
