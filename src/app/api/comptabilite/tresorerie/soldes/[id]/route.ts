/** Retire un solde relevé par erreur : il reste en base, hors du calcul. */
import { NextRequest, NextResponse } from 'next/server'
import { requireAuthApi } from '@/lib/auth-utils'
import { refus, type ContexteId } from '@/lib/comptabilite/reponses-patrimoine'
import { retirerSolde } from '@/lib/comptabilite/tresorerie.server'

export async function DELETE(request: NextRequest, { params }: ContexteId) {
  const { session, error } = await requireAuthApi(request)
  if (error) return error
  const { id } = await params
  try {
    await retirerSolde(session.user.id, id)
    return NextResponse.json({ data: { id } })
  } catch (e) { return refus(e, 'DELETE /api/comptabilite/tresorerie/soldes/[id]') }
}
