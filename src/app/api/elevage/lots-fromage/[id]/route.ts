import { NextRequest, NextResponse } from 'next/server'
import { requireAuthApi } from '@/lib/auth-utils'
import prisma from '@/lib/prisma'
import { lotFromageIngredientsSchema } from '@/lib/validations/lait'

/**
 * PATCH : corrige les ingrédients imprimés sur l'étiquette d'un lot de fromage.
 * Seul ce texte change : ni quantité ni stock, la fabrication reste telle quelle.
 */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { session, error } = await requireAuthApi()
  if (error) return error
  const { id } = await params
  const parsed = lotFromageIngredientsSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: 'Ingrédients : 300 caractères au maximum.' }, { status: 400 })
  }
  const ingredients = parsed.data.ingredients || null
  const { count } = await prisma.lotFromage.updateMany({
    where: { id, userId: session.user.id },
    data: { ingredients },
  })
  if (!count) return NextResponse.json({ error: 'Lot non trouvé' }, { status: 404 })
  return NextResponse.json({ data: { id, ingredients } })
}
