/** Réouverture du dernier exercice clos : au propriétaire, avec un motif. */
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireAuthApi } from '@/lib/auth-utils'
import { rouvrirExercice } from '@/lib/comptabilite/cloture.server'
import { INTROUVABLE, invalide, lireId, refus, type ContexteId } from '@/lib/comptabilite/reponses-patrimoine'

const motifSchema = z.object({ motif: z.string({ error: 'Dites pourquoi vous rouvrez cet exercice.' }).trim().min(3, 'Dites pourquoi vous rouvrez cet exercice.').max(500, 'Motif trop long : 500 caractères au plus.') })

export async function POST(request: NextRequest, contexte: ContexteId) {
  const { session, error } = await requireAuthApi()
  if (error) return error
  if (!session.user.estProprietaireExploitation) return NextResponse.json({ error: 'Seul le propriétaire du compte rouvre un exercice clos.' }, { status: 403 })
  const id = await lireId(contexte)
  if (!id) return INTROUVABLE('Clôture')
  const lu = motifSchema.safeParse(await request.json().catch(() => null))
  if (!lu.success) return invalide(lu.error)
  try {
    return NextResponse.json({ data: { annee: await rouvrirExercice(session.user.id, id, session.user.name ?? null, lu.data.motif) } })
  } catch (e) { return refus(e, 'POST /api/comptabilite/clotures/[id]/reouverture') }
}
