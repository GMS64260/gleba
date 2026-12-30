/** Bâtiment du plan où loge un lot. `batimentId` nul le retire. */
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireAuthApi } from '@/lib/auth-utils'
import { logerLot } from '@/lib/elevage/batiments.server'

const ID_MAX = 2_147_483_647
const id = z.coerce.number().int().positive().max(ID_MAX)
const corpsSchema = z.object({ batimentId: z.number().int().positive().max(ID_MAX).nullable() })

export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  // Sans la requête, comme la lecture : loger vingt lots d'affilée n'épuise pas un quota partagé.
  const { session, error } = await requireAuthApi()
  if (error) return error
  const lotId = id.safeParse((await params).id)
  const corps = corpsSchema.safeParse(await request.json().catch(() => null))
  if (!lotId.success || !corps.success) return NextResponse.json({ error: 'Choisissez un bâtiment de votre plan.' }, { status: 400 })
  try {
    const refus = await logerLot(session.user.id, lotId.data, corps.data.batimentId)
    if (refus) return NextResponse.json({ error: refus.error }, { status: refus.statut })
    return NextResponse.json({ data: corps.data })
  } catch (err) {
    console.error('PUT /api/elevage/lots/[id]/batiment error:', err)
    return NextResponse.json({ error: 'Le bâtiment n’a pas été enregistré. Réessayez.' }, { status: 500 })
  }
}
