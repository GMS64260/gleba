/** Un emprunt : correction du prêt et de son échéancier (PUT), suppression s'il n'a aucun paiement (DELETE). */
import { NextRequest, NextResponse } from 'next/server'
import { lireVersionLue } from '@/lib/api/version-fiche'
import { requireAuthApi } from '@/lib/auth-utils'
import { empruntSchema } from '@/lib/comptabilite/emprunts'
import { enregistrerEmprunt, supprimerEmprunt } from '@/lib/comptabilite/emprunts.server'
import { INTROUVABLE, invalide, lireId, refus, versionDemandee, type ContexteId } from '@/lib/comptabilite/reponses-patrimoine'

export async function PUT(request: NextRequest, contexte: ContexteId) {
  const { session, error } = await requireAuthApi()
  if (error) return error
  const id = await lireId(contexte)
  if (!id) return INTROUVABLE('Emprunt')
  const corps = await request.json().catch(() => null), lu = empruntSchema.safeParse(corps), version = versionDemandee(lireVersionLue(corps))
  if (!lu.success) return invalide(lu.error)
  if (version instanceof NextResponse) return version
  try {
    await enregistrerEmprunt(session.user.id, session.user.name ?? null, id, lu.data, version)
    return NextResponse.json({ data: { id } })
  } catch (e) { return refus(e, 'PUT /api/comptabilite/emprunts/[id]') }
}

export async function DELETE(request: NextRequest, contexte: ContexteId) {
  const { session, error } = await requireAuthApi()
  if (error) return error
  const id = await lireId(contexte)
  if (!id) return INTROUVABLE('Emprunt')
  // La version du prêt affiché, si l'écran l'envoie : sans corps (ancien écran), rien n'est comparé.
  const version = versionDemandee(lireVersionLue(await request.json().catch(() => null)))
  if (version instanceof NextResponse) return version
  try {
    await supprimerEmprunt(session.user.id, id, version)
    return NextResponse.json({ data: { id } })
  } catch (e) { return refus(e, 'DELETE /api/comptabilite/emprunts/[id]') }
}
