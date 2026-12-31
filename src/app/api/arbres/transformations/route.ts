/**
 * Produits transformés du verger (2026-10-30, retour FB-8CXUUN)
 * GET  /api/arbres/transformations - Lots transformés, avec leurs fruits d'origine
 * POST /api/arbres/transformations - Transformer des fruits en un produit en stock
 */

import { NextRequest, NextResponse } from "next/server"
import { requireAuthApi } from "@/lib/auth-utils"
import { corpsRefusStockPromis } from "@/lib/boutique/stock-promis"
import { ErreurVerger } from "@/lib/verger/erreur"
import { creerLotTransforme, listerLotsTransformes } from "@/lib/verger/transformation"
import { refusExerciceClos } from "@/lib/comptabilite/exercice-clos"
import { messageConflitStockCaisse } from "@/lib/caisse/conflit-stock"

export async function GET() {
  const { error, session } = await requireAuthApi()
  if (error) return error
  try {
    return NextResponse.json(await listerLotsTransformes(session!.user.id))
  } catch (err) {
    console.error("GET /api/arbres/transformations error:", err)
    return NextResponse.json({ error: "Erreur lors de la récupération des produits transformés" }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  const { error, session } = await requireAuthApi()
  if (error) return error
  try {
    return NextResponse.json(await creerLotTransforme(session!.user.id, await request.json()), { status: 201 })
  } catch (err) {
    const clos = refusExerciceClos(err)
    if (clos) return clos
    const promis = corpsRefusStockPromis(err)
    if (promis) return NextResponse.json(promis.corps, { status: promis.status })
    if (err instanceof ErreurVerger) return NextResponse.json({ error: err.message, champ: err.champ, code: err.code, ...err.details }, { status: err.status })
    const conflitStock = messageConflitStockCaisse(err)
    if (conflitStock) return NextResponse.json({ error: conflitStock }, { status: 409 })
    console.error("POST /api/arbres/transformations error:", err)
    return NextResponse.json({ error: "Erreur lors de l’enregistrement de la transformation" }, { status: 500 })
  }
}
