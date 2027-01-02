/**
 * Pertes d'un produit transformé.
 * POST   /api/arbres/transformations/:id/pertes            note une perte ou une destruction
 * DELETE /api/arbres/transformations/:id/pertes?perte=:id  l'annule, la quantité revient en stock
 */

import { NextRequest, NextResponse } from "next/server"
import { requireAuthApi } from "@/lib/auth-utils"
import { messageConflitStockCaisse } from "@/lib/caisse/conflit-stock"
import { ErreurVerger } from "@/lib/verger/erreur"
import { annulerPerteTransforme, noterPerteTransforme } from "@/lib/verger/transformation"
import { refusExerciceClos } from "@/lib/comptabilite/exercice-clos"

interface Params {
  params: Promise<{ id: string }>
}

function refus(err: unknown, action: string) {
  const clos = refusExerciceClos(err)
  if (clos) return clos
  if (err instanceof ErreurVerger) return NextResponse.json({ error: err.message, champ: err.champ, ...(err.code ? { code: err.code } : {}) }, { status: err.status })
  // Une part de ce lot est au marché : le reste ne descend pas en dessous.
  const conflit = messageConflitStockCaisse(err)
  if (conflit) return NextResponse.json({ error: conflit }, { status: 409 })
  console.error(`${action} /api/arbres/transformations/[id]/pertes error:`, err)
  return NextResponse.json({ error: "La perte n’a pas pu être enregistrée." }, { status: 500 })
}

export async function POST(request: NextRequest, { params }: Params) {
  const { error, session } = await requireAuthApi()
  if (error) return error
  try {
    const { id } = await params
    return NextResponse.json(await noterPerteTransforme(session!.user.id, Number(id), await request.json().catch(() => null)), { status: 201 })
  } catch (err) {
    return refus(err, "POST")
  }
}

export async function DELETE(request: NextRequest, { params }: Params) {
  const { error, session } = await requireAuthApi()
  if (error) return error
  try {
    const { id } = await params
    return NextResponse.json(await annulerPerteTransforme(session!.user.id, Number(id), request.nextUrl.searchParams.get("perte") ?? ""))
  } catch (err) {
    return refus(err, "DELETE")
  }
}
