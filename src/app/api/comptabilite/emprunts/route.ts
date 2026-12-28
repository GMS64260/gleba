/** Emprunts : liste avec échéanciers (GET), nouvel emprunt (POST). */
import { NextRequest, NextResponse } from 'next/server'
import { creationRejouable } from '@/lib/api/creation-rejouable'
import { requireAuthApi } from '@/lib/auth-utils'
import { empruntSchema } from '@/lib/comptabilite/emprunts'
import { enregistrerEmprunt, lireEmprunts } from '@/lib/comptabilite/emprunts.server'
import { dernierExerciceClos } from '@/lib/comptabilite/cloture.server'
import { invalide, refus } from '@/lib/comptabilite/reponses-patrimoine'

export async function GET() {
  const { session, error } = await requireAuthApi()
  if (error) return error
  try {
    const [lus, exerciceClos] = await Promise.all([lireEmprunts(session.user.id), dernierExerciceClos(session.user.id)])
    return NextResponse.json({ data: { exerciceClos, ...lus } })
  } catch (e) { return refus(e, 'GET /api/comptabilite/emprunts') }
}

export const POST = creationRejouable(creer)
async function creer(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error
  const lu = empruntSchema.safeParse(await request.json().catch(() => null))
  if (!lu.success) return invalide(lu.error)
  try {
    return NextResponse.json({ data: { id: await enregistrerEmprunt(session.user.id, session.user.name ?? null, null, lu.data) } }, { status: 201 })
  } catch (e) { return refus(e, 'POST /api/comptabilite/emprunts') }
}
