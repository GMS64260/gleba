/** Solde relevé d'un compte ou de la caisse, en fin de journée. */
import { NextRequest, NextResponse } from 'next/server'
import { creationRejouable } from '@/lib/api/creation-rejouable'
import { requireAuthApi } from '@/lib/auth-utils'
import { invalide, refus } from '@/lib/comptabilite/reponses-patrimoine'
import { soldeSchema } from '@/lib/comptabilite/tresorerie'
import { enregistrerSolde, soldeEncoreLa } from '@/lib/comptabilite/tresorerie.server'

export const POST = creationRejouable(creer, { encoreLa: soldeEncoreLa })
async function creer(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error
  const lu = soldeSchema.safeParse(await request.json().catch(() => null))
  if (!lu.success) return invalide(lu.error)
  try {
    return NextResponse.json({ data: { id: await enregistrerSolde(session.user.id, session.user.name ?? null, lu.data) } }, { status: 201 })
  } catch (e) { return refus(e, 'POST /api/comptabilite/tresorerie/soldes') }
}
