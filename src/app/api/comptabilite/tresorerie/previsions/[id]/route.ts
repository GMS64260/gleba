/** Une prévision : correction (PUT), suppression avec ses échéances (DELETE). */
import { NextRequest, NextResponse } from 'next/server'
import { lireVersionLue, lireVersionLueAdresse } from '@/lib/api/version-fiche'
import { requireAuthApi } from '@/lib/auth-utils'
import { invalide, refus, versionDemandee, type ContexteId } from '@/lib/comptabilite/reponses-patrimoine'
import { previsionSchema } from '@/lib/comptabilite/tresorerie'
import { enregistrerPrevision, supprimerPrevision } from '@/lib/comptabilite/tresorerie.server'

export async function PUT(request: NextRequest, { params }: ContexteId) {
  const { session, error } = await requireAuthApi()
  if (error) return error
  const { id } = await params, corps = await request.json().catch(() => null), lu = previsionSchema.safeParse(corps), version = versionDemandee(lireVersionLue(corps))
  if (!lu.success) return invalide(lu.error)
  if (version instanceof NextResponse) return version
  try {
    await enregistrerPrevision(session.user.id, session.user.name ?? null, id, lu.data, version)
    return NextResponse.json({ data: { id } })
  } catch (e) { return refus(e, 'PUT /api/comptabilite/tresorerie/previsions/[id]') }
}

export async function DELETE(request: NextRequest, { params }: ContexteId) {
  const { session, error } = await requireAuthApi()
  if (error) return error
  // La demande porte la version de la prévision que la question nommait.
  const { id } = await params, version = versionDemandee(lireVersionLueAdresse(new URL(request.url).searchParams))
  if (version instanceof NextResponse) return version
  try {
    await supprimerPrevision(session.user.id, id, version)
    return NextResponse.json({ data: { id } })
  } catch (e) { return refus(e, 'DELETE /api/comptabilite/tresorerie/previsions/[id]') }
}
