/** Inventaires de stock au coût : liste (GET), ouverture d'un comptage (POST). */
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { creationRejouable } from '@/lib/api/creation-rejouable'
import { requireAuthApi } from '@/lib/auth-utils'
import { lireInventaires, ouvrirInventaire } from '@/lib/comptabilite/inventaire-stocks.server'
import { invalide, refus } from '@/lib/comptabilite/reponses-patrimoine'
import { jourSchema } from '@/lib/comptabilite/tresorerie'

const ouvertureSchema = z.object({ jour: jourSchema, vide: z.boolean().default(false) })

export async function GET(request: NextRequest) {
  const { session, error } = await requireAuthApi(request)
  if (error) return error
  try {
    return NextResponse.json({ data: await lireInventaires(session.user.id) })
  } catch (e) { return refus(e, 'GET /api/comptabilite/inventaires') }
}

export const POST = creationRejouable(creer)
async function creer(request: NextRequest) {
  const { session, error } = await requireAuthApi(request)
  if (error) return error
  const lu = ouvertureSchema.safeParse(await request.json().catch(() => null))
  if (!lu.success) return invalide(lu.error)
  try {
    return NextResponse.json({ data: { id: await ouvrirInventaire(session.user.id, session.user.name ?? null, lu.data.jour, lu.data.vide) } }, { status: 201 })
  } catch (e) { return refus(e, 'POST /api/comptabilite/inventaires') }
}
