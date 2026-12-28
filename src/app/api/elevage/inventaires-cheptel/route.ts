/** Cheptel d'un jour et inventaires figés (GET `?date=`) ; figer un inventaire compté (POST). */
import { NextRequest, NextResponse } from 'next/server'
import { requireAuthApi } from '@/lib/auth-utils'
import { creationRejouable } from '@/lib/api/creation-rejouable'
import { inventaireSchema } from '@/lib/elevage/effectif-au-jour'
import { chargerCheptelAuJour, figerInventaire } from '@/lib/elevage/effectif-au-jour.server'
import { ErreurElevage } from '@/lib/elevage/erreurs'
import { corpsRefusElevage } from '@/lib/elevage/sortie-animal.server'
import { todayLocalISO } from '@/lib/format-utils'
import { apresDemain } from '@/lib/interventions/date-realisee'
import { invalidateKpi } from '@/lib/kpi'
import prisma from '@/lib/prisma'
import { refusExerciceClos } from '@/lib/comptabilite/exercice-clos'

export async function GET(request: NextRequest) {
  const { session, error } = await requireAuthApi(request)
  if (error) return error
  const aujourdhui = todayLocalISO(), date = request.nextUrl.searchParams.get('date') || aujourdhui
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date)) || apresDemain(new Date(date))) return NextResponse.json({ error: 'Choisissez une date passée, ou aujourd’hui.' }, { status: 400 })
  const userId = session.user.id
  const [cheptel, figes] = await Promise.all([
    chargerCheptelAuJour(userId, date),
    prisma.inventaireCheptel.findMany({ where: { userId }, orderBy: [{ date: 'desc' }, { createdAt: 'desc' }], select: { id: true, date: true, remarque: true, auteur: true, createdAt: true } }),
  ])
  return NextResponse.json({ data: { date, aujourdhui, ...cheptel, figes } })
}

export const POST = creationRejouable(figer)

async function figer(request: NextRequest) {
  const { session, error } = await requireAuthApi(request)
  if (error) return error
  const lu = inventaireSchema.safeParse(await request.json().catch(() => null))
  if (!lu.success) return NextResponse.json({ error: lu.error.issues[0]?.message ?? 'Vérifiez la saisie' }, { status: 400 })
  try {
    const cree = await figerInventaire(session.user.id, session.user.name ?? null, lu.data)
    invalidateKpi(session.user.id)
    return NextResponse.json({ data: cree }, { status: 201 })
  } catch (e) {
    const clos = refusExerciceClos(e)
    if (clos) return clos
    if (e instanceof ErreurElevage) return NextResponse.json(corpsRefusElevage(e), { status: e.status })
    console.error('POST /api/elevage/inventaires-cheptel :', e)
    return NextResponse.json({ error: 'L’inventaire n’a pas été figé.' }, { status: 500 })
  }
}
