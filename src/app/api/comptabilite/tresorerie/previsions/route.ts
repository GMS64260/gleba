/** Nouvelle prévision d'entrée ou de sortie d'argent. */
import { NextRequest, NextResponse } from 'next/server'
import { creationRejouable } from '@/lib/api/creation-rejouable'
import { requireAuthApi } from '@/lib/auth-utils'
import { invalide, refus } from '@/lib/comptabilite/reponses-patrimoine'
import { previsionSchema } from '@/lib/comptabilite/tresorerie'
import { enregistrerPrevision } from '@/lib/comptabilite/tresorerie.server'

export const POST = creationRejouable(creer)
async function creer(request: NextRequest) {
  const { session, error } = await requireAuthApi(request)
  if (error) return error
  const lu = previsionSchema.safeParse(await request.json().catch(() => null))
  if (!lu.success) return invalide(lu.error)
  try {
    return NextResponse.json({ data: { id: await enregistrerPrevision(session.user.id, session.user.name ?? null, null, lu.data) } }, { status: 201 })
  } catch (e) { return refus(e, 'POST /api/comptabilite/tresorerie/previsions') }
}
