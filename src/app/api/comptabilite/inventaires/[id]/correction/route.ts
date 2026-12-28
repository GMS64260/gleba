/** Nouvelle édition d'un inventaire validé, avec son motif (POST). */
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { creationRejouable } from '@/lib/api/creation-rejouable'
import { requireAuthApi } from '@/lib/auth-utils'
import { corrigerInventaire } from '@/lib/comptabilite/inventaire-stocks.server'
import { INTROUVABLE, invalide, lireId, refus, type ContexteId } from '@/lib/comptabilite/reponses-patrimoine'

const motifSchema = z.object({ motif: z.string().trim().min(3, 'Indiquez pourquoi, en quelques mots.').max(500) })

export const POST = creationRejouable(corriger)
async function corriger(request: NextRequest, contexte: ContexteId) {
  const { session, error } = await requireAuthApi(request)
  if (error) return error
  const id = await lireId(contexte)
  if (!id) return INTROUVABLE('Inventaire')
  const lu = motifSchema.safeParse(await request.json().catch(() => null))
  if (!lu.success) return invalide(lu.error)
  try {
    return NextResponse.json({ data: { id: await corrigerInventaire(session.user.id, session.user.name ?? null, id, lu.data.motif) } }, { status: 201 })
  } catch (e) { return refus(e, 'POST /api/comptabilite/inventaires/[id]/correction') }
}
