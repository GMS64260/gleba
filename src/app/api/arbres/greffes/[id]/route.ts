/** PATCH, DELETE /api/arbres/greffes/[id] : résultat du contrôle, correction, suppression. */
import { NextRequest, NextResponse } from "next/server"
import { requireAuthApi } from "@/lib/auth-utils"
import { ErreurReglement } from "@/lib/comptabilite/monnaie"
import { invalidateKpi } from "@/lib/kpi/cache"
import { ErreurVerger } from "@/lib/verger/erreur"
import { modifierGreffe, supprimerGreffe } from "@/lib/verger/greffes.server"
import { refusExerciceClos } from "@/lib/comptabilite/exercice-clos"

interface Params { params: Promise<{ id: string }> }

const refuser = (err: unknown, quoi: string) => {
  const clos = refusExerciceClos(err)
  if (clos) return clos
  if (err instanceof ErreurVerger) return NextResponse.json({ error: err.message, champ: err.champ }, { status: err.status })
  if (err instanceof ErreurReglement) return NextResponse.json({ error: err.message }, { status: err.status })
  console.error(`${quoi} /api/arbres/greffes/[id] error:`, err)
  return NextResponse.json({ error: "La greffe n’a pas été enregistrée." }, { status: 500 })
}

export async function PATCH(request: NextRequest, { params }: Params) {
  const { error, session } = await requireAuthApi()
  if (error) return error
  const userId = session!.user.id
  try {
    const greffe = await modifierGreffe(userId, Number((await params).id), await request.json().catch(() => ({})))
    invalidateKpi(userId)
    return NextResponse.json(greffe)
  } catch (err) {
    return refuser(err, "PATCH")
  }
}

export async function DELETE(_request: NextRequest, { params }: Params) {
  const { error, session } = await requireAuthApi()
  if (error) return error
  const userId = session!.user.id
  try {
    const rendu = await supprimerGreffe(userId, Number((await params).id))
    invalidateKpi(userId)
    return NextResponse.json({ ok: true, ...rendu })
  } catch (err) {
    return refuser(err, "DELETE")
  }
}
