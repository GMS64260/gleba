/** Sortie d'un bien durable : vente, rebut ou sinistre (PUT), annulation de cette sortie (DELETE). */
import { NextRequest, NextResponse } from 'next/server'
import { lireVersionLue } from '@/lib/api/version-fiche'
import { requireAuthApi } from '@/lib/auth-utils'
import { sortieSchema } from '@/lib/comptabilite/amortissements'
import { sortirImmobilisation } from '@/lib/comptabilite/immobilisations.server'
import { INTROUVABLE, invalide, lireId, refus, versionDemandee, type ContexteId } from '@/lib/comptabilite/reponses-patrimoine'

export async function PUT(request: NextRequest, contexte: ContexteId) {
  const { session, error } = await requireAuthApi()
  if (error) return error
  const id = await lireId(contexte)
  if (!id) return INTROUVABLE('Bien')
  const corps = await request.json().catch(() => null), lu = sortieSchema.safeParse(corps), version = versionDemandee(lireVersionLue(corps))
  if (!lu.success) return invalide(lu.error)
  if (version instanceof NextResponse) return version
  try {
    await sortirImmobilisation(session.user.id, session.user.name ?? null, id, lu.data, version)
    return NextResponse.json({ data: { id } })
  } catch (e) { return refus(e, 'PUT /api/comptabilite/immobilisations/[id]/sortie') }
}

export async function DELETE(request: NextRequest, contexte: ContexteId) {
  const { session, error } = await requireAuthApi()
  if (error) return error
  const id = await lireId(contexte)
  if (!id) return INTROUVABLE('Bien')
  // La version de la fiche affichée, si l'écran l'envoie : toute sortie l'incrémente, elle désigne donc
  // la sortie que la question montrait. Sans corps (ancien écran), rien n'est comparé.
  const version = versionDemandee(lireVersionLue(await request.json().catch(() => null)))
  if (version instanceof NextResponse) return version
  try {
    await sortirImmobilisation(session.user.id, session.user.name ?? null, id, null, version)
    return NextResponse.json({ data: { id } })
  } catch (e) { return refus(e, 'DELETE /api/comptabilite/immobilisations/[id]/sortie') }
}
