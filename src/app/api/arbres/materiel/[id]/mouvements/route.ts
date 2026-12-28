/**
 * Gestes datés d'un lot de la réserve végétale.
 * POST   { type, quantite, date, etat?, motif?, notes?, porteGreffeLotId?, creation? }
 * DELETE ?mouvementId=N
 */
import { NextRequest, NextResponse } from "next/server"
import { creationRejouable } from "@/lib/api/creation-rejouable"
import prisma from "@/lib/prisma"
import { requireAuthApi } from "@/lib/auth-utils"
import { invalidateKpi } from "@/lib/kpi/cache"
import { ErreurVerger } from "@/lib/verger/erreur"
import { bilanMateriel } from "@/lib/verger/materiel-vegetal"
import { annulerMouvementMateriel, noterGesteMateriel } from "@/lib/verger/materiel-vegetal.server"
import { refusExerciceClos } from "@/lib/comptabilite/exercice-clos"

interface Params { params: Promise<{ id: string }> }

const refuser = (err: unknown, quoi: string) => {
  const clos = refusExerciceClos(err)
  if (clos) return clos
  if (err instanceof ErreurVerger) return NextResponse.json({ error: err.message, champ: err.champ }, { status: err.status })
  console.error(`${quoi} /api/arbres/materiel/[id]/mouvements error:`, err)
  return NextResponse.json({ error: "Le geste n’a pas été enregistré." }, { status: 500 })
}

export const POST = creationRejouable(creer)

async function creer(request: NextRequest, { params }: Params) {
  const { error, session } = await requireAuthApi()
  if (error) return error
  const userId = session!.user.id
  try {
    const resultat = await noterGesteMateriel(userId, Number((await params).id), await request.json().catch(() => ({})))
    if (resultat.creation) invalidateKpi(userId)
    const { nature, quantiteInitiale, mouvements } = resultat.materiel
    return NextResponse.json({ ...resultat, bilan: bilanMateriel(nature, quantiteInitiale, mouvements) }, { status: 201 })
  } catch (err) {
    return refuser(err, "POST")
  }
}

export async function DELETE(request: NextRequest, { params }: Params) {
  const { error, session } = await requireAuthApi()
  if (error) return error
  try {
    const id = Number((await params).id), mouvementId = Number(request.nextUrl.searchParams.get("mouvementId"))
    return NextResponse.json({ materiel: await prisma.$transaction((tx) => annulerMouvementMateriel(tx, session!.user.id, id, mouvementId)) })
  } catch (err) {
    return refuser(err, "DELETE")
  }
}
