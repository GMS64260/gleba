/**
 * GET /api/verger/registre-phyto?page=1
 *
 * Registre phytosanitaire du verger, paginé ; totaux sur l'ensemble des
 * lignes. Voir src/lib/verger/registre-phyto-verger.ts.
 */
import { NextRequest, NextResponse } from "next/server"
import { requireAuthApi } from "@/lib/auth-utils"
import { pageRegistreVerger } from "@/lib/verger/registre-phyto-verger"

export async function GET(request: NextRequest) {
  const { error, session } = await requireAuthApi()
  if (error) return error

  const page = Number(request.nextUrl.searchParams.get("page") ?? 1)
  if (!Number.isInteger(page) || page < 1) {
    return NextResponse.json({ error: "Page invalide.", champ: "page" }, { status: 400 })
  }
  try {
    return NextResponse.json(await pageRegistreVerger(session!.user.id, page))
  } catch (err) {
    console.error("GET /api/verger/registre-phyto error:", err)
    return NextResponse.json({ error: "Erreur lors de la lecture du registre" }, { status: 500 })
  }
}
