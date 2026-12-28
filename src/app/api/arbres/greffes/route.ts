/**
 * GET  /api/arbres/greffes?arbreId=N   greffes d'un arbre (ou de tout le verger)
 * POST /api/arbres/greffes             nouvelle tentative
 */
import { NextRequest, NextResponse } from "next/server"
import { creationRejouable } from "@/lib/api/creation-rejouable"
import prisma from "@/lib/prisma"
import { requireAuthApi } from "@/lib/auth-utils"
import { ErreurReglement } from "@/lib/comptabilite/monnaie"
import { invalidateKpi } from "@/lib/kpi/cache"
import { ErreurVerger } from "@/lib/verger/erreur"
import { creerGreffe, INCLUDE_GREFFE } from "@/lib/verger/greffes.server"
import { refusExerciceClos } from "@/lib/comptabilite/exercice-clos"

export async function GET(request: NextRequest) {
  const { error, session } = await requireAuthApi()
  if (error) return error
  try {
    const demande = request.nextUrl.searchParams.get("arbreId")
    const arbreId = demande === null ? null : Number(demande)
    if (arbreId !== null && (!Number.isInteger(arbreId) || arbreId <= 0)) return NextResponse.json({ error: "Arbre invalide" }, { status: 400 })
    return NextResponse.json(await prisma.greffe.findMany({
      where: { userId: session!.user.id, ...(arbreId ? { arbreId } : {}) },
      include: INCLUDE_GREFFE,
      orderBy: [{ date: "desc" }, { id: "desc" }],
    }))
  } catch (err) {
    console.error("GET /api/arbres/greffes error:", err)
    return NextResponse.json({ error: "Les greffes n’ont pas pu être lues." }, { status: 500 })
  }
}

export const POST = creationRejouable(creer)

async function creer(request: NextRequest) {
  const { error, session } = await requireAuthApi()
  if (error) return error
  const userId = session!.user.id
  try {
    const greffe = await creerGreffe(userId, await request.json().catch(() => ({})))
    invalidateKpi(userId)
    return NextResponse.json(greffe, { status: 201 })
  } catch (err) {
    const clos = refusExerciceClos(err)
    if (clos) return clos
    if (err instanceof ErreurVerger) return NextResponse.json({ error: err.message, champ: err.champ }, { status: err.status })
    if (err instanceof ErreurReglement) return NextResponse.json({ error: err.message }, { status: err.status })
    console.error("POST /api/arbres/greffes error:", err)
    return NextResponse.json({ error: "La greffe n’a pas été enregistrée." }, { status: 500 })
  }
}
