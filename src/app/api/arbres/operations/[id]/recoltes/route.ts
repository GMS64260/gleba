/**
 * Récoltes liées à un travail de récolte.
 * GET                      liées, et celles qu'on peut lier
 * POST   { recolteId }     relie une récolte existante, sans toucher au stock
 * DELETE ?recolteId=N      retire le lien
 */
import { NextRequest, NextResponse } from "next/server"
import type { Prisma } from "@prisma/client"
import prisma from "@/lib/prisma"
import { requireAuthApi } from "@/lib/auth-utils"
import { ErreurVerger } from "@/lib/verger/erreur"
import { delierRecolte, lierRecolte, recoltesDuTravail } from "@/lib/verger/recolte-operation"

interface Params { params: Promise<{ id: string }> }

async function repondre({ params }: Params, quoi: string, faire: (tx: Prisma.TransactionClient, userId: string, id: number) => Promise<void>) {
  const { error, session } = await requireAuthApi()
  if (error) return error
  try {
    const id = Number((await params).id), userId = session!.user.id
    return NextResponse.json(await prisma.$transaction(async (tx) => {
      await faire(tx, userId, id)
      return recoltesDuTravail(tx, userId, id)
    }))
  } catch (err) {
    if (err instanceof ErreurVerger) return NextResponse.json({ error: err.message, champ: err.champ }, { status: err.status })
    console.error(`${quoi} /api/arbres/operations/[id]/recoltes error:`, err)
    return NextResponse.json({ error: "Les récoltes de ce travail n’ont pas pu être lues." }, { status: 500 })
  }
}

export async function GET(_request: NextRequest, contexte: Params) {
  return repondre(contexte, "GET", async () => {})
}

export async function POST(request: NextRequest, contexte: Params) {
  const corps = await request.json().catch(() => null)
  return repondre(contexte, "POST", (tx, userId, id) => lierRecolte(tx, userId, id, Number(corps?.recolteId)))
}

export async function DELETE(request: NextRequest, contexte: Params) {
  return repondre(contexte, "DELETE", (tx, userId, id) => delierRecolte(tx, userId, id, Number(request.nextUrl.searchParams.get("recolteId"))))
}
