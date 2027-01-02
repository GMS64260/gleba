/** Levée d'un blocage : datée, motivée, gardée au journal. Les ventes passées ne changent pas. */
import { NextRequest, NextResponse } from 'next/server'
import { requireAuthApi } from '@/lib/auth-utils'
import { leverSchema, type TypeLot } from '@/lib/blocage/blocage'
import { leverBlocage } from '@/lib/blocage/blocage.server'
import { refusType, reponseErreur } from '@/lib/blocage/http'
import prisma from '@/lib/prisma'

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { session, error } = await requireAuthApi(request)
  if (error) return error
  const { id } = await params
  const lu = leverSchema.safeParse(await request.json().catch(() => null))
  if (!lu.success) return NextResponse.json({ error: lu.error.issues[0].message, champ: String(lu.error.issues[0].path[0] ?? '') }, { status: 400 })
  try {
    const b = await prisma.blocageLot.findFirst({ where: { id, userId: session.user.id } })
    if (!b) return NextResponse.json({ error: 'Blocage introuvable' }, { status: 404 })
    const refus = refusType(session, b.type as TypeLot)
    if (refus) return refus
    const { caissesReduites } = await leverBlocage(session.user.id, session.user.name ?? null, id, lu.data)
    return NextResponse.json({ data: { id }, ...(caissesReduites.length ? { caissesReduites } : {}) })
  } catch (e) { return reponseErreur(e, 'PATCH /api/tracabilite/blocages/[id]') }
}
