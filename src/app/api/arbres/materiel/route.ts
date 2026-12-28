/**
 * Réserve végétale du verger : greffons, porte-greffes en pépinière, boutures.
 * GET  /api/arbres/materiel   lots, mouvements et soldes
 * POST /api/arbres/materiel   nouveau lot
 */
import { NextRequest, NextResponse } from "next/server"
import { creationRejouable } from "@/lib/api/creation-rejouable"
import { requireAuthApi } from "@/lib/auth-utils"
import { ErreurVerger } from "@/lib/verger/erreur"
import { creerMateriel, listerMateriel } from "@/lib/verger/materiel-vegetal.server"
import { refusExerciceClos } from "@/lib/comptabilite/exercice-clos"

export async function GET() {
  const { error, session } = await requireAuthApi()
  if (error) return error
  try {
    return NextResponse.json(await listerMateriel(session!.user.id))
  } catch (err) {
    console.error("GET /api/arbres/materiel error:", err)
    return NextResponse.json({ error: "La réserve n’a pas pu être lue." }, { status: 500 })
  }
}

export const POST = creationRejouable(creer)

async function creer(request: NextRequest) {
  const { error, session } = await requireAuthApi()
  if (error) return error
  try {
    return NextResponse.json(await creerMateriel(session!.user.id, await request.json().catch(() => ({}))), { status: 201 })
  } catch (err) {
    const clos = refusExerciceClos(err)
    if (clos) return clos
    if (err instanceof ErreurVerger) return NextResponse.json({ error: err.message, champ: err.champ }, { status: err.status })
    console.error("POST /api/arbres/materiel error:", err)
    return NextResponse.json({ error: "Le lot n’a pas été enregistré." }, { status: 500 })
  }
}
