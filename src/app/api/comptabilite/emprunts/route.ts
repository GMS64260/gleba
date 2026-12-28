/** Emprunts : liste avec échéanciers (GET), nouvel emprunt (POST). */
import { NextRequest, NextResponse } from 'next/server'
import { creationRejouable } from '@/lib/api/creation-rejouable'
import { requireAuthApi } from '@/lib/auth-utils'
import { empruntSchema } from '@/lib/comptabilite/emprunts'
import { enregistrerEmprunt, lireEmprunts } from '@/lib/comptabilite/emprunts.server'
import { invalide, refus } from '@/lib/comptabilite/reponses-patrimoine'

export async function GET(request: NextRequest) {
  const { session, error } = await requireAuthApi(request)
  if (error) return error
  try {
    return NextResponse.json({ data: await lireEmprunts(session.user.id) })
  } catch (e) { return refus(e, 'GET /api/comptabilite/emprunts') }
}

export const POST = creationRejouable(creer)
async function creer(request: NextRequest) {
  const { session, error } = await requireAuthApi(request)
  if (error) return error
  const lu = empruntSchema.safeParse(await request.json().catch(() => null))
  if (!lu.success) return invalide(lu.error)
  try {
    return NextResponse.json({ data: { id: await enregistrerEmprunt(session.user.id, session.user.name ?? null, null, lu.data) } }, { status: 201 })
  } catch (e) { return refus(e, 'POST /api/comptabilite/emprunts') }
}
