/** Effectif d'un lot à une date (GET `?date=`), ses entrées, sorties ou comptages (POST), leur précision ou leur annulation (PATCH). */
import { NextRequest, NextResponse } from 'next/server'
import { requireAuthApi } from '@/lib/auth-utils'
import { creationRejouable } from '@/lib/api/creation-rejouable'
import { correctionMouvementSchema, effectifAuJour, mouvementEffectifSchema } from '@/lib/elevage/effectif-au-jour'
import { chargerMouvementsAnnules, corrigerMouvementEffectif, noterMouvementEffectif } from '@/lib/elevage/effectif-au-jour.server'
import { chargerFaitsLots } from '@/lib/elevage/faits-lots.server'
import { ErreurElevage } from '@/lib/elevage/erreurs'
import { corpsRefusElevage } from '@/lib/elevage/sortie-animal.server'
import { todayLocalISO } from '@/lib/format-utils'
import { invalidateKpi } from '@/lib/kpi'
import { apresDemain } from '@/lib/interventions/date-realisee'
import { refusExerciceClos } from '@/lib/comptabilite/exercice-clos'

type RouteParams = { params: Promise<{ id: string }> }
const identifiant = async ({ params }: RouteParams) => { const id = Number((await params).id); return Number.isInteger(id) && id > 0 ? id : null }

export async function GET(request: NextRequest, contexte: RouteParams) {
  const { session, error } = await requireAuthApi(request)
  if (error) return error
  const id = await identifiant(contexte), date = request.nextUrl.searchParams.get('date') || todayLocalISO()
  if (!id || !/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date)) || apresDemain(new Date(date))) return NextResponse.json({ error: 'Choisissez une date passée, ou aujourd’hui.' }, { status: 400 })
  const [{ lots: [lot] }, annules] = await Promise.all([chargerFaitsLots(session.user.id, undefined, [id]), chargerMouvementsAnnules(session.user.id, id)])
  if (!lot) return NextResponse.json({ error: 'Lot introuvable' }, { status: 404 })
  const aujourdhui = [todayLocalISO(), date].sort()[1]
  // Le premier comptage du jour demandé ou d'après : ce qu'on note avant lui y est déjà compris.
  const comptage = lot.faits.mouvements.find((m) => m.compte != null && m.jour >= date)
  return NextResponse.json({ data: {
    date, arrivee: lot.faits.arrivee, effectif: effectifAuJour(lot.faits, date, aujourdhui), annules,
    comptage: comptage ? { jour: comptage.jour, compte: comptage.compte } : null,
  } })
}

export const POST = creationRejouable(noter)

async function noter(request: NextRequest, contexte: RouteParams) {
  const { session, error } = await requireAuthApi(request)
  if (error) return error
  const id = await identifiant(contexte)
  if (!id) return NextResponse.json({ error: 'Lot invalide' }, { status: 400 })
  const lu = mouvementEffectifSchema.safeParse(await request.json().catch(() => null))
  if (!lu.success) return NextResponse.json({ error: 'Vérifiez la date, le nombre de têtes et le motif.' }, { status: 400 })
  try {
    const effectif = await noterMouvementEffectif(session.user.id, session.user.name ?? null, id, lu.data)
    invalidateKpi(session.user.id)
    return NextResponse.json({ data: { effectif } }, { status: 201 })
  } catch (e) {
    return refus(e, 'POST', 'Le mouvement n’a pas été enregistré.')
  }
}

export async function PATCH(request: NextRequest, contexte: RouteParams) {
  const { session, error } = await requireAuthApi(request)
  if (error) return error
  const id = await identifiant(contexte)
  if (!id) return NextResponse.json({ error: 'Lot invalide' }, { status: 400 })
  const lu = correctionMouvementSchema.safeParse(await request.json().catch(() => null))
  if (!lu.success) return NextResponse.json({ error: lu.error.issues[0]?.message ?? 'Vérifiez la saisie.' }, { status: 400 })
  try {
    const effectif = await corrigerMouvementEffectif(session.user.id, session.user.name ?? null, id, lu.data)
    invalidateKpi(session.user.id)
    return NextResponse.json({ data: { effectif } })
  } catch (e) {
    return refus(e, 'PATCH', 'La correction n’a pas été enregistrée.')
  }
}

function refus(e: unknown, methode: string, message: string) {
  const clos = refusExerciceClos(e)
  if (clos) return clos
  if (e instanceof ErreurElevage) return NextResponse.json(corpsRefusElevage(e), { status: e.status })
  console.error(`${methode} /api/elevage/lots/[id]/effectif :`, e)
  return NextResponse.json({ error: message }, { status: 500 })
}
