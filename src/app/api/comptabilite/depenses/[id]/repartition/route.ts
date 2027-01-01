/** Partage d'une charge entre ateliers : clé en vigueur, historique et mesures de la période (GET `?du&au`), saisie (PUT), retrait (DELETE). */
import { NextRequest, NextResponse } from 'next/server'
import { etatVu } from '@/lib/api/etat-vu'
import { requireAuthApi } from '@/lib/auth-utils'
import { ErreurReglement } from '@/lib/comptabilite/monnaie'
import { repartitionSchema } from '@/lib/comptabilite/repartition-charges'
import { enregistrerRepartition, lireRepartition, RepartitionChangee } from '@/lib/comptabilite/repartition-charges.server'
import { invalidateKpi } from '@/lib/kpi'
import { refusExerciceClos } from '@/lib/comptabilite/exercice-clos'

type Contexte = { params: Promise<{ id: string }> }
const identifiant = async ({ params }: Contexte) => { const id = Number((await params).id); return Number.isInteger(id) && id > 0 ? id : null }
const JOUR = /^(19|20)\d{2}-\d{2}-\d{2}$/

function refus(e: unknown, geste: string) {
  const clos = refusExerciceClos(e)
  if (clos) return clos
  if (e instanceof RepartitionChangee) return NextResponse.json({ error: e.message, code: e.code }, { status: e.status })
  if (e instanceof ErreurReglement) return NextResponse.json({ error: e.message }, { status: e.status })
  console.error(`${geste} /api/comptabilite/depenses/[id]/repartition error:`, e)
  return NextResponse.json({ error: 'La répartition n’a pas abouti. Réessayez.' }, { status: 500 })
}

export async function GET(request: NextRequest, contexte: Contexte) {
  const { session, error } = await requireAuthApi()
  if (error) return error
  const id = await identifiant(contexte), du = request.nextUrl.searchParams.get('du'), au = request.nextUrl.searchParams.get('au')
  if (!id) return NextResponse.json({ error: 'Dépense introuvable.' }, { status: 404 })
  if ((du !== null || au !== null) && (!JOUR.test(du ?? '') || !JOUR.test(au ?? '') || Number.isNaN(Date.parse(du!)) || Number.isNaN(Date.parse(au!)) || au! < du!)) return NextResponse.json({ error: 'Choisissez une période valide.' }, { status: 400 })
  try {
    return NextResponse.json({ data: await lireRepartition(session.user.id, id, du && au ? { du, au } : undefined) })
  } catch (e) { return refus(e, 'GET') }
}

export async function PUT(request: NextRequest, contexte: Contexte) {
  const { session, error } = await requireAuthApi()
  if (error) return error
  const id = await identifiant(contexte)
  if (!id) return NextResponse.json({ error: 'Dépense introuvable.' }, { status: 404 })
  const lu = repartitionSchema.safeParse(await request.json().catch(() => null))
  if (!lu.success) return NextResponse.json({ error: lu.error.issues[0]?.message ?? 'Vérifiez la répartition.' }, { status: 400 })
  try {
    await enregistrerRepartition(session.user.id, session.user.name ?? null, id, lu.data, lu.data.motif || null, etatVu(request))
    invalidateKpi(session.user.id)
    return NextResponse.json({ data: await lireRepartition(session.user.id, id) })
  } catch (e) { return refus(e, 'PUT') }
}

export async function DELETE(request: NextRequest, contexte: Contexte) {
  const { session, error } = await requireAuthApi()
  if (error) return error
  const id = await identifiant(contexte), motif = request.nextUrl.searchParams.get('motif')?.trim().slice(0, 300)
  if (!id) return NextResponse.json({ error: 'Dépense introuvable.' }, { status: 404 })
  try {
    await enregistrerRepartition(session.user.id, session.user.name ?? null, id, null, motif || null, etatVu(request))
    invalidateKpi(session.user.id)
    return NextResponse.json({ data: await lireRepartition(session.user.id, id) })
  } catch (e) { return refus(e, 'DELETE') }
}
