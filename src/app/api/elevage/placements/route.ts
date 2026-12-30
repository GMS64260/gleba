/** Place des lots et des animaux sur une parcelle depuis la carte, ou les en retire. */
import { NextRequest, NextResponse } from 'next/server'
import { creationRejouable } from '@/lib/api/creation-rejouable'
import { requireAuthApi } from '@/lib/auth-utils'
import { ErreurMouvementCheptel } from '@/lib/elevage/creation-mouvement-cheptel'
import { placementSchema } from '@/lib/elevage/placement'
import { PLACEMENT_MAX } from '@/lib/elevage/placement-max'
import { placerCheptel } from '@/lib/elevage/placement.server'

export const POST = creationRejouable(placer)

async function placer(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error
  const corps = placementSchema.safeParse(await request.json().catch(() => null))
  if (!corps.success) {
    const trop = corps.error.issues.some((i) => i.code === 'too_big' && i.path.length === 1)
    return NextResponse.json({ error: trop ? `${PLACEMENT_MAX} lots ou animaux au plus en une fois.` : 'Choisissez une parcelle et au moins un lot ou un animal.' }, { status: 400 })
  }
  try {
    await placerCheptel(session.user.id, corps.data)
    return NextResponse.json({ data: { lots: corps.data.lots.length, animaux: corps.data.animaux.length } }, { status: 201 })
  } catch (err) {
    if (err instanceof ErreurMouvementCheptel) return NextResponse.json({ error: err.message }, { status: err.status })
    console.error('POST /api/elevage/placements error:', err)
    return NextResponse.json({ error: 'Rien n’a été enregistré. Réessayez.' }, { status: 500 })
  }
}
