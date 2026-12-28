/** Relit les quantités de Gleba dans un inventaire commencé, sans toucher à ce qui est compté (PUT). */
import { NextRequest, NextResponse } from 'next/server'
import { lireVersionLue } from '@/lib/api/version-fiche'
import { requireAuthApi } from '@/lib/auth-utils'
import { relireInventaire } from '@/lib/comptabilite/inventaire-stocks.server'
import { INTROUVABLE, lireId, refus, versionDemandee, type ContexteId } from '@/lib/comptabilite/reponses-patrimoine'

export async function PUT(request: NextRequest, contexte: ContexteId) {
  const { session, error } = await requireAuthApi(request)
  if (error) return error
  const id = await lireId(contexte)
  if (!id) return INTROUVABLE('Inventaire')
  const version = versionDemandee(lireVersionLue(await request.json().catch(() => null)))
  if (version instanceof NextResponse) return version
  try {
    await relireInventaire(session.user.id, id, version)
    return NextResponse.json({ data: { id } })
  } catch (e) { return refus(e, 'PUT /api/comptabilite/inventaires/[id]/releve') }
}
