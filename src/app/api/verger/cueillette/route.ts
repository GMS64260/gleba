/** GET : où cueillir ce jour-là, `?jour=AAAA-MM-JJ` (aujourd'hui par défaut). */
import { NextRequest, NextResponse } from 'next/server'
import prisma from '@/lib/prisma'
import { requireAuthApi } from '@/lib/auth-utils'
import { getUserId } from '@/lib/exploitation/garde-session'
import { todayLocalISO } from '@/lib/format-utils'
import { chargerPassageCueillette } from '@/lib/verger/passage-cueillette.server'

const jourValide = (v: string) => /^20\d{2}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().startsWith(v)

export async function GET(request: NextRequest) {
  const { error, session } = await requireAuthApi(request)
  if (error) return error
  const jour = request.nextUrl.searchParams.get('jour') || todayLocalISO()
  if (!jourValide(jour)) return NextResponse.json({ error: 'Choisissez un jour de passage valide.' }, { status: 400 })
  try {
    return NextResponse.json({ data: await chargerPassageCueillette(prisma, getUserId(session), jour) })
  } catch (e) {
    console.error('GET /api/verger/cueillette :', e)
    return NextResponse.json({ error: 'La liste de passage n’a pas pu être calculée.' }, { status: 500 })
  }
}
