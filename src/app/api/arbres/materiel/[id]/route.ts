/** PATCH, DELETE /api/arbres/materiel/[id] : fiche d'un lot de la réserve végétale. */
import { NextRequest, NextResponse } from "next/server"
import prisma from "@/lib/prisma"
import { requireAuthApi } from "@/lib/auth-utils"
import { ErreurVerger } from "@/lib/verger/erreur"
import { modifierMateriel, supprimerMateriel } from "@/lib/verger/materiel-vegetal.server"
import { refusExerciceClos } from "@/lib/comptabilite/exercice-clos"

interface Params { params: Promise<{ id: string }> }

const refuser = (err: unknown, quoi: string) => {
  const clos = refusExerciceClos(err)
  if (clos) return clos
  if (err instanceof ErreurVerger) return NextResponse.json({ error: err.message, champ: err.champ }, { status: err.status })
  console.error(`${quoi} /api/arbres/materiel/[id] error:`, err)
  return NextResponse.json({ error: "Le lot n’a pas été enregistré." }, { status: 500 })
}

export async function PATCH(request: NextRequest, { params }: Params) {
  const { error, session } = await requireAuthApi()
  if (error) return error
  try {
    const id = Number((await params).id)
    const corps = await request.json().catch(() => ({}))
    return NextResponse.json(await prisma.$transaction((tx) => modifierMateriel(tx, session!.user.id, id, corps)))
  } catch (err) {
    return refuser(err, "PATCH")
  }
}

export async function DELETE(_request: NextRequest, { params }: Params) {
  const { error, session } = await requireAuthApi()
  if (error) return error
  try {
    const id = Number((await params).id)
    await prisma.$transaction((tx) => supprimerMateriel(tx, session!.user.id, id))
    return NextResponse.json({ ok: true })
  } catch (err) {
    return refuser(err, "DELETE")
  }
}
