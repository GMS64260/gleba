/** Un bien durable : correction de sa fiche (PUT), suppression (DELETE). */
import { NextRequest, NextResponse } from 'next/server'
import { lireVersionLue } from '@/lib/api/version-fiche'
import { requireAuthApi } from '@/lib/auth-utils'
import { immobilisationSchema } from '@/lib/comptabilite/amortissements'
import { enregistrerImmobilisation, supprimerImmobilisation } from '@/lib/comptabilite/immobilisations.server'
import { INTROUVABLE, invalide, lireId, refus, versionDemandee, type ContexteId } from '@/lib/comptabilite/reponses-patrimoine'

export async function PUT(request: NextRequest, contexte: ContexteId) {
  const { session, error } = await requireAuthApi()
  if (error) return error
  const id = await lireId(contexte)
  if (!id) return INTROUVABLE('Bien')
  const corps = await request.json().catch(() => null), lu = immobilisationSchema.safeParse(corps), version = versionDemandee(lireVersionLue(corps))
  if (!lu.success) return invalide(lu.error)
  if (version instanceof NextResponse) return version
  try {
    await enregistrerImmobilisation(session.user.id, session.user.name ?? null, id, lu.data, version)
    return NextResponse.json({ data: { id } })
  } catch (e) { return refus(e, 'PUT /api/comptabilite/immobilisations/[id]') }
}

export async function DELETE(request: NextRequest, contexte: ContexteId) {
  const { session, error } = await requireAuthApi()
  if (error) return error
  const id = await lireId(contexte)
  if (!id) return INTROUVABLE('Bien')
  // La version de la fiche affichée, si l'écran l'envoie : sans corps (ancien écran), rien n'est comparé.
  const version = versionDemandee(lireVersionLue(await request.json().catch(() => null)))
  if (version instanceof NextResponse) return version
  try {
    await supprimerImmobilisation(session.user.id, id, version)
    return NextResponse.json({ data: { id } })
  } catch (e) { return refus(e, 'DELETE /api/comptabilite/immobilisations/[id]') }
}
